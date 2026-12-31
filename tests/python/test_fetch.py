import json
from pathlib import Path

import duckdb
import pytest

from pocket_galaxy.fetch import (
    TILE_COLUMNS,
    DataFile,
    Pixel,
    check_partition,
    fetch_partition,
    fetch_regions,
    read_file_list,
    read_partitions,
    region_pixel,
)
from pocket_galaxy.fetch.region_sizes import region_sizes, write_region_sizes

LISTING = (
    "./data/region=000/sector_001/GaiaSource_000_001_001.parquet\t250284572\n"
    "./data/region=0010/sector_001/GaiaSource_0010_001_001.parquet\t90028776\n"
)
# First source of level 2 pixel 1.
START = 4 ** (29 - 2)


def test_reads_paths_and_sizes(tmp_path: Path) -> None:
    listing = tmp_path / "sizes.txt"
    listing.write_text(LISTING)

    files = read_file_list(str(listing))

    assert [file.path for file in files] == [
        "data/region=000/sector_001/GaiaSource_000_001_001.parquet",
        "data/region=0010/sector_001/GaiaSource_0010_001_001.parquet",
    ]
    assert sum(file.bytes for file in files) == 340_313_348


def test_malformed_size_names_the_line(tmp_path: Path) -> None:
    listing = tmp_path / "sizes.txt"
    listing.write_text(LISTING + "./data/region=0011/a.parquet\tunknown\n")

    with pytest.raises(duckdb.Error, match=r"(?s)Line: 3.*unknown"):
        read_file_list(str(listing))


def write_partition(root: Path, *positions: int) -> str:
    """Write the partition of level 2 pixel 1, with one source at each position."""
    file = root / Pixel(2, 1).partition
    file.parent.mkdir(parents=True)
    rows = ", ".join(f"({position}, 1.5, 12.0)" for position in positions)
    duckdb.sql(f"""
        COPY (
            SELECT *, 20.0 AS parallax_over_error, -0.04 AS tentative_parallax_bias,
                   false AS unreliable_astrometry, 1.0 AS bp_rp
            FROM (VALUES {rows}) t(_healpix_29, parallax, phot_g_mean_mag)
        )
        TO '{file}' (FORMAT parquet)
    """)
    return f"{root}/"


def test_partition_path_groups_pixels_by_ten_thousand() -> None:
    assert Pixel(6, 28967).partition == "dataset/Norder=6/Dir=20000/Npix=28967.parquet"


def test_reads_the_pixel_of_every_partition(tmp_path: Path) -> None:
    (tmp_path / "partition_info.csv").write_text("Norder,Npix\n7,115467\n2,1\n")

    assert read_partitions(f"{tmp_path}/") == [Pixel(2, 1), Pixel(7, 115467)]


@pytest.mark.parametrize(
    ("partition", "expected"),
    [
        (Pixel(2, 1), True),  # larger than the region
        (Pixel(3, 4), True),
        (Pixel(4, 19), True),  # smaller than the region
        (Pixel(2, 0), False),
        (Pixel(4, 20), False),
    ],
)
def test_partitions_of_a_region(partition: Pixel, expected: bool) -> None:
    assert partition.overlaps(region_pixel("0010")) is expected


def test_unknown_region_is_refused() -> None:
    with pytest.raises(ValueError, match="base 12: 'C'"):
        region_pixel("C0")


def test_fetch_keeps_the_order_and_the_columns_of_the_tiles(tmp_path: Path) -> None:
    source = write_partition(tmp_path / "lsdb", START, START + 5, START + 5, START + 9)

    file = fetch_partition(source, Pixel(2, 1), tmp_path / "copy")

    assert file == tmp_path / "copy" / Pixel(2, 1).partition
    copy = duckdb.read_parquet(str(file), hive_partitioning=False)
    assert copy.columns == [*TILE_COLUMNS]
    assert [row[0] - START for row in copy.fetchall()] == [0, 5, 5, 9]


@pytest.mark.parametrize(
    ("positions", "message"),
    [
        ((START, START + 9, START + 5), "1 out of order"),
        ((START, 2 * START), "1 outside"),
    ],
)
def test_wrong_partition_is_refused(
    tmp_path: Path, positions: tuple[int, ...], message: str
) -> None:
    source = write_partition(tmp_path / "lsdb", *positions)

    with pytest.raises(ValueError, match=rf"Npix=1\.parquet.*{message}"):
        fetch_partition(source, Pixel(2, 1), tmp_path / "copy")

    assert not (tmp_path / "copy" / Pixel(2, 1).partition).exists()


def test_missing_row_is_refused(tmp_path: Path) -> None:
    source = write_partition(tmp_path, START, START + 5)

    with pytest.raises(ValueError, match="2 rows instead of 3"):
        check_partition(Path(source) / Pixel(2, 1).partition, Pixel(2, 1), rows=3)


def test_second_run_reads_nothing(tmp_path: Path) -> None:
    source = write_partition(tmp_path / "lsdb", START)
    first = fetch_partition(source, Pixel(2, 1), tmp_path / "copy")
    written = first.stat().st_mtime_ns
    (tmp_path / "lsdb" / Pixel(2, 1).partition).unlink()

    second = fetch_partition(source, Pixel(2, 1), tmp_path / "copy")

    assert second.stat().st_mtime_ns == written


def test_copy_lists_what_it_holds(tmp_path: Path) -> None:
    source = write_partition(tmp_path / "lsdb", START)
    (tmp_path / "lsdb/partition_info.csv").write_text("Norder,Npix\n2,1\n2,3\n")

    fetch_regions(source, ["0010"], tmp_path / "copy")

    assert read_partitions(f"{tmp_path / 'copy'}/") == [Pixel(2, 1)]


def test_interrupted_run_starts_the_partition_again(tmp_path: Path) -> None:
    source = write_partition(tmp_path / "lsdb", START)
    target = tmp_path / "copy" / Pixel(2, 1).partition
    target.parent.mkdir(parents=True)
    target.with_suffix(".tmp").write_bytes(b"PAR1 cut")

    fetch_partition(source, Pixel(2, 1), tmp_path / "copy")

    assert list(target.parent.iterdir()) == [target]


def name_of(region: str, part: int = 1) -> str:
    return f"data/region={region}/sector_001/GaiaSource_{region}_001_{part:03}.parquet"


WHOLE_SKY = [DataFile(name_of(region), 5) for region in "0123456789AB"]


def test_the_map_gets_the_sizes_of_each_region_in_the_order_of_its_files(tmp_path: Path) -> None:
    files = [*WHOLE_SKY[:3], DataFile(name_of("2", part=2), 7), *WHOLE_SKY[3:]]

    write_region_sizes(files, tmp_path / "sizes.json")

    text = (tmp_path / "sizes.json").read_text()
    assert json.loads(text) == {
        region: [5, 7] if region == "2" else [5] for region in "0123456789AB"
    }
    assert '\n"2": [5, 7],\n' in text, "one region on each line"


@pytest.mark.parametrize(
    ("files", "message"),
    [
        ([*WHOLE_SKY, DataFile(name_of("B", part=3), 5)], "B_001_003.parquet: .*B_001_002"),
        ([*WHOLE_SKY, DataFile("data/region=B/extra.parquet", 5)], "extra.parquet: "),
        (WHOLE_SKY[1:], "11 of the 12"),
    ],
)
def test_a_list_that_the_map_could_not_use_is_refused(files: list[DataFile], message: str) -> None:
    with pytest.raises(ValueError, match=message):
        region_sizes(files)

from pathlib import Path

import duckdb
import pytest

from bench.rows import prepare_partition, prepare_regions, random_sources
from pocket_galaxy.fetch import Pixel

PIXEL = Pixel(2, 1)
START = 4 ** (29 - 2)


def write_partition(root: Path, rows: str) -> str:
    """The partition of level 2 pixel 1, with the types of LSDB. k, bias and speed vary."""
    file = root / PIXEL.partition
    file.parent.mkdir(parents=True)
    (root / "partition_info.csv").write_text("Norder,Npix\n2,1\n")
    duckdb.execute(f"""
        COPY (
            SELECT
                {START} + k AS _healpix_29, 100 + k AS source_id, 45.0::DOUBLE AS ra,
                0.5::DOUBLE AS dec, 1.5::DOUBLE AS parallax, 20::FLOAT AS parallax_over_error,
                bias::DOUBLE AS tentative_parallax_bias, NULL::BOOLEAN AS unreliable_astrometry,
                speed::DOUBLE AS pmra, 1::DOUBLE AS pmdec, 12::FLOAT AS phot_g_mean_mag,
                1::FLOAT AS bp_rp, 1::FLOAT AS ruwe, NULL::FLOAT AS ag, NULL::FLOAT AS ebpminrp
            FROM ({rows}) t(k, bias, speed)
        ) TO '{file}' (FORMAT parquet)
    """)
    return f"{root}/"


def test_prepares_the_columns_of_the_measurements(tmp_path: Path) -> None:
    source = write_partition(tmp_path / "lsdb", "VALUES (1, -0.5, 3), (2, NULL, 4)")

    prepare_regions(source, ["0010"], tmp_path / "rows")

    [file] = (tmp_path / "rows").iterdir()
    found = duckdb.execute(f"""
        SELECT source_id, healpix29, parallax, typeof(parallax), pmra, typeof(pmra), known
        FROM '{file}'
    """)
    assert found.fetchall() == [
        (101, START + 1, 2.0, "FLOAT", 3.0, "FLOAT", True),
        # Without its bias, a parallax gives no distance.
        (102, START + 2, None, "FLOAT", 4.0, "FLOAT", False),
    ]


def test_a_smaller_sample_is_part_of_a_larger_one(tmp_path: Path) -> None:
    source = write_partition(tmp_path / "lsdb", "SELECT range, 0, 0 FROM range(20_000)")
    held = {}
    for percent in (5, 25, 100):
        file = prepare_partition(source, PIXEL, tmp_path / str(percent), percent)
        found = duckdb.execute(f"SELECT source_id FROM '{file}'").fetchall()
        held[percent] = {source_id for (source_id,) in found}
        assert len(found) == pytest.approx(200 * percent, rel=0.1)
        assert random_sources([file], 1) == random_sources([tmp_path / "5" / file.name], 1)

    assert held[5] < held[25] < held[100]


@pytest.mark.parametrize(
    ("rows", "fault"),
    [
        ("VALUES (2, 0, 0), (1, 0, 0)", "1 out of order"),
        ("VALUES (1, 0, 'nan'::DOUBLE)", "1 with a value that is not a number"),
    ],
)
def test_refuses_rows_that_would_differ_between_engines(
    tmp_path: Path, rows: str, fault: str
) -> None:
    source = write_partition(tmp_path / "lsdb", rows)

    with pytest.raises(ValueError, match=fault):
        prepare_partition(source, PIXEL, tmp_path / "rows")

    assert not list((tmp_path / "rows").glob("*.parquet"))

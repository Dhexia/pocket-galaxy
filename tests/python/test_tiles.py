import json
import shutil
import struct
from hashlib import sha256
from pathlib import Path

import duckdb
import pytest
from lsdb_copy import start, write_partition

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import Pixel, fetch_regions
from pocket_galaxy.tiles import LEVELS, build
from pocket_galaxy.tiles.verify import read_point_map, verify

# Two partitions of different sizes, in two base pixels of the sky.
PARTITIONS = (Pixel(2, 1), Pixel(3, 200))
# Together, more than the 10,000 brightest sources that the site keeps.
SOURCES = 6_000


@pytest.fixture(scope="module")
def sky(tmp_path_factory: pytest.TempPathFactory) -> str:
    """Random sources, with the gaps of the catalogue: no parallax, no colour, no flag."""
    root = tmp_path_factory.mktemp("lsdb") / "copy"
    for pixel in PARTITIONS:
        width = 4 ** (29 - pixel.level)
        write_partition(
            root,
            pixel,
            f"""
            SELECT
                {start(pixel)} + (hash(i, 'p') % {width})::BIGINT, 0,
                if(i % 10 = 0, NULL, 20 * (hash(i, 'x') % 1000 / 1000) ** 4 - 0.5),
                if(i % 10 = 0, NULL, (hash(i, 'r') % 40)::INTEGER - 5),
                if(i % 7 = 0, NULL, -0.04),
                if(i % 11 = 0, NULL, i % 13 = 0),
                8 + hash(i, 'g') % 1300 / 100,
                if(i % 6 = 0, NULL, hash(i, 'c') % 500 / 100 - 1)
            FROM range({SOURCES}) r(i)
            """,
        )
    return f"{root}/"


@pytest.fixture(scope="module")
def site(sky: str, tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("build")
    build(sky, folder / "work", folder / "site")
    return folder / "site"


def write_sources(tmp_path: Path, *rows: str) -> str:
    write_partition(tmp_path / "lsdb", PARTITIONS[0], f"VALUES {', '.join(rows)}")
    return f"{tmp_path / 'lsdb'}/"


def tiles(site: Path, view: str, level: int) -> str:
    return f"read_parquet('{site}/{view}/{level}/*.parquet')"


def checksums(site: Path) -> dict[str, str]:
    files = sorted(file for file in site.rglob("*") if file.is_file())
    return {str(file.relative_to(site)): sha256(file.read_bytes()).hexdigest() for file in files}


def test_every_level_counts_every_source_once(site: Path) -> None:
    for view, prefix in (("journey", "sources"), ("science", "total")):
        for level in LEVELS[view]:
            [sums] = duckdb.execute(
                f"SELECT sum(COLUMNS('{prefix}_.*')) FROM {tiles(site, view, level)}"
            ).fetchall()
            assert sum(sums) == len(PARTITIONS) * SOURCES


@pytest.mark.parametrize(
    ("view", "fine", "columns"),
    [
        ("journey", 10, "sources_.*"),
        ("journey", 8, "sources_.*"),
        ("science", 8, "total.*|known.*"),
    ],
)
def test_a_parent_is_the_sum_of_its_children(
    site: Path, view: str, fine: int, columns: str
) -> None:
    children = duckdb.execute(f"""
        SELECT pixel // 16 AS parent, sum(COLUMNS('{columns}'))
        FROM {tiles(site, view, fine)} GROUP BY parent ORDER BY parent
    """).fetchall()
    parents = duckdb.execute(f"""
        SELECT pixel, COLUMNS('{columns}') FROM {tiles(site, view, fine - 2)}
        ORDER BY pixel
    """).fetchall()
    assert children == parents


def test_every_pixel_is_in_the_tile_that_the_page_opens(site: Path) -> None:
    for file in site.glob("*/*/*.parquet"):
        [(first, last)] = duckdb.execute(f"SELECT min(pixel), max(pixel) FROM '{file}'").fetchall()
        assert first // 4096 == last // 4096 == int(file.stem)


def test_journey_shows_every_source_below_the_chosen_distance(sky: str, site: Path) -> None:
    bounds = json.loads((site / "manifest.json").read_text())["layer_bounds"]

    for layer, bound in enumerate(bounds):
        shown = " + ".join(f"sources_{k:02d}" for k in range(layer + 1))
        assert (
            duckdb.execute(f"SELECT sum({shown}) FROM {tiles(site, 'journey', 10)}").fetchall()
            == duckdb.execute(f"""
                SELECT count(*) FROM read_parquet('{sky}dataset/*/*/*.parquet')
                WHERE parallax_over_error > 10 AND unreliable_astrometry IS NOT true
                  AND 1000 / (parallax - tentative_parallax_bias) BETWEEN 0 AND {bound}
            """).fetchall()
        )


@pytest.mark.parametrize(
    ("quality", "known"),
    [
        ("5.0, 50.0, -0.04, false", True),
        ("5.0, 50.0, -0.04, NULL", True),  # binary solutions carry no flag
        ("5.0, 10.0, -0.04, false", False),
        ("5.0, 50.0, -0.04, true", False),
        ("5.0, 50.0, NULL, false", False),
        ("-5.0, -50.0, -0.04, false", False),
        ("0.0, 0.0, -0.04, false", False),
        ("NULL, NULL, NULL, NULL", False),
    ],
)
def test_a_distance_needs_three_conditions(tmp_path: Path, quality: str, known: bool) -> None:
    source = write_sources(tmp_path, f"({start(PARTITIONS[0])}, 0, {quality}, 12.0, 1.0)")
    build(source, tmp_path / "work", tmp_path / "site")

    layers = f"SELECT sources_02, sources_15 FROM {tiles(tmp_path / 'site', 'journey', 10)}"
    slices = f"SELECT total_01, known_01 FROM {tiles(tmp_path / 'site', 'science', 8)}"
    assert duckdb.execute(layers).fetchall() == [(int(known), int(not known))]
    assert duckdb.execute(slices).fetchall() == [(1, int(known))]
    distance = duckdb.execute(f"SELECT distance FROM '{tmp_path}/site/bright.parquet'").fetchall()
    assert distance == [(pytest.approx(1000 / 5.04) if known else None,)]


def test_coordinates_place_a_source_not_its_identifier(tmp_path: Path) -> None:
    pixel = start(PARTITIONS[0]) // 4 ** (29 - 10)
    elsewhere = 2**35 * 4 ** (12 - 10) * (pixel + 1)
    source = write_sources(
        tmp_path, f"({start(PARTITIONS[0])}, {elsewhere}, 5.0, 50.0, -0.04, false, 12.0, 1.0)"
    )
    build(source, tmp_path / "work", tmp_path / "site")

    found = duckdb.execute(
        f"SELECT pixel FROM {tiles(tmp_path / 'site', 'journey', 10)}"
    ).fetchall()
    assert found == [(pixel,)]


def test_mean_colour_leaves_out_the_missing_ones(tmp_path: Path) -> None:
    first = start(PARTITIONS[0])
    near, far = "5.0, 50.0, -0.04, false, 12.0", "0.5, 50.0, -0.04, false, 12.0"
    source = write_sources(
        tmp_path,
        f"({first}, 0, {near}, 1.0)",
        f"({first}, 0, {near}, 2.0)",
        f"({first}, 0, {near}, NULL)",
        f"({first}, 0, {far}, NULL)",
    )
    build(source, tmp_path / "work", tmp_path / "site")

    row = duckdb.execute(f"""
        SELECT sources_02, color_02, sources_09, color_09
        FROM {tiles(tmp_path / "site", "journey", 10)}
    """).fetchall()
    assert row == [(3, round(1.5 / 0.05), 1, None)]


def test_bounds_of_the_manifest_are_those_of_the_counts() -> None:
    with connect() as db:
        layers = db.sql("""
            SELECT distance_layer(bound), distance_layer(bound * 1.000001)
            FROM (SELECT unnest(layer_bounds()) AS bound)
        """).fetchall()
        slices = db.sql("""
            SELECT magnitude_slice(bound - 0.000001), magnitude_slice(bound)
            FROM (SELECT unnest(slice_bounds()) AS bound)
        """).fetchall()

    assert layers == [(k, k + 1) for k in range(14)]
    assert slices == [(k, k + 1) for k in range(17)]


def test_a_step_of_distance_never_crosses_a_layer() -> None:
    with connect() as db:
        edges = db.sql("""
            SELECT distance_step(bound), distance_step(bound * 1.000001)
            FROM (SELECT unnest(layer_bounds()) AS bound)
        """).fetchall()

    assert edges == [(12 * k, 12 * k + 1) for k in range(14)]


def test_the_manifest_adds_up_the_sources_of_the_sky(sky: str, site: Path) -> None:
    manifest = json.loads((site / "manifest.json").read_text())

    assert len(manifest["layer_sources"]) == 16
    assert manifest["points"] == {"tile_level": 5, "level": 19, "faintest": 16.5}
    assert sum(manifest["layer_sources"]) == manifest["sources"] == len(PARTITIONS) * SOURCES
    assert sum(manifest["layer_sources"][:15]) == sum(manifest["slice_known"])
    for last, bound in enumerate(manifest["slice_bounds"]):
        [(brighter,)] = duckdb.execute(f"""
            SELECT count(*) FROM read_parquet('{sky}dataset/*/*/*.parquet')
            WHERE phot_g_mean_mag < {bound}
        """).fetchall()
        assert sum(manifest["slice_sources"][: last + 1]) == brighter


def test_brightest_sources_of_all_partitions(sky: str, site: Path) -> None:
    bright = duckdb.execute(f"SELECT magnitude FROM '{site}/bright.parquet'").fetchall()
    every = duckdb.execute(f"""
        SELECT phot_g_mean_mag::REAL FROM read_parquet('{sky}dataset/*/*/*.parquet')
        ORDER BY phot_g_mean_mag LIMIT 10000
    """).fetchall()
    assert len(bright) == 10_000
    assert bright == every


def test_the_sources_that_the_map_draws_one_by_one(sky: str, site: Path) -> None:
    expected = duckdb.execute(f"""
        SELECT
            _healpix_29 >> 20 AS pixel, phot_g_mean_mag AS magnitude, bp_rp AS color,
            if(
                parallax_over_error > 10 AND unreliable_astrometry IS NOT true
                    AND tentative_parallax_bias IS NOT NULL,
                1000 / greatest(0.001, parallax - tentative_parallax_bias), NULL
            ) AS distance
        FROM read_parquet('{sky}dataset/*/*/*.parquet') WHERE phot_g_mean_mag < 16.5
        ORDER BY pixel
    """).fetchall()
    found = duckdb.execute(f"""
        SELECT pixel, magnitude / 10, color / 20, 100 * 2 ** ((distance - 0.5) / 24)
        FROM read_parquet('{site}/points/*.parquet') ORDER BY pixel
    """).fetchall()

    # A distance is a step of 3%, and is read as the middle of its step.
    close = [
        (
            pixel,
            pytest.approx(magnitude, abs=0.0501),
            None if color is None else pytest.approx(color, abs=0.0251),
            None if distance is None else pytest.approx(distance, rel=0.0146),
        )
        for pixel, magnitude, color, distance in expected
    ]
    assert len(found) > 1000
    assert found == close


def test_a_source_is_in_the_tile_of_its_pixel_and_in_order(site: Path) -> None:
    files = list(site.glob("points/*.parquet"))
    assert files
    for file in files:
        pixels = [pixel for (pixel,) in duckdb.execute(f"SELECT pixel FROM '{file}'").fetchall()]
        assert pixels == sorted(pixels)
        assert {pixel // 4 ** (19 - 5) for pixel in pixels} <= {int(file.stem)}


def test_the_3d_view_holds_every_bright_source_with_a_known_distance_once(
    sky: str, site: Path
) -> None:
    expected = duckdb.execute(f"""
        SELECT _healpix_29 >> 20 AS pixel, round(10 * phot_g_mean_mag) AS tenths
        FROM read_parquet('{sky}dataset/*/*/*.parquet')
        WHERE tenths <= 140 AND parallax_over_error > 10 AND unreliable_astrometry IS NOT true
          AND tentative_parallax_bias IS NOT NULL
        ORDER BY ALL
    """).fetchall()
    files = [site / f"space/{sample}.parquet" for sample in range(32)]
    found = [duckdb.execute(f"SELECT pixel, magnitude FROM '{file}'").fetchall() for file in files]

    assert len(expected) > 1000
    assert sorted(source for sample in found for source in sample) == expected
    for number, sample in enumerate(found):
        assert {pixel % 32 for pixel, _ in sample} == {number}
    assert json.loads((site / "manifest.json").read_text())["space"] == {
        "files": 32,
        "faintest": 14.0,
        "sources": len(expected),
        "bytes": sum(file.stat().st_size for file in files),
    }


@pytest.mark.parametrize(
    ("source", "distances"),
    [
        ("5.0, 50.0, -0.04, false, 14.04", [(24,)]),  # kept as 14.0, like the ones just below
        ("5.0, 50.0, -0.04, false, 14.06", []),
        ("NULL, NULL, NULL, NULL, 12.0", []),
    ],
)
def test_the_3d_view_needs_a_bright_source_and_its_distance(
    tmp_path: Path, source: str, distances: list[tuple[int]]
) -> None:
    sky = write_sources(tmp_path, f"({start(PARTITIONS[0])}, 0, {source}, 1.0)")
    build(sky, tmp_path / "work", tmp_path / "site")

    found = duckdb.execute(f"SELECT distance FROM '{tmp_path}/site/space/*.parquet'").fetchall()
    assert found == distances


@pytest.mark.parametrize("change", ["NULL::SMALLINT AS distance", "0::UTINYINT AS magnitude"])
def test_a_3d_view_that_the_science_tiles_contradict_stops_the_build(
    sky: str, tmp_path: Path, change: str
) -> None:
    build(sky, tmp_path / "work", tmp_path / "site")
    points = tmp_path / "work/points" / PARTITIONS[0].partition
    changed = tmp_path / "changed.parquet"
    duckdb.execute(f"COPY (SELECT * REPLACE ({change}) FROM '{points}') TO '{changed}'")
    changed.replace(points)

    with pytest.raises(ValueError, match=r"\d+ to \d+ sources in 3D instead of \d+"):
        build(sky, tmp_path / "work", tmp_path / "site")


def test_an_interrupted_build_gives_the_same_files(sky: str, site: Path, tmp_path: Path) -> None:
    source = f"{shutil.copytree(sky, tmp_path / 'lsdb')}/"
    first, second = (Path(source) / pixel.partition for pixel in PARTITIONS)
    second.rename(second.with_suffix(".away"))
    with pytest.raises(duckdb.Error):
        build(source, tmp_path / "again", tmp_path / "rebuilt")
    second.with_suffix(".away").rename(second)
    first.unlink()  # already counted, so the second run must not read it

    build(source, tmp_path / "again", tmp_path / "rebuilt")

    assert checksums(tmp_path / "rebuilt") == checksums(site)
    assert not list((tmp_path / "again/catalogue").rglob("*.parquet"))


def test_counts_made_with_other_rules_are_refused(
    sky: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    build(sky, tmp_path / "work", tmp_path / "site")
    monkeypatch.setitem(LEVELS, "science", (6, 7))

    with pytest.raises(ValueError, match="work holds counts made with other rules"):
        build(sky, tmp_path / "work", tmp_path / "site")


def test_a_shorter_list_leaves_no_old_tile(sky: str, tmp_path: Path) -> None:
    build(sky, tmp_path / "work", tmp_path / "site")
    fetch_regions(sky, ["0010"], tmp_path / "region")

    build(f"{tmp_path / 'region'}/", tmp_path / "work", tmp_path / "site")

    assert json.loads((tmp_path / "site/manifest.json").read_text())["sources"] == SOURCES


def test_levels_that_disagree_stop_the_build(sky: str, tmp_path: Path) -> None:
    build(sky, tmp_path / "work", tmp_path / "site")
    counts = tmp_path / "work/science" / PARTITIONS[0].partition
    duckdb.execute(f"COPY (FROM '{counts}' OFFSET 1) TO '{tmp_path}/short.parquet'")
    (tmp_path / "short.parquet").replace(counts)

    with pytest.raises(ValueError, match="do not hold the same number of sources"):
        build(sky, tmp_path / "work", tmp_path / "site")


def test_a_missing_source_stops_the_build(sky: str, tmp_path: Path) -> None:
    build(sky, tmp_path / "work", tmp_path / "site")
    points = tmp_path / "work/points" / PARTITIONS[0].partition
    duckdb.execute(f"COPY (FROM '{points}' OFFSET 1) TO '{tmp_path}/short.parquet'")
    (tmp_path / "short.parquet").replace(points)

    with pytest.raises(ValueError, match=r"\d+ sources one by one instead of \d+"):
        build(sky, tmp_path / "work", tmp_path / "site")


@pytest.mark.parametrize(
    "values",
    [
        "5.0, 'nan'::DOUBLE, -0.04, false, 12.0",  # above 10 for DuckDB, so a known distance
        "5.0, 50.0, -0.04, false, NULL",  # would join the brightest sources
    ],
)
def test_a_value_that_would_be_miscounted_is_refused(tmp_path: Path, values: str) -> None:
    source = write_sources(tmp_path, f"({start(PARTITIONS[0])}, 0, {values}, 1.0)")

    with pytest.raises(ValueError, match="1 with a value that cannot be counted"):
        build(source, tmp_path / "work", tmp_path / "site")


@pytest.fixture
def published(sky: str) -> list[int]:
    """What LSDB would publish for this sky: the sources of each pixel of level 8."""
    counts = [0] * 12 * 4**8
    rows = duckdb.execute(f"""
        SELECT _healpix_29 >> {2 * (29 - 8)}, count(*)
        FROM read_parquet('{sky}dataset/*/*/*.parquet') GROUP BY ALL
    """).fetchall()
    for pixel, sources in rows:
        counts[pixel] = sources
    return counts


def test_the_published_map_is_read_after_its_two_headers(tmp_path: Path) -> None:
    counts = [*range(12 * 4**8)]
    table = struct.pack(f">{len(counts)}q", *counts)
    (tmp_path / "point_map.fits").write_bytes(b" " * 2 * 2880 + table + bytes(1344))

    assert [*read_point_map(f"{tmp_path}/")] == counts


def test_tiles_that_match_the_published_map(sky: str, site: Path, published: list[int]) -> None:
    published[-1] = 5  # outside the partitions of this sky

    assert verify(sky, site, published) == 2 * SOURCES


def test_the_full_sky_leaves_no_pixel_out(
    sky: str, site: Path, published: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("pocket_galaxy.tiles.verify.LSDB", sky)
    published[-1] = 5  # in a partition that the list forgets

    with pytest.raises(ValueError, match=r"journey: 1 pixels differ.*pixel 786431, with 0 sources"):
        verify(sky, site, published)


def test_a_source_in_the_wrong_pixel_is_refused(sky: str, site: Path, published: list[int]) -> None:
    first = start(PARTITIONS[0]) >> 2 * (29 - 8)
    published[first] += 1
    published[first + 1] -= 1

    with pytest.raises(ValueError, match=f"journey: 2 pixels differ.*pixel {first}"):
        verify(sky, site, published)


def test_a_missing_tile_is_refused(
    sky: str, site: Path, published: list[int], tmp_path: Path
) -> None:
    copy = shutil.copytree(site, tmp_path / "site")
    (copy / f"science/8/{PARTITIONS[0].number}.parquet").unlink()

    with pytest.raises(ValueError, match=r"science: \d+ pixels differ"):
        verify(sky, copy, published)

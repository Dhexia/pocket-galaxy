"""The three engines give the same answers. Needs the servers of make check-engines."""

from pathlib import Path

import duckdb
import pytest

from bench.compare import answers, open_engines
from bench.engines import Engine, rows
from bench.queries import CONES, QUERIES, RADIUS, workload
from bench.rows import random_sources
from pocket_galaxy.fetch import Pixel, region_pixel
from pocket_galaxy.position import Position, centre, separation

pytestmark = pytest.mark.engines
ENGINES = ("duckdb", "clickhouse", "postgres")


def write_catalogue(folder: Path) -> list[Path]:
    """Sources on every edge of the rules, then a few thousand around each cone and over the sky."""
    middles = [region_pixel(name) for name in CONES]
    around = [
        # The pixels of level 9 around the middle, inside and outside the cone.
        (2 * pixel.number + 1) * 4 ** (29 - pixel.level) // 2 + step * 4**20 + 12_345
        for pixel in middles
        for step in range(-1500, 1500)
    ]
    sky = [number * 4**24 + 6_789 for number in range(0, 12 * 4**5, 3)]
    numbers = sorted({*around, *sky})
    positions = [(number, *centre(Pixel(29, number))) for number in numbers]
    file = folder / "catalogue.parquet"
    duckdb.execute("CREATE OR REPLACE TABLE positions (healpix29 BIGINT, ra DOUBLE, dec DOUBLE)")
    duckdb.executemany("INSERT INTO positions VALUES (?, ?, ?)", positions)
    duckdb.execute(f"""
        COPY (
            SELECT
                1000 + 7 * k AS source_id, ra, dec, healpix29,
                -- Every 11th source has no parallax and no proper motion.
                if(k % 11 = 0, NULL, 0.5 + k % 97)::FLOAT AS parallax,
                if(k % 11 = 0, NULL, k % 40)::FLOAT AS parallax_over_error,
                -- 30 and 40 make exactly 50, which is not above 50.
                if(k % 11 = 0, NULL, [30, 30.001, -80, 1][1 + k % 4])::FLOAT AS pmra,
                if(k % 11 = 0, NULL, [40, 40, 5, 1][1 + k % 4])::FLOAT AS pmdec,
                -- The bounds of the slices, and the values just below them.
                [3, 10.999, 11, 12.999, 13, 13.499, 13.5, 20.499, 20.5, 21.7][1 + k % 10]::FLOAT
                    AS phot_g_mean_mag,
                if(k % 7 = 0, NULL, -0.5 + (k % 300) / 50)::FLOAT AS bp_rp,
                -- In single precision, 1.4 is a little below 1.4.
                if(k % 13 = 0, NULL, [1.0, 1.4, 1.5][1 + k % 3])::FLOAT AS ruwe,
                if(k % 2 = 0, NULL, 0.3)::FLOAT AS ag,
                if(k % 2 = 0, NULL, 0.2)::FLOAT AS ebpminrp,
                k % 11 <> 0 AND k % 40 > 10 AS known
            FROM (SELECT *, row_number() OVER (ORDER BY healpix29) AS k FROM positions)
            ORDER BY healpix29
        ) TO '{file}' (FORMAT parquet)
    """)
    return [file]


@pytest.fixture(scope="module")
def catalogue(tmp_path_factory: pytest.TempPathFactory) -> list[Path]:
    return write_catalogue(tmp_path_factory.mktemp("catalogue"))


@pytest.fixture(scope="module")
def engines(catalogue: list[Path], tmp_path_factory: pytest.TempPathFactory) -> dict[str, Engine]:
    held = open_engines(tmp_path_factory.mktemp("duckdb"))
    for engine in held:
        engine.load(catalogue)
    return {engine.name: engine for engine in held}


@pytest.mark.parametrize("query", QUERIES)
def test_the_engines_agree(engines: dict[str, Engine], catalogue: list[Path], query: str) -> None:
    [source_id] = random_sources(catalogue, 1)
    found = {name: answers(engine, query, source_id) for name, engine in engines.items()}

    assert all(found["duckdb"])
    assert found["clickhouse"] == found["duckdb"]
    assert found["postgres"] == found["duckdb"]


@pytest.mark.parametrize("name", ENGINES)
def test_a_second_load_replaces_the_first(
    engines: dict[str, Engine], catalogue: list[Path], name: str
) -> None:
    count = "SELECT count(*) FROM sources"
    before = rows(engines[name].answer(count))

    engines[name].load(catalogue)

    assert rows(engines[name].answer(count)) == before


@pytest.mark.parametrize("name", ENGINES)
def test_the_ranges_of_the_cone_change_nothing(engines: dict[str, Engine], name: str) -> None:
    for query in workload(name, 0)["q1"]:
        start, end = query.index("healpix29 BETWEEN"), query.index(")", query.index("BETWEEN"))
        everywhere = query[:start] + "healpix29 >= 0" + query[end:]
        assert rows(engines[name].answer(everywhere)) == rows(engines[name].answer(query))


def test_a_cone_counts_the_sources_within_its_radius(
    engines: dict[str, Engine], catalogue: list[Path]
) -> None:
    held = duckdb.execute(f"SELECT ra, dec FROM '{catalogue[0]}'").fetchall()
    expected = [
        sum(separation(Position(*row), centre(region_pixel(region))) <= RADIUS for row in held)
        for region in CONES
    ]

    found = answers(engines["duckdb"], "q1", 0)

    assert [int(count) for [(count, _)] in found] == expected
    assert all(0 < count < 3000 for count in expected)


def test_the_edges_of_the_rules(engines: dict[str, Engine], catalogue: list[Path]) -> None:
    [source] = duckdb.execute(f"SELECT count(*) FROM '{catalogue[0]}'").fetchall()
    [per_pixel] = answers(engines["duckdb"], "q5", 0)
    [fast] = answers(engines["duckdb"], "q3", 0)

    assert sum(int(total) for _, _, total, _ in per_pixel) == source[0]
    # 3 and 10.999, 11 and 12.999, 13 and 13.499, 13.5, 20.499, then 20.5 and 21.7.
    assert {int(slice_) for _, slice_, _, _ in per_pixel} == {0, 1, 2, 3, 16, 17}
    [expected] = duckdb.execute(f"""
        SELECT count(*) FROM '{catalogue[0]}'
        WHERE pmra IN (30.001::FLOAT, -80) AND ruwe IN (1, 1.4::FLOAT)
    """).fetchall()
    assert sum(int(total) for _, total in fast) == expected[0]

"""The three engines give the same answers. Needs the servers of make check-engines."""

from pathlib import Path

import duckdb
import pytest
from rows import write_catalogue

from bench.answers import digest, rows
from bench.compare import answers, compare
from bench.engines import CONES, ENGINES, QUERIES, RADIUS, Engine, holders, open_engine, workload
from bench.load import load
from bench.tables import TABLES, Table, random_sources, write_samples
from pocket_galaxy.fetch import region_pixel
from pocket_galaxy.position import Position, centre, separation

pytestmark = pytest.mark.engines
ALL_ROWS = Table(100)


@pytest.fixture(scope="module")
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("bench")
    (folder / "rows").mkdir()
    write_catalogue(folder / "rows" / "catalogue.parquet")
    write_samples(folder)
    return folder


@pytest.fixture(scope="module")
def engines(folder: Path) -> dict[str, Engine]:
    for name in ENGINES:
        load(name, ALL_ROWS, folder)
    return {name: open_engine(name, ALL_ROWS, folder) for name in ENGINES}


@pytest.mark.parametrize("query", QUERIES)
def test_the_engines_agree(engines: dict[str, Engine], folder: Path, query: str) -> None:
    [source_id] = random_sources(ALL_ROWS.files(folder), 1)
    found = {name: answers(name, engine, query, source_id) for name, engine in engines.items()}

    assert all(found["duckdb"])
    assert digest(found["clickhouse"]) == digest(found["duckdb"])
    assert digest(found["postgres"]) == digest(found["duckdb"])


@pytest.mark.parametrize("table", TABLES[1:], ids=lambda table: table.name)
def test_the_engines_agree_on_every_sample(folder: Path, table: Table) -> None:
    for name in holders(table):
        load(name, table, folder)

    compare(table, folder)


@pytest.mark.parametrize("name", ENGINES)
def test_an_interrupted_load_starts_again(folder: Path, name: str) -> None:
    table = Table(1)
    [file] = table.files(folder)
    duckdb.execute(f"COPY (FROM '{folder}/rows_5.parquet') TO '{file}' (FORMAT parquet)")
    with pytest.raises(duckdb.IOException):
        open_engine(name, table, folder).load([file, folder / "missing.parquet"])

    load(name, table, folder)
    load(name, table, folder)


@pytest.mark.parametrize("name", ENGINES)
def test_the_ranges_of_the_cone_change_nothing(engines: dict[str, Engine], name: str) -> None:
    for query in workload(name, 0)["q1"]:
        start, end = query.index("healpix29 BETWEEN"), query.index(")", query.index("BETWEEN"))
        everywhere = query[:start] + "healpix29 >= 0" + query[end:]
        assert engines[name].answer(everywhere) == engines[name].answer(query)


def test_a_cone_counts_the_sources_within_its_radius(
    engines: dict[str, Engine], folder: Path
) -> None:
    held = duckdb.execute(f"SELECT ra, dec FROM '{folder}/rows/*.parquet'").fetchall()
    expected = [
        sum(separation(Position(*row), centre(region_pixel(region))) <= RADIUS for row in held)
        for region in CONES
    ]

    found = answers("duckdb", engines["duckdb"], "q1", 0)

    assert [int(count) for answer in found for count, _ in rows(answer)] == expected
    assert all(0 < count < 3000 for count in expected)


def test_the_edges_of_the_rules(engines: dict[str, Engine], folder: Path) -> None:
    [source] = duckdb.execute(f"SELECT count(*) FROM '{folder}/rows/*.parquet'").fetchall()
    per_pixel, fast = (
        [row for answer in answers("duckdb", engines["duckdb"], query, 0) for row in rows(answer)]
        for query in ("q5", "q3")
    )

    assert sum(int(total) for _, _, total, _ in per_pixel) == source[0]
    # 3 and 10.999, 11 and 12.999, 13 and 13.499, 13.5, 20.499, then 20.5 and 21.7.
    assert {int(slice_) for _, slice_, _, _ in per_pixel} == {0, 1, 2, 3, 16, 17}
    [expected] = duckdb.execute(f"""
        SELECT count(*) FROM '{folder}/rows/*.parquet'
        WHERE pmra IN (30.001::FLOAT, -80) AND ruwe IN (1, 1.4::FLOAT)
    """).fetchall()
    assert sum(int(total) for _, total in fast) == expected[0]

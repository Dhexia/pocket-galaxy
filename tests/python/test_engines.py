"""The three engines give the same answers. Needs the servers of make check-engines."""

import sys
from pathlib import Path
from subprocess import run

import duckdb
import pytest
from clickhouse_connect.driver.httpclient import HttpClient
from rows import write_catalogue

from bench.answers import digest, rows
from bench.compare import answers, compare
from bench.engines import CONES, ENGINES, QUERIES, RADIUS, Engine, holders, open_engine, statements
from bench.engines.clickhouse import ClickHouse
from bench.engines.postgres import Postgres
from bench.load import load
from bench.runs import failure
from bench.spread import blocks_to_read
from bench.tables import TABLES, Table, magnitude_bounds, random_sources, write_samples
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
    files = ALL_ROWS.files(folder)
    [parameter] = magnitude_bounds(files, [10]) if query == "q6" else random_sources(files, 1)
    found = {name: answers(name, engine, query, str(parameter)) for name, engine in engines.items()}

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
    for query in statements(name, "q1"):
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

    found = answers("duckdb", engines["duckdb"], "q1")

    assert [int(count) for answer in found for count, _ in rows(answer)] == expected
    assert all(0 < count < 3000 for count in expected)


def test_the_edges_of_the_rules(engines: dict[str, Engine], folder: Path) -> None:
    [source] = duckdb.execute(f"SELECT count(*) FROM '{folder}/rows/*.parquet'").fetchall()
    per_pixel, fast = (
        [row for answer in answers("duckdb", engines["duckdb"], query) for row in rows(answer)]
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


@pytest.mark.parametrize(
    ("query", "column"), [("q2", "source_id"), ("q6", "phot_g_mean_mag")], ids=["q2", "q6"]
)
def test_postgres_uses_the_plan_that_it_is_told(
    engines: dict[str, Engine], folder: Path, query: str, column: str
) -> None:
    files = ALL_ROWS.files(folder)
    [parameter] = magnitude_bounds(files, [1]) if query == "q6" else random_sources(files, 1)
    [text] = statements("postgres", query, str(parameter))
    expected = digest([engines["postgres"].answer(text)])
    plans = {
        plan: open_engine("postgres", ALL_ROWS, folder, plan) for plan in ("", "btree", "scan")
    }
    server = plans[""]
    assert isinstance(server, Postgres)

    server.build_btree(column)

    try:
        found = {
            plan: held.explain(text) for plan, held in plans.items() if isinstance(held, Postgres)
        }
        assert found["btree"].index == f"sources_{column}"
        assert found["scan"].node == "Seq Scan"
        assert found["scan"].blocks == server.value("SELECT pg_relation_size('sources')") / 8192
        assert found["btree"].blocks < found["scan"].blocks
        assert {digest([held.answer(text)]) for held in plans.values()} == {expected}
    finally:
        server.drop_btree(column)


@pytest.mark.parametrize("name", ENGINES)
def test_counts_the_blocks_that_may_hold_a_source(
    engines: dict[str, Engine], folder: Path, name: str
) -> None:
    held = duckdb.execute(f"SELECT source_id FROM '{folder}/rows/*.parquet'").fetchall()
    sources = [source_id for (source_id,) in held]

    blocks = blocks_to_read(name, ALL_ROWS, [*sources[::1000], max(sources) + 1], folder)

    # In this catalogue, source_id follows the order of the rows: one block is enough.
    assert blocks == [1] * (len(blocks) - 1) + [0]


def test_the_client_of_clickhouse_waits_for_a_long_merge(engines: dict[str, Engine]) -> None:
    held = engines["clickhouse"]
    assert isinstance(held, ClickHouse)
    assert isinstance(held.client, HttpClient)

    # The server says nothing until the rows of the full sky are in one part.
    seconds = held.client.timeout.read_timeout
    assert seconds is not None
    assert seconds > 3600


REFUSED = """
import sys
from pathlib import Path
from bench.engines import open_engine
from bench.tables import Table

open_engine(sys.argv[1], Table(100), Path(sys.argv[2])).answer("SELECT 1 FROM nowhere")
"""


@pytest.mark.parametrize("name", ENGINES)
def test_an_error_of_the_engine_is_a_result(tmp_path: Path, name: str) -> None:
    done = run([sys.executable, "-c", REFUSED, name, str(tmp_path)], capture_output=True, text=True)

    assert "nowhere" in failure(done)

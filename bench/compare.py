"""The three engines must give the same answers before any run is timed."""

import os
import sys
import tempfile
from pathlib import Path

from bench.engines import ClickHouse, DuckDB, Engine, Postgres, rows
from bench.queries import QUERIES, workload
from bench.rows import prepare_regions, random_sources
from pocket_galaxy.fetch import LSDB


def open_engines(folder: Path) -> list[Engine]:
    """The Makefile starts the two servers and gives their ports."""
    return [
        DuckDB(folder / "sources.duckdb", int(os.environ["MEMORY"])),
        ClickHouse(int(os.environ["CLICKHOUSE_PORT"])),
        Postgres(int(os.environ["POSTGRES_PORT"])),
    ]


def answers(engine: Engine, query: str, source_id: int) -> list[list[tuple[str, ...]]]:
    return [rows(engine.answer(text)) for text in workload(engine.name, source_id)[query]]


def compare(files: list[Path]) -> None:
    [source_id] = random_sources(files, 1)
    with tempfile.TemporaryDirectory() as folder:
        engines = open_engines(Path(folder))
        for engine in engines:
            engine.load(files)
        print(f"{engines[0].answer('SELECT count(*) FROM sources').decode().strip()} sources")
        for query in QUERIES:
            expected, *others = (answers(engine, query, source_id) for engine in engines)
            if any(found != expected for found in others):
                raise SystemExit(f"{query}: the engines do not agree")
            print(f"{query}: the same {sum(map(len, expected))} rows from the three engines")


if __name__ == "__main__":
    target, *regions = sys.argv[1:]
    prepare_regions(LSDB, regions, Path(target))
    compare(sorted(Path(target).glob("*.parquet")))

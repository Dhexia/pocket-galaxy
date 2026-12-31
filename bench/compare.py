"""The engines must give the same answers on every table before any run is timed."""

import sys
from pathlib import Path

from bench.answers import count_rows, digest
from bench.engines import QUERIES, Engine, holders, open_engine, workload
from bench.tables import TABLES, Table, random_sources


def answers(name: str, engine: Engine, query: str, source_id: int) -> list[bytes]:
    return [engine.answer(text) for text in workload(name, source_id)[query]]


def compare(table: Table, folder: Path) -> None:
    [source_id] = random_sources(table.files(folder), 1)
    engines = {name: open_engine(name, table, folder) for name in holders(table)}
    for query in QUERIES:
        found = [answers(name, engine, query, source_id) for name, engine in engines.items()]
        if len(set(map(digest, found))) > 1:
            raise SystemExit(f"{table.name}: the engines do not agree on {query}")
        print(f"{table.name}: {query} gives the same {count_rows(found[0])} rows")


if __name__ == "__main__":
    [folder] = sys.argv[1:]
    for table in TABLES:
        compare(table, Path(folder))

"""The engines must give the same answers on every table before any run is timed."""

import sys
from pathlib import Path

from bench.answers import count_rows, digest
from bench.engines import QUERIES, Engine, holders, open_engine, statements
from bench.tables import TABLES, Table, magnitude_bounds, random_sources


def answers(name: str, engine: Engine, query: str, parameter: str = "") -> list[bytes]:
    return [engine.answer(text) for text in statements(name, query, parameter)]


def compare(table: Table, folder: Path) -> None:
    files = table.files(folder)
    parameters = {
        "q2": str(random_sources(files, 1)[0]),
        "q6": str(magnitude_bounds(files, [1])[0]),
    }
    engines = {name: open_engine(name, table, folder) for name in holders(table)}
    for query in QUERIES:
        parameter = parameters.get(query, "")
        found = [answers(name, engine, query, parameter) for name, engine in engines.items()]
        if len(set(map(digest, found))) > 1:
            raise SystemExit(f"{table.name}: the engines do not agree on {query}")
        print(f"{table.name}: {query} gives the same {count_rows(found[0])} rows")


if __name__ == "__main__":
    [folder] = sys.argv[1:]
    for table in TABLES:
        compare(table, Path(folder))

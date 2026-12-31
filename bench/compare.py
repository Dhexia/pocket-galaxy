"""The engines must give the same answers on every table before any run is timed."""

import sys
from decimal import Decimal
from pathlib import Path

from bench.engines import QUERIES, Engine, holders, open_engine, workload
from bench.tables import TABLES, Table, random_sources

Rows = list[tuple[str, ...]]


def rows(answer: bytes) -> Rows:
    """What the engines must agree on, whatever their order and their way to write 1 or true."""

    def value(text: str) -> str:
        if text in ("", "t", "f", "true", "false", "\\N"):
            return {"\\N": "", "true": "t", "false": "f"}.get(text, text)
        return format(Decimal(text).normalize(), "f")

    lines = answer.decode().replace('"', "").splitlines()
    return sorted(tuple(value(text) for text in line.split(",")) for line in lines)


def answers(name: str, engine: Engine, query: str, source_id: int) -> list[Rows]:
    return [rows(engine.answer(text)) for text in workload(name, source_id)[query]]


def compare(table: Table, folder: Path) -> None:
    [source_id] = random_sources(table.files(folder), 1)
    engines = {name: open_engine(name, table, folder) for name in holders(table)}
    for query in QUERIES:
        expected, *others = (answers(*held, query, source_id) for held in engines.items())
        if any(found != expected for found in others):
            raise SystemExit(f"{table.name}: the engines do not agree on {query}")
        print(f"{table.name}: {query} gives the same {sum(map(len, expected))} rows")


if __name__ == "__main__":
    [folder] = sys.argv[1:]
    for table in TABLES:
        compare(table, Path(folder))

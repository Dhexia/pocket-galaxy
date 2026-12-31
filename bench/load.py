"""Loads the four tables in the engines. A second run skips the tables that are complete."""

import sys
from pathlib import Path

from bench.engines import Engine, holders, open_engine
from bench.tables import TABLES, Table
from pocket_galaxy.database import connect


def number(engine: Engine, query: str) -> int:
    return int(engine.answer(query))


def rows_in(files: list[Path]) -> int:
    with connect() as db:
        query = "SELECT sum(num_rows)::BIGINT FROM parquet_file_metadata(?)"
        [(rows,)] = db.execute(query, [[str(file) for file in files]]).fetchall()
    return int(rows)


def load(name: str, table: Table, folder: Path) -> None:
    engine = open_engine(name, table, folder)
    files = table.files(folder)
    complete = f"""
        SELECT count(*) FROM information_schema.tables
        WHERE table_schema = '{table.name}' AND table_name = 'sources'
    """
    if not number(engine, complete):
        engine.load(files)
    held, expected = number(engine, "SELECT count(*) FROM sources"), rows_in(files)
    if held != expected:
        raise ValueError(f"{table.name}: {name} holds {held} rows instead of {expected}")
    print(f"{table.name}: {held} rows in {name}")


if __name__ == "__main__":
    [folder] = sys.argv[1:]
    for table in TABLES:
        for name in holders(table):
            load(name, table, Path(folder))

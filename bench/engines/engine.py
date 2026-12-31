"""The three engines, behind the same two gestures: load a table, and answer a query in CSV.

The client counts bytes and decodes nothing. Q5 can give 884,736 rows: turned into Python objects,
they would measure Python.
"""

import os
from pathlib import Path
from typing import Protocol

from bench.tables import Table

COLUMN_ENGINES = ("duckdb", "clickhouse")
ENGINES = (*COLUMN_ENGINES, "postgres")


class Engine(Protocol):
    """One connection to one table. Each table has its own schema, where it is named sources."""

    def load(self, files: list[Path]) -> None:
        """Write the rows of these files, in this order. The table exists once it is complete."""

    def answer(self, query: str) -> bytes: ...


def holders(table: Table) -> tuple[str, ...]:
    """The engines that hold a table. The protocol shuffles the rows for the column engines only."""
    return COLUMN_ENGINES if table.shuffled else ENGINES


def open_engine(name: str, table: Table, folder: Path, plan: str = "") -> Engine:
    """Each engine imports its own client: that of DuckDB shares the memory limit of the engine.

    Only PostgreSQL can be told its plan.
    """
    match name:
        case "duckdb":
            from bench.engines.duckdb import DuckDB

            return DuckDB(folder / "sources.duckdb", table, int(os.environ["MEMORY"]))
        case "clickhouse":
            from bench.engines.clickhouse import ClickHouse

            return ClickHouse(int(os.environ["CLICKHOUSE_PORT"]), table)
        case "postgres":
            from bench.engines.postgres import Postgres

            return Postgres(int(os.environ["POSTGRES_PORT"]), table, plan)
    raise ValueError(f"{name} is not one of {', '.join(ENGINES)}")

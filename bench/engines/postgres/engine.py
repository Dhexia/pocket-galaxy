from dataclasses import dataclass
from pathlib import Path
from typing import Any

import psycopg

from bench.engines.blocks import file_blocks
from bench.tables import Table

FOLDER = Path(__file__).parent
# What a plan forbids: the choice that is left is the one to measure.
FORBIDDEN = {
    "": (),
    "btree": ("seqscan",),
    "scan": ("bitmapscan", "indexscan", "indexonlyscan"),
}


@dataclass(frozen=True)
class Plan:
    """How PostgreSQL reads the table, and the blocks that it goes through."""

    node: str
    index: str
    blocks: int


class Postgres:
    def __init__(self, port: int, table: Table, plan: str = "") -> None:
        settings = {"search_path": table.name}
        settings |= {f"enable_{node}": "off" for node in FORBIDDEN[plan]}
        options = " ".join(f"-c {name}={value}" for name, value in settings.items())
        self.connection = psycopg.connect(
            f"host=127.0.0.1 port={port} user=postgres options='{options}'", autocommit=True
        )
        self.connection.execute(f"CREATE SCHEMA IF NOT EXISTS {table.name}".encode())

    def load(self, files: list[Path]) -> None:
        # In the transaction that creates the table, the rows are written once, without a log.
        with self.connection.transaction(), self.connection.cursor() as cursor:
            cursor.execute((FOLDER / "table.sql").read_bytes())
            for file in files:
                with cursor.copy("COPY sources FROM STDIN (FORMAT csv, FREEZE)") as copy:
                    for block in file_blocks(file):
                        copy.write(block)
            cursor.execute((FOLDER / "after_load.sql").read_bytes())

    def answer(self, query: str) -> bytes:
        with (
            self.connection.cursor() as cursor,
            cursor.copy(f"COPY ({query}) TO STDOUT (FORMAT csv)".encode()) as copy,
        ):
            return b"".join(copy)

    def value(self, query: str) -> Any:
        [(value,)] = self.connection.execute(query.encode()).fetchall()
        return value

    def explain(self, query: str) -> Plan:
        found = self.value(f"EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {query}")
        node = found[0]["Plan"]
        while "Relation Name" not in node:
            [node] = node["Plans"]
        # A bitmap leads to the table, and the node below it reads the index.
        [index] = {
            part["Index Name"] for part in [node, *node.get("Plans", [])] if "Index Name" in part
        } or {""}
        return Plan(
            node["Node Type"], index, node["Shared Hit Blocks"] + node["Shared Read Blocks"]
        )

    def temporary_bytes(self) -> int:
        self.connection.execute(b"SELECT pg_stat_force_next_flush()")
        return int(
            self.value("SELECT temp_bytes FROM pg_stat_database WHERE datname = current_database()")
        )

    def build_btree(self, column: str) -> int:
        """Give the bytes that its sort wrote on the disk."""
        before = self.temporary_bytes()
        with self.connection.transaction():
            self.connection.execute(
                (FOLDER / "btree.sql").read_text().format(column=column).encode()
            )
        return self.temporary_bytes() - before

    def drop_btree(self, column: str) -> None:
        self.connection.execute(f"DROP INDEX IF EXISTS sources_{column}".encode())

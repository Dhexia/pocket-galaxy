"""The three engines, behind the same two gestures: load the rows, and answer a query in CSV.

The client counts bytes and decodes nothing. Q5 can give 884,736 rows: turned into Python objects,
they would measure Python.
"""

import os
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path
from typing import Protocol

import clickhouse_connect
import duckdb
import psycopg

FOLDER = Path(__file__).parent
THREADS = 8


class Engine(Protocol):
    name: str

    def load(self, files: list[Path]) -> None:
        """Replace the table with the rows of these files, in this order."""

    def answer(self, query: str) -> bytes: ...


def csv_blocks(db: duckdb.DuckDBPyConnection, query: str) -> Generator[bytes]:
    """DuckDB writes in a pipe: a result of any size goes through a small buffer."""
    end, start = os.pipe()

    def write() -> None:
        try:
            db.execute(f"COPY ({query}) TO '/dev/fd/{start}' (FORMAT csv, HEADER false)")
        finally:
            os.close(start)

    with ThreadPoolExecutor(1) as pool, open(end, "rb", buffering=0) as pipe:  # noqa: PTH123
        written = pool.submit(write)
        while block := pipe.read(1 << 20):
            yield block
        written.result()


def file_blocks(file: Path) -> Generator[bytes]:
    with duckdb.connect() as db:
        yield from csv_blocks(db, f"SELECT * FROM read_parquet('{file}')")


class DuckDB:
    name = "duckdb"

    def __init__(self, database: Path, memory: int) -> None:
        self.db = duckdb.connect(
            str(database), config={"threads": THREADS, "memory_limit": f"{memory * 8 // 10}B"}
        )

    def load(self, files: list[Path]) -> None:
        self.db.execute((FOLDER / "duckdb/table.sql").read_text())
        self.db.execute(
            "INSERT INTO sources SELECT * FROM read_parquet(?)", [[str(file) for file in files]]
        )
        self.db.execute("CHECKPOINT")

    def answer(self, query: str) -> bytes:
        return b"".join(csv_blocks(self.db, query))


class ClickHouse:
    name = "clickhouse"

    def __init__(self, port: int) -> None:
        self.client = clickhouse_connect.get_client(host="127.0.0.1", port=port, compress=False)

    def load(self, files: list[Path]) -> None:
        self.client.command((FOLDER / "clickhouse/table.sql").read_text())
        for file in files:
            self.client.raw_insert("sources", insert_block=file_blocks(file), fmt="CSV")
        # Otherwise the server would still merge in the background during the measurements.
        self.client.command("OPTIMIZE TABLE sources FINAL")

    def answer(self, query: str) -> bytes:
        return self.client.raw_query(query, fmt="CSV")


class Postgres:
    name = "postgres"

    def __init__(self, port: int) -> None:
        self.connection = psycopg.connect(
            f"host=127.0.0.1 port={port} user=postgres", autocommit=True
        )

    def load(self, files: list[Path]) -> None:
        # In the transaction that creates the table, the rows are written once, without a log.
        with self.connection.transaction(), self.connection.cursor() as cursor:
            cursor.execute((FOLDER / "postgres/table.sql").read_bytes())
            for file in files:
                with cursor.copy("COPY sources FROM STDIN (FORMAT csv, FREEZE)") as copy:
                    for block in file_blocks(file):
                        copy.write(block)
        self.connection.execute((FOLDER / "postgres/after_load.sql").read_bytes())
        self.connection.execute("VACUUM (ANALYZE) sources")

    def answer(self, query: str) -> bytes:
        with (
            self.connection.cursor() as cursor,
            cursor.copy(f"COPY ({query}) TO STDOUT (FORMAT csv)".encode()) as copy,
        ):
            return b"".join(copy)


def rows(answer: bytes) -> list[tuple[str, ...]]:
    """What the engines must agree on, whatever their order and their way to write 1 or true."""

    def value(text: str) -> str:
        if text in ("", "t", "f", "true", "false", "\\N"):
            return {"\\N": "", "true": "t", "false": "f"}.get(text, text)
        return format(Decimal(text).normalize(), "f")

    lines = answer.decode().replace('"', "").splitlines()
    return sorted(tuple(value(text) for text in line.split(",")) for line in lines)

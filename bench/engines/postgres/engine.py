from pathlib import Path

import psycopg

from bench.engines.blocks import file_blocks
from bench.tables import Table

FOLDER = Path(__file__).parent


class Postgres:
    def __init__(self, port: int, table: Table) -> None:
        self.connection = psycopg.connect(
            f"host=127.0.0.1 port={port} user=postgres options='-c search_path={table.name}'",
            autocommit=True,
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

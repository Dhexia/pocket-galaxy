"""Rows in CSV, block by block: what the servers load, and how DuckDB answers."""

import os
from collections.abc import Generator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import duckdb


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

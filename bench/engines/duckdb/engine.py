from pathlib import Path

import duckdb

from bench.engines.blocks import csv_blocks
from bench.tables import Table

FOLDER = Path(__file__).parent
THREADS = 8


class DuckDB:
    def __init__(self, database: Path, table: Table, memory: int) -> None:
        self.db = duckdb.connect(
            str(database), config={"threads": THREADS, "memory_limit": f"{memory * 8 // 10}B"}
        )
        # Its progress bar appears after two seconds, among the measures that the client prints.
        self.db.execute("SET enable_progress_bar = false")
        self.db.execute(f"CREATE SCHEMA IF NOT EXISTS {table.name}")
        self.db.execute(f"USE {table.name}")

    def load(self, files: list[Path]) -> None:
        self.db.begin()
        self.db.execute((FOLDER / "table.sql").read_text())
        self.db.execute(
            "INSERT INTO sources SELECT * FROM read_parquet(?)", [[str(file) for file in files]]
        )
        self.db.commit()
        self.db.execute("CHECKPOINT")

    def answer(self, query: str) -> bytes:
        return b"".join(csv_blocks(self.db, query))

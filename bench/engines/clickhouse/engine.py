from pathlib import Path

import clickhouse_connect

from bench.engines.blocks import file_blocks
from bench.tables import Table

FOLDER = Path(__file__).parent


class ClickHouse:
    def __init__(self, port: int, table: Table) -> None:
        self.client = clickhouse_connect.get_client(host="127.0.0.1", port=port, compress=False)
        self.client.command(f"CREATE DATABASE IF NOT EXISTS {table.name}")
        self.client.database = table.name
        # The key of a table is also its order on the disk.
        self.key = "tuple()" if table.shuffled else "healpix29"

    def load(self, files: list[Path]) -> None:
        self.client.command((FOLDER / "table.sql").read_text().format(key=self.key))
        for file in files:
            self.client.raw_insert("draft", insert_block=file_blocks(file), fmt="CSV")
        # Otherwise the server would still merge in the background during the measurements.
        self.client.command("OPTIMIZE TABLE draft FINAL")
        self.client.command("RENAME TABLE draft TO sources")

    def answer(self, query: str) -> bytes:
        return self.client.raw_query(query, fmt="CSV")

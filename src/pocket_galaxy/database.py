from pathlib import Path

import duckdb


def connect() -> duckdb.DuckDBPyConnection:
    # The servers are public. The threads setting does not limit requests: DuckDB sends up to 32.
    db = duckdb.connect(config={"http_client_pool_capacity": 8})
    db.execute((Path(__file__).parent / "rules.sql").read_text())
    return db

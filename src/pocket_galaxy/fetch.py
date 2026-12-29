from pathlib import Path
from typing import NamedTuple

import duckdb

GAIA_SOURCE = "https://cdn.gea.esac.esa.int/Gaia/gdr4/GaiaSource/"
SQL = Path(__file__).parent / "sql"


class DataFile(NamedTuple):
    path: str
    bytes: int


def connect() -> duckdb.DuckDBPyConnection:
    # The servers are public. The threads setting does not limit requests: DuckDB sends up to 32.
    return duckdb.connect(config={"http_client_pool_capacity": 8})


def read_file_list(source: str) -> list[DataFile]:
    query = (SQL / "file_list.sql").read_text()
    with connect() as db:
        rows = db.execute(query, {"source": source}).fetchall()
    return [DataFile(*row) for row in rows]

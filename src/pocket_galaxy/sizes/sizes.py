from pathlib import Path

from pocket_galaxy.database import connect

SQL = Path(__file__).parent


def write_column_sizes(files: list[str], output: Path) -> None:
    query = (SQL / "column_sizes.sql").read_text()
    with connect() as db:
        db.sql(query, params={"files": files}).write_csv(str(output))

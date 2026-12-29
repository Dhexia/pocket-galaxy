import sys
from pathlib import Path

from pocket_galaxy.fetch import GAIA_SOURCE, SQL, connect, read_file_list


def write_column_sizes(files: list[str], output: Path) -> None:
    query = (SQL / "column_sizes.sql").read_text()
    with connect() as db:
        db.sql(query, params={"files": files}).write_csv(str(output))


if __name__ == "__main__":
    listing = read_file_list(GAIA_SOURCE + "_data_file_sizes.txt")
    write_column_sizes([GAIA_SOURCE + file.path for file in listing], Path(sys.argv[1]))

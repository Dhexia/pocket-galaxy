import csv
from pathlib import Path

import duckdb

from pocket_galaxy.sizes import write_column_sizes


def write_parquet(path: Path, rows: int) -> str:
    duckdb.sql(f"""
        COPY (
            SELECT i AS source_id, CASE WHEN i % 4 = 0 THEN NULL ELSE i / 7 END AS bp_rp
            FROM range({rows}) t(i)
        ) TO '{path}' (FORMAT parquet, ROW_GROUP_SIZE 2048)
    """)
    return str(path)


def read_sizes(path: Path) -> dict[str, dict[str, str]]:
    with path.open(newline="") as file:
        return {row["column_name"]: row for row in csv.DictReader(file)}


def test_adds_up_files_and_row_groups(tmp_path: Path) -> None:
    files = [write_parquet(tmp_path / "a.parquet", 6000), write_parquet(tmp_path / "b.parquet", 40)]

    write_column_sizes(files, tmp_path / "sizes.csv")

    sizes = read_sizes(tmp_path / "sizes.csv")
    assert sizes.keys() == {"source_id", "bp_rp"}
    assert {row["row_count"] for row in sizes.values()} == {"6040"}
    assert sizes["source_id"]["null_count"] == "0"
    assert sizes["bp_rp"]["null_count"] == "1510"


def test_same_file_twice_doubles_the_weight(tmp_path: Path) -> None:
    file = write_parquet(tmp_path / "a.parquet", 6000)

    write_column_sizes([file], tmp_path / "one.csv")
    write_column_sizes([file, file], tmp_path / "two.csv")

    one, two = read_sizes(tmp_path / "one.csv"), read_sizes(tmp_path / "two.csv")
    for name in one:
        assert int(two[name]["compressed_bytes"]) == 2 * int(one[name]["compressed_bytes"]) > 0

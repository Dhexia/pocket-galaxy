from pathlib import Path

import duckdb
import pytest

from pocket_galaxy.fetch import read_file_list

LISTING = (
    "./data/region=000/sector_001/GaiaSource_000_001_001.parquet\t250284572\n"
    "./data/region=0010/sector_001/GaiaSource_0010_001_001.parquet\t90028776\n"
)


def test_reads_paths_and_sizes(tmp_path: Path) -> None:
    listing = tmp_path / "sizes.txt"
    listing.write_text(LISTING)

    files = read_file_list(str(listing))

    assert [file.path for file in files] == [
        "data/region=000/sector_001/GaiaSource_000_001_001.parquet",
        "data/region=0010/sector_001/GaiaSource_0010_001_001.parquet",
    ]
    assert sum(file.bytes for file in files) == 340_313_348


def test_malformed_size_names_the_line(tmp_path: Path) -> None:
    listing = tmp_path / "sizes.txt"
    listing.write_text(LISTING + "./data/region=0011/a.parquet\tunknown\n")

    with pytest.raises(duckdb.Error, match=r"(?s)Line: 3.*unknown"):
        read_file_list(str(listing))

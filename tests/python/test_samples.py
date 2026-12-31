from itertools import pairwise
from pathlib import Path

import duckdb
import pytest

from bench.tables import TABLES, Table, random_sources, write_samples

ROWS = 20_000


@pytest.fixture(scope="module")
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """Two files of rows in the order of the sky, where source_id follows another order."""
    folder = tmp_path_factory.mktemp("bench")
    (folder / "rows").mkdir()
    for part in range(2):
        duckdb.execute(f"""
            COPY (
                SELECT 7 * k % {ROWS} AS source_id, k AS healpix29
                FROM range({part * ROWS // 2}, {(part + 1) * ROWS // 2}) t(k)
            ) TO '{folder}/rows/{part}.parquet' (FORMAT parquet)
        """)
    write_samples(folder)
    return folder


def held(folder: Path, table: Table) -> list[tuple[int, int]]:
    files = [str(file) for file in table.files(folder)]
    return duckdb.execute("SELECT source_id, healpix29 FROM read_parquet(?)", [files]).fetchall()


def test_each_sample_has_its_share_of_the_rows_in_the_order_of_the_sky(folder: Path) -> None:
    for percent in (5, 25, 100):
        rows = held(folder, Table(percent))
        assert len(rows) == pytest.approx(ROWS * percent / 100, rel=0.1)
        assert [pixel for _, pixel in rows] == sorted(pixel for _, pixel in rows)


def test_a_smaller_sample_is_part_of_a_larger_one(folder: Path) -> None:
    small, medium, all_rows = (set(held(folder, Table(percent))) for percent in (5, 25, 100))

    assert small < medium < all_rows


def test_the_shuffled_sample_has_the_same_rows_far_from_the_order_of_the_sky(folder: Path) -> None:
    rows, shuffled = held(folder, Table(5)), held(folder, Table(5, shuffled=True))

    assert sorted(shuffled) == sorted(rows)
    steps_back = sum(after < before for (_, before), (_, after) in pairwise(shuffled))
    assert steps_back == pytest.approx(len(rows) / 2, rel=0.1)


def test_every_table_holds_the_sources_that_the_queries_look_for(folder: Path) -> None:
    drawn = random_sources(Table(100).files(folder), 5)

    assert len(set(drawn)) == 5
    for table in TABLES:
        assert set(drawn) <= {source_id for source_id, _ in held(folder, table)}


def test_a_second_run_writes_nothing(folder: Path) -> None:
    before = {file: file.stat().st_mtime_ns for file in folder.glob("*.parquet")}

    write_samples(folder)

    assert {file: file.stat().st_mtime_ns for file in folder.glob("*.parquet")} == before

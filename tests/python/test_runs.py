"""The program of the measurements, without a server: plan, counters, client and results."""

import csv
from collections import Counter
from itertools import pairwise
from pathlib import Path
from subprocess import CompletedProcess

import duckdb
import pytest

from bench.load import load
from bench.runs import Case, append, between, client, counters, failure, protocol, remaining
from bench.runs.client import Question, one_client, several_clients
from bench.tables import Table

SMALL = Table(5)
PAIR = Case("main", "duckdb", SMALL, 8, "q5", 1)


def test_the_plan_is_that_of_the_protocol() -> None:
    cases = protocol()

    assert Counter(case.series for case in cases) == {
        "main": 675,
        "shuffled": 10,
        "docker": 5,
        "systemd": 5,
        "clients": 90,
    }
    assert len(set(cases)) == len(cases)
    assert sum(len(case.runs) for case in cases) == 2 * 675 + 10 + 10 + 90


def test_the_order_is_random_and_always_the_same() -> None:
    cases = protocol()

    assert cases == protocol()
    # In a sorted plan, two neighbours nearly always share their engine.
    changes = sum(before.engine != after.engine for before, after in pairwise(cases))
    assert changes > len(cases) / 2


IMAGES = "254:0 rbytes=9000 wbytes=0 rios=90 wios=0 dbytes=0 dios=0\n"


def write_group(folder: Path, *disks: str) -> Path:
    """What the kernel writes for a container. The disk of the images is busy when it starts."""
    folder.mkdir()
    (folder / "io.stat").write_text(IMAGES + "".join(disks) + "7:0 \n")
    (folder / "memory.peak").write_text("123456\n")
    (folder / "memory.events").write_text("low 0\nhigh 0\nmax 7\noom 2\noom_kill 1\n")
    return folder


@pytest.fixture
def cgroup(tmp_path: Path) -> Path:
    return write_group(tmp_path / "cgroup")


def test_counts_the_bytes_read_from_the_disk_of_the_data(tmp_path: Path) -> None:
    before = counters(write_group(tmp_path / "before", "9:0 rbytes=100 wbytes=0\n"))
    # The array counts what its two disks count.
    after = counters(
        write_group(
            tmp_path / "after",
            "259:0 rbytes=600 wbytes=0\n",
            "259:1 rbytes=400 wbytes=0\n",
            "9:0 rbytes=1100 wbytes=0\n",
        )
    )

    assert between(before, after) == {
        "disk_bytes": 1000,
        "peak_bytes": 123456,
        "limit_hits": 0,
        "oom_kills": 0,
    }


@pytest.fixture(scope="module")
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """The smallest table, loaded in DuckDB."""
    folder = tmp_path_factory.mktemp("bench")
    [file] = SMALL.files(folder)
    duckdb.execute(f"""
        COPY (
            SELECT
                k AS source_id, 45.0 AS ra, 0.5 AS dec, k * 4::BIGINT ** 22 AS healpix29,
                1, 20, 3, 4, 12, 1, 1, NULL, NULL, true
            FROM range(20_000) t(k)
        ) TO '{file}' (FORMAT parquet)
    """)
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("MEMORY", "1000000000")
        load("duckdb", SMALL, folder)
    return folder


def test_one_client_measures_a_cold_run_then_a_warm_one(
    folder: Path, cgroup: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MEMORY", "1000000000")

    question = Question("duckdb", SMALL, "q5", 0, folder)

    cold, warm = one_client(question, cgroup, times=2, limit=60)

    assert cold["received_bytes"] == warm["received_bytes"] > 0
    assert cold["queries"] == warm["queries"] == 1
    assert min(cold["seconds"], warm["seconds"]) > 0
    assert cold["peak_bytes"] == 123456


def test_several_clients_count_the_queries_that_end_in_time(
    folder: Path, cgroup: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MEMORY", "1000000000")

    monkeypatch.setattr(client, "DELAY", 1)
    question = Question("duckdb", SMALL, "q5", 0, folder)

    found = several_clients(question, cgroup, clients=4, seconds=1, limit=60)

    assert found["seconds"] == 1
    assert found["queries"] > 4


@pytest.mark.parametrize(
    ("code", "message", "reason"),
    [
        # Below zero from a process, above 128 from a container.
        (-14, "", "stopped after 600 seconds"),
        (142, "", "stopped after 600 seconds"),
        (137, "", "killed, out of memory"),
        (
            1,
            "duckdb.OutOfMemoryException: Out of Memory Error: x",
            "duckdb.OutOfMemoryException: Out of Memory Error: x",
        ),
        (
            1,
            "psycopg.OperationalError: server closed\n\tThis probably means",
            "psycopg.OperationalError: server closed",
        ),
    ],
)
def test_a_failed_run_says_why(code: int, message: str, reason: str) -> None:
    assert failure(CompletedProcess([], code, "", f"Traceback\n{message}")) == reason


def test_a_fault_of_the_program_is_not_a_result() -> None:
    with pytest.raises(RuntimeError, match="No module named bench"):
        failure(
            CompletedProcess([], 1, "", "Traceback\nModuleNotFoundError: No module named bench")
        )


def test_a_failed_run_stays_and_is_not_repeated(tmp_path: Path) -> None:
    file = tmp_path / "runs.csv"
    other = Case("main", "duckdb", SMALL, 8, "q5", 2)

    append(file, PAIR, 7, [{"seconds": 1.5}], "stopped after 600 seconds")
    append(file, other, 7, [{"seconds": 1.5}, {"seconds": 0.5}], "")

    with file.open(newline="") as lines:
        rows = list(csv.DictReader(lines))
    assert [(row["repetition"], row["run"], row["seconds"], row["failure"]) for row in rows] == [
        ("1", "cold", "1.5", ""),
        ("1", "warm", "", "stopped after 600 seconds"),
        ("2", "cold", "1.5", ""),
        ("2", "warm", "0.5", ""),
    ]
    assert set(protocol()) - set(remaining(file, protocol())) == {PAIR, other}


def test_the_warm_run_does_not_follow_a_failed_cold_one(tmp_path: Path) -> None:
    file = tmp_path / "runs.csv"

    append(file, PAIR, 7, [], "killed, out of memory")

    with file.open(newline="") as lines:
        reasons = [row["failure"] for row in csv.DictReader(lines)]
    assert reasons == ["killed, out of memory", "not run, the cold run failed"]

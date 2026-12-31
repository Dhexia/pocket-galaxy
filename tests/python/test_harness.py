"""One case of each kind, from the engine that starts to the line of results: make check-runs.

Needs Linux, Docker and root, like the measurements.
"""

import os
from dataclasses import replace
from pathlib import Path
from subprocess import run

import pytest
from rows import write_catalogue

from bench.engines import holders
from bench.load import load
from bench.runs import Case, execute, failure, harness, protocol
from bench.tables import TABLES, Table, write_samples

pytestmark = pytest.mark.runs


@pytest.fixture(scope="module")
def folder(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """The four tables, in the volumes of the servers and in the file of DuckDB."""
    folder = tmp_path_factory.mktemp("bench")
    (folder / "rows").mkdir()
    write_catalogue(folder / "rows" / "catalogue.parquet")
    write_samples(folder)
    harness.compose("build", "duckdb", env=dict(os.environ))
    harness.compose("up", "--detach", "--wait", "clickhouse", "postgres", env=dict(os.environ))
    for table in TABLES:
        for name in holders(table):
            load(name, table, folder)
    return folder


def small(series: str, engine: str) -> Case:
    """The first case of this kind, within the memory of a small machine."""
    case = next(c for c in protocol() if (c.series, c.engine) == (series, engine))
    return replace(case, memory=2)


@pytest.mark.parametrize("engine", ["duckdb", "clickhouse", "postgres"])
def test_a_cold_run_then_a_warm_one(folder: Path, engine: str) -> None:
    case = replace(small("main", engine), query="q5", table=Table(100))

    result = execute(case, 1000, folder)

    assert result.failure == ""
    cold, warm = result.measures
    assert cold["received_bytes"] == warm["received_bytes"] > 0
    # Everything fits in memory: the second run reads nothing.
    assert cold["disk_bytes"] > 0
    assert warm["disk_bytes"] == 0
    assert cold["start_bytes"] > 0
    assert 0 < cold["peak_bytes"] <= 2 * 10**9


@pytest.mark.parametrize("series", ["docker", "systemd"])
def test_duckdb_runs_inside_and_outside_docker(folder: Path, series: str) -> None:
    result = execute(small(series, "duckdb"), 1000, folder)

    assert result.failure == ""
    [cold] = result.measures
    assert cold["disk_bytes"] > 0
    assert 0 < cold["peak_bytes"] <= 2 * 10**9


@pytest.mark.parametrize("engine", ["duckdb", "postgres"])
def test_several_clients(folder: Path, monkeypatch: pytest.MonkeyPatch, engine: str) -> None:
    monkeypatch.setattr(harness, "MINUTE", 2)

    result = execute(replace(small("clients", engine), clients=4), 1000, folder)

    assert result.failure == ""
    [found] = result.measures
    assert found["queries"] == sum(queries for _, _, queries in result.durations) > 4


def test_the_alarm_stops_a_client_inside_its_container(folder: Path) -> None:
    # The first process of a container would ignore it.
    wait = "import signal, time; signal.alarm(1); time.sleep(20)"
    command = ["docker", "compose", "run", "--rm", "--entrypoint", "python", "duckdb", "-c", wait]

    assert failure(run(command, capture_output=True, text=True)).startswith("stopped after")

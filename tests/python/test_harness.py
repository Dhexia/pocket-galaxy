"""One case of each kind, from the engine that starts to the line of results: make check-runs.

Needs Linux, Docker and root, like the measurements.
"""

import json
import os
from dataclasses import replace
from pathlib import Path
from subprocess import run

import pytest
from rows import write_catalogue

from bench import indexes
from bench.engines import holders
from bench.load import load
from bench.runs import (
    Case,
    draw_parameters,
    execute,
    failure,
    harness,
    protocol,
)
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
    cases = protocol()[0].cases
    case = next(c for c in cases if (c.series, c.engine) == (series, engine))
    return replace(case, memory=2)


@pytest.mark.parametrize("engine", ["duckdb", "clickhouse", "postgres"])
def test_a_cold_run_then_a_warm_one(folder: Path, engine: str) -> None:
    case = replace(small("main", engine), query="q5", table=Table(100))

    result = execute(case, "", folder)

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
    result = execute(small(series, "duckdb"), "", folder)

    assert result.failure == ""
    [cold] = result.measures
    assert cold["disk_bytes"] > 0
    assert 0 < cold["peak_bytes"] <= 2 * 10**9


@pytest.mark.parametrize("engine", ["duckdb", "postgres"])
def test_several_clients(folder: Path, monkeypatch: pytest.MonkeyPatch, engine: str) -> None:
    monkeypatch.setattr(harness, "MINUTE", 2)

    result = execute(replace(small("clients", engine), clients=4), "", folder)

    assert result.failure == ""
    [found] = result.measures
    assert found["queries"] == sum(queries for _, _, queries in result.durations) > 4


def test_the_alarm_stops_a_client_inside_its_container(folder: Path) -> None:
    # The first process of a container would ignore it.
    wait = "import signal, time; signal.alarm(1); time.sleep(20)"
    command = ["docker", "compose", "run", "--rm", "--entrypoint", "python", "duckdb", "-c", wait]

    assert failure(run(command, capture_output=True, text=True)).startswith("stopped after")


def test_builds_an_index_for_its_stage_only(
    folder: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(indexes, "MEMORY", 4)
    first, _, btree, _ = protocol()
    parameters = draw_parameters(folder)
    indexes.prepare_indexes(btree, parameters, folder, tmp_path)

    described = {file.stem: json.loads(file.read_text()) for file in tmp_path.glob("indexes/*")}
    assert set(described) == {"rows_5-source_id", "rows_25-source_id", "rows_100-source_id"}
    whole = described["rows_100-source_id"]
    assert min(whole["seconds"], whole["index_bytes"], whole["temporary_bytes"]) > 0
    # Five sources, with the plan that PostgreSQL chooses and with the one that it is told.
    assert len(whole["plans"]) == 10

    case = replace(next(case for case in btree.cases if case.series == "main"), memory=2)
    result = execute(case, parameters.of(case), folder)
    assert result.failure == ""
    assert result.measures[0]["rows"] == 1

    # New results: their first stage must not see this index.
    indexes.prepare_indexes(first, parameters, folder, tmp_path / "other")
    assert indexes.connect(Table(100)).value("SELECT to_regclass('sources_source_id')") is None


def test_nothing_stays_from_an_interrupted_run(folder: Path) -> None:
    env = harness.environment(2, folder)
    client = ("--detach", "--entrypoint", "sleep", "duckdb", "60")
    container = harness.compose("run", *client, env=env)

    harness.stop_engines(env)

    left = run(["docker", "ps", "--all", "--quiet", "--no-trunc"], capture_output=True, text=True)
    assert container not in left.stdout.split()

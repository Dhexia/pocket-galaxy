"""Runs one case: a cold engine under its limits, then its client. Needs Linux, Docker and root."""

import json
import os
import sys
from pathlib import Path
from signal import SIGALRM, SIGKILL
from subprocess import DEVNULL, CompletedProcess, run

from bench.runs.kernel import empty_disk_cache, physical_cores
from bench.runs.protocol import Case

# Each engine runs on eight physical cores. The client of a server runs on the others, if any.
CORES = 8
# Seconds before a query is stopped, and seconds of work for several clients.
LIMIT = 600
MINUTE = 60
CLIENT = ("-m", "bench.runs.client")
ENGINE_ERRORS = ("duckdb.", "clickhouse_connect.", "psycopg.")


def output(*command: str, env: dict[str, str]) -> str:
    done = run(command, env=env, capture_output=True, text=True)
    if done.returncode:
        raise RuntimeError(f"{' '.join(command)}\n{done.stderr}")
    return done.stdout.strip()


def compose(*arguments: str, env: dict[str, str]) -> str:
    """The Makefile gives the files and the name of the project in the environment."""
    return output("docker", "compose", "--profile", "*", *arguments, env=env)


def start_server(name: str, env: dict[str, str]) -> str:
    """Give the main process of the server, once it answers."""
    compose("up", "--detach", "--wait", name, env=env)
    container = compose("ps", "--quiet", name, env=env)
    return output("docker", "inspect", "--format", "{{.State.Pid}}", container, env=env)


def client_command(case: Case, source_id: int, folder: Path, env: dict[str, str]) -> list[str]:
    question = [case.engine, case.table.name, case.query, str(source_id), "--limit", str(LIMIT)]
    if case.series == "clients":
        question += ["--clients", str(case.clients), "--seconds", str(MINUTE)]
    else:
        question += ["--times", str(len(case.runs))]
    if case.series == "systemd":
        limits = [
            f"MemoryMax={env['MEMORY']}",
            "MemorySwapMax=0",
            "IOAccounting=yes",
            f"AllowedCPUs={env['CPUS']}",
            f"CPUQuota={CORES}00%",
        ]
        scope = ["systemd-run", "--scope", "--quiet", *(f"--property={limit}" for limit in limits)]
        return [*scope, sys.executable, *CLIENT, str(folder), *question]
    if case.engine == "duckdb":
        return ["docker", "compose", "run", "--rm", "--no-TTY", "duckdb", "/data", *question]
    process = start_server(case.engine, env)
    others = physical_cores()[CORES:]
    pinned = ["taskset", "--cpu-list", ",".join(map(str, others))] if others else []
    client = [sys.executable, *CLIENT, str(folder), *question, "--process", process]
    return [*pinned, *client]


def failure(done: CompletedProcess[str]) -> str:
    """Why a run failed. What does not come from the engine is a fault of this program: it stops."""
    signal = -done.returncode if done.returncode < 0 else done.returncode - 128
    if signal == SIGALRM:
        return f"stopped after {LIMIT} seconds"
    if signal == SIGKILL:
        return "killed, out of memory"
    for line in reversed(done.stderr.splitlines()):
        if line.startswith(ENGINE_ERRORS):
            return line
    raise RuntimeError(done.stderr)


def stop_engines(env: dict[str, str]) -> None:
    compose("rm", "--stop", "--force", env=env)


def execute(case: Case, source_id: int, folder: Path) -> tuple[list[dict[str, float]], str]:
    """The measures of the runs that ended, then why the next one failed."""
    env = os.environ | {
        "MEMORY": str(case.memory * 10**9),
        "CPUS": ",".join(map(str, physical_cores()[:CORES])),
        "DATA": str(folder.resolve()),
    }
    stop_engines(env)
    empty_disk_cache()
    command = client_command(case, source_id, folder, env)
    done = run(command, env=env, stdin=DEVNULL, capture_output=True, text=True)
    measures = [json.loads(line) for line in done.stdout.splitlines()]
    return measures, failure(done) if done.returncode else ""

"""Runs one case: a cold engine under its limits, then its client. Needs Linux, Docker and root."""

import json
import os
import sys
from pathlib import Path
from signal import SIGALRM, SIGKILL
from subprocess import DEVNULL, CompletedProcess, run

from bench.runs.kernel import empty_disk_cache, physical_cores
from bench.runs.protocol import Case
from bench.runs.results import Result

# Each engine runs on eight physical cores. The client of a server runs on the others, if any.
CORES = 8
# Seconds before a query is stopped, and seconds of work for several clients.
LIMIT = 600
MINUTE = 60
ENGINE_ERRORS = ("_duckdb.", "clickhouse_connect.", "psycopg.")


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


def question(case: Case, parameter: str) -> list[str]:
    asked = [case.engine, case.table.name, case.query, "--limit", str(LIMIT)]
    asked += ["--parameter", parameter] if parameter else []
    asked += ["--plan", case.plan] if case.plan else []
    if case.series == "clients":
        return [*asked, "--clients", str(case.clients), "--seconds", str(MINUTE)]
    return [*asked, "--times", str(len(case.runs))]


def same_limits_without_docker(env: dict[str, str]) -> list[str]:
    limits = {
        "MemoryMax": env["MEMORY"],
        "MemorySwapMax": "0",
        "AllowedCPUs": env["CPUS"],
        "CPUQuota": f"{CORES}00%",
        "IOAccounting": "yes",
    }
    properties = [f"--property={name}={value}" for name, value in limits.items()]
    return ["systemd-run", "--scope", "--quiet", *properties]


def on_the_other_cores() -> list[str]:
    others = physical_cores()[CORES:]
    return ["taskset", "--cpu-list", ",".join(map(str, others))] if others else []


def start(case: Case, parameter: str, folder: Path, env: dict[str, str]) -> list[str]:
    """Start the server, if the engine has one. Give the command of the client."""
    asked = question(case, parameter)
    client = [sys.executable, "-m", "bench.runs.client", str(folder), *asked]
    if case.series == "systemd":
        return [*same_limits_without_docker(env), *client]
    if case.engine == "duckdb":
        return ["docker", "compose", "run", "--rm", "--no-TTY", "duckdb", "/data", *asked]
    process = start_server(case.engine, env)
    return [*on_the_other_cores(), *client, "--process", process]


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
    # rm would leave the containers of compose run: one of them holds the lock of the DuckDB file.
    compose("down", "--remove-orphans", env=env)


def environment(memory: int, folder: Path) -> dict[str, str]:
    """What compose.yaml needs to know: the limits, and where the file of DuckDB is."""
    return os.environ | {
        "MEMORY": str(memory * 10**9),
        "CPUS": ",".join(map(str, physical_cores()[:CORES])),
        "DATA": str(folder.resolve()),
    }


def execute(case: Case, parameter: str, folder: Path) -> Result:
    env = environment(case.memory, folder)
    stop_engines(env)
    empty_disk_cache()
    client = start(case, parameter, folder, env)
    done = run(client, env=env, stdin=DEVNULL, capture_output=True, text=True)
    reason = failure(done) if done.returncode else ""
    printed = [json.loads(line) for line in done.stdout.splitlines()]
    if case.series == "clients" and printed:
        [measure, durations] = printed
        return Result([measure], reason, durations)
    return Result(printed, reason)

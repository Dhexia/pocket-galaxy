"""The B-tree indexes of H5 and H6. The description of an index says that it is complete."""

import json
import os
import time
from dataclasses import asdict
from pathlib import Path

from bench.engines import statements
from bench.engines.postgres import Postgres
from bench.runs.harness import environment, start_server, stop_engines
from bench.runs.parameters import Parameters
from bench.runs.protocol import Case, Stage, protocol
from bench.tables import TABLES, Table

# In GB, for the server that builds an index.
MEMORY = 32


def connect(table: Table, plan: str = "") -> Postgres:
    return Postgres(int(os.environ["POSTGRES_PORT"]), table, plan)


def describe_plans(
    table: Table, column: str, cases: list[Case], parameters: Parameters
) -> list[dict[str, object]]:
    """What PostgreSQL does with each question of the stage, on its own and as it is told."""
    questions = {(case.query, case.share, parameters.of(case)) for case in cases}
    plans = []
    for plan in sorted({"", *(case.plan for case in cases)}):
        server = connect(table, plan)
        for query, share, parameter in sorted(questions, key=str):
            [text] = statements("postgres", query, parameter)
            found = server.explain(text)
            if plan == "btree" and found.index != f"sources_{column}":
                raise SystemExit(f"{table.name}: {query} does not use its B-tree, but {found}")
            question = {"query": query, "share": share, "parameter": parameter, "plan": plan}
            plans.append(question | asdict(found))
    return plans


def build(
    table: Table, column: str, cases: list[Case], parameters: Parameters
) -> dict[str, object]:
    server = connect(table)
    start = time.perf_counter()
    temporary_bytes = server.build_btree(column)
    seconds = time.perf_counter() - start
    statistics = f"FROM pg_stats WHERE schemaname = '{table.name}' AND attname = '{column}'"
    return {
        "seconds": seconds,
        "memory_gb": MEMORY,
        "temporary_bytes": temporary_bytes,
        "index_bytes": server.value(f"SELECT pg_relation_size('sources_{column}')"),
        "table_bytes": server.value("SELECT pg_relation_size('sources')"),
        # 1 when the values follow the order of the table.
        "correlation": server.value(f"SELECT correlation {statistics}"),
        "plans": describe_plans(table, column, cases, parameters),
    }


def prepare_indexes(stage: Stage, parameters: Parameters, folder: Path, results: Path) -> None:
    """Leave in PostgreSQL the indexes that are described, and that of this stage."""
    env = environment(MEMORY, folder)
    stop_engines(env)
    start_server("postgres", env)
    (results / "indexes").mkdir(parents=True, exist_ok=True)
    tables = [table for table in TABLES if not table.shuffled]
    for column in filter(None, (stage.index for stage in protocol())):
        for table in tables:
            file = results / "indexes" / f"{table.name}-{column}.json"
            if file.exists():
                continue
            connect(table).drop_btree(column)
            cases = [case for case in stage.cases if case.plan and case.table == table]
            if cases and column == stage.index:
                found = build(table, column, cases, parameters)
                file.write_text(json.dumps(found, indent=2) + "\n")
                print(f"{table.name}: B-tree on {column}, {found['seconds']:.0f} s", flush=True)

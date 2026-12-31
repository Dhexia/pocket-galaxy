"""The raw results: one line per run, failures included."""

import csv
from itertools import zip_longest
from pathlib import Path

from bench.runs.protocol import Case

CASE = ("series", "engine", "table", "memory_gb", "query", "repetition", "clients")
COLUMNS = (
    *CASE,
    "run",
    "source_id",
    "seconds",
    "queries",
    "received_bytes",
    "disk_bytes",
    "peak_bytes",
    "limit_hits",
    "oom_kills",
    "client_bytes",
    "failure",
)


def key(case: Case) -> tuple[str, ...]:
    return (
        case.series,
        case.engine,
        case.table.name,
        str(case.memory),
        case.query,
        str(case.repetition),
        str(case.clients),
    )


def append(
    file: Path, case: Case, source_id: int, measures: list[dict[str, float]], failure: str
) -> None:
    """The runs of a case enter the file together: an interrupted case leaves nothing."""
    new = not file.exists()
    with file.open("a", newline="") as lines:
        writer = csv.DictWriter(lines, COLUMNS)
        if new:
            writer.writeheader()
        for run, measure in zip_longest(case.runs, measures):
            row = dict(zip(CASE, key(case), strict=True)) | {"run": run, "source_id": source_id}
            if measure is None:
                writer.writerow(row | {"failure": failure})
                failure = "not run, the cold run failed"
            else:
                writer.writerow(row | measure)


def remaining(file: Path, cases: list[Case]) -> list[Case]:
    if not file.exists():
        return cases
    with file.open(newline="") as lines:
        done = {tuple(row[column] for column in CASE) for row in csv.DictReader(lines)}
    return [case for case in cases if key(case) not in done]

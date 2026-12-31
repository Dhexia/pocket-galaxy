"""The raw results: one line per run, failures included, and the durations of each client."""

import csv
import gzip
from collections import defaultdict
from dataclasses import dataclass, field
from itertools import zip_longest
from pathlib import Path

from bench.runs.protocol import Case

CASE = (
    "series",
    "engine",
    "plan",
    "table",
    "memory_gb",
    "query",
    "share",
    "repetition",
    "clients",
)
COLUMNS = (
    *CASE,
    "run",
    "parameter",
    "seconds",
    "queries",
    "median_seconds",
    "p95_seconds",
    "rows",
    "digest",
    "received_bytes",
    "disk_bytes",
    "peak_bytes",
    "limit_hits",
    "oom_kills",
    "start_bytes",
    "client_bytes",
    "failure",
)

Measure = dict[str, float]
# The number of a client, a duration in microseconds, and how many of its queries took it.
Duration = tuple[int, int, int]


@dataclass(frozen=True)
class Result:
    """The measures of the runs that ended, then why the next one failed."""

    measures: list[Measure]
    failure: str = ""
    # With several clients only.
    durations: list[Duration] = field(default_factory=list)


def key(case: Case) -> tuple[str, ...]:
    return (
        case.series,
        case.engine,
        case.plan,
        case.table.name,
        str(case.memory),
        case.query,
        "" if case.share is None else str(case.share),
        str(case.repetition),
        str(case.clients),
    )


def write_durations(file: Path, durations: list[Duration]) -> None:
    file.parent.mkdir(exist_ok=True)
    with gzip.open(file, "wt", newline="") as lines:
        writer = csv.writer(lines)
        writer.writerow(("client", "microseconds", "queries"))
        writer.writerows(durations)


def append(folder: Path, case: Case, parameter: str, result: Result) -> None:
    """The runs of a case enter the file together: an interrupted case leaves nothing."""
    if result.durations:
        write_durations(
            folder / "clients" / f"{'-'.join(filter(None, key(case)))}.csv.gz", result.durations
        )
    file = folder / "runs.csv"
    failure = result.failure
    new = not file.exists()
    with file.open("a", newline="") as lines:
        writer = csv.DictWriter(lines, COLUMNS)
        if new:
            writer.writeheader()
        for run, measure in zip_longest(case.runs, result.measures):
            row = dict(zip(CASE, key(case), strict=True)) | {"run": run, "parameter": parameter}
            if measure is None:
                writer.writerow(row | {"failure": failure})
                failure = "not run, the cold run failed"
            else:
                writer.writerow(row | measure)


def read(folder: Path) -> list[dict[str, str]]:
    file = folder / "runs.csv"
    if not file.exists():
        return []
    with file.open(newline="") as lines:
        return list(csv.DictReader(lines))


def remaining(folder: Path, cases: list[Case]) -> list[Case]:
    done = {tuple(row[column] for column in CASE) for row in read(folder)}
    return [case for case in cases if key(case) not in done]


def disagreements(folder: Path) -> list[tuple[str, ...]]:
    """The questions that did not always get the same answer."""
    digests = defaultdict(set)
    for row in read(folder):
        if row["digest"]:
            digests[row["table"], row["query"], row["parameter"]].add(row["digest"])
    return [question for question, found in digests.items() if len(found) > 1]

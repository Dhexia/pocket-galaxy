"""The client: it asks the question of one case, and prints one line of JSON per run.

It runs next to the two servers, and inside the container of DuckDB. Nothing catches its alarm: at
the limit, the signal ends the process, whatever the engine is doing.
"""

import json
import resource
import signal
import time
from argparse import ArgumentParser
from collections import Counter
from collections.abc import Callable, Iterator
from concurrent.futures import Executor, ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import dataclass
from multiprocessing import get_context
from pathlib import Path
from statistics import quantiles

from bench.answers import count_rows, digest
from bench.engines import open_engine, statements
from bench.runs.kernel import between, counters, group_of, most_read
from bench.runs.results import Duration, Measure
from bench.tables import TABLES, Table

# Time for sixteen clients to connect before they start together.
DELAY = 5

Ask = Callable[[], list[bytes]]


@dataclass(frozen=True)
class Question:
    engine: str
    table: Table
    query: str
    folder: Path
    parameter: str = ""
    plan: str = ""

    def connect(self) -> Ask:
        """A new connection, as a function: it asks once, and gives the answers."""
        engine = open_engine(self.engine, self.table, self.folder, self.plan)
        texts = statements(self.engine, self.query, self.parameter)
        return lambda: [engine.answer(text) for text in texts]


def weigh(answers: list[bytes]) -> int:
    return sum(map(len, answers))


def one_run(ask: Ask, group: Path, limit: int, last: bool) -> Measure:
    before = counters(group)
    signal.alarm(limit)
    start = time.perf_counter()
    answers = ask()
    seconds = time.perf_counter() - start
    signal.alarm(0)
    measure = {
        "seconds": seconds,
        "queries": 1,
        "rows": count_rows(answers),
        "received_bytes": weigh(answers),
        **between(before, counters(group)),
    }
    # Between two runs, it would take memory from the engine that shares the limit of its client.
    return measure | {"digest": digest(answers)} if last else measure


def one_client(question: Question, group: Path, times: int, limit: int) -> Iterator[Measure]:
    ask = question.connect()
    about = {
        "start_bytes": most_read({}, counters(group).disks),
        # In kilobytes on Linux. Before the first answer: what the client needs, without the engine.
        "client_bytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024,
    }
    for number in range(1, times + 1):
        yield one_run(ask, group, limit, last=number == times) | about


@dataclass(frozen=True)
class Share:
    """What one of several clients receives in time. The rows and the digest are of one answer."""

    seconds: list[float]
    received: int
    rows: int
    digest: int


def repeat(question: Question, start: float, seconds: int) -> Share:
    ask = question.connect()
    time.sleep(max(0, start - time.monotonic()))
    durations: list[float] = []
    received = 0
    while True:
        asked = time.monotonic()
        answers = ask()
        ended = time.monotonic()
        # The last query ends too late to count.
        if ended > start + seconds:
            return Share(durations, received, count_rows(answers), digest(answers))
        durations.append(ended - asked)
        received += weigh(answers)


def several_clients(
    question: Question, group: Path, clients: int, seconds: int, limit: int
) -> tuple[Measure, list[Duration]]:
    signal.alarm(limit)
    ask = question.connect()
    start_bytes = most_read({}, counters(group).disks)
    # The data are in memory before the clients start.
    ask()
    signal.alarm(DELAY + seconds + limit)
    pool: Executor
    if question.engine == "duckdb":
        # Its clients are connections of one process.
        pool = ThreadPoolExecutor(clients)
    else:
        pool = ProcessPoolExecutor(clients, get_context("spawn"))
    before = counters(group)
    start = time.monotonic() + DELAY
    with pool:
        asked = [pool.submit(repeat, question, start, seconds) for _ in range(clients)]
        shares = [share.result() for share in asked]
    signal.alarm(0)
    if len({share.digest for share in shares}) > 1:
        raise ValueError(f"the clients received different answers to {question}")

    durations = [duration for share in shares for duration in share.seconds]
    measure = {
        "seconds": seconds,
        "queries": len(durations),
        "rows": shares[0].rows,
        "digest": shares[0].digest,
        "received_bytes": sum(share.received for share in shares),
        **between(before, counters(group)),
        "start_bytes": start_bytes,
    }
    if len(durations) > 1:
        percentiles = quantiles(durations, n=100, method="inclusive")
        measure |= {"median_seconds": percentiles[49], "p95_seconds": percentiles[94]}
    return measure, [
        (client, microseconds, queries)
        for client, share in enumerate(shares, 1)
        for microseconds, queries in sorted(Counter(round(s * 1e6) for s in share.seconds).items())
    ]


def main() -> None:
    parser = ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("engine")
    parser.add_argument("table", choices=[table.name for table in TABLES])
    parser.add_argument("query")
    parser.add_argument("--parameter", default="", help="what Q2 or Q6 looks for")
    parser.add_argument("--plan", default="", help="the plan imposed on PostgreSQL")
    parser.add_argument("--process", default="self", help="a process of the engine")
    parser.add_argument(
        "--limit", type=int, required=True, help="seconds before a query is stopped"
    )
    parser.add_argument("--times", type=int, default=1)
    parser.add_argument("--clients", type=int, help="ask without a pause, for --seconds")
    parser.add_argument("--seconds", type=int)
    given = parser.parse_args()

    [table] = [table for table in TABLES if table.name == given.table]
    question = Question(given.engine, table, given.query, given.folder, given.parameter, given.plan)
    group = group_of(given.process)
    if given.clients:
        measure, durations = several_clients(
            question, group, given.clients, given.seconds, given.limit
        )
        print(json.dumps(measure), json.dumps(durations), sep="\n")
        return
    for measure in one_client(question, group, given.times, given.limit):
        # At once: the next run may end the process.
        print(json.dumps(measure), flush=True)


if __name__ == "__main__":
    main()

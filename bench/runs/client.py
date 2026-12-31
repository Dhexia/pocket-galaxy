"""The client: it asks the question of one case, and prints one line of JSON per run.

It runs next to the two servers, and inside the container of DuckDB. Nothing catches its alarm: at
the limit, the signal ends the process, whatever the engine is doing.
"""

import json
import resource
import signal
import sys
import time
from argparse import ArgumentParser
from collections.abc import Callable, Iterator
from concurrent.futures import Executor, ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import dataclass
from multiprocessing import get_context
from pathlib import Path

from bench.engines import open_engine, workload
from bench.runs.kernel import between, counters, group_of
from bench.tables import TABLES, Table

# Time for sixteen clients to connect before they start together.
DELAY = 5

Measure = dict[str, float]


@dataclass(frozen=True)
class Question:
    engine: str
    table: Table
    query: str
    source_id: int
    folder: Path

    def connect(self) -> Callable[[], int]:
        """A new connection, as a function: it asks once, and gives the size of the answer."""
        engine = open_engine(self.engine, self.table, self.folder)
        statements = workload(self.engine, self.source_id)[self.query]
        return lambda: sum(len(engine.answer(statement)) for statement in statements)


def one_client(question: Question, group: Path, times: int, limit: int) -> Iterator[Measure]:
    ask = question.connect()
    # In kilobytes on Linux. Before the first answer: what the client needs, without the engine.
    client = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024
    for _ in range(times):
        before = counters(group)
        signal.alarm(limit)
        start = time.perf_counter()
        received = ask()
        seconds = time.perf_counter() - start
        signal.alarm(0)
        yield {
            "seconds": seconds,
            "queries": 1,
            "received_bytes": received,
            "client_bytes": client,
            **between(before, counters(group)),
        }


def repeat(question: Question, start: float, seconds: int) -> tuple[int, int]:
    """What one of several clients receives in time. Its last query ends too late to count."""
    ask = question.connect()
    time.sleep(max(0, start - time.monotonic()))
    queries = received = 0
    while True:
        size = ask()
        if time.monotonic() > start + seconds:
            return queries, received
        queries += 1
        received += size


def several_clients(
    question: Question, group: Path, clients: int, seconds: int, limit: int
) -> Measure:
    signal.alarm(limit)
    # The data are in memory before the clients start.
    question.connect()()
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
        shares = [pool.submit(repeat, question, start, seconds) for _ in range(clients)]
        queries, received = map(sum, zip(*(share.result() for share in shares), strict=True))
    signal.alarm(0)
    return {
        "seconds": seconds,
        "queries": queries,
        "received_bytes": received,
        **between(before, counters(group)),
    }


def main() -> None:
    parser = ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("engine")
    parser.add_argument("table", choices=[table.name for table in TABLES])
    parser.add_argument("query")
    parser.add_argument("source_id", type=int)
    parser.add_argument("--process", default="self", help="a process of the engine")
    parser.add_argument(
        "--limit", type=int, required=True, help="seconds before a query is stopped"
    )
    parser.add_argument("--times", type=int, default=1)
    parser.add_argument("--clients", type=int, help="ask without a pause, for --seconds")
    parser.add_argument("--seconds", type=int)
    given = parser.parse_args()

    [table] = [table for table in TABLES if table.name == given.table]
    question = Question(given.engine, table, given.query, given.source_id, given.folder)
    group = group_of(given.process)
    if given.clients:
        measure = several_clients(question, group, given.clients, given.seconds, given.limit)
        print(json.dumps(measure))
        return
    for measure in one_client(question, group, given.times, given.limit):
        # At once: the next run may end the process.
        print(json.dumps(measure))
        sys.stdout.flush()


if __name__ == "__main__":
    main()

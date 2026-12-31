"""The cases of the protocol, in the order in which they run: section 6 of docs/design.pdf."""

import random
from dataclasses import dataclass
from itertools import product

from bench.engines import ENGINES, QUERIES, holders
from bench.tables import TABLES, Table

EVERYTHING, MEDIUM, SMALL, SHUFFLED = TABLES
SIZES = (SMALL, MEDIUM, EVERYTHING)
SEED = 20261231
REPETITIONS = range(1, 6)
# The shares of the rows that Q6 keeps, in percent.
SHARES = (0.0001, 0.001, 0.01, 0.1, 1.0, 10.0, 100.0)


@dataclass(frozen=True)
class Case:
    series: str
    engine: str
    table: Table
    # In GB, for the container of the engine.
    memory: int
    query: str
    repetition: int
    clients: int = 1
    # The plan imposed on PostgreSQL. Otherwise, each engine chooses its own.
    plan: str = ""
    share: float | None = None

    @property
    def runs(self) -> tuple[str, ...]:
        """A warm run is the same query again, right after the cold one."""
        match self.series:
            case "main":
                return ("cold", "warm")
            case "clients":
                return ("warm",)
        return ("cold",)


@dataclass(frozen=True)
class Stage:
    """Cases in a random order. A stage may need an index that the earlier ones must not see."""

    cases: list[Case]
    # A column of the tables of PostgreSQL.
    index: str = ""


def mixed(cases: list[Case]) -> list[Case]:
    random.Random(SEED).shuffle(cases)
    return cases


def protocol() -> list[Stage]:
    """H1 to H4 first, then H6 and H5: the first runs to drop come last."""
    return [
        Stage(mixed(five_queries())),
        Stage(mixed(lookups(ENGINES, ""))),
        Stage(mixed(one_source_by_btree() + lookups(("postgres",), "btree")), "source_id"),
        Stage(mixed(shares()), "phot_g_mean_mag"),
    ]


def five_queries() -> list[Case]:
    cases = [
        Case("main", *case)
        for case in product(ENGINES, SIZES, (2, 8, 32), QUERIES[:5], REPETITIONS)
    ]
    cases += [
        Case("shuffled", *case)
        for case in product(holders(SHUFFLED), [SHUFFLED], [32], ["q1"], REPETITIONS)
    ]
    # The effect of Docker: the same runs inside and outside a container.
    cases += [
        Case(*case)
        for case in product(["docker", "systemd"], ["duckdb"], [MEDIUM], [8], ["q5"], REPETITIONS)
    ]
    cases += [
        Case("clients", *case)
        for case in product(ENGINES, [SMALL], [32], ["q1", "q5"], REPETITIONS, (1, 4, 16))
    ]
    return cases


def lookups(engines: tuple[str, ...], plan: str) -> list[Case]:
    return [
        Case("clients", engine, SMALL, 32, "q2", repetition, clients, plan)
        for engine, repetition, clients in product(engines, REPETITIONS, (1, 16))
    ]


def one_source_by_btree() -> list[Case]:
    return [
        Case("main", "postgres", table, memory, "q2", repetition, plan="btree")
        for table, memory, repetition in product(SIZES, (2, 8, 32), REPETITIONS)
    ]


def shares() -> list[Case]:
    ways = [("duckdb", ""), ("clickhouse", ""), ("postgres", "btree"), ("postgres", "scan")]
    return [
        Case("main", engine, SMALL, 32, "q6", repetition, plan=plan, share=share)
        for (engine, plan), share, repetition in product(ways, SHARES, REPETITIONS)
    ]

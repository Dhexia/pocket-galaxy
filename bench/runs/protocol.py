"""The cases of the protocol, in the order in which they run: section 6 of docs/design.pdf."""

import random
from dataclasses import dataclass
from itertools import product

from bench.engines import ENGINES, QUERIES, holders
from bench.tables import TABLES, Table

SEED = 20261231
REPETITIONS = range(1, 6)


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

    @property
    def runs(self) -> tuple[str, ...]:
        """A warm run is the same query again, right after the cold one."""
        match self.series:
            case "main":
                return ("cold", "warm")
            case "clients":
                return ("warm",)
        return ("cold",)


def protocol() -> list[Case]:
    everything, medium, small, shuffled = TABLES
    cases = [
        Case("main", *case)
        for case in product(ENGINES, (small, medium, everything), (2, 8, 32), QUERIES, REPETITIONS)
    ]
    cases += [
        Case("shuffled", *case)
        for case in product(holders(shuffled), [shuffled], [32], ["q1"], REPETITIONS)
    ]
    # The effect of Docker: the same runs inside and outside a container.
    cases += [
        Case(*case)
        for case in product(["docker", "systemd"], ["duckdb"], [medium], [8], ["q5"], REPETITIONS)
    ]
    cases += [
        Case("clients", *case)
        for case in product(ENGINES, [small], [32], ["q1", "q5"], REPETITIONS, (1, 4, 16))
    ]
    random.Random(SEED).shuffle(cases)
    return cases

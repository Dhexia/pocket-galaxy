"""What the queries look for. The smallest table gives it: the larger ones hold all its rows."""

from dataclasses import dataclass
from pathlib import Path

from bench.runs.protocol import REPETITIONS, SHARES, Case
from bench.tables import Table, magnitude_bounds, random_sources


@dataclass(frozen=True)
class Parameters:
    # Q2 looks for another source at each repetition.
    sources: list[int]
    # The faintest magnitude of Q6, for each share of the rows.
    bounds: dict[float, float]

    def of(self, case: Case) -> str:
        if case.query == "q2":
            return str(self.sources[case.repetition - 1])
        return "" if case.share is None else str(self.bounds[case.share])


def draw_parameters(folder: Path) -> Parameters:
    files = Table(5).files(folder)
    bounds = magnitude_bounds(files, SHARES)
    return Parameters(
        random_sources(files, len(REPETITIONS)), dict(zip(SHARES, bounds, strict=True))
    )

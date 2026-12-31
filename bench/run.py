"""Runs the protocol. A second start resumes at the first case without a result."""

import os
import sys
import time
from pathlib import Path

from bench.runs import (
    REPETITIONS,
    append,
    check_machine,
    disagreements,
    execute,
    protocol,
    remaining,
    stop_engines,
)
from bench.tables import Table, random_sources


def main(folder: Path, results: Path) -> None:
    results.mkdir(parents=True, exist_ok=True)
    check_machine(results / "machine.json")
    # Q2 looks for another source at each repetition.
    sources = random_sources(Table(5).files(folder), len(REPETITIONS))
    cases = remaining(results, protocol())
    start = time.monotonic()
    for number, case in enumerate(cases, 1):
        source_id = sources[case.repetition - 1]
        append(results, case, source_id, execute(case, source_id, folder))
        # The order is random: the first cases already tell how long all of them take.
        hours = (time.monotonic() - start) / 3600
        left = hours / number * (len(cases) - number)
        print(f"{number} of {len(cases)} cases, {hours:.1f} h, about {left:.1f} h left", flush=True)
    stop_engines(dict(os.environ))
    if questions := disagreements(results):
        raise SystemExit(f"{results}: different answers to the same question: {questions}")


if __name__ == "__main__":
    folder, results = map(Path, sys.argv[1:])
    main(folder, results)

"""Runs the protocol. A second start resumes at the first case without a result."""

import os
import sys
import time
from pathlib import Path

from bench.indexes import prepare_indexes
from bench.runs import (
    Case,
    Parameters,
    append,
    check_machine,
    disagreements,
    draw_parameters,
    execute,
    protocol,
    remaining,
    stop_engines,
)


def run_all(cases: list[Case], parameters: Parameters, folder: Path, results: Path) -> None:
    start = time.monotonic()
    for number, case in enumerate(cases, 1):
        parameter = parameters.of(case)
        append(results, case, parameter, execute(case, parameter, folder))
        # The order is random: the first cases already tell how long all of them take.
        hours = (time.monotonic() - start) / 3600
        left = hours / number * (len(cases) - number)
        print(f"{number} of {len(cases)} cases, {hours:.1f} h, about {left:.1f} h left", flush=True)


def main(folder: Path, results: Path) -> None:
    results.mkdir(parents=True, exist_ok=True)
    check_machine(results / "machine.json")
    parameters = draw_parameters(folder)
    for number, stage in enumerate(protocol(), 1):
        if cases := remaining(results, stage.cases):
            prepare_indexes(stage, parameters, folder, results)
            print(f"stage {number}: {len(cases)} cases", flush=True)
            run_all(cases, parameters, folder, results)
    stop_engines(dict(os.environ))
    if questions := disagreements(results):
        raise SystemExit(f"{results}: different answers to the same question: {questions}")


if __name__ == "__main__":
    folder, results = map(Path, sys.argv[1:])
    main(folder, results)

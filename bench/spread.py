"""How many blocks a lookup of one source makes each engine read, for 1,000 sources. Not timed."""

import csv
import sys
from bisect import bisect_left, bisect_right
from pathlib import Path

from bench.engines import holders, open_engine, statements
from bench.tables import TABLES, Table, random_sources

# The first five are those of Q2.
SOURCES = 1000


def blocks_to_read(name: str, table: Table, sources: list[int], folder: Path) -> list[int]:
    """The blocks whose lowest and highest source_id surround each source."""
    [query] = statements(name, "ranges")
    answer = open_engine(name, table, folder).answer(query)
    lowest, highest = zip(*(line.split(b",") for line in answer.splitlines()), strict=True)
    starts, ends = sorted(map(int, lowest)), sorted(map(int, highest))
    return [bisect_right(starts, source) - bisect_left(ends, source) for source in sources]


def main(folder: Path, results: Path) -> None:
    sources = random_sources(Table(5).files(folder), SOURCES)
    results.mkdir(parents=True, exist_ok=True)
    with (results / "spread.csv").open("w", newline="") as lines:
        writer = csv.writer(lines)
        writer.writerow(("engine", "table", "source_id", "blocks"))
        for table in (table for table in TABLES if not table.shuffled):
            for name in holders(table):
                blocks = blocks_to_read(name, table, sources, folder)
                writer.writerows(
                    (name, table.name, *row) for row in zip(sources, blocks, strict=True)
                )
                print(f"{table.name}: {name} reads {min(blocks)} to {max(blocks)} blocks")


if __name__ == "__main__":
    folder, results = map(Path, sys.argv[1:])
    main(folder, results)

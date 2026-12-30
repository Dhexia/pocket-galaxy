"""Compares the tiles with the number of sources that LSDB publishes for each pixel."""

import struct
import sys
from collections.abc import Sequence
from pathlib import Path

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import LSDB, read_partitions

LEVEL = 8
COUNTS = {"journey": "sources_.*", "science": "total_.*"}


def read_point_map(source: str) -> tuple[int, ...]:
    with connect() as db:
        query = "SELECT content FROM read_blob(?)"
        [(content,)] = db.execute(query, [source + "point_map.fits"]).fetchall()
    # Two headers of 2,880 bytes, then one big-endian integer per pixel, in the nested scheme.
    return struct.unpack_from(f">{12 * 4**LEVEL}q", content, offset=2 * 2880)


def verify(source: str, site: Path, published: Sequence[int]) -> int:
    """Check every pixel that the source covers, and give their number of sources."""
    expected: dict[int, int] = {}
    if source == LSDB:
        # The whole sky, even where the list of partitions would forget one.
        expected.update(enumerate(published))
    for partition in read_partitions(source):
        width = 4 ** (LEVEL - partition.level)
        first = partition.number * width
        expected.update(enumerate(published[first : first + width], first))

    with connect() as db:
        for view, columns in COUNTS.items():
            tiles = db.read_parquet(f"{site}/{view}/{LEVEL}/*.parquet")
            found = dict(tiles.select(f"pixel, list_sum([*COLUMNS('{columns}')])").fetchall())
            wrong = [
                pixel
                for pixel in sorted(expected.keys() | found.keys())
                if found.get(pixel, 0) != expected.get(pixel, 0)
            ]
            if wrong:
                raise ValueError(
                    f"{view}: {len(wrong)} pixels differ from the published map. The first is "
                    f"pixel {wrong[0]}, with {found.get(wrong[0], 0)} sources "
                    f"instead of {expected.get(wrong[0], 0)}"
                )
    return sum(expected.values())


if __name__ == "__main__":
    source, site = sys.argv[1:]
    sources = verify(source, Path(site), read_point_map(LSDB))
    print(f"{sources} sources: every pixel of level {LEVEL} has the number that LSDB publishes")

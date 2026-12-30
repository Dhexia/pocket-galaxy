"""The limit magnitude of every pixel, from the sources and not from the tiles.

This is the second program of FR-02. It shares no code with web/src/limits.ts, so that a mistake in
one of them shows as a difference.
"""

import sys
from bisect import bisect_right
from collections import Counter
from collections.abc import Iterable
from math import inf
from pathlib import Path

import duckdb

# HEALPix pixel at level 29, G magnitude, and whether the distance is known.
type Source = tuple[int, float, bool]

EDGES = [11.0, 13.0, *(13.5 + step / 2 for step in range(15))]
CENTRES = [10.0, 12.0, *(13.25 + step / 2 for step in range(16))]
FINEST, COARSEST = 8, 6
ENOUGH = 20


def limit_magnitudes(sources: Iterable[Source]) -> dict[int, float | None]:
    """Minus infinity: already below one half in the first slice. Infinity: never below."""
    everything: Counter[tuple[int, int, int]] = Counter()
    known: Counter[tuple[int, int, int]] = Counter()
    for place, magnitude, is_known in sources:
        part = bisect_right(EDGES, magnitude)
        for level in range(COARSEST, FINEST + 1):
            key = (level, place >> 2 * (29 - level), part)
            everything[key] += 1
            known[key] += is_known

    def share(pixel: int, part: int) -> float | None:
        for level in range(FINEST, COARSEST - 1, -1):
            key = (level, pixel >> 2 * (FINEST - level), part)
            if everything[key] >= ENOUGH:
                return known[key] / everything[key]
        return None

    def limit(pixel: int) -> float | None:
        before: tuple[float, float] | None = None
        for part, centre in enumerate(CENTRES):
            now = share(pixel, part)
            if now is None:
                continue
            if now < 0.5:
                if before is None:
                    return -inf
                earlier, higher = before
                return earlier + (centre - earlier) * (higher - 0.5) / (higher - now)
            before = (centre, now)
        return None if before is None else inf

    return {pixel: limit(pixel) for level, pixel, _ in everything if level == FINEST}


def write_limits(files: str, target: Path) -> None:
    rows = duckdb.execute(
        """
        SELECT
            _healpix_29, phot_g_mean_mag,
            coalesce(parallax_over_error > 10, false)
            AND unreliable_astrometry IS NOT true
            AND tentative_parallax_bias IS NOT NULL
        FROM read_parquet(?)
        """,
        [files],
    ).fetchall()
    limits = sorted(limit_magnitudes(rows).items())
    duckdb.execute(
        "COPY (SELECT unnest(?) AS pixel, unnest(?)::DOUBLE AS magnitude) TO ? (FORMAT parquet)",
        [[pixel for pixel, _ in limits], [limit for _, limit in limits], str(target)],
    )


if __name__ == "__main__":
    write_limits(sys.argv[1], Path(sys.argv[2]))

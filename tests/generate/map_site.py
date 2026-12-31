"""Builds the small site of the browser tests, with the real program, from an even sky.

Every pixel of level 10 holds the same eight sources, so the region is as bright at every level and
a hole cannot be taken for a dark pixel. One pixel of level 6 in twenty holds a single source, to
give the page something to draw in black. Each pixel goes whole to one of the 32 samples of the 3D
view, in turn. Magnitudes vary, so the limit magnitude does too: the second program writes what the
page must find.
"""

import shutil
import tempfile
from pathlib import Path

from limits import write_limits
from lsdb_copy import start, write_partition

from pocket_galaxy.fetch import Pixel
from pocket_galaxy.tiles import build

# The region of the Pleiades, one of the places that the page offers.
REGION = Pixel(2, 1)
SITE = Path("data/test-site")
LIMITS = Path("data/test-limits.parquet")

# Three sources have a known distance: 50, 150 and 1,000 pc. They are among the four brightest of
# their pixel, more or less. The nearest is the only one brighter than magnitude 16.5, so the map
# draws it as a point from close by. The 10,000 brightest of all are in a corner.
MAGNITUDE = f"""
    if(i < 12000, 9, if(i % 8 = 0, 15.1, 16.2)) + 0.4 * [0, 1, 3, 2, 4, 5, 6, 7][i % 8 + 1]
    + if(i % 8 = 0, 0.1, 2) * i / {8 * 4**8} + if(i % 8 = 0, 0.9, 1) * hash(i) % 1000 / 1000
"""
SOURCES = f"""
    SELECT
        {start(REGION)} + (i // 8) * {4**19} + {4**19 // 2} + (i // 8) % 32 * {4**10} + i % 8, 0,
        CASE i % 8 WHEN 0 THEN 1000 / 50 WHEN 1 THEN 1000 / 150 WHEN 2 THEN 1000 / 1000 END,
        if(i % 8 < 3, 100, NULL), 0, false, {MAGNITUDE}, 1.0
    FROM range({8 * 4**8}) r(i)
    WHERE i % 8 = 0 OR (i // (8 * 256)) % 20 <> 0
"""

if __name__ == "__main__":
    shutil.rmtree(SITE, ignore_errors=True)
    with tempfile.TemporaryDirectory() as folder:
        write_partition(Path(folder, "lsdb"), REGION, SOURCES)
        build(f"{folder}/lsdb/", Path(folder, "work"), SITE)
        write_limits(f"{folder}/lsdb/dataset/*/*/*.parquet", LIMITS)

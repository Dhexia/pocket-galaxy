import resource
import sys
from pathlib import Path

from pocket_galaxy.tiles import build

source, work, site = sys.argv[1:]
build(source, Path(work), Path(site))
# Linux counts in kilobytes, macOS in bytes.
unit = 1 if sys.platform == "darwin" else 1024
peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * unit
print(f"peak memory: {peak / 1e6:.0f} MB")

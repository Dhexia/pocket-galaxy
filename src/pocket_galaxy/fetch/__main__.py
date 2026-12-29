import sys
from pathlib import Path

from pocket_galaxy.fetch import LSDB, fetch_regions

folder, *names = sys.argv[1:]
fetch_regions(LSDB, names, Path(folder))

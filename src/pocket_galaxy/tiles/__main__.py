import sys
from pathlib import Path

from pocket_galaxy.tiles import build

source, work, site = sys.argv[1:]
build(source, Path(work), Path(site))

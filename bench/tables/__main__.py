import sys
from pathlib import Path

from bench.tables import prepare_regions, write_samples
from pocket_galaxy.fetch import LSDB

folder, *regions = sys.argv[1:]
prepare_regions(LSDB, regions, Path(folder) / "rows")
write_samples(Path(folder))

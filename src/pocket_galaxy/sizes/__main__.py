import sys
from pathlib import Path

from pocket_galaxy.fetch import GAIA_SOURCE, read_file_list
from pocket_galaxy.sizes import write_column_sizes

listing = read_file_list(GAIA_SOURCE + "_data_file_sizes.txt")
write_column_sizes([GAIA_SOURCE + file.path for file in listing], Path(sys.argv[1]))

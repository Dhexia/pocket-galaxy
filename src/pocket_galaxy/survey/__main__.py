import sys
from pathlib import Path

from pocket_galaxy.survey import survey_partitions, survey_regions, write_csv

folder = Path(sys.argv[1])
folder.mkdir(parents=True, exist_ok=True)
tiles = survey_regions(folder) + survey_partitions(folder, sample=20)
write_csv(folder / "tiles.csv", ("view", "level", "encoding", "files", "bytes"), tiles)

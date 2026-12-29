import sys
from pathlib import Path

from pocket_galaxy.hr import count_by_color_and_magnitude, draw

*sources, image_path = sys.argv[1:]
draw(count_by_color_and_magnitude(sources), Path(image_path))

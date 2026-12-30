import sys
from pathlib import Path

from pocket_galaxy.landmarks import Lists, write_landmarks

LISTS = Lists(
    names="https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt",
    celestial=(
        "https://raw.githubusercontent.com/ofrohn/d3-celestial/"
        "7e720a3de062059d4c5400a379146a601d9010e0/data/"
    ),
    brightest=(
        "https://cdn.gea.esac.esa.int/Gaia/gdr4/Bright_stars/BrightSourceAstrometry/data/"
        "BrightSourceAstrometry_001.parquet"
    ),
)

write_landmarks(LISTS, Path(sys.argv[1]), Path(sys.argv[2]))

"""The queries of the protocol, in the dialect of each engine."""

from math import cos, radians, sin
from pathlib import Path

from pocket_galaxy.cone import cover
from pocket_galaxy.fetch import region_pixel
from pocket_galaxy.position import centre

FOLDER = Path(__file__).parent
QUERIES = ("q1", "q2", "q3", "q4", "q5", "q6")
CONES = ("0010", "31301", "7003002")
RADIUS = 1.0


def read(engine: str, query: str, **values: object) -> str:
    text = (FOLDER / engine / f"{query}.sql").read_text()
    return text.rstrip().removesuffix(";").format(**values)


def cone(engine: str, region: str) -> str:
    middle = centre(region_pixel(region))
    ranges = cover(middle, RADIUS)
    return read(
        engine,
        "q1",
        ranges=" OR ".join(f"healpix29 BETWEEN {first} AND {last}" for first, last in ranges),
        ra=middle.ra,
        sine=sin(radians(middle.dec)),
        cosine=cos(radians(middle.dec)),
        nearest=cos(radians(RADIUS)),
    )


def statements(engine: str, query: str, parameter: str = "") -> list[str]:
    """The parameter is the source of Q2, or the faintest magnitude of Q6."""
    if query == "q1":
        # The times of the three cones are added.
        return [cone(engine, region) for region in CONES]
    return [read(engine, query, parameter=parameter)]

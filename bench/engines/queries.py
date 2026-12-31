"""The five queries of the protocol, in the dialect of each engine."""

from math import cos, radians, sin
from pathlib import Path

from pocket_galaxy.cone import cover
from pocket_galaxy.fetch import region_pixel
from pocket_galaxy.position import centre

FOLDER = Path(__file__).parent
QUERIES = ("q1", "q2", "q3", "q4", "q5")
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


def workload(engine: str, source_id: int) -> dict[str, list[str]]:
    """The times of the three cones are added."""
    return {
        "q1": [cone(engine, region) for region in CONES],
        "q2": [read(engine, "q2", source_id=source_id)],
        "q3": [read(engine, "q3")],
        "q4": [read(engine, "q4")],
        "q5": [read(engine, "q5")],
    }

"""What people already know of the sky: the names of stars, the lines of constellations."""

import json
from bisect import bisect_left, bisect_right
from collections.abc import Iterable, Iterator
from math import log10
from pathlib import Path
from statistics import median
from typing import Any, NamedTuple

import duckdb

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import Pixel
from pocket_galaxy.position import Position, centre, separation

# In degrees. The lists give the sky of 2000: 61 Cygni has moved by 92 arcseconds since then.
REACH = 100 / 3600
# Two tables of Gaia give the same place to the same star.
SAME = 2 / 3600
# A double star can be two sources, each half as bright. In magnitudes.
HALF = 2.5 * log10(2)
# In this list, the name of the Arrow is far from its lines.
MOVED_NAMES = {"Sge": Position(297.5, 20.4)}


class Lists(NamedTuple):
    names: str
    """Folder of the data of d3-celestial."""
    celestial: str
    brightest: str


class Star(NamedTuple):
    place: Position
    magnitude: float
    color: float | None
    distance: float | None = None


class Catalogue:
    def __init__(self, stars: Iterable[Star]) -> None:
        self._stars = sorted(stars, key=lambda star: star.place.dec)

    @property
    def faintest(self) -> float:
        return max(star.magnitude for star in self._stars)

    def near(self, place: Position, reach: float) -> list[Star]:
        """The stars within a reach, from the closest."""
        low = bisect_left(self._stars, place.dec - reach, key=lambda star: star.place.dec)
        high = bisect_right(self._stars, place.dec + reach, key=lambda star: star.place.dec)
        gaps = [(separation(star.place, place), star) for star in self._stars[low:high]]
        return [star for gap, star in sorted(gaps, key=lambda pair: pair[0]) if gap < reach]

    def same(self, place: Position, magnitude: float) -> Star | None:
        """The star of another list, given its magnitude V.

        Red giants are up to 4 magnitudes brighter in G. A much fainter source is a companion.
        """
        close = self.near(place, REACH)
        likely = [star for star in close if magnitude - 4 < star.magnitude < magnitude + 1]
        return min(likely, key=lambda star: abs(star.magnitude - magnitude), default=None)


def read_text(db: duckdb.DuckDBPyConnection, file: str) -> str:
    [(content,)] = db.sql("SELECT content FROM read_text($file)", params={"file": file}).fetchall()
    return str(content)


def read_features(db: duckdb.DuckDBPyConnection, file: str) -> list[dict[str, Any]]:
    features: list[dict[str, Any]] = json.loads(read_text(db, file))["features"]
    return features


def position_of(coordinates: list[float]) -> Position:
    ra, dec = coordinates
    return Position(ra % 360, dec)


def find_missing(known: list[Star], main: Catalogue, brightest: Catalogue) -> Iterator[Star]:
    """The stars that the main table of Gaia lacks, where its table of the brightest puts them.

    A star is left out when its two halves could be fainter than all the sources of `main`.
    """
    faintest = main.faintest - HALF
    for star in known:
        own = brightest.near(star.place, REACH)
        if own and not main.near(own[0].place, SAME):
            yield star._replace(place=own[0].place)
        elif not own and star.magnitude < faintest and not main.same(star.place, star.magnitude):
            yield star


def read_names(text: str) -> Iterator[tuple[str, str, float, Position]]:
    """Name, designation, magnitude V and position of each star of the list of the IAU."""
    for line in text.splitlines():
        if not line.strip() or line[0] in "#$":
            continue
        name, number, letter, group = (
            line[start:end].strip() for start, end in ((18, 36), (36, 49), (55, 61), (61, 65))
        )
        _, magnitude, _, _, _, ra, dec, *_ = line[70:].split()
        if magnitude != "_":
            designation = number if letter == "_" else f"{letter} {group}"
            yield name, designation, float(magnitude), Position(float(ra), float(dec))


def read_constellations(
    names: list[dict[str, Any]], lines: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    known = {feature["id"]: feature for feature in reversed(names)}
    found: dict[str, dict[str, Any]] = {}
    for feature in lines:
        key = feature["id"]
        about, place = known[key]["properties"], known[key]["geometry"]["coordinates"]
        # The Serpent is in two parts.
        figure = found.setdefault(
            key,
            {
                "name": about["name"],
                "rank": int(about["rank"]),
                "at": rounded(MOVED_NAMES.get(key, position_of(place)), 3),
                "lines": [],
            },
        )
        figure["lines"] += [
            [rounded(position_of(star), 3) for star in line]
            for line in feature["geometry"]["coordinates"]
        ]
    return list(found.values())


def rounded(place: Position, decimals: int) -> list[float]:
    return [round(angle, decimals) for angle in place]


def write_landmarks(lists: Lists, bright: str, target: Path) -> None:
    """Write the names of the sources of `bright`, and all that the map draws around them."""
    with connect() as db:
        main = Catalogue(
            Star(centre(Pixel(29, pixel)), *look)
            for pixel, *look in db.sql(
                "SELECT _healpix_29, magnitude, color, distance FROM read_parquet($file)",
                params={"file": bright},
            ).fetchall()
        )
        brightest = Catalogue(
            Star(Position(*place), 0, None)
            for place in db.sql(
                "SELECT ra, dec FROM read_parquet($file)", params={"file": lists.brightest}
            ).fetchall()
        )
        known = [
            Star(
                position_of(star["geometry"]["coordinates"]),
                float(star["properties"]["mag"]),
                float(star["properties"]["bv"]) if star["properties"]["bv"] else None,
            )
            for star in read_features(db, f"{lists.celestial}stars.6.json")
        ]
        names = list(read_names(read_text(db, lists.names)))
        constellations = read_constellations(
            read_features(db, f"{lists.celestial}constellations.json"),
            read_features(db, f"{lists.celestial}constellations.lines.json"),
        )

    # That list has B - V, and the map takes BP - RP: one is close to a multiple of the other.
    ratio = median(
        source.color / star.color
        for star in known
        if star.color
        and star.color > 0.2
        and (source := main.same(star.place, star.magnitude))
        and source.color is not None
    )
    missing = [
        star._replace(color=None if star.color is None else star.color * ratio)
        for star in sorted(find_missing(known, main, brightest), key=lambda star: star.magnitude)
    ]
    lost = Catalogue(missing)
    named = []
    for name, designation, magnitude, place in names:
        choices = [main.same(place, magnitude), lost.same(place, magnitude)]
        found = [star for star in choices if star]
        if found:
            star = min(found, key=lambda star: abs(star.magnitude - magnitude))
            named.append((name, designation, star))
    named.sort(key=lambda item: item[2].magnitude)

    tables: dict[str, list[dict[str, Any]]] = {
        "names": [
            {
                "name": name,
                "designation": designation,
                **describe(star),
                "distance": star.distance and round(star.distance, 1),
            }
            for name, designation, star in named
        ],
        "missing": [
            {**describe(star), "color": star.color and round(star.color, 2)} for star in missing
        ],
        "constellations": constellations,
    }
    # One item on each line, so that a new version can be read as a difference.
    parts = [
        f'"{title}": [\n' + ",\n".join(json.dumps(row, ensure_ascii=False) for row in rows) + "\n]"
        for title, rows in tables.items()
    ]
    draft = target.with_suffix(".tmp")
    draft.write_text("{\n" + ",\n".join(parts) + "\n}\n", encoding="utf-8")
    draft.replace(target)
    print(", ".join(f"{len(rows)} {title}" for title, rows in tables.items()))


def describe(star: Star) -> dict[str, float]:
    ra, dec = rounded(star.place, 6)
    return {"ra": ra, "dec": dec, "magnitude": round(star.magnitude, 2)}

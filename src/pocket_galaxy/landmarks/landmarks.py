"""What people already know of the sky: the names of stars, the lines of constellations."""

import json
from bisect import bisect_left, bisect_right
from collections.abc import Iterable, Iterator
from math import inf, log10
from pathlib import Path
from statistics import median
from typing import Any, NamedTuple

import duckdb

from pocket_galaxy.cone import FINEST, cover
from pocket_galaxy.database import connect
from pocket_galaxy.fetch import Pixel
from pocket_galaxy.position import Position, centre, separation

SQL = Path(__file__).parent
# In degrees. The lists give the sky of 2000: of the stars that the eye sees, 61 Cygni has moved the
# most since then, by 92 arcseconds.
REACH = 100 / 3600
# The names go further: Barnard's Star, the fastest of all, is 272 arcseconds from its place in the
# list, which is that of 1991.
REACH_OF_NAMES = 275 / 3600
# Two tables of Gaia give the same place to the same star.
SAME = 1 / 3600
# In magnitudes. Half of the light is 0.75 fainter than the whole, and G is not quite V.
HALF = 0.9
# In this list, the name of the Arrow is far from its lines.
MOVED_NAMES = {"Sge": Position(297.5, 20.4)}
# Not stars, or not only. Magnitude G and position: Gaia DR4.
OTHERS = [
    ("3C 273", "Quasar", 12.87, Position(187.27792, 2.05239)),
    ("Gaia BH1", "Black hole", 13.79, Position(262.1712, -0.5811)),
    ("Gaia BH2", "Black hole", 12.30, Position(207.56971, -59.23901)),
    ("Gaia BH3", "Black hole", 11.25, Position(294.82785, 14.93092)),
]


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

        def unlike(star: Star) -> float:
            # Ten arcseconds count as much as one magnitude.
            return 360 * separation(star.place, place) + abs(star.magnitude - magnitude)

        close = self.near(place, REACH_OF_NAMES)
        likely = [star for star in close if magnitude - 4 < star.magnitude < magnitude + 1]
        return min(likely, key=unlike, default=None)

    def light(self, place: Position, magnitude: float) -> float:
        """The magnitude of all that could be a star of magnitude V, whole or in parts."""
        parts = [star for star in self.near(place, REACH) if star.magnitude > magnitude - 4]
        light = sum(10 ** (-0.4 * star.magnitude) for star in parts)
        return -2.5 * log10(light) if parts else inf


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
    """The stars that the main table of Gaia lacks, where its table of the brightest puts them."""
    for star in known:
        own = brightest.near(star.place, REACH)
        place = own[0].place if own else star.place
        # At this very place, even a much fainter source is the star: its brightness changes.
        if main.near(place, SAME):
            continue
        if own or main.light(place, star.magnitude) > star.magnitude + HALF:
            yield star._replace(place=place)


def read_bright(db: duckdb.DuckDBPyConnection, site: Path) -> list[Star]:
    rows = db.sql(
        "SELECT _healpix_29, magnitude, color, distance FROM read_parquet($file)",
        params={"file": str(site / "bright.parquet")},
    ).fetchall()
    return [Star(centre(Pixel(29, pixel)), *look) for pixel, *look in rows]


def read_fainter(
    db: duckdb.DuckDBPyConnection, site: Path, places: Iterable[Position], than: float
) -> list[Star]:
    """The other sources that the map draws one by one, in the pixels around these places."""
    manifest = json.loads((site / "manifest.json").read_text())
    level, tile_level = manifest["points"]["level"], manifest["points"]["tile_level"]
    ranges = {pixels for place in places for pixels in cover(place, REACH_OF_NAMES)}
    tiles = {first >> 2 * (FINEST - tile_level) for first, _ in ranges}
    files = [file for tile in tiles if (file := site / f"points/{tile}.parquet").exists()]
    if not files:
        return []
    rows = db.execute(
        (SQL / "fainter.sql").read_text(),
        {
            "files": [str(file) for file in files],
            "firsts": [first >> 2 * (FINEST - level) for first, _ in ranges],
            "lasts": [last >> 2 * (FINEST - level) for _, last in ranges],
            "color_step": manifest["color_step"],
            "than": than,
        },
    ).fetchall()
    return [Star(centre(Pixel(level, pixel)), *look) for pixel, *look in rows]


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


def write_landmarks(lists: Lists, site: Path, target: Path) -> None:
    """Write the names of the sources of a site, and all that the map draws around them."""
    with connect() as db:
        bright = read_bright(db, site)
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
        names = [*read_names(read_text(db, lists.names)), *OTHERS]
        constellations = read_constellations(
            read_features(db, f"{lists.celestial}constellations.json"),
            read_features(db, f"{lists.celestial}constellations.lines.json"),
        )
        places = [place for _, _, _, place in names]
        places += [star.place for star in find_missing(known, Catalogue(bright), brightest)]
        faintest = max(star.magnitude for star in bright)
        sources = bright + read_fainter(db, site, places, faintest)

    main = Catalogue(sources)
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
    drawn = Catalogue(sources + missing)
    named = [
        (name, designation, star)
        for name, designation, magnitude, place in names
        if (star := drawn.same(place, magnitude))
    ]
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

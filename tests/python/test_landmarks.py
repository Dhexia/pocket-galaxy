import json
from typing import Any

import pytest

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import Pixel
from pocket_galaxy.landmarks import Lists, write_landmarks
from pocket_galaxy.position import Position, centre, separation

KEID, ALMACH_B, MIRACH, RED, YELLOW = (Pixel(29, n * 4**27 + 12345) for n in range(5))
# Its magnitude is closer to that of Keid in the list, but it is 8 arcseconds further.
STRANGER = Pixel(29, KEID.number + 4**18)
# Fainter sources, from the tiles of those drawn one by one.
BARNARD, DOUBLE, VARIABLE, COMPANION = (Pixel(19, n * 4**17 + 77) for n in range(5, 9))


def shifted(place: Position, arcseconds: float) -> Position:
    return Position(place.ra, place.dec + arcseconds / 3600)


def pixel_near(place: Position, level: int) -> Pixel:
    """The one of this place, or a neighbour."""
    pixels = [Pixel(0, base) for base in range(12)]
    while True:
        near = min(pixels, key=lambda pixel: separation(centre(pixel), place))
        if near.level == level:
            return near
        pixels = [Pixel(near.level + 1, 4 * near.number + child) for child in range(4)]


QUASAR = pixel_near(Position(187.27792, 2.05239), 19)
# The epoch of the lists is 2000. Keid crosses 71 arcseconds until that of Gaia DR4.
OLD_KEID = shifted(centre(KEID), 71)
# The fastest star of all. The list gives its place of 1991.
OLD_BARNARD = shifted(centre(BARNARD), 272)
# The name goes to the brighter star of this pair, even if the other one is a little closer.
TEGMINE = Position(123.053, 17.6478)
TEGMINE_A, TEGMINE_B = (pixel_near(shifted(TEGMINE, gap), 19) for gap in (3.5, -2.9))
TRIPLE = Position(314.7713, 4.2946)
TRIPLE_AB, TRIPLE_C = (pixel_near(shifted(TRIPLE, gap), 19) for gap in (3.2, -7.5))
# Gaia has its companion only in the main table, and the star itself in the one of the brightest.
ALMACH = shifted(centre(ALMACH_B), 10)
# Two stars that Gaia lacks, 14 arcseconds from each other.
RIGIL = Position(219.902066, -60.833975)
TOLIMAN = Position(219.896096, -60.837528)

NAMES = [
    ("Keid", "ο2", "Eri", "4.43", OLD_KEID),
    ("Almach", "γ", "And", "2.10", shifted(ALMACH, 1)),
    ("Mirach", "β", "And", "2.07", centre(MIRACH)),
    ("Rigil Kentaurus", "α", "Cen", "-0.01", RIGIL),
    ("Toliman", "α", "Cen", "1.35", TOLIMAN),
    ("Alasia", "_", "Ser", "7.95", Position(275.457428, -11.922682)),
    ("Geminga", "_", "Gem", "_", Position(98.475638, 17.770253)),
    ("Barnard's Star", "_", "Oph", "9.54", OLD_BARNARD),
    ("Tegmine", "ζ", "Cnc", "5.24", TEGMINE),
]
SOURCES = [
    (KEID, 4.2, 1.01, 5.0),
    (STRANGER, 4.4, 1.0, 900.0),
    (ALMACH_B, 5.05, 0.1, None),
    (MIRACH, 1.41, 1.8, 60.0),
    (RED, 5.0, 1.8, None),
    (YELLOW, 5.0, 1.2, None),
]
# Magnitude in tenths, colour in steps of 0.05 and distance in steps of 3%, as in the tiles.
POINTS = [
    (BARNARD, 82, 60, -138),
    (DOUBLE, 58, 10, None),
    (VARIABLE, 77, 10, None),
    (COMPANION, 58, 10, None),
    (QUASAR, 129, 10, None),
    (TEGMINE_A, 55, 10, None),
    (TEGMINE_B, 59, 10, None),
    (TRIPLE_AB, 62, 10, None),
    (TRIPLE_C, 72, 10, None),
]
# Hipparcos number, V, B - V.
KNOWN = [
    (19849, 4.43, "0.820", OLD_KEID),
    (9640, 2.10, "1.370", shifted(ALMACH, 1)),
    (5447, 2.07, "1.500", centre(MIRACH)),
    (71683, -0.01, "0.710", RIGIL),
    (71681, 1.35, "0.900", TOLIMAN),
    (1, 5.5, "1.500", centre(RED)),
    (2, 5.5, "1.000", centre(YELLOW)),
    # Gaia sees it as two sources, each half as bright.
    (3, 5.0, "0.500", centre(DOUBLE)),
    # Gaia has two of its three stars: together, they give more than half of its light.
    (6, 5.24, "0.500", TRIPLE),
    # Its brightness changes. The source is at its very place.
    (4, 5.9, "0.600", centre(VARIABLE)),
    # Gaia has only its companion, too faint to be half of it.
    (5, 4.8, "0.500", shifted(centre(COMPANION), 6)),
]


def feature(name: str | int, about: dict[str, Any], places: Any) -> dict[str, Any]:
    return {"id": name, "properties": about, "geometry": {"coordinates": places}}


@pytest.fixture(scope="module")
def landmarks(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    folder = tmp_path_factory.mktemp("lists")
    names = "\n".join(
        f"{name:18}{name:18}{'HR 1':13}{'x':6}{letter:6}{group} {component:5}_          "
        f"{magnitude:>5}  V  1  2 {place.ra:.6f} {place.dec:.6f} 2016-06-30 *"
        for component, (name, letter, group, magnitude, place) in zip(
            ["", "A", "_", "A", "B", "_", "_", "_", "_"], NAMES, strict=True
        )
    )
    (folder / "names.txt").write_text(f"# A comment\n$ Another one\n{names}\n\n# The end\n")
    lists = {
        "stars.6": [feature(n, {"mag": v, "bv": color}, place) for n, v, color, place in KNOWN],
        "constellations": [
            feature("Ser", {"name": "Serpens", "rank": "1"}, [-124, 6]),
            feature("Sge", {"name": "Sagitta", "rank": "3"}, [10, 10]),
        ],
        "constellations.lines": [
            feature("Ser", {}, [[[-120.5, 7], [236, 6.4256]]]),
            feature("Ser", {}, [[[270, -3], [275, -2.9]]]),
            feature("Sge", {}, [[[295, 18], [299.7, 19.5]]]),
        ],
    }
    for name, features in lists.items():
        (folder / f"{name}.json").write_text(json.dumps({"features": features}))
    with connect() as db:
        db.execute("CREATE TABLE brightest (ra DOUBLE, dec DOUBLE)")
        db.executemany("INSERT INTO brightest VALUES (?, ?)", [ALMACH, centre(MIRACH)])
        db.table("brightest").write_parquet(str(folder / "brightest.parquet"))
        db.execute(
            "CREATE TABLE bright (_healpix_29 BIGINT, magnitude FLOAT, color FLOAT, distance FLOAT)"
        )
        rows = [(pixel.number, *look) for pixel, *look in SOURCES]
        db.executemany("INSERT INTO bright VALUES (?, ?, ?, ?)", rows)
        db.table("bright").write_parquet(str(folder / "bright.parquet"))
        db.execute("CREATE TABLE points (pixel BIGINT, magnitude INT, color INT, distance INT)")
        db.executemany(
            "INSERT INTO points VALUES (?, ?, ?, ?)", [(p.number, *look) for p, *look in POINTS]
        )
        (folder / "points").mkdir()
        for tile in {pixel.number >> 2 * (19 - 5) for pixel, *_ in POINTS}:
            db.table("points").filter(f"pixel >> 28 = {tile}").write_parquet(
                str(folder / f"points/{tile}.parquet")
            )
    (folder / "manifest.json").write_text(
        json.dumps({"points": {"tile_level": 5, "level": 19}, "color_step": 0.05})
    )

    target = folder / "landmarks.json"
    write_landmarks(
        Lists(f"{folder}/names.txt", f"{folder}/", f"{folder}/brightest.parquet"),
        folder,
        target,
    )
    written: dict[str, Any] = json.loads(target.read_text())
    return written


def named(landmarks: dict[str, Any], name: str) -> dict[str, Any]:
    [star] = [star for star in landmarks["names"] if star["name"] == name]
    return dict(star)


def test_a_name_goes_to_the_source_of_gaia_even_if_the_star_has_moved(
    landmarks: dict[str, Any],
) -> None:
    keid = named(landmarks, "Keid")

    assert keid["designation"] == "ο2 Eri"
    assert (keid["magnitude"], keid["distance"]) == (4.2, 5.0)
    assert (keid["ra"], keid["dec"]) == pytest.approx(centre(KEID), abs=1e-5)


def test_a_faint_name_goes_to_the_closest_source_of_the_tiles(landmarks: dict[str, Any]) -> None:
    barnard = named(landmarks, "Barnard's Star")

    assert (barnard["magnitude"], barnard["distance"]) == (8.2, 1.8)
    assert (barnard["ra"], barnard["dec"]) == pytest.approx(centre(BARNARD), abs=1e-5)


def test_the_name_of_a_pair_goes_to_its_brighter_star(landmarks: dict[str, Any]) -> None:
    assert named(landmarks, "Tegmine")["magnitude"] == 5.5


def test_a_quasar_has_its_name_too(landmarks: dict[str, Any]) -> None:
    quasar = named(landmarks, "3C 273")

    assert (quasar["designation"], quasar["distance"]) == ("Quasar", None)
    assert (quasar["ra"], quasar["dec"]) == pytest.approx(centre(QUASAR), abs=1e-5)


def test_a_name_never_goes_to_the_companion_of_a_missing_star(landmarks: dict[str, Any]) -> None:
    almach = named(landmarks, "Almach")

    assert (almach["magnitude"], almach["distance"]) == (2.1, None)
    assert (almach["ra"], almach["dec"]) == pytest.approx(ALMACH, abs=1e-5)


def test_two_missing_stars_next_to_each_other_keep_their_own_names(
    landmarks: dict[str, Any],
) -> None:
    assert named(landmarks, "Rigil Kentaurus")["magnitude"] == -0.01
    assert named(landmarks, "Toliman")["magnitude"] == 1.35


def test_the_missing_stars_are_those_without_a_source_in_the_main_table(
    landmarks: dict[str, Any],
) -> None:
    # Mirach is in both tables of Gaia: it must not be drawn twice.
    assert [star["magnitude"] for star in landmarks["missing"]] == [-0.01, 1.35, 2.1, 4.8]


def test_the_colour_of_a_missing_star_follows_the_stars_that_have_both(
    landmarks: dict[str, Any],
) -> None:
    # Here, BP - RP is 1.2 times B - V for the stars that both lists hold.
    assert landmarks["missing"][0]["color"] == pytest.approx(1.2 * 0.71, abs=0.02)


def test_names_start_from_the_brightest_and_leave_out_the_stars_that_the_map_does_not_draw(
    landmarks: dict[str, Any],
) -> None:
    names = [star["name"] for star in landmarks["names"]]

    assert names == [
        "Rigil Kentaurus",
        "Toliman",
        "Mirach",
        "Almach",
        "Keid",
        "Tegmine",
        "Barnard's Star",
        "3C 273",
    ]


def test_a_constellation_in_two_parts_has_one_name(landmarks: dict[str, Any]) -> None:
    serpens, sagitta = landmarks["constellations"]

    assert (serpens["name"], serpens["rank"]) == ("Serpens", 1)
    assert serpens["at"] == [236, 6]
    assert serpens["lines"] == [[[239.5, 7], [236, 6.426]], [[270, -3], [275, -2.9]]]
    assert sagitta["at"][0] == pytest.approx(297.5), "the list puts its name far from its lines"

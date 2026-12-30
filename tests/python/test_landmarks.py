import json
from typing import Any

import pytest

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import Pixel
from pocket_galaxy.landmarks import Lists, write_landmarks
from pocket_galaxy.position import Position, centre

KEID, ALMACH_B, MIRACH, RED, YELLOW = (Pixel(29, n * 4**27 + 12345) for n in range(5))


def shifted(place: Position, arcseconds: float) -> Position:
    return Position(place.ra, place.dec + arcseconds / 3600)


# The epoch of the lists is 2000. Keid crosses 71 arcseconds until that of Gaia DR4.
OLD_KEID = shifted(centre(KEID), 71)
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
]
SOURCES = [
    (KEID, 4.2, 1.01, 5.0),
    (ALMACH_B, 5.05, 0.1, None),
    (MIRACH, 1.41, 1.8, 60.0),
    (RED, 5.0, 1.8, None),
    (YELLOW, 5.0, 1.2, None),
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
    # Gaia may see it as two sources of magnitude 5.65, beyond the last one of the list.
    (3, 4.9, "0.500", Position(50, 50)),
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
            ["", "A", "_", "A", "B", "_", "_"], NAMES, strict=True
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

    target = folder / "landmarks.json"
    write_landmarks(
        Lists(f"{folder}/names.txt", f"{folder}/", f"{folder}/brightest.parquet"),
        f"{folder}/bright.parquet",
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
    assert [star["magnitude"] for star in landmarks["missing"]] == [-0.01, 1.35, 2.1]


def test_the_colour_of_a_missing_star_follows_the_stars_that_have_both(
    landmarks: dict[str, Any],
) -> None:
    # Here, BP - RP is 1.2 times B - V for the stars that both lists hold.
    assert landmarks["missing"][0]["color"] == pytest.approx(1.2 * 0.71, abs=0.02)


def test_names_start_from_the_brightest_and_leave_out_the_stars_that_the_map_does_not_draw(
    landmarks: dict[str, Any],
) -> None:
    names = [star["name"] for star in landmarks["names"]]

    assert names == ["Rigil Kentaurus", "Toliman", "Mirach", "Almach", "Keid"]


def test_a_constellation_in_two_parts_has_one_name(landmarks: dict[str, Any]) -> None:
    serpens, sagitta = landmarks["constellations"]

    assert (serpens["name"], serpens["rank"]) == ("Serpens", 1)
    assert serpens["at"] == [236, 6]
    assert serpens["lines"] == [[[239.5, 7], [236, 6.426]], [[270, -3], [275, -2.9]]]
    assert sagitta["at"][0] == pytest.approx(297.5), "the list puts its name far from its lines"

from itertools import pairwise

import pytest

from bench.cone import Position, centre, cover, separation
from pocket_galaxy.fetch import Pixel, region_pixel

# Positions of real sources, with the pixel of level 29 that Gaia DR4 gives them.
SOURCES = [
    (24347958548169, Position(45.4285056146555, 0.5580992758706753)),
    (2035345836595337718, Position(270.0501077320854, -21.975898595588255)),
    (2979412848514667735, Position(264.1392540398118, -43.339744415695975)),
    (2999397677054564289, Position(231.45037102827342, -48.06031523512341)),
    (2666131191560118578, Position(179.90600667074895, -66.38526941293904)),
]
MILLIARCSECOND = 1 / 3_600_000


@pytest.mark.parametrize(("number", "position"), SOURCES)
def test_the_centre_of_a_pixel_is_where_gaia_puts_its_source(
    number: int, position: Position
) -> None:
    assert separation(centre(Pixel(29, number)), position) < MILLIARCSECOND


@pytest.mark.parametrize(
    ("pixel", "position"),
    [
        (Pixel(0, 0), Position(45, 41.810314895778596)),
        (Pixel(0, 4), Position(0, 0)),
        (Pixel(0, 11), Position(315, -41.810314895778596)),
    ],
)
def test_the_centres_of_the_base_pixels(pixel: Pixel, position: Position) -> None:
    assert separation(centre(pixel), position) < 1e-6


@pytest.mark.parametrize("region", ["0010", "31301", "7003002"])
def test_the_cover_of_a_cone_misses_nothing_and_stays_small(region: str) -> None:
    middle = centre(region_pixel(region))

    ranges = cover(middle, 1.0)

    level = 7
    first = 2 * (29 - level)
    inside = [
        number
        for number in range(12 * 4**level)
        if separation(centre(Pixel(level, number)), middle) <= 1.0
    ]
    assert inside
    for number in inside:
        assert any(low <= number << first <= high for low, high in ranges)
    # A cone of 1 degree covers 1 / 13,131 of the sky.
    share = sum(high - low + 1 for low, high in ranges) / (12 * 4**29)
    assert 1 < share * 13_131 < 2
    assert ranges == sorted(ranges)
    assert all(end + 1 < start for (_, end), (start, _) in pairwise(ranges))

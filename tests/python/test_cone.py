from itertools import pairwise

import pytest

from pocket_galaxy.cone import cover
from pocket_galaxy.fetch import Pixel, region_pixel
from pocket_galaxy.position import centre, separation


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

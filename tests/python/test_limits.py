"""The second program of FR-02 is only a reference if it is right itself: cases worked out by hand."""

from math import inf

import pytest
from limits import Source, limit_magnitudes

# Two pixels of level 8 in the same pixel of level 7, then one in another pixel of level 6.
HERE, NEXT, FAR = (pixel << 2 * (29 - 8) for pixel in (0, 1, 16))


def sources(place: int, magnitude: float, known: int, unknown: int) -> list[Source]:
    return [(place, magnitude, i < known) for i in range(known + unknown)]


def test_the_limit_is_where_the_line_between_two_slices_crosses_one_half() -> None:
    # 100 % at 14.25, the centre of its slice, then 25 % at 14.75: a third of the way is left.
    found = limit_magnitudes([*sources(HERE, 14.0, 20, 0), *sources(HERE, 14.9, 5, 15)])
    assert found == {0: pytest.approx(14.25 + 0.5 * (1 - 0.5) / (1 - 0.25))}


def test_a_slice_with_few_sources_takes_the_share_of_the_parent() -> None:
    near = [*sources(HERE, 14.0, 20, 0), *sources(HERE, 14.6, 0, 19)]
    # Alone, 19 sources are not enough. With the 21 of the next pixel, half of them are known.
    found = limit_magnitudes([*near, *sources(NEXT, 14.6, 20, 1), *sources(HERE, 15.1, 0, 20)])
    assert found[0] == pytest.approx(14.75)


def test_a_slice_is_skipped_when_the_parents_have_few_sources_too() -> None:
    bright, faint = sources(HERE, 14.0, 20, 0), sources(HERE, 15.1, 0, 20)
    found = limit_magnitudes([*bright, *sources(HERE, 14.6, 0, 19), *faint])
    assert found == {0: pytest.approx((14.25 + 15.25) / 2)}


def test_the_first_fall_counts_not_the_last_one() -> None:
    down, up = sources(HERE, 14.6, 0, 20), sources(HERE, 15.1, 20, 0)
    found = limit_magnitudes([*sources(HERE, 14.0, 20, 0), *down, *up, *sources(HERE, 15.6, 0, 20)])
    assert found == {0: pytest.approx(14.5)}


def test_pixels_without_a_limit() -> None:
    found = limit_magnitudes([*sources(HERE, 14.0, 9, 11), *sources(FAR, 14.0, 20, 0)])
    assert found == {0: -inf, 16: inf}
    assert limit_magnitudes(sources(HERE, 14.0, 19, 0)) == {0: None}


def test_the_open_slices_have_a_centre_too() -> None:
    first = limit_magnitudes([*sources(HERE, 3.0, 20, 0), *sources(HERE, 12.9, 0, 20)])
    last = limit_magnitudes([*sources(HERE, 20.4, 20, 0), *sources(HERE, 22.0, 0, 20)])
    assert first == {0: pytest.approx(11)}
    assert last == {0: pytest.approx(20.5)}

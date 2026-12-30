"""The pixels that a cone on the sky touches, so that an engine reads them and skips the rest."""

from math import degrees

from pocket_galaxy.fetch import Pixel
from pocket_galaxy.position import Position, centre, separation

FINEST = 29
# Pixels of 0.23 degree: finer ones would add ranges without sparing many rows.
COVER = 8


def cover(middle: Position, radius: float) -> list[tuple[int, int]]:
    """First and last pixels of level 29, both included, of each range that the cone touches."""
    ranges: list[tuple[int, int]] = []

    def visit(pixel: Pixel) -> None:
        distance = separation(centre(pixel), middle)
        # No corner of a pixel is further than this from its centre.
        reach = degrees(1 / 2**pixel.level)
        if distance > radius + reach:
            return
        if pixel.level < COVER and distance + reach > radius:
            for child in range(4):
                visit(Pixel(pixel.level + 1, 4 * pixel.number + child))
            return
        width = 4 ** (FINEST - pixel.level)
        first = pixel.number * width
        if ranges and ranges[-1][1] + 1 == first:
            first = ranges.pop()[0]
        ranges.append((first, (pixel.number + 1) * width - 1))

    for base in range(12):
        visit(Pixel(0, base))
    return ranges

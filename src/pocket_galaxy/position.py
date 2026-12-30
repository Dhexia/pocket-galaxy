"""Positions on the sky, and the pixels of HEALPix."""

from math import acos, asin, cos, degrees, radians, sin
from typing import NamedTuple

from pocket_galaxy.fetch import Pixel


class Position(NamedTuple):
    """In degrees, on the axes of Gaia."""

    ra: float
    dec: float


def separation(a: Position, b: Position) -> float:
    """In degrees. The haversine formula stays exact for two positions that nearly touch."""
    north, east = radians(b.dec - a.dec), radians(b.ra - a.ra)
    half = (
        sin(north / 2) ** 2 + cos(radians(a.dec)) * cos(radians(b.dec)) * sin(east / 2) ** 2
    ) ** 0.5
    return degrees(2 * asin(min(1.0, half)))


def centre(pixel: Pixel) -> Position:
    """Section 4.1 of Gorski et al. 2005: arxiv.org/abs/astro-ph/0409513"""
    side = 2**pixel.level
    face, inside = divmod(pixel.number, side * side)
    # The even bits count the steps to the north-east, the odd bits those to the north-west.
    east = sum((inside >> 2 * bit & 1) << bit for bit in range(pixel.level))
    west = sum((inside >> 2 * bit + 1 & 1) << bit for bit in range(pixel.level))
    # Rings are numbered from the north pole. Around a pole, they hold fewer pixels.
    ring = (face // 4 + 2) * side - east - west - 1
    quarter = min(ring, side, 4 * side - ring)
    if quarter < side:
        height = 1 - quarter**2 / (3 * side**2)
        north = height if ring < side else -height
        shift = 0
    else:
        north = (2 * side - ring) * 2 / (3 * side)
        shift = (ring - side) % 2
    column = 2 * (face % 4) + (face // 4 != 1)
    place = (column * quarter + east - west + 1 + shift) // 2
    return Position(
        ra=(place - (shift + 1) / 2) * 90 / quarter % 360,
        dec=90 - degrees(acos(north)),
    )

"""A small catalogue for the engines, with the columns of the measurements."""

from pathlib import Path

import duckdb

from bench.engines import CONES
from pocket_galaxy.fetch import Pixel, region_pixel
from pocket_galaxy.position import centre


def write_catalogue(file: Path) -> None:
    """Sources on every edge of the rules, then a few thousand around each cone and over the sky."""
    middles = [region_pixel(name) for name in CONES]
    around = [
        # The pixels of level 9 around the middle, inside and outside the cone.
        (2 * pixel.number + 1) * 4 ** (29 - pixel.level) // 2 + step * 4**20 + 12_345
        for pixel in middles
        for step in range(-1500, 1500)
    ]
    sky = [number * 4**24 + 6_789 for number in range(0, 12 * 4**5, 3)]
    numbers = sorted({*around, *sky})
    positions = [(number, *centre(Pixel(29, number))) for number in numbers]
    duckdb.execute("CREATE OR REPLACE TABLE positions (healpix29 BIGINT, ra DOUBLE, dec DOUBLE)")
    duckdb.executemany("INSERT INTO positions VALUES (?, ?, ?)", positions)
    duckdb.execute(f"""
        COPY (
            SELECT
                1000 + 7 * k AS source_id, ra, dec, healpix29,
                -- Every 11th source has no parallax and no proper motion.
                if(k % 11 = 0, NULL, 0.5 + k % 97)::FLOAT AS parallax,
                if(k % 11 = 0, NULL, k % 40)::FLOAT AS parallax_over_error,
                -- 30 and 40 make exactly 50, which is not above 50.
                if(k % 11 = 0, NULL, [30, 30.001, -80, 1][1 + k % 4])::FLOAT AS pmra,
                if(k % 11 = 0, NULL, [40, 40, 5, 1][1 + k % 4])::FLOAT AS pmdec,
                -- The bounds of the slices, and the values just below them.
                [3, 10.999, 11, 12.999, 13, 13.499, 13.5, 20.499, 20.5, 21.7][1 + k % 10]::FLOAT
                    AS phot_g_mean_mag,
                if(k % 7 = 0, NULL, -0.5 + (k % 300) / 50)::FLOAT AS bp_rp,
                -- In single precision, 1.4 is a little below 1.4.
                if(k % 13 = 0, NULL, [1.0, 1.4, 1.5][1 + k % 3])::FLOAT AS ruwe,
                if(k % 2 = 0, NULL, 0.3)::FLOAT AS ag,
                if(k % 2 = 0, NULL, 0.2)::FLOAT AS ebpminrp,
                k % 11 <> 0 AND k % 40 > 10 AS known
            FROM (SELECT *, row_number() OVER (ORDER BY healpix29) AS k FROM positions)
            ORDER BY healpix29
        ) TO '{file}' (FORMAT parquet)
    """)

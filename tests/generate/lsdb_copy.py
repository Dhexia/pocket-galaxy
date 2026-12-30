"""Writes a small copy of the catalogue, laid out as LSDB does."""

from pathlib import Path

import duckdb

from pocket_galaxy.fetch import Pixel


def start(pixel: Pixel) -> int:
    return pixel.number << 2 * (29 - pixel.level)


def write_partition(root: Path, pixel: Pixel, rows: str) -> None:
    file = root / pixel.partition
    file.parent.mkdir(parents=True)
    duckdb.execute(f"""
        COPY (
            SELECT * FROM ({rows}) t(
                _healpix_29, source_id, parallax, parallax_over_error, tentative_parallax_bias,
                unreliable_astrometry, phot_g_mean_mag, bp_rp
            ) ORDER BY _healpix_29
        ) TO '{file}' (FORMAT parquet)
    """)
    with (root / "partition_info.csv").open("a") as listing:
        if listing.tell() == 0:
            listing.write("Norder,Npix\n")
        listing.write(f"{pixel.level},{pixel.number}\n")

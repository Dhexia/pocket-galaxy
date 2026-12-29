from pathlib import Path

import duckdb
import pytest

from pocket_galaxy.survey import (
    Region,
    bias_effect,
    check_order,
    limit_share,
    load_sources,
    tile_bytes,
    whole_sky,
)

# Level 9 pixels 0 to 3 are the four children of level 8 pixel 0.
CHILD = 4 ** (29 - 9)


def write_sources(path: Path, *sources: str) -> str:
    duckdb.sql(f"""
        COPY (
            SELECT healpix29, healpix29 AS _healpix_29, parallax, parallax_over_error,
                   tentative_parallax_bias, phot_g_mean_mag, bp_rp
            FROM (VALUES {", ".join(sources)})
            t(healpix29, parallax, parallax_over_error, tentative_parallax_bias, phot_g_mean_mag,
              bp_rp)
        ) TO '{path}' (FORMAT parquet)
    """)
    return str(path)


@pytest.mark.parametrize(
    ("name", "level", "pixel"), [("0010", 3, 4), ("A3", 1, 43), ("7003002", 6, 28866)]
)
def test_region_name_gives_its_pixel(name: str, level: int, pixel: int) -> None:
    region = Region(name, bytes=0)

    assert (region.level, region.pixel) == (level, pixel)


def test_sources_fall_in_their_distance_layer(tmp_path: Path) -> None:
    file = write_sources(
        tmp_path / "a.parquet",
        "(0, 20.0, 50.0, 0.0, 12.0, 1.0)",  # 50 pc, before the first boundary at 100 pc
        "(1, 5.0, 50.0, 0.0, 12.0, 1.0)",  # 200 pc, on the boundary of layer 2
        "(2, 0.01, 11.0, 0.0, 12.0, 1.0)",  # 100 kpc, beyond the last boundary
        "(3, 5.0, 10.0, 0.0, 12.0, 1.0)",  # ratio not above 10
        "(4, -5.0, -20.0, 0.0, 12.0, 1.0)",
        "(5, NULL, NULL, NULL, 12.0, NULL)",
        "(6, 0.1, 50.0, -0.06, 12.0, 1.0)",  # 10 kpc as published, 6.25 kpc once corrected
        "(7, 0.1, 50.0, NULL, 12.0, 1.0)",  # no correction available
        "(8, 0.1, 50.0, 0.2, 12.0, 1.0)",  # the correction leaves no positive parallax
    )
    with duckdb.connect() as db:
        load_sources(db, [file], level=8, pixel=0)
        layers = db.execute("SELECT layer FROM sources ORDER BY healpix29").fetchall()

    assert [layer for (layer,) in layers] == [0, 2, 14, 15, 15, 15, 12, 14, 14]


def test_sources_outside_the_region_are_left_out(tmp_path: Path) -> None:
    file = write_sources(
        tmp_path / "a.parquet",
        "(0, 5.0, 50.0, 0.0, 12.0, 1.0)",
        f"({4 * CHILD}, 5.0, 50.0, 0.0, 12.0, 1.0)",
    )
    with duckdb.connect() as db:
        load_sources(db, [file], level=8, pixel=0)

        assert db.execute("SELECT count(*) FROM sources").fetchone() == (1,)


def test_bias_effect_covers_known_distances_only(tmp_path: Path) -> None:
    file = write_sources(
        tmp_path / "a.parquet",
        "(0, 1.0, 50.0, -0.25, 12.0, 1.0)",  # 1,000 pc as published, 800 pc once corrected
        "(1, 1.0, 50.0, NULL, 12.0, 1.0)",
        "(2, 1.0, 5.0, -1.0, 12.0, 1.0)",
    )
    with duckdb.connect() as db:
        load_sources(db, [file], level=8, pixel=0)

        assert bias_effect(db) == pytest.approx((0.5, 0.2))


def test_limit_magnitude_needs_twenty_sources_on_both_sides(tmp_path: Path) -> None:
    def pixel(child: int, bright: int, faint: int) -> list[str]:
        known = [f"({child * CHILD}, 5.0, 50.0, 0.0, 14.2, 1.0)"] * bright
        unknown = [f"({child * CHILD}, 0.1, 1.0, 0.0, 19.2, 1.0)"] * faint
        return known + unknown

    file = write_sources(
        tmp_path / "a.parquet", *pixel(0, 20, 20), *pixel(1, 19, 20), *pixel(2, 20, 19)
    )
    with duckdb.connect() as db:
        load_sources(db, [file], level=8, pixel=0)

        assert limit_share(db, region_level=8, level=9) == 0.25


def test_tiles_weigh_their_files(tmp_path: Path) -> None:
    file = write_sources(tmp_path / "a.parquet", "(0, 5.0, 50.0, 0.0, 12.0, 1.0)")
    with duckdb.connect() as db:
        load_sources(db, [file], level=8, pixel=0)
        weight = tile_bytes(db, "journey", level=9, encoding="parquet", folder=tmp_path / "tiles")

    [tile] = (tmp_path / "tiles").rglob("*.parquet")
    assert weight == tile.stat().st_size
    assert duckdb.execute(f"SELECT count(*) FROM '{tile}'").fetchall() == [(1,)]


def test_whole_sky_follows_the_density_of_each_region() -> None:
    sparse, dense = Region("00", bytes=100), Region("01", bytes=300)
    halfway = Region("02", bytes=200)

    weight = whole_sky([sparse, dense, halfway], {sparse: 10.0, dense: 30.0}, level=2)

    # Four level 2 pixels in each region. Halfway sits between 10 and 30 bytes per pixel.
    assert 4 * (10 + 30 + 20) < weight < 4 * (10 + 30 + 30)


def test_order_check_counts_the_rows_that_go_back(tmp_path: Path) -> None:
    row = "({}, 5.0, 50.0, 0.0, 12.0, 1.0)"
    in_order = write_sources(tmp_path / "a.parquet", *(row.format(i) for i in (1, 2, 2, 9)))
    shuffled = write_sources(tmp_path / "b.parquet", *(row.format(i) for i in (1, 9, 2, 3)))

    assert check_order(in_order) == (4, 0, 0)
    assert check_order(shuffled) == (4, 1, 0)

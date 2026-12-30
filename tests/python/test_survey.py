from pathlib import Path

import duckdb
import pytest

from pocket_galaxy.database import connect
from pocket_galaxy.survey import (
    KnownDistances,
    Region,
    append_tile,
    check_order,
    known_distances,
    limit_share,
    load_sources,
    sky_share_below,
    tile_bytes,
    whole_sky,
)

# Level 9 pixels 0 to 3 are the four children of level 8 pixel 0.
CHILD = 4 ** (29 - 9)


def write_sources(
    path: Path, *sources: str, ruwe: str = "1.0", origin: str = "'all_source_astrometry'"
) -> str:
    duckdb.sql(f"""
        COPY (
            SELECT healpix29, healpix29 AS _healpix_29, parallax, parallax_over_error,
                   tentative_parallax_bias, phot_g_mean_mag, bp_rp, unreliable_astrometry,
                   {ruwe} AS ruwe, {origin} AS astrometry_origin
            FROM (VALUES {", ".join(sources)})
            t(healpix29, parallax, parallax_over_error, tentative_parallax_bias, phot_g_mean_mag,
              bp_rp, unreliable_astrometry)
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
        "(0, 20.0, 50.0, 0.0, 12.0, 1.0, false)",  # 50 pc, before the first boundary at 100 pc
        "(1, 5.0, 50.0, 0.0, 12.0, 1.0, false)",  # 200 pc, on the boundary of layer 2
        "(2, 0.01, 11.0, 0.0, 12.0, 1.0, false)",  # 100 kpc, beyond the last boundary
        "(3, 5.0, 10.0, 0.0, 12.0, 1.0, false)",  # ratio not above 10
        "(4, -5.0, -20.0, 0.0, 12.0, 1.0, false)",
        "(5, NULL, NULL, NULL, 12.0, NULL, NULL)",
        "(6, 0.1, 50.0, -0.06, 12.0, 1.0, false)",  # 10 kpc as published, 6.25 kpc once corrected
        "(7, 0.1, 50.0, NULL, 12.0, 1.0, false)",  # no bias published
        "(8, 0.1, 50.0, 0.2, 12.0, 1.0, false)",  # the correction leaves no positive parallax
        "(9, 5.0, 50.0, 0.0, 12.0, 1.0, true)",  # flagged as unreliable
        "(10, 5.0, 50.0, 0.0, 12.0, 1.0, NULL)",  # binary solutions carry no flag
    )
    with connect() as db:
        load_sources(db, [file], level=8, pixel=0)
        layers = db.execute("SELECT layer FROM sources ORDER BY healpix29").fetchall()

    assert [layer for (layer,) in layers] == [0, 2, 14, 15, 15, 15, 12, 15, 14, 15, 2]


def test_sources_outside_the_region_are_left_out(tmp_path: Path) -> None:
    file = write_sources(
        tmp_path / "a.parquet",
        "(0, 5.0, 50.0, 0.0, 12.0, 1.0, false)",
        f"({4 * CHILD}, 5.0, 50.0, 0.0, 12.0, 1.0, false)",
    )
    with connect() as db:
        load_sources(db, [file], level=8, pixel=0)

        assert db.execute("SELECT count(*) FROM sources").fetchone() == (1,)


def test_known_distances_are_compared_with_the_usual_cuts(tmp_path: Path) -> None:
    file = write_sources(
        tmp_path / "a.parquet",
        "(0, 12.0, 50.0, -3.0, 12.0, 1.0, false)",  # 83 pc as published, 67 pc once corrected
        "(1, 12.0, 50.0, NULL, 12.0, 1.0, false)",
        "(2, 12.0, 50.0, -3.0, 12.0, 1.0, true)",
        "(3, 1.0, 50.0, -0.25, 12.0, 1.0, false)",
        "(4, 12.0, 5.0, -3.0, 12.0, 1.0, false)",
        "(5, -1.0, -50.0, -3.0, 12.0, 1.0, false)",  # as precise as the others, and false
        ruwe="if(healpix29 = 1, NULL, 1.0)",
        origin="if(healpix29 = 1, 'crowded_field_source', 'all_source_astrometry')",
    )
    with connect() as db:
        load_sources(db, [file], level=8, pixel=0)

        # Of the four sources above the cut, two are dropped. Three seem closer than 100 pc, one is.
        assert known_distances(db) == pytest.approx(
            KnownDistances(
                special_mode_share=1 / 6,
                known_share=2 / 6,
                dropped_share=2 / 4,
                within_100_pc_cut_alone=3,
                within_100_pc_cut_and_ruwe=2,
                within_100_pc=1,
                negative_per_known=1 / 2,
                bias_effect=0.2,
            )
        )


def test_limit_magnitude_needs_twenty_sources_on_both_sides(tmp_path: Path) -> None:
    def pixel(child: int, bright: int, faint: int) -> list[str]:
        known = [f"({child * CHILD}, 5.0, 50.0, 0.0, 14.2, 1.0, false)"] * bright
        unknown = [f"({child * CHILD}, 0.1, 1.0, 0.0, 19.2, 1.0, false)"] * faint
        return known + unknown

    file = write_sources(
        tmp_path / "a.parquet", *pixel(0, 20, 20), *pixel(1, 19, 20), *pixel(2, 20, 19)
    )
    with connect() as db:
        load_sources(db, [file], level=8, pixel=0)

        assert limit_share(db, region_level=8, level=9, coarsest=9) == 0.25
        # The parent holds 59 bright and 59 faint sources, enough for its three children.
        assert limit_share(db, region_level=8, level=9, coarsest=8) == 0.75


def test_tiles_weigh_their_files(tmp_path: Path) -> None:
    file = write_sources(tmp_path / "a.parquet", "(0, 5.0, 50.0, 0.0, 12.0, 1.0, false)")
    with connect() as db:
        load_sources(db, [file], level=8, pixel=0)
        weight = tile_bytes(db, "journey", level=9, encoding="parquet", folder=tmp_path / "tiles")

    [tile] = (tmp_path / "tiles").rglob("*.parquet")
    assert weight == tile.stat().st_size
    assert duckdb.execute(f"SELECT count(*) FROM '{tile}'").fetchall() == [(1,)]


def test_tiles_of_several_partitions_add_up(tmp_path: Path) -> None:
    first = write_sources(tmp_path / "a.parquet", "(0, 5.0, 50.0, 0.0, 12.0, 1.0, false)")
    second = write_sources(
        tmp_path / "b.parquet", f"({4 * CHILD}, 5.0, 50.0, 0.0, 12.0, 1.0, false)"
    )
    with connect() as db:
        for pixel, file in enumerate((first, second)):
            load_sources(db, [file], level=8, pixel=pixel)
            append_tile(db, "journey", level=8)

        assert db.execute("SELECT pixel FROM journey_8 ORDER BY pixel").fetchall() == [(0,), (1,)]


def test_sky_share_counts_area_not_regions() -> None:
    large, small, dense = Region("0", bytes=16), Region("10", bytes=8), Region("11", bytes=80)

    # Bytes per area: 16, 32 and 320. A level 0 pixel covers as much sky as four level 1 pixels.
    assert sky_share_below([large, small, dense], small) == pytest.approx(4 / 6)


def test_whole_sky_follows_the_density_of_each_region() -> None:
    sparse, dense = Region("00", bytes=100), Region("01", bytes=300)
    halfway = Region("02", bytes=200)

    weight = whole_sky([sparse, dense, halfway], {sparse: 10.0, dense: 30.0}, level=2)

    # Four level 2 pixels in each region. Halfway sits between 10 and 30 bytes per pixel.
    assert 4 * (10 + 30 + 20) < weight < 4 * (10 + 30 + 30)


def test_order_check_counts_the_rows_that_go_back(tmp_path: Path) -> None:
    row = "({}, 5.0, 50.0, 0.0, 12.0, 1.0, false)"
    in_order = write_sources(tmp_path / "a.parquet", *(row.format(i) for i in (1, 2, 2, 9)))
    shuffled = write_sources(tmp_path / "b.parquet", *(row.format(i) for i in (1, 9, 2, 3)))

    assert check_order(in_order) == (4, 0, 0)
    assert check_order(shuffled) == (4, 1, 0)

from collections.abc import Mapping
from math import log10
from pathlib import Path

import duckdb
import pytest

from pocket_galaxy.hr import (
    SUN_COLOR,
    SUN_MAGNITUDE,
    SUN_TEMPERATURE,
    count_observed,
    count_physical,
    draw_comparison,
    draw_observed,
    draw_physical,
    star_color,
)

# At 100 parsecs, a source looks 5 magnitudes fainter than its absolute magnitude.
SUN: dict[str, object] = {
    "parallax": 10.0,
    "parallax_over_error": 50.0,
    "tentative_parallax_bias": 0.0,
    "unreliable_astrometry": False,
    "phot_g_mean_mag": SUN_MAGNITUDE + 5,
    "bp_rp": SUN_COLOR,
    "ag": 0.0,
    "ebpminrp": 0.0,
    "teff": SUN_TEMPERATURE,
    "ruwe": 1.0,
}


def write_sources(folder: Path, *changes: Mapping[str, object]) -> list[str]:
    rows = [{**SUN, **change} for change in changes]
    columns = ", ".join(f"unnest(${name}) AS {name}" for name in SUN)
    values = {name: [row[name] for row in rows] for name in SUN}
    file = str(folder / "sources.parquet")
    duckdb.execute(f"COPY (SELECT {columns}) TO '{file}' (FORMAT parquet)", values)
    return [file]


def test_the_sun_at_100_parsecs_falls_on_the_sun(tmp_path: Path) -> None:
    files = write_sources(tmp_path, {})

    [(color, magnitude, _)] = count_observed(files)
    [(log_temperature, log_luminosity, _)] = count_physical(files)

    assert color == pytest.approx(SUN_COLOR, abs=0.02)
    assert magnitude == pytest.approx(SUN_MAGNITUDE, abs=0.05)
    assert log_temperature == pytest.approx(log10(SUN_TEMPERATURE), abs=0.004)
    assert log_luminosity == pytest.approx(0, abs=0.025)


def test_the_bias_is_subtracted_from_the_parallax(tmp_path: Path) -> None:
    files = write_sources(tmp_path, {"parallax": 8.0, "tentative_parallax_bias": -2.0})

    [(_, magnitude, _)] = count_observed(files)

    assert magnitude == pytest.approx(SUN_MAGNITUDE, abs=0.05)


def test_dust_makes_a_source_fainter_and_redder(tmp_path: Path) -> None:
    dusty = {"phot_g_mean_mag": SUN_MAGNITUDE + 7, "ag": 2.0, "bp_rp": 1.818, "ebpminrp": 1.0}
    files = write_sources(tmp_path, dusty)

    [(color, magnitude, _)] = count_observed(files, dust_corrected=True)
    [(_, log_luminosity, _)] = count_physical(files)

    assert color == pytest.approx(SUN_COLOR, abs=0.02)
    assert magnitude == pytest.approx(SUN_MAGNITUDE, abs=0.05)
    assert log_luminosity == pytest.approx(0, abs=0.025)


@pytest.mark.parametrize(
    "change",
    [
        {"parallax": -3.0, "parallax_over_error": -20.0},
        {"parallax": None, "parallax_over_error": None},
        {"parallax_over_error": 10.0},
        {"unreliable_astrometry": True},
        {"tentative_parallax_bias": None},
    ],
    ids=["negative", "no parallax", "at the threshold", "unreliable", "no bias"],
)
def test_sources_without_a_known_distance_are_left_out(
    tmp_path: Path, change: dict[str, object]
) -> None:
    files = write_sources(tmp_path, {}, change)

    assert sum(count for *_, count in count_observed(files)) == 1
    assert sum(count for *_, count in count_physical(files)) == 1


def test_each_view_needs_its_own_columns(tmp_path: Path) -> None:
    files = write_sources(tmp_path, {}, {"bp_rp": None}, {"teff": None}, {"ag": None})

    assert sum(count for *_, count in count_observed(files)) == 3
    assert sum(count for *_, count in count_observed(files, dust_corrected=True)) == 2
    assert sum(count for *_, count in count_physical(files)) == 2


def test_the_ruwe_cut_also_drops_sources_without_ruwe(tmp_path: Path) -> None:
    files = write_sources(tmp_path, {}, {"ruwe": 1.4}, {"ruwe": None})

    assert sum(count for *_, count in count_observed(files, max_ruwe=1.4)) == 1


def test_cool_stars_are_red_and_hot_stars_are_blue() -> None:
    cool, sun_like, hot = star_color(3_000), star_color(6_500), star_color(20_000)

    assert cool[0] == pytest.approx(1) and cool[0] > cool[1] > cool[2]
    assert min(sun_like) > 0.9
    assert hot[2] == pytest.approx(1) and hot[2] > hot[1] > hot[0]


def test_the_three_figures_are_drawn(tmp_path: Path) -> None:
    files = write_sources(tmp_path, {}, {"teff": 4_000.0})
    observed = count_observed(files)

    draw_observed(observed, tmp_path / "observed.png")
    draw_comparison({"One": observed, "Two": observed}, tmp_path / "comparison.png")
    draw_physical(count_physical(files), tmp_path / "physical.png")

    assert len(list(tmp_path.glob("*.png"))) == 3

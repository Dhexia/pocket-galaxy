from pathlib import Path

import duckdb
import pytest

from pocket_galaxy.fetch import Pixel
from pocket_galaxy.survey.layers import layer_shares

# Layer 2 goes from 141 to 200 parsecs, so its parallaxes go from 5 to 7.071 mas.
NEAR_EDGE, FAR_EDGE = 1000 / (100 * 2**0.5), 5.0
MIDDLE, HALF = (NEAR_EDGE + FAR_EDGE) / 2, (NEAR_EDGE - FAR_EDGE) / 2


def write_source(path: Path, parallax: float, error: float, bias: float = 0.0) -> list[str]:
    duckdb.execute(f"""
        COPY (
            SELECT 0::BIGINT AS healpix29, {parallax}::DOUBLE AS parallax,
                   {parallax / error}::DOUBLE AS parallax_over_error,
                   {bias}::DOUBLE AS tentative_parallax_bias,
                   false AS unreliable_astrometry
        ) TO '{path}' (FORMAT parquet)
    """)
    return [str(path)]


def test_a_source_two_errors_from_both_edges_stays_in_95_percent_of_cases(tmp_path: Path) -> None:
    files = write_source(tmp_path / "a.parquet", MIDDLE, HALF / 2)

    shares = layer_shares(files, Pixel(8, 0))

    assert shares.sources == 1
    assert shares.same_layer == pytest.approx(0.9545, abs=1e-4)
    assert shares.one_layer_off == pytest.approx(0.0455, abs=1e-4)


def test_errors_that_are_too_small_leave_fewer_sources_in_their_layer(tmp_path: Path) -> None:
    files = write_source(tmp_path / "a.parquet", MIDDLE, HALF / 2.6)

    shares = layer_shares(files, Pixel(8, 0))

    # The edges are 2.6 published errors away, so two real ones if they are 1.3 times too small.
    assert shares.same_layer_if_larger_errors == pytest.approx(0.9545, abs=1e-4)


def test_a_source_on_an_edge_is_in_either_layer(tmp_path: Path) -> None:
    files = write_source(tmp_path / "a.parquet", FAR_EDGE, 0.01)

    shares = layer_shares(files, Pixel(8, 0))

    assert (shares.same_layer, shares.one_layer_off) == pytest.approx((0.5, 0.5))


def test_the_bias_moves_the_source_not_its_error(tmp_path: Path) -> None:
    files = write_source(tmp_path / "a.parquet", MIDDLE + 1, HALF / 2, bias=1.0)

    shares = layer_shares(files, Pixel(8, 0))

    assert shares.same_layer == pytest.approx(0.9545, abs=1e-4)
    assert shares.median_distance_error == pytest.approx(HALF / 2 / MIDDLE)


@pytest.mark.parametrize("parallax", [1000.0, 0.002], ids=["first layer", "last layer"])
def test_the_first_and_last_layers_have_no_outer_edge(tmp_path: Path, parallax: float) -> None:
    files = write_source(tmp_path / "a.parquet", parallax, parallax / 11)

    assert layer_shares(files, Pixel(8, 0)).same_layer == pytest.approx(1)


def test_the_three_shares_add_up(tmp_path: Path) -> None:
    files = write_source(tmp_path / "a.parquet", 0.7, 0.069)

    shares = layer_shares(files, Pixel(8, 0))

    assert shares.same_layer + shares.one_layer_off + shares.further == pytest.approx(1)
    assert 0 < shares.further < shares.one_layer_off < shares.same_layer

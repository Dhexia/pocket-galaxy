from pathlib import Path

import duckdb
import pytest

from pocket_galaxy.hr import count_by_color_and_magnitude


def write_sources(path: Path, *sources: str) -> str:
    duckdb.sql(f"""
        COPY (
            SELECT * FROM (VALUES {", ".join(sources)})
            t(parallax, parallax_over_error, phot_g_mean_mag, bp_rp)
        ) TO '{path}' (FORMAT parquet)
    """)
    return str(path)


def test_absolute_magnitude_at_100_parsecs(tmp_path: Path) -> None:
    file = write_sources(tmp_path / "a.parquet", "(10.0, 50.0, 15.0, 1.0)")

    [(color, magnitude, count)] = count_by_color_and_magnitude([file])

    assert color == pytest.approx(1.0, abs=0.02)
    assert magnitude == pytest.approx(10.0, abs=0.05)
    assert count == 1


@pytest.mark.parametrize(
    "source",
    [
        "(-3.0, -20.0, 15.0, 1.0)",
        "(0.0, 0.0, 15.0, 1.0)",
        "(NULL, NULL, 15.0, 1.0)",
        "(10.0, 10.0, 15.0, 1.0)",
        "(10.0, 50.0, 15.0, NULL)",
    ],
    ids=["negative", "zero", "no parallax", "at the threshold", "no color"],
)
def test_sources_without_a_usable_distance_or_color_are_left_out(
    tmp_path: Path, source: str
) -> None:
    file = write_sources(tmp_path / "a.parquet", "(10.0, 50.0, 15.0, 1.0)", source)

    assert sum(count for *_, count in count_by_color_and_magnitude([file])) == 1

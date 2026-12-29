import sys
from pathlib import Path

import duckdb
from matplotlib.colors import LogNorm
from matplotlib.figure import Figure

from pocket_galaxy.fetch import SQL


def count_by_color_and_magnitude(files: list[str]) -> list[tuple[float, float, int]]:
    query = (SQL / "hr_diagram.sql").read_text()
    with duckdb.connect() as db:
        return db.execute(query, {"files": files}).fetchall()


def draw(counts: list[tuple[float, float, int]], output: Path) -> None:
    colors, magnitudes, weights = zip(*counts, strict=True)
    figure = Figure(figsize=(6, 7), layout="constrained")
    axes = figure.subplots()
    *_, image = axes.hist2d(
        colors,
        magnitudes,
        bins=(300, 440),
        range=((-1, 5), (-5, 17)),
        weights=weights,
        norm=LogNorm(),
        cmap="magma",
    )
    axes.invert_yaxis()
    axes.set_xlabel("BP - RP (mag)")
    axes.set_ylabel("Absolute G magnitude, no extinction correction")
    axes.set_title(f"{sum(weights):,} sources with parallax_over_error > 10", fontsize=11)
    figure.colorbar(image, label="Sources per bin")
    figure.text(0.99, 0.005, "ESA/Gaia/DPAC, CC BY-NC 3.0 IGO", ha="right", fontsize=7)
    figure.savefig(output, dpi=150)


if __name__ == "__main__":
    *sources, image_path = sys.argv[1:]
    draw(count_by_color_and_magnitude(sources), Path(image_path))

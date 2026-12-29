"""How often the error on the parallax puts a source in the wrong distance layer."""

import sys
from math import inf
from pathlib import Path
from statistics import NormalDist, fmean, median
from typing import NamedTuple

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import GAIA_SOURCE, Pixel, read_file_list, region_pixel
from pocket_galaxy.survey.survey import REGIONS, write_csv

SQL = Path(__file__).parent


class LayerShares(NamedTuple):
    sources: int
    median_distance_error: float
    same_layer: float
    one_layer_off: float
    further: float


def layer_shares(files: list[str], pixel: Pixel) -> LayerShares:
    query = (SQL / "layer_errors.sql").read_text()
    with connect() as db:
        [(bounds,)] = db.sql("SELECT layer_bounds()").fetchall()
        parameters = {"files": files, "level": pixel.level, "pixel": pixel.number}
        sources = db.execute(query, parameters).fetchall()

    # Layer k holds the parallaxes between edges k + 1 and k: a far source has a small parallax.
    edges = [inf, *(1000 / bound for bound in bounds), -inf]
    last = len(edges) - 2
    same, near = [], []
    for layer, parallax, error in sources:
        below = NormalDist(parallax, error).cdf
        same.append(below(edges[layer]) - below(edges[layer + 1]))
        near.append(below(edges[max(0, layer - 1)]) - below(edges[min(last, layer + 1) + 1]))

    # By the derivative of 1000 / parallax, the distance has the relative error of the parallax.
    relative_errors = [error / parallax for _, parallax, error in sources]
    return LayerShares(
        sources=len(sources),
        median_distance_error=median(relative_errors),
        same_layer=fmean(same),
        one_layer_off=fmean(near) - fmean(same),
        further=1 - fmean(near),
    )


def survey_layers(output: Path) -> None:
    listing = read_file_list(GAIA_SOURCE + "_data_file_sizes.txt")
    rows: list[tuple[object, ...]] = []
    for region in REGIONS:
        files = [GAIA_SOURCE + file.path for file in listing if f"region={region}/" in file.path]
        sources, *shares = layer_shares(files, region_pixel(region))
        rows.append((region, sources, *(round(share, 6) for share in shares)))
    write_csv(output, ("region", *LayerShares._fields), rows)


if __name__ == "__main__":
    survey_layers(Path(sys.argv[1]))

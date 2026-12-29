from math import log10
from pathlib import Path

from matplotlib.axes import Axes
from matplotlib.colors import LinearSegmentedColormap, LogNorm
from matplotlib.figure import Figure
from matplotlib.layout_engine import ConstrainedLayoutEngine

from pocket_galaxy.database import connect
from pocket_galaxy.hr.star_color import star_color

SQL = Path(__file__).parent
# G and BP - RP: Creevey et al., arxiv.org/abs/2206.05870. Kelvins: arxiv.org/abs/1510.07674
SUN_MAGNITUDE, SUN_COLOR, SUN_TEMPERATURE = 4.66, 0.818, 5772
# Coolest and hottest temperature of each class: en.wikipedia.org/wiki/Stellar_classification
CLASSES = {
    "O": (33_000, 45_000),
    "B": (10_000, 33_000),
    "A": (7_300, 10_000),
    "F": (6_000, 7_300),
    "G": (5_300, 6_000),
    "K": (3_900, 5_300),
    "M": (2_300, 3_900),
}
CREDIT = "ESA/Gaia/DPAC, CC BY-NC 3.0 IGO"
NIGHT, INK, QUIET = "#090a12", "#e9e9ee", "#b9bac6"

Counts = list[tuple[float, float, int]]


def count_observed(
    files: list[str], dust_corrected: bool = False, max_ruwe: float | None = None
) -> Counts:
    query = (SQL / "observed.sql").read_text()
    parameters = {"files": files, "dust_corrected": dust_corrected, "max_ruwe": max_ruwe}
    with connect() as db:
        return db.execute(query, parameters).fetchall()


def count_physical(files: list[str]) -> Counts:
    query = (SQL / "physical.sql").read_text()
    with connect() as db:
        return db.execute(query, {"files": files, "sun_magnitude": SUN_MAGNITUDE}).fetchall()


def new_figure(width: float, height: float, background: str, ink: str) -> Figure:
    layout = ConstrainedLayoutEngine(rect=(0, 0.022, 1, 0.978))  # leaves room for the credit
    figure = Figure(figsize=(width, height), layout=layout, facecolor=background)
    figure.text(0.99, 0.005, CREDIT, ha="right", fontsize=7, color=ink)
    return figure


def mark_sun(axes: Axes, x: float, y: float, color: str, offset: tuple[float, float]) -> None:
    axes.plot(x, y, "o", ms=11, mfc="none", mec=color, mew=1.6)
    axes.plot(x, y, "o", ms=2.6, color=color)
    axes.annotate(
        "Sun",
        (x, y),
        offset,
        textcoords="offset points",
        ha="center",
        va="center",
        color=color,
        fontsize=11,
        fontweight="bold",
        arrowprops={"arrowstyle": "-", "color": color, "lw": 0.9, "shrinkB": 6},
    )


def plot_observed(axes: Axes, counts: Counts, brightest: int) -> None:
    colors, magnitudes, weights = zip(*counts, strict=True)
    axes.hist2d(
        colors,
        magnitudes,
        bins=(300, 440),
        range=((-1, 5), (-5, 17)),
        weights=weights,
        norm=LogNorm(1, brightest),
        cmap="magma",
    )
    axes.invert_yaxis()
    axes.set_xlabel("BP - RP (mag)")


def draw_observed(counts: Counts, output: Path) -> None:
    figure = new_figure(6, 7, "white", "black")
    axes = figure.subplots()
    plot_observed(axes, counts, max(count for *_, count in counts))
    axes.set_ylabel("Absolute G magnitude, no dust correction")
    axes.set_title(f"{sum(count for *_, count in counts):,} sources with a known distance")
    for name, x, y in (
        ("Main sequence", 3, 7.6),
        ("Giants", 2.35, 0.4),
        ("White dwarfs", -0.9, 15.1),
    ):
        axes.text(x, y, name, color="#444444")
    mark_sun(axes, SUN_COLOR, SUN_MAGNITUDE, "#0a6b2d", (-58, 0))
    figure.colorbar(axes.collections[0], label="Sources per bin")
    figure.savefig(output, dpi=150)


def draw_comparison(panels: dict[str, Counts], output: Path) -> None:
    figure = new_figure(4 * len(panels), 5.4, "white", "black")
    brightest = max(count for counts in panels.values() for *_, count in counts)
    row = figure.subplots(1, len(panels), sharey=True, squeeze=False)[0]
    for axes, (name, counts) in zip(row, panels.items(), strict=True):
        plot_observed(axes, counts, brightest)
        axes.set_title(f"{name}\n{sum(count for *_, count in counts):,} sources", fontsize=11)
        mark_sun(axes, SUN_COLOR, SUN_MAGNITUDE, "#0a6b2d", (-40, 0))
    row[0].set_ylim(17, -5)
    row[0].set_ylabel("Absolute G magnitude")
    figure.colorbar(row[0].collections[0], ax=list(row), label="Sources per bin")
    figure.savefig(output, dpi=150)


def draw_physical(counts: Counts, output: Path) -> None:
    log_temperatures, log_luminosities, weights = zip(*counts, strict=True)
    coolest, hottest, faintest, brightest = 3.36, 4.656, -5, 4
    columns = round((hottest - coolest) / 0.004)
    colors = [[star_color(10 ** (coolest + 0.004 * (k + 0.5))) for k in range(columns)]]

    figure = new_figure(6, 7, NIGHT, QUIET)
    band, axes = figure.subplots(2, 1, height_ratios=(1, 22), sharex=True)
    band.imshow(colors, aspect="auto", extent=(coolest, hottest, 0, 1))
    axes.imshow(colors, aspect="auto", extent=(coolest, hottest, faintest, brightest))
    # The colours cover the whole plot, under a veil that is thinner where there are more sources.
    veil = LinearSegmentedColormap.from_list("veil", [(NIGHT, 0.58), (NIGHT, 0.0)])
    axes.hist2d(
        log_temperatures,
        log_luminosities,
        bins=(columns, 360),
        range=((coolest, hottest), (faintest, brightest)),
        weights=weights,
        norm=LogNorm(),
        cmap=veil.with_extremes(bad=NIGHT),
    )

    for name, (cold, hot) in CLASSES.items():
        band.text(log10(cold * hot) / 2, 0.47, name, ha="center", va="center", fontweight="bold")
        band.axvline(log10(cold), color="black", lw=0.8)
        axes.axvline(log10(cold), color="white", lw=0.8, alpha=0.13)
    axes.axhline(0, color="white", lw=0.8, alpha=0.13)
    mark_sun(axes, log10(SUN_TEMPERATURE), 0, "white", (-62, 26))
    for text, kelvin, y, side in (
        ("Main sequence", 2_330, -0.3, "right"),
        ("Giants", 3_150, 1.9, "center"),
        ("White dwarfs\n(the model does not apply)", 7_000, -2.95, "right"),
        ("Below 3,000 K,\nanother model", 2_330, -4.6, "right"),
    ):
        axes.text(log10(kelvin), y, text, ha=side, va="center", color=QUIET, fontsize=9)

    ticks = (30_000, 20_000, 10_000, 7_000, 5_000, 3_500, 2_500)
    axes.set_xticks([log10(tick) for tick in ticks], [f"{tick:,}" for tick in ticks])
    powers = range(faintest, brightest + 1)
    axes.set_yticks(powers, [f"{10**k:,}" if k >= 0 else f"1/{10**-k:,}" for k in powers])
    axes.set_xlim(hottest, coolest)
    axes.set_xlabel(
        "Temperature (K), from the Gaia models. Star colours are exaggerated.", color=INK
    )
    axes.set_ylabel("Luminosity in the G band (Sun = 1), corrected for dust", color=INK)
    band.set_title(f"{sum(weights):,} sources with a known distance and temperature", color=INK)
    band.set_yticks([])
    band.tick_params(bottom=False, labelbottom=False)
    axes.tick_params(colors=INK)
    for part in (band, axes):
        part.spines[:].set_color("#4a4c5c")
    figure.savefig(output, dpi=150)

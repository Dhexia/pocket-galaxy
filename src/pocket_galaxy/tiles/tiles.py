import json
from importlib.metadata import version
from pathlib import Path

import duckdb

from pocket_galaxy.database import RULES, connect
from pocket_galaxy.fetch import (
    Pixel,
    fetch_partition,
    read_partitions,
)

SQL = Path(__file__).parent
LEVELS = {"journey": (6, 8, 10), "science": (6, 8)}
# A tile holds 4 ** 6 pixels, so it is itself a pixel, six levels up.
TILE_DEPTH = 6
# The sources drawn one by one: a position is 0.4 arcsec wide, and a tile 1.8 degrees.
POINTS = {"tile_level": 5, "level": 19}
# A bound of the slices, which count these sources too. One magnitude more would pass the 1 GB of a
# site on GitHub Pages.
FAINTEST = 16.5
# The 3D view reads its sources in samples of the whole sky: one is already an image, and the others
# refine it. Its faintest magnitude is another bound of the slices.
SPACE_SAMPLES = 32
SPACE_FAINTEST = 14.0


def write_query(
    db: duckdb.DuckDBPyConnection, name: str, parameters: dict[str, object], target: Path
) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    draft = target.with_suffix(".tmp")
    query = (SQL / f"{name}.sql").read_text().rstrip(";\n")
    # Version 2 of the format stores the gaps between sorted integers.
    form = "FORMAT parquet, COMPRESSION zstd, PARQUET_VERSION v2"
    db.execute(f"COPY ({query}) TO $draft ({form})", {**parameters, "draft": str(draft)})
    draft.replace(target)


def check_rules(work: Path) -> None:
    """Keep the queries next to the counts they make, and refuse the counts of other queries."""
    names = (*LEVELS, "bright", "points")
    counts = [(SQL / f"{name}_counts.sql").read_text() for name in names]
    limits = f"-- Levels: {LEVELS}, sources of level {POINTS['level']} up to G = {FAINTEST}"
    queries = "\n".join([limits, RULES, *counts])
    record = work / "queries.sql"
    if not record.exists():
        work.mkdir(parents=True, exist_ok=True)
        record.write_text(queries)
    if record.read_text() != queries:
        raise ValueError(f"{work} holds counts made with other rules. Delete it to count again")


def count_partition(source: str, pixel: Pixel, work: Path) -> None:
    """Count a partition at the finest levels, and keep no copy of the catalogue."""
    queries: dict[str, dict[str, object]] = {
        **{view: {"level": levels[-1]} for view, levels in LEVELS.items()},
        "bright": {},
        "points": {"level": POINTS["level"], "faintest": FAINTEST},
    }
    targets = {name: work / name / pixel.partition for name in queries}
    if all(target.exists() for target in targets.values()):
        return
    copy = fetch_partition(source, pixel, work / "catalogue")
    with connect() as db:
        for name, parameters in queries.items():
            write_query(db, f"{name}_counts", {"file": str(copy), **parameters}, targets[name])
    copy.unlink()


def write_tiles(
    db: duckdb.DuckDBPyConnection,
    name: str,
    counts: dict[Pixel, str],
    tile_level: int,
    parameters: dict[str, object],
    folder: Path,
) -> None:
    """Write each tile from the counts of the partitions it overlaps, and no other."""
    for number in range(12 * 4**tile_level):
        tile = Pixel(tile_level, number)
        target = folder / f"{number}.parquet"
        files = [file for pixel, file in counts.items() if pixel.overlaps(tile)]
        if files:
            write_query(db, name, {**parameters, "files": files, "tile": number}, target)
        else:
            target.unlink(missing_ok=True)  # from an earlier list of partitions


def add_up(db: duckdb.DuckDBPyConnection, folder: Path, columns: str) -> list[int]:
    tiles = db.read_parquet(f"{folder}/*.parquet")
    [sums] = tiles.aggregate(f"sum(COLUMNS('{columns}'))").fetchall()
    return [int(number) for number in sums]


def count_brighter(db: duckdb.DuckDBPyConnection, site: Path, columns: str, faintest: float) -> int:
    """Add up the slices of the science tiles down to one of their bounds."""
    [(bounds,)] = db.sql("SELECT slice_bounds()").fetchall()
    return sum(add_up(db, site / "science/6", columns)[: bounds.index(faintest) + 1])


def weigh(folder: Path) -> int:
    return sum(file.stat().st_size for file in folder.glob("*.parquet"))


def write_points(db: duckdb.DuckDBPyConnection, counts: dict[Pixel, str], site: Path) -> None:
    """Write the sources drawn one by one, as many as the science tiles count."""
    folder = site / "points"
    write_tiles(db, "points", counts, POINTS["tile_level"], {**POINTS}, folder)
    expected = count_brighter(db, site, "total_.*", FAINTEST)
    [(found,)] = db.sql(f"SELECT count(*) FROM '{folder}/*.parquet'").fetchall()
    print(f"points: {weigh(folder)} bytes, {found} sources")
    if found != expected:
        raise ValueError(f"{found} sources one by one instead of {expected}")


def write_space(db: duckdb.DuckDBPyConnection, site: Path) -> dict[str, float]:
    """Write the samples of the 3D view from the points of the site, and describe them."""
    folder = site / "space"
    parameters = {
        "files": f"{site}/points/*.parquet",
        "faintest": SPACE_FAINTEST,
        "samples": SPACE_SAMPLES,
    }
    for sample in range(SPACE_SAMPLES):
        write_query(db, "space", {**parameters, "sample": sample}, folder / f"{sample}.parquet")

    expected = count_brighter(db, site, "known_.*", SPACE_FAINTEST)
    # Magnitudes are in tenths, so the last tenth holds sources from both sides of the bound.
    [(fewest, found)] = db.sql(f"""
        SELECT count(*) FILTER (magnitude < {10 * SPACE_FAINTEST}), count(*)
        FROM '{folder}/*.parquet'
    """).fetchall()
    size = weigh(folder)
    print(f"space: {size} bytes, {found} sources")
    if not fewest <= expected <= found:
        raise ValueError(f"{fewest} to {found} sources in 3D instead of {expected}")
    return {"files": SPACE_SAMPLES, "faintest": SPACE_FAINTEST, "sources": found, "bytes": size}


def write_manifest(
    db: duckdb.DuckDBPyConnection, sources: int, space: dict[str, float], site: Path
) -> None:
    [(layers, slices)] = db.sql("SELECT layer_bounds(), slice_bounds()").fetchall()
    manifest = {
        "release": "Gaia DR4",
        "credit": "ESA/Gaia/DPAC, CC BY-NC 3.0 IGO",
        "version": version("pocket-galaxy"),
        "sources": sources,
        "levels": LEVELS,
        "points": {**POINTS, "faintest": FAINTEST},
        "space": space,
        "layer_bounds": layers,
        "slice_bounds": slices,
        "layer_sources": add_up(db, site / "journey/6", "sources_.*"),
        "slice_sources": add_up(db, site / "science/6", "total_.*"),
        "slice_known": add_up(db, site / "science/6", "known_.*"),
        "color_step": 0.05,
    }
    draft = site / "manifest.tmp"
    draft.write_text(json.dumps(manifest, indent=2) + "\n")
    draft.replace(site / "manifest.json")


def build(source: str, work: Path, site: Path) -> None:
    check_rules(work)
    partitions = read_partitions(source)
    for done, pixel in enumerate(partitions, 1):
        count_partition(source, pixel, work)
        print(f"{done}/{len(partitions)} {pixel.partition}", flush=True)

    totals = set()
    with connect() as db:
        for view, levels in LEVELS.items():
            counts = {pixel: str(work / view / pixel.partition) for pixel in partitions}
            for level in levels:
                folder = site / view / str(level)
                parameters: dict[str, object] = {"finest": levels[-1], "level": level}
                write_tiles(db, view, counts, level - TILE_DEPTH, parameters, folder)
                files = list(folder.glob("*.parquet"))
                size = weigh(folder)
                sources = sum(add_up(db, folder, "sources_.*|total_.*"))
                print(f"{view} {level}: {len(files)} files, {size} bytes, {sources} sources")
                totals.add(sources)
        if len(totals) != 1:
            raise ValueError(f"The levels do not hold the same number of sources: {totals}")
        points = {pixel: str(work / "points" / pixel.partition) for pixel in partitions}
        write_points(db, points, site)
        space = write_space(db, site)
        bright = [str(work / "bright" / pixel.partition) for pixel in partitions]
        write_query(db, "bright", {"files": bright}, site / "bright.parquet")
        write_manifest(db, totals.pop(), space, site)

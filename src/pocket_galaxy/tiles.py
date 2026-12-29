import json
import sys
from importlib.metadata import version
from pathlib import Path

import duckdb

from pocket_galaxy.fetch import (
    SQL,
    TILE_COLUMNS,
    Pixel,
    connect,
    fetch_partition,
    read_partitions,
)

LEVELS = {"journey": (6, 8, 10), "science": (6, 8)}
# A tile holds 4 ** 6 pixels, so it is itself a pixel, six levels up.
TILE_DEPTH = 6


def write_query(
    db: duckdb.DuckDBPyConnection, name: str, parameters: dict[str, object], target: Path
) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    draft = target.with_suffix(".tmp")
    query = (SQL / f"{name}.sql").read_text()
    db.sql(query, params=parameters).write_parquet(str(draft), compression="zstd")
    draft.replace(target)


def count_partition(source: str, pixel: Pixel, work: Path) -> None:
    """Count a partition at the finest levels, and keep no copy of the catalogue."""
    targets = {name: work / name / pixel.partition for name in (*LEVELS, "bright")}
    if all(target.exists() for target in targets.values()):
        return
    copy = fetch_partition(source, pixel, TILE_COLUMNS, work / "catalogue")
    with connect() as db:
        for name, target in targets.items():
            finest = {"level": LEVELS[name][-1]} if name in LEVELS else {}
            write_query(db, f"{name}_counts", {"file": str(copy), **finest}, target)
    copy.unlink()


def write_tiles(
    db: duckdb.DuckDBPyConnection, counts: dict[Pixel, str], levels: tuple[int, int], folder: Path
) -> None:
    """Add up the counts of the finest level. Each tile reads only the partitions it overlaps."""
    finest, level = levels
    for number in range(12 * 4 ** (level - TILE_DEPTH)):
        tile = Pixel(level - TILE_DEPTH, number)
        files = [file for pixel, file in counts.items() if pixel.overlaps(tile)]
        if files:
            parameters = {"files": files, "finest": finest, "level": level, "tile": number}
            write_query(db, folder.parent.name, parameters, folder / f"{number}.parquet")


def write_manifest(db: duckdb.DuckDBPyConnection, sources: int, site: Path) -> None:
    [(layers, slices)] = db.sql("SELECT layer_bounds(), slice_bounds()").fetchall()
    manifest = {
        "release": "Gaia DR4",
        "credit": "ESA/Gaia/DPAC, CC BY-NC 3.0 IGO",
        "version": version("pocket-galaxy"),
        "sources": sources,
        "levels": LEVELS,
        "layer_bounds": layers,
        "slice_bounds": slices,
        "color_step": 0.05,
    }
    draft = site / "manifest.tmp"
    draft.write_text(json.dumps(manifest, indent=2) + "\n")
    draft.replace(site / "manifest.json")


def build(source: str, work: Path, site: Path) -> None:
    partitions = read_partitions(source)
    for pixel in partitions:
        count_partition(source, pixel, work)

    totals = set()
    with connect() as db:
        for view, levels in LEVELS.items():
            counts = {pixel: str(work / view / pixel.partition) for pixel in partitions}
            for level in levels:
                folder = site / view / str(level)
                write_tiles(db, counts, (levels[-1], level), folder)
                files = list(folder.glob("*.parquet"))
                tiles = db.read_parquet([str(file) for file in files])
                [sums] = tiles.aggregate("sum(COLUMNS('sources_.*|total_.*'))").fetchall()
                size = sum(file.stat().st_size for file in files)
                print(f"{view} {level}: {len(files)} files, {size} bytes, {sum(sums)} sources")
                totals.add(sum(sums))
        if len(totals) != 1:
            raise ValueError(f"The levels do not hold the same number of sources: {totals}")
        bright = [str(work / "bright" / pixel.partition) for pixel in partitions]
        write_query(db, "bright", {"files": bright}, site / "bright.parquet")
        write_manifest(db, totals.pop(), site)


if __name__ == "__main__":
    source, work, site = sys.argv[1:]
    build(source, Path(work), Path(site))

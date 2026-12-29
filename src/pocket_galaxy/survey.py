"""Measure, on a few complete regions, the figures quoted in the design document."""

import csv
import random
import sys
import time
from collections import Counter
from itertools import pairwise
from math import log
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import NamedTuple

import duckdb

from pocket_galaxy.fetch import GAIA_SOURCE, SQL, read_file_list

LSDB = "https://data.lsdb.io/hats/gaia_dr4/gaia/"
# From sparse to dense: 17, 151, 702 and 11,270 sources per level 10 pixel.
REGIONS = ("0010", "31301", "32120", "7003002")
TILES = (("journey", 10), ("journey", 8), ("science", 8))
ENCODINGS = {"parquet": "FORMAT parquet, COMPRESSION zstd", "json": "FORMAT json, COMPRESSION gzip"}
# Objects closer than 100 pc, Gaia Catalogue of Nearby Stars: doi.org/10.1051/0004-6361/202039498
NEARBY = 331_312
# With fewer rows, the fixed cost of a Parquet file hides the cost of a pixel.
MIN_ROWS = 256


class Region(NamedTuple):
    name: str
    bytes: int

    @property
    def level(self) -> int:
        return len(self.name) - 1

    @property
    def pixel(self) -> int:
        return int(self.name[0], 16) * int(4**self.level) + int(self.name[1:], 4)

    @property
    def bytes_per_area(self) -> float:
        return self.bytes * 4.0**self.level


def load_sources(db: duckdb.DuckDBPyConnection, files: list[str], level: int, pixel: int) -> None:
    query = (SQL / "region_sources.sql").read_text()
    db.execute(query, {"files": files, "level": level, "pixel": pixel})


def known_distances(db: duckdb.DuckDBPyConnection) -> tuple[float, int, int, float]:
    query = (SQL / "known_distances.sql").read_text()
    [(dropped, near_with_cut_alone, near, bias_effect)] = db.execute(query).fetchall()
    return dropped, near_with_cut_alone, near, bias_effect


def limit_share(
    db: duckdb.DuckDBPyConnection, region_level: int, level: int, coarsest: int
) -> float:
    query = (SQL / "limit_share.sql").read_text()
    levels = {"region_level": region_level, "level": level, "coarsest": coarsest}
    [(share,)] = db.execute(query, levels).fetchall()
    return float(share)


def tile_bytes(
    db: duckdb.DuckDBPyConnection, view: str, level: int, encoding: str, folder: Path
) -> int:
    query = (SQL / f"{view}_tile.sql").read_text()
    db.sql(query, params={"level": level}).create_view("tile", replace=True)
    db.execute(f"""
        COPY (SELECT *, pixel // 4096 AS file FROM tile)
        TO '{folder}' ({ENCODINGS[encoding]}, PARTITION_BY (file))
    """)
    return sum(file.stat().st_size for file in folder.rglob("*.*") if file.is_file())


def append_tile(db: duckdb.DuckDBPyConnection, view: str, level: int) -> None:
    query = (SQL / f"{view}_tile.sql").read_text()
    db.sql(query, params={"level": level}).create_view("tile", replace=True)
    db.execute(f"CREATE TABLE IF NOT EXISTS {view}_{level} AS FROM tile WITH NO DATA")
    db.execute(f"INSERT INTO {view}_{level} FROM tile")


def sky_share_below(regions: list[Region], limit: Region) -> float:
    """Share of the sky where the files hold fewer bytes per area than in this region."""
    areas = {region: 4.0**-region.level for region in regions}
    below = sum(
        area for region, area in areas.items() if region.bytes_per_area < limit.bytes_per_area
    )
    return below / sum(areas.values())


def whole_sky(regions: list[Region], measured: dict[Region, float], level: int) -> float:
    """Interpolate the bytes per pixel on the logarithm of the source density."""
    points = sorted((log(region.bytes_per_area), weight) for region, weight in measured.items())

    def per_pixel(region: Region) -> float:
        x = log(region.bytes_per_area)
        for (x0, y0), (x1, y1) in pairwise(points):
            if x <= x1:
                return y0 + max(0.0, (x - x0) / (x1 - x0)) * (y1 - y0)
        return points[-1][1]

    return sum(4.0 ** (level - region.level) * per_pixel(region) for region in regions)


def check_order(file: str) -> tuple[int, int, int]:
    query = (SQL / "partition_order.sql").read_text()
    with duckdb.connect() as db:
        [(rows, out_of_order, moved)] = db.execute(query, {"file": file}).fetchall()
    return rows, out_of_order, moved


def write_csv(path: Path, header: tuple[str, ...], rows: list[tuple[object, ...]]) -> None:
    with path.open("w", newline="") as file:
        csv.writer(file, lineterminator="\n").writerows([header, *rows])


def region_figures(
    db: duckdb.DuckDBPyConnection, region: Region, regions: list[Region]
) -> dict[str, object]:
    [(rows, known)] = db.sql("SELECT count(*), avg(known::INTEGER) FROM sources").fetchall()
    dropped, near_with_cut_alone, near, bias_effect = known_distances(db)
    figures: dict[str, object] = {
        "region": region.name,
        "sources": rows,
        "sources_per_level_10_pixel": round(rows / 4 ** (10 - region.level), 1),
        "sparser_sky": round(sky_share_below(regions, region), 4),
        "known_share": round(known, 4),
        "dropped_share": round(dropped, 4),
        "within_100_pc_cut_alone": near_with_cut_alone,
        "within_100_pc": near,
        "within_100_pc_expected": round(NEARBY / (12 * 4**region.level)),
        "bias_effect": round(bias_effect, 4),
    }
    for level in (8, 9, 10):
        share = limit_share(db, region.level, level, coarsest=level)
        figures[f"limit_share_level_{level}"] = round(share, 4)
    share = limit_share(db, region.level, 8, coarsest=6)
    return figures | {"limit_share_level_8_with_parents": round(share, 4)}


def survey_regions(output: Path) -> list[tuple[object, ...]]:
    listing = read_file_list(GAIA_SOURCE + "_data_file_sizes.txt")
    sizes: Counter[str] = Counter()
    files: dict[str, list[str]] = {}
    for file in listing:
        name = file.path.split("region=")[1].split("/")[0]
        sizes[name] += file.bytes
        files.setdefault(name, []).append(GAIA_SOURCE + file.path)
    regions = [Region(name, size) for name, size in sizes.items()]

    figures: list[dict[str, object]] = []
    weights: dict[tuple[str, int, str], dict[Region, float]] = {}
    with duckdb.connect() as db:
        db.execute("SET threads = 8")
        for region in (region for region in regions if region.name in REGIONS):
            load_sources(db, files[region.name], region.level, region.pixel)
            figures.append(region_figures(db, region, regions))
            for view, level in TILES:
                pixels = 4 ** (level - region.level)
                if pixels < MIN_ROWS:
                    continue
                for encoding in ENCODINGS:
                    with TemporaryDirectory() as folder:
                        size = tile_bytes(db, view, level, encoding, Path(folder) / "tiles")
                    weights.setdefault((view, level, encoding), {})[region] = size / pixels
    header = tuple(figures[0])
    write_csv(output / "regions.csv", header, [tuple(row.values()) for row in figures])
    return [
        (*tile, 12 * 4 ** (tile[1] - 6), round(whole_sky(regions, measured, tile[1])))
        for tile, measured in weights.items()
    ]


def survey_partitions(output: Path, sample: int) -> list[tuple[object, ...]]:
    tile_rows: list[tuple[object, ...]] = []
    with duckdb.connect() as db, TemporaryDirectory() as level_6:
        pixels = db.sql(
            f"SELECT Norder, Npix FROM '{LSDB}partition_info.csv' ORDER BY ALL"
        ).fetchall()
        rows: list[tuple[object, ...]] = []
        for level, pixel in random.Random(4).sample(pixels, sample):
            path = f"dataset/Norder={level}/Dir={pixel // 10000 * 10000}/Npix={pixel}.parquet"
            start = time.monotonic()
            with TemporaryDirectory() as folder:
                load_sources(db, [LSDB + path], level, pixel)
                tile_bytes(db, "journey", 10, "parquet", Path(folder) / "journey")
                tile_bytes(db, "science", 8, "parquet", Path(folder) / "science")
            seconds = time.monotonic() - start
            rows.append((path, *check_order(LSDB + path), round(seconds, 2)))
            if level <= 6:
                append_tile(db, "journey", 6)
                append_tile(db, "science", 6)
        # A partition brings pixels in proportion to its area, so the sample weighs like the sky.
        for view in ("journey", "science"):
            file = Path(level_6) / f"{view}.parquet"
            db.execute(f"COPY (FROM {view}_6 ORDER BY pixel) TO '{file}' ({ENCODINGS['parquet']})")
            [(count,)] = db.execute(f"SELECT count(*) FROM {view}_6").fetchall()
            size = round(file.stat().st_size / count * 12 * 4**6)
            tile_rows.append((view, 6, "parquet", 12, size))
    header = ("partition", "rows", "out_of_order", "moved", "tile_seconds")
    write_csv(output / "partitions.csv", header, rows)
    return tile_rows


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    tiles = survey_regions(folder) + survey_partitions(folder, sample=20)
    write_csv(folder / "tiles.csv", ("view", "level", "encoding", "files", "bytes"), tiles)

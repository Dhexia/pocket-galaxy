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


def bias_effect(db: duckdb.DuckDBPyConnection) -> tuple[float, float]:
    [(missing, change)] = db.execute((SQL / "bias_effect.sql").read_text()).fetchall()
    return missing, change


def limit_share(db: duckdb.DuckDBPyConnection, region_level: int, level: int) -> float:
    query = (SQL / "limit_share.sql").read_text()
    [(share,)] = db.execute(query, {"region_level": region_level, "level": level}).fetchall()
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


def survey_regions(output: Path) -> None:
    listing = read_file_list(GAIA_SOURCE + "_data_file_sizes.txt")
    sizes: Counter[str] = Counter()
    files: dict[str, list[str]] = {}
    for file in listing:
        name = file.path.split("region=")[1].split("/")[0]
        sizes[name] += file.bytes
        files.setdefault(name, []).append(GAIA_SOURCE + file.path)
    regions = [Region(name, size) for name, size in sizes.items()]

    region_rows: list[tuple[object, ...]] = []
    weights: dict[tuple[str, int, str], dict[Region, float]] = {}
    with duckdb.connect() as db:
        db.execute("SET threads = 8")
        for region in (region for region in regions if region.name in REGIONS):
            load_sources(db, files[region.name], region.level, region.pixel)
            [(rows, known)] = db.sql("SELECT count(*), avg(known::INTEGER) FROM sources").fetchall()
            effect = [round(value, 4) for value in bias_effect(db)]
            shares = [round(limit_share(db, region.level, level), 4) for level in (8, 9, 10)]
            density = rows / 4 ** (10 - region.level)
            for view, level in TILES:
                pixels = 4 ** (level - region.level)
                if pixels < MIN_ROWS:
                    continue
                for encoding in ENCODINGS:
                    with TemporaryDirectory() as folder:
                        size = tile_bytes(db, view, level, encoding, Path(folder) / "tiles")
                    weights.setdefault((view, level, encoding), {})[region] = size / pixels
            weight = round(weights["journey", 10, "parquet"][region], 1)
            figures = (rows, round(density, 1), round(known, 4), *effect, *shares, weight)
            region_rows.append((region.name, *figures))
    tile_rows: list[tuple[object, ...]] = [
        (*tile, 12 * 4 ** (tile[1] - 6), round(whole_sky(regions, measured, tile[1])))
        for tile, measured in weights.items()
    ]
    header = ("region", "sources", "sources_per_level_10_pixel", "known_share")
    bias = ("bias_missing_share", "median_distance_change")
    limits = ("limit_share_level_8", "limit_share_level_9", "limit_share_level_10")
    weight_header = ("journey_level_10_bytes_per_pixel",)
    write_csv(output / "regions.csv", header + bias + limits + weight_header, region_rows)
    write_csv(output / "tiles.csv", ("view", "level", "encoding", "files", "bytes"), tile_rows)


def survey_partitions(output: Path, sample: int) -> None:
    with duckdb.connect() as db:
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
    header = ("partition", "rows", "out_of_order", "moved", "tile_seconds")
    write_csv(output / "partitions.csv", header, rows)


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    survey_regions(folder)
    survey_partitions(folder, sample=20)

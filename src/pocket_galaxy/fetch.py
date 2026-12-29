import sys
from pathlib import Path
from typing import NamedTuple

import duckdb

GAIA_SOURCE = "https://cdn.gea.esac.esa.int/Gaia/gdr4/GaiaSource/"
LSDB = "https://data.lsdb.io/hats/gaia_dr4/gaia/"
SQL = Path(__file__).parent / "sql"
TILE_COLUMNS = (
    "_healpix_29",
    "parallax",
    "parallax_over_error",
    "tentative_parallax_bias",
    "unreliable_astrometry",
    "phot_g_mean_mag",
    "bp_rp",
)


class DataFile(NamedTuple):
    path: str
    bytes: int


class Pixel(NamedTuple):
    """HEALPix pixel in the nested scheme: a region of ESA or a partition of LSDB."""

    level: int
    number: int

    @property
    def partition(self) -> str:
        folder = self.number // 10_000 * 10_000
        return f"dataset/Norder={self.level}/Dir={folder}/Npix={self.number}.parquet"

    def overlaps(self, other: "Pixel") -> bool:
        level = min(self.level, other.level)
        return self.number >> 2 * (self.level - level) == other.number >> 2 * (other.level - level)


def region_pixel(name: str) -> Pixel:
    # One base pixel, 0 to 9 then A and B, and one digit from 0 to 3 per level.
    level = len(name) - 1
    return Pixel(level, int(name[0], 12) * int(4**level) + int(name[1:] or "0", 4))


def connect() -> duckdb.DuckDBPyConnection:
    # The servers are public. The threads setting does not limit requests: DuckDB sends up to 32.
    db = duckdb.connect(config={"http_client_pool_capacity": 8})
    db.execute((SQL / "rules.sql").read_text())
    return db


def read_file_list(source: str) -> list[DataFile]:
    query = (SQL / "file_list.sql").read_text()
    with connect() as db:
        rows = db.execute(query, {"source": source}).fetchall()
    return [DataFile(*row) for row in rows]


def read_partitions(source: str) -> list[Pixel]:
    with connect() as db:
        pixels = db.read_csv(source + "partition_info.csv").select("Norder, Npix")
        return [Pixel(*row) for row in pixels.order("ALL").fetchall()]


def check_partition(file: Path, pixel: Pixel, rows: int) -> None:
    query = (SQL / "partition_check.sql").read_text()
    with connect() as db:
        parameters = {"file": str(file), **pixel._asdict()}
        [(found, out_of_order, outside)] = db.execute(query, parameters).fetchall()
    if (found, out_of_order, outside) != (rows, 0, 0):
        raise ValueError(
            f"{pixel.partition}: {found} rows instead of {rows}, "
            f"{out_of_order} out of order, {outside} outside the pixel"
        )


def fetch_partition(source: str, pixel: Pixel, columns: tuple[str, ...], folder: Path) -> Path:
    """Copy some columns of a partition. The file gets its final name once it is checked."""
    target = folder / pixel.partition
    if target.exists():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    draft = target.with_suffix(".tmp")
    with connect() as db:
        remote = source + pixel.partition
        [(rows,)] = db.execute("SELECT num_rows FROM parquet_file_metadata(?)", [remote]).fetchall()
        selected = db.read_parquet(remote).select(", ".join(columns))
        selected.write_parquet(str(draft), compression="zstd")
    check_partition(draft, pixel, rows)
    draft.replace(target)
    return target


def fetch_regions(source: str, names: list[str], folder: Path) -> None:
    """Copy whole partitions, with the list that lets the build read the copy like LSDB."""
    regions = [region_pixel(name) for name in names]
    partitions = read_partitions(source)
    for pixel in partitions:
        if any(pixel.overlaps(region) for region in regions):
            print(fetch_partition(source, pixel, TILE_COLUMNS, folder))
    held = [pixel for pixel in partitions if (folder / pixel.partition).exists()]
    lines = ["Norder,Npix", *(f"{level},{number}" for level, number in held)]
    (folder / "partition_info.csv").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    folder, *names = sys.argv[1:]
    fetch_regions(LSDB, names, Path(folder))

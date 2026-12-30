"""The rows that the three engines load: one Parquet file per partition of LSDB."""

import sys
from pathlib import Path

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import LSDB, Pixel, read_partitions, region_pixel

FOLDER = Path(__file__).parent


def prepare_partition(source: str, pixel: Pixel, folder: Path, percent: int = 100) -> Path:
    """The file gets its final name once it is checked. Sorted names follow the order of the sky."""
    target = folder / f"{pixel.number << 2 * (29 - pixel.level):019d}.parquet"
    if target.exists():
        return target
    folder.mkdir(parents=True, exist_ok=True)
    draft = target.with_suffix(".tmp")
    remote = source + pixel.partition
    with connect() as db:
        [(held,)] = db.execute("SELECT num_rows FROM parquet_file_metadata(?)", [remote]).fetchall()
        rows = db.sql(
            (FOLDER / "rows.sql").read_text(), params={"source": remote, "percent": percent}
        )
        rows.write_parquet(str(draft), compression="zstd")
        check = (FOLDER / "rows_check.sql").read_text()
        [(found, out_of_order, not_numbers)] = db.execute(check, {"file": str(draft)}).fetchall()
    if out_of_order or not_numbers or (percent == 100 and found != held):
        raise ValueError(
            f"{pixel.partition}: {found} rows of {held}, {out_of_order} out of order, "
            f"{not_numbers} with a value that is not a number"
        )
    draft.replace(target)
    return target


def prepare_regions(source: str, names: list[str], folder: Path) -> None:
    regions = [region_pixel(name) for name in names]
    for pixel in read_partitions(source):
        if any(pixel.overlaps(region) for region in regions):
            print(prepare_partition(source, pixel, folder))


def random_sources(files: list[Path], count: int) -> list[int]:
    """Sources drawn by their hash, among those that every sample holds."""
    with connect() as db:
        drawn = db.execute(
            """
            SELECT source_id FROM read_parquet($files) WHERE hash(source_id) % 100 < 5
            ORDER BY hash(source_id) LIMIT $count
            """,
            {"files": [str(file) for file in files], "count": count},
        )
        return [source_id for (source_id,) in drawn.fetchall()]


if __name__ == "__main__":
    target, *names = sys.argv[1:]
    prepare_regions(LSDB, names, Path(target))

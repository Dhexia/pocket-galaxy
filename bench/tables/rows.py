"""The rows that the three engines load: one Parquet file per partition of LSDB."""

from pathlib import Path

from pocket_galaxy.database import connect
from pocket_galaxy.fetch import Pixel, read_partitions, region_pixel

FOLDER = Path(__file__).parent


def prepare_partition(source: str, pixel: Pixel, folder: Path) -> Path:
    """The file gets its final name once it is checked. Sorted names follow the order of the sky."""
    target = folder / f"{pixel.number << 2 * (29 - pixel.level):019d}.parquet"
    if target.exists():
        return target
    folder.mkdir(parents=True, exist_ok=True)
    draft = target.with_suffix(".tmp")
    remote = source + pixel.partition
    with connect() as db:
        [(held,)] = db.execute("SELECT num_rows FROM parquet_file_metadata(?)", [remote]).fetchall()
        rows = db.sql((FOLDER / "rows.sql").read_text(), params={"source": remote})
        rows.write_parquet(str(draft), compression="zstd")
        check = (FOLDER / "rows_check.sql").read_text()
        [(found, out_of_order, not_numbers)] = db.execute(check, {"file": str(draft)}).fetchall()
    if out_of_order or not_numbers or found != held:
        raise ValueError(
            f"{pixel.partition}: {found} rows instead of {held}, {out_of_order} out of order, "
            f"{not_numbers} with a value that is not a number"
        )
    draft.replace(target)
    return target


def prepare_regions(source: str, names: list[str], folder: Path) -> None:
    regions = [region_pixel(name) for name in names]
    for pixel in read_partitions(source):
        if any(pixel.overlaps(region) for region in regions):
            print(prepare_partition(source, pixel, folder))

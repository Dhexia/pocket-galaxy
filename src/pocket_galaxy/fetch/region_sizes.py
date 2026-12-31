"""The size of each file of ESA, that the map needs to read a part of one."""

import json
import sys
from collections.abc import Iterable
from pathlib import Path

from pocket_galaxy.fetch.fetch import GAIA_SOURCE, DataFile, read_file_list, region_pixel


def file_path(region: str, part: int) -> str:
    """The name that the map builds. web/src/esa-files.ts does the same."""
    return f"data/region={region}/sector_001/GaiaSource_{region}_001_{part:03}.parquet"


def region_sizes(files: Iterable[DataFile]) -> dict[str, list[int]]:
    """In bytes, for each region, in the order of its files."""
    sizes: dict[str, list[int]] = {}
    for file in files:
        region = file.path.split("/")[1].removeprefix("region=")
        parts = sizes.setdefault(region, [])
        expected = file_path(region, len(parts) + 1)
        if file.path != expected:
            raise ValueError(f"{file.path}: the map would look for {expected}")
        parts.append(file.bytes)
    # In base pixels of HEALPix. The map takes any direction for one that a region holds.
    covered = sum(1 / 4 ** region_pixel(region).level for region in sizes)
    if covered != 12:
        raise ValueError(f"the regions cover {covered:g} of the 12 base pixels of the sky")
    return sizes


def write_region_sizes(files: Iterable[DataFile], target: Path) -> None:
    # One region on each line, so that a new version can be read as a difference.
    lines = [f'"{region}": {json.dumps(sizes)}' for region, sizes in region_sizes(files).items()]
    draft = target.with_suffix(".tmp")
    draft.write_text("{\n" + ",\n".join(lines) + "\n}\n")
    draft.replace(target)


if __name__ == "__main__":
    write_region_sizes(read_file_list(GAIA_SOURCE + "_data_file_sizes.txt"), Path(sys.argv[1]))

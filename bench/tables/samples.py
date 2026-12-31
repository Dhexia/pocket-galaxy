"""The samples of the measurements, drawn from the rows already on the disk."""

from pathlib import Path

from bench.tables.table import Table
from pocket_galaxy.database import connect

FOLDER = Path(__file__).parent


def write(query: str, sources: list[Path], target: Path, **parameters: object) -> None:
    """The file gets its final name once it is complete. It is kept until its sources change."""
    if target.exists() and target.stat().st_mtime > max(file.stat().st_mtime for file in sources):
        return
    draft = target.with_suffix(".tmp")
    files = [str(file) for file in sources]
    with connect() as db:
        rows = db.sql((FOLDER / query).read_text(), params={"files": files, **parameters})
        rows.write_parquet(str(draft), compression="zstd")
    draft.replace(target)


def write_samples(folder: Path) -> None:
    rows, medium, small, shuffled = (
        table.files(folder) for table in (Table(100), Table(25), Table(5), Table(5, shuffled=True))
    )
    write("sample.sql", rows, *medium, percent=25)
    write("sample.sql", rows, *small, percent=5)
    write("shuffle.sql", small, *shuffled)


def random_sources(files: list[Path], count: int) -> list[int]:
    query = (FOLDER / "random_sources.sql").read_text()
    with connect() as db:
        drawn = db.execute(query, {"files": [str(file) for file in files], "count": count})
        return [source_id for (source_id,) in drawn.fetchall()]

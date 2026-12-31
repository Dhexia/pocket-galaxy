"""The four tables of the protocol: all the rows, two samples, and the smaller one shuffled."""

from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Table:
    percent: int
    shuffled: bool = False

    @property
    def name(self) -> str:
        return f"rows_{self.percent}" + "_shuffled" * self.shuffled

    def files(self, folder: Path) -> list[Path]:
        """In the order of the sky, unless the table is shuffled."""
        if self.percent == 100:
            return sorted((folder / "rows").glob("*.parquet"))
        return [folder / f"{self.name}.parquet"]


TABLES = (Table(100), Table(25), Table(5), Table(5, shuffled=True))

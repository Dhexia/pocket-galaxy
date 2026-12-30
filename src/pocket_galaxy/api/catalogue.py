"""The sources of a folder of Parquet files, read by DuckDB within fixed limits."""

from pathlib import Path
from threading import Timer
from typing import Any, NamedTuple

import duckdb

from pocket_galaxy.cone import cover
from pocket_galaxy.position import Position

SQL = Path(__file__).parent
# For all the requests together.
MEMORY = "1GB"
THREADS = 4
# In seconds. A forgotten query must not keep the turn of the others.
LONGEST = 30


class Cone(NamedTuple):
    middle: Position
    """In degrees."""
    radius: float


class Comparison(NamedTuple):
    """The column and the operator go into the query as they are: the caller checks them."""

    column: str
    operator: str
    value: float


class Catalogue:
    def __init__(self, folder: Path, longest: float = LONGEST) -> None:
        self.longest = longest
        self._db = duckdb.connect(config={"memory_limit": MEMORY, "threads": THREADS})
        # The queries come from outside: they read this folder, and nothing else.
        self._db.execute("SET allowed_directories = $folders", {"folders": [str(folder)]})
        self._db.execute("SET enable_external_access = false")
        self._db.execute("SET lock_configuration = true")
        view = (SQL / "sources.sql").read_text()
        self._db.execute(view.format(files=f"'{folder}/*.parquet'"))

    def rows(self, query: str, values: dict[str, Any]) -> list[dict[str, Any]]:
        with self._db.cursor() as cursor:
            alarm = Timer(self.longest, cursor.interrupt)
            alarm.start()
            try:
                cursor.execute(query, values)
                names = [name for name, *_ in cursor.description or []]
                return [dict(zip(names, row, strict=True)) for row in cursor.fetchall()]
            finally:
                alarm.cancel()

    def source(self, source_id: int) -> dict[str, Any] | None:
        query = (SQL / "brightest.sql").read_text().format(condition="sources.source_id = $source")
        return next(iter(self.rows(query, {"source": source_id, "limit": 1})), None)

    def matching(
        self, comparisons: list[Comparison], cone: Cone | None, limit: int
    ) -> tuple[int, list[dict[str, Any]]]:
        """How many sources meet every condition, and the brightest of them."""
        conditions, values = ["true"], dict[str, float]()
        for i, (column, operator, value) in enumerate(comparisons):
            conditions.append(f"{column} {operator} $value_{i}::FLOAT")
            values[f"value_{i}"] = value
        if cone:
            ranges = " OR ".join(
                f"healpix29 BETWEEN {first} AND {last}" for first, last in cover(*cone)
            )
            conditions.append((SQL / "cone.sql").read_text().format(ranges=ranges))
            values |= {**cone.middle._asdict(), "radius": cone.radius}
        condition = " AND ".join(f"({condition})" for condition in conditions)
        [count] = self.rows(f"SELECT count(*) AS matching FROM sources WHERE {condition}", values)
        query = (SQL / "brightest.sql").read_text().format(condition=condition)
        return count["matching"], self.rows(query, {**values, "limit": limit})

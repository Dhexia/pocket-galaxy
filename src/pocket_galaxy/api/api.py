"""What the tiles cannot give: one source, and the sources that meet a free filter."""

import re
from collections.abc import Generator
from importlib.metadata import version
from threading import BoundedSemaphore
from typing import Annotated, Self

import duckdb
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Path, Query
from fastapi.responses import RedirectResponse
from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    WithJsonSchema,
    model_validator,
)

from pocket_galaxy.api.catalogue import Catalogue, Comparison, Cone
from pocket_galaxy.position import Position

# Beyond it, a request is refused at once: a queue would only hide that the machine is full.
AT_ONCE = 4
WIDEST = 5
DESCRIPTION = """
Finds one source of Gaia DR4, or those that meet a free filter, in the files of one region.
The map never calls this API: its tiles answer without a server.

Data: ESA/Gaia/DPAC, CC BY-NC 3.0 IGO.
"""

# These columns are in single precision: the digits beyond the seventh mean nothing.
Single = Annotated[float, AfterValidator(lambda value: float(f"{value:.7g}"))]


class Source(BaseModel):
    source_id: str = Field(description="A string: in JavaScript, a number would lose its end")
    ra: float = Field(description="Right ascension, in degrees")
    dec: float = Field(description="Declination, in degrees")
    distance: Single | None = Field(description="In parsecs, when known to about 10% or better")
    parallax: Single | None = Field(description="In milliarcseconds, without its bias")
    parallax_over_error: Single | None = Field(description="Parallax divided by its uncertainty")
    pmra: Single | None = Field(description="Proper motion to the east, in mas per year")
    pmdec: Single | None = Field(description="Proper motion to the north, in mas per year")
    phot_g_mean_mag: Single = Field(description="G magnitude")
    bp_rp: Single | None = Field(description="Colour BP - RP, in magnitudes")
    ruwe: Single | None = Field(description="Misfit of a single star: about 1 when it fits well")
    ag: Single | None = Field(description="Extinction by dust in G, in magnitudes")
    ebpminrp: Single | None = Field(description="Reddening by dust of BP - RP, in magnitudes")


class Sources(BaseModel):
    matching: int = Field(description="How many sources meet every condition")
    sources: list[Source] = Field(description="The brightest of them")


# A position is asked with a cone.
COLUMNS = [name for name in Source.model_fields if name not in ("source_id", "ra", "dec")]
OPERATORS = "(<=|>=|<|>)"
# Nine digits on each side: single precision holds them all, and tells no finer value apart.
COMPARISON = rf"^({'|'.join(COLUMNS)}){OPERATORS}-?\d{{1,9}}(\.\d{{1,9}})?$"


class Filter(BaseModel):
    # A misspelt parameter would otherwise be left out, and the answer would be wrong.
    model_config = ConfigDict(extra="forbid")

    where: list[Annotated[str, StringConstraints(pattern=COMPARISON)]] = Field(
        [],
        description="Conditions that all have to be met: a column, one of `<`, `<=`, `>` or `>=`, "
        f"and a number. Columns: {', '.join(f'`{column}`' for column in COLUMNS)}.",
    )
    ra: float | None = Field(None, ge=0, lt=360, description="Centre of a cone, in degrees")
    dec: float | None = Field(None, ge=-90, le=90, description="Centre of a cone, in degrees")
    radius: float | None = Field(None, gt=0, le=WIDEST, description="Its radius, in degrees")
    limit: int = Field(100, ge=1, le=1000, description="How many sources to give at most")

    @model_validator(mode="after")
    def has_a_whole_cone(self) -> Self:
        if len({value is None for value in (self.ra, self.dec, self.radius)}) > 1:
            raise ValueError("a cone needs ra, dec and radius")
        return self

    def cone(self) -> Cone | None:
        if self.ra is None or self.dec is None or self.radius is None:
            return None
        return Cone(Position(self.ra, self.dec), self.radius)

    def comparisons(self) -> list[Comparison]:
        parts = [re.split(OPERATORS, text) for text in self.where]
        return [Comparison(column, operator, float(value)) for column, operator, value in parts]


def create_app(catalogue: Catalogue, at_once: int = AT_ONCE) -> FastAPI:
    turns = BoundedSemaphore(at_once)

    def take_turn() -> Generator[None]:
        if not turns.acquire(blocking=False):
            raise HTTPException(503, "Too many requests at once", {"Retry-After": "1"})
        try:
            yield
        except duckdb.InterruptException as error:
            raise HTTPException(504, "The query took too long") from error
        finally:
            turns.release()

    router = APIRouter(
        prefix="/sources",
        tags=["Sources"],
        dependencies=[Depends(take_turn)],
        responses={
            503: {"description": f"{at_once} requests are already running"},
            504: {"description": f"The query took more than {catalogue.longest:g} seconds"},
        },
    )

    @router.get("", summary="Sources that meet a filter")
    def matching_sources(asked: Annotated[Filter, Query()]) -> Sources:
        """Counts every match, and gives the brightest ones, brightest first.

        Example: [the brightest source of the Pleiades](/sources?ra=56.6&dec=24.1&radius=1&where=distance%3C200&limit=1)
        """  # noqa: E501
        count, sources = catalogue.matching(asked.comparisons(), asked.cone(), asked.limit)
        return Sources(matching=count, sources=[Source(**source) for source in sources])

    @router.get(
        "/{source_id}",
        summary="One source",
        responses={404: {"description": "No such source in these files"}},
    )
    def one_source(
        source_id: Annotated[
            int,
            Path(ge=0, lt=2**63, description="Its number in Gaia DR4"),
            # A page would round a number of 19 digits before it asks.
            WithJsonSchema({"type": "string"}),
        ],
    ) -> Source:
        """Gives a source from its number in the catalogue.

        Example: [Alcyone](/sources/66714384142368256)
        """
        found = catalogue.source(source_id)
        if not found:
            raise HTTPException(404, "No such source in these files")
        return Source(**found)

    app = FastAPI(title="Pocket Galaxy", version=version("pocket-galaxy"), description=DESCRIPTION)
    app.include_router(router)

    @app.get("/", include_in_schema=False)
    def documentation() -> RedirectResponse:
        return RedirectResponse("/docs")

    return app

"""What the tiles cannot give: one source, and the sources that meet a free filter."""

import re
from collections.abc import Generator
from pathlib import Path
from threading import BoundedSemaphore
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi import Path as PathParameter
from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from pocket_galaxy.api.catalogue import Catalogue, Comparison, Cone
from pocket_galaxy.position import Position

# Beyond it, a request is refused at once: a queue would only hide that the machine is full.
AT_ONCE = 4
WIDEST = 5
COLUMNS = (
    "distance",
    "parallax",
    "parallax_over_error",
    "pmra",
    "pmdec",
    "phot_g_mean_mag",
    "bp_rp",
    "ruwe",
    "ag",
    "ebpminrp",
)
OPERATORS = "(<=|>=|<|>)"
COMPARISON = rf"^({'|'.join(COLUMNS)}){OPERATORS}-?\d+(\.\d+)?$"
DESCRIPTION = """
A local API on the sources of Gaia DR4. The map never calls it.

Data: ESA/Gaia/DPAC, CC BY-NC 3.0 IGO.
"""

# These columns are in single precision: the digits beyond the seventh mean nothing.
Single = Annotated[float, AfterValidator(lambda value: float(f"{value:.7g}"))]


class Source(BaseModel):
    source_id: str = Field(description="A string: in JavaScript, a number would lose its end.")
    ra: float = Field(description="Right ascension, in degrees")
    dec: float = Field(description="Declination, in degrees")
    distance: Single | None = Field(description="In parsecs, when known to about 10% or better")
    parallax: Single | None = Field(description="In milliarcseconds, without its bias")
    parallax_over_error: Single | None
    pmra: Single | None = Field(description="Proper motion, in milliarcseconds per year")
    pmdec: Single | None = Field(description="Proper motion, in milliarcseconds per year")
    phot_g_mean_mag: Single = Field(description="G magnitude")
    bp_rp: Single | None = Field(description="Colour BP - RP, in magnitudes")
    ruwe: Single | None
    ag: Single | None = Field(description="Extinction by dust in G, in magnitudes")
    ebpminrp: Single | None = Field(description="Reddening by dust of BP - RP, in magnitudes")


class Sources(BaseModel):
    matching: int = Field(description="Sources that meet every condition")
    sources: list[Source] = Field(description="The brightest of them")


def read_comparison(text: str) -> Comparison:
    column, operator, value = re.split(OPERATORS, text)
    return Comparison(column, operator, float(value))


def read_cone(
    ra: Annotated[float | None, Query(ge=0, lt=360, description="In degrees")] = None,
    dec: Annotated[float | None, Query(ge=-90, le=90, description="In degrees")] = None,
    radius: Annotated[float | None, Query(gt=0, le=WIDEST, description="In degrees")] = None,
) -> Cone | None:
    if ra is None and dec is None and radius is None:
        return None
    if ra is None or dec is None or radius is None:
        raise HTTPException(422, "A cone needs ra, dec and radius")
    return Cone(Position(ra, dec), radius)


def create_app(folder: Path, at_once: int = AT_ONCE) -> FastAPI:
    catalogue = Catalogue(folder)
    turns = BoundedSemaphore(at_once)

    def take_turn() -> Generator[None]:
        if not turns.acquire(blocking=False):
            raise HTTPException(503, "Too many requests at once", {"Retry-After": "1"})
        try:
            yield
        finally:
            turns.release()

    app = FastAPI(title="Pocket Galaxy", description=DESCRIPTION, dependencies=[Depends(take_turn)])

    @app.get("/sources/{source_id}")
    def one_source(source_id: Annotated[int, PathParameter(ge=0, lt=2**63)]) -> Source:
        found = catalogue.source(source_id)
        if not found:
            raise HTTPException(404, "No such source in these files")
        return Source(**found)

    @app.get("/sources")
    def matching_sources(
        cone: Annotated[Cone | None, Depends(read_cone)],
        where: Annotated[
            list[Annotated[str, StringConstraints(pattern=COMPARISON, max_length=64)]],
            Query(description="Conditions that all have to be met", examples=[["distance<100"]]),
        ] = [],  # noqa: B006 (FastAPI copies it)
        limit: Annotated[int, Query(ge=1, le=1000)] = 100,
    ) -> Sources:
        count, sources = catalogue.matching([read_comparison(text) for text in where], cone, limit)
        return Sources(matching=count, sources=[Source(**source) for source in sources])

    return app

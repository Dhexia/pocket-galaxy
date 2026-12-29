.PHONY: check fetch build sizes hr survey

REGIONS = 0010
# The full sky: make build SOURCE=https://data.lsdb.io/hats/gaia_dr4/gaia/
SOURCE = data/lsdb/

check:
	uv run --locked ruff format --check
	uv run --locked ruff check
	uv run --locked mypy
	uv run --locked pytest

fetch:
	uv run --locked python -m pocket_galaxy.fetch data/lsdb $(REGIONS)

build:
	uv run --locked python -m pocket_galaxy.tiles $(SOURCE) data/build data/site

sizes:
	uv run --locked python -m pocket_galaxy.sizes docs/column_sizes.csv

hr:
	uv run --locked python -m pocket_galaxy.hr data/region=0010/*/*.parquet data/hr.png

survey:
	uv run --locked python -m pocket_galaxy.survey docs/survey

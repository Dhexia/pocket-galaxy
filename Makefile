.PHONY: check check-python check-web fetch build serve sizes hr survey layers extracts

REGIONS = 0010
# The full sky: make build SOURCE=https://data.lsdb.io/hats/gaia_dr4/gaia/
SOURCE = data/lsdb/
REGION_0010 = https://cdn.gea.esac.esa.int/Gaia/gdr4/GaiaSource/data/region=0010/sector_001/GaiaSource_0010_001_001.parquet

check: check-python check-web

check-python:
	uv run --locked ruff format --check
	uv run --locked ruff check
	uv run --locked mypy
	uv run --locked pytest

check-web: web/node_modules/.package-lock.json
	npm --prefix web run types
	npm --prefix web test
	npm --prefix web run build

web/node_modules/.package-lock.json: web/package-lock.json
	npm --prefix web ci

fetch:
	uv run --locked python -m pocket_galaxy.fetch data/lsdb $(REGIONS)

build:
	uv run --locked python -m pocket_galaxy.tiles $(SOURCE) data/build data/site

# The map, with the tiles written by make build.
serve: web/node_modules/.package-lock.json
	npm --prefix web run dev

sizes:
	uv run --locked python -m pocket_galaxy.sizes docs/column_sizes.csv

hr:
	uv run --locked python -m pocket_galaxy.hr $(REGION_0010) data/hr

survey:
	uv run --locked python -m pocket_galaxy.survey docs/survey

layers:
	uv run --locked python -m pocket_galaxy.survey.layers docs/survey/layers.csv

# The real extracts that the tests use. The tile comes from make fetch and make build.
extracts:
	uv run --locked python -c "from pocket_galaxy.database import connect; [connect().execute(open(f'tests/data/{name}.sql').read()) for name in ('pleiades', 'sky')]"
	cp data/site/journey/6/0.parquet tests/data/journey-6-0.parquet

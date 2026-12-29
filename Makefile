.PHONY: check fetch build sizes hr survey layers pleiades

REGIONS = 0010
# The full sky: make build SOURCE=https://data.lsdb.io/hats/gaia_dr4/gaia/
SOURCE = data/lsdb/
REGION_0010 = https://cdn.gea.esac.esa.int/Gaia/gdr4/GaiaSource/data/region=0010/sector_001/GaiaSource_0010_001_001.parquet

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
	uv run --locked python -m pocket_galaxy.hr $(REGION_0010) data/hr

survey:
	uv run --locked python -m pocket_galaxy.survey docs/survey

layers:
	uv run --locked python -m pocket_galaxy.survey.layers docs/survey/layers.csv

# The real extract that the tests use.
pleiades:
	uv run --locked python -c "from pocket_galaxy.database import connect; connect().execute(open('tests/data/pleiades.sql').read())"

.PHONY: check check-python check-web check-browser check-engines compare-engines check-runs bench-rows bench fetch build build-1gb verify serve archive site measure-map pictures sizes hr survey layers landmarks esa-files extracts api

REGIONS = 0010
# The full sky: make build SOURCE=https://data.lsdb.io/hats/gaia_dr4/gaia/
SOURCE = data/lsdb/
REGION_0010 = https://cdn.gea.esac.esa.int/Gaia/gdr4/GaiaSource/data/region=0010/sector_001/GaiaSource_0010_001_001.parquet
# The tiles of the full sky, attached to a release.
TILES = https://github.com/Dhexia/pocket-galaxy/releases/download/v0.3.0/tiles.tar
# The part of the browser checks to run, for the machines of the CI.
SHARD = 1/1
# The engines of the checks, apart from those of the measurements, whose volumes hold hours of loading.
CHECKS = check-engines compare-engines check-runs
$(CHECKS): export COMPOSE_PROJECT_NAME = pocket-galaxy-check
$(CHECKS): export COMPOSE_FILE = bench/compose.yaml:bench/compose.override.yaml
$(CHECKS): export MEMORY = 2000000000
bench: export COMPOSE_PROJECT_NAME = pocket-galaxy-bench
bench: export COMPOSE_FILE = bench/compose.yaml
bench: export MEMORY = 32000000000
$(CHECKS) bench: export CLICKHOUSE_PORT = 18123
$(CHECKS) bench: export POSTGRES_PORT = 15432

check: check-python check-web check-browser

check-python:
	uv run --locked ruff format --check
	uv run --locked ruff check
	uv run --locked mypy
	uv run --locked pytest

check-web: node_modules/.package-lock.json
	npm run types
	npm run test:unit

check-browser: node_modules/.package-lock.json
	uv run --locked python tests/generate/map_site.py
	npm run chromium
	SITE=$(CURDIR)/data/test-site npm run test:browser -- --shard=$(SHARD)

# The rows of the measurements and their samples. The full sky: REGIONS="0 1 2 3 4 5 6 7 8 9 A B"
bench-rows:
	uv run --locked python -m bench.tables data/bench $(REGIONS)

# The three engines must give the same answers: on a small catalogue, then on the real sources around the
# three positions of Q1 (230 MB to download). Needs Docker.
check-engines: COMMAND = uv run --locked pytest -m engines
compare-engines: COMMAND = uv run --locked python -m bench.load data/bench && uv run --locked python -m bench.compare data/bench
compare-engines: REGIONS = 0010 31301 7003002
compare-engines: bench-rows
check-engines compare-engines:
	docker compose up --wait clickhouse postgres
	$(COMMAND); status=$$?; docker compose --profile '*' down --volumes; exit $$status

# The program of the measurements, on a small catalogue. Needs Linux, Docker and root: it empties the disk cache.
check-runs:
	uv sync --locked
	sudo --preserve-env .venv/bin/pytest -m runs; status=$$?; docker compose --profile '*' down --volumes; exit $$status

# The measurements, on the same kind of machine. A second start resumes at the first run without a result.
bench: bench-rows
	docker compose build duckdb
	docker compose up --wait clickhouse postgres
	uv run --locked python -m bench.load data/bench
	uv run --locked python -m bench.compare data/bench
	uv run --locked python -m bench.spread data/bench bench/results
	sudo --preserve-env .venv/bin/python -m bench.run data/bench bench/results

node_modules/.package-lock.json: package-lock.json
	npm ci

fetch:
	uv run --locked python -m pocket_galaxy.fetch data/lsdb $(REGIONS)

build:
	uv run --locked python -m pocket_galaxy.tiles $(SOURCE) data/build data/site

# The same build where the kernel kills it beyond 1 GB, swap included. The peak is its last line.
build-1gb:
	docker run --rm --memory 1000000000 --memory-swap 1000000000 --user $(shell id -u):$(shell id -g) \
		--volume $(CURDIR):/project --workdir /project --env HOME=/tmp --env UV_PROJECT_ENVIRONMENT=/tmp/venv \
		ghcr.io/astral-sh/uv:0.12.5-python3.13-trixie-slim \
		uv run --locked --no-dev python -m pocket_galaxy.tiles $(SOURCE) data/build data/site

# The tiles against the map of counts that LSDB publishes (6 MB). Takes the same SOURCE as make build.
verify:
	uv run --locked python -m pocket_galaxy.tiles.verify $(SOURCE) data/site

# The map, with the tiles written by make build.
serve: node_modules/.package-lock.json
	npm run dev

# The API on the sources of one region, at http://127.0.0.1:8000/docs. The first run downloads the rows. Needs Docker.
api: bench-rows
	docker compose up --build

# The tiles in one file, with their licence, to attach to a release. The repository keeps its checksum.
archive:
	COPYFILE_DISABLE=1 tar --no-xattrs --numeric-owner -cf data/tiles.tar \
		-C $(CURDIR) LICENSE-DATA -C $(or $(SITE),$(CURDIR)/data/site) bright.parquet journey manifest.json points science space
	shasum -a 256 data/tiles.tar > web/tiles.sha256

data/tiles.tar:
	mkdir -p data
	curl --fail --location --output $@.tmp $(TILES)
	mv $@.tmp $@

# The site as it goes online, in web/dist: the page with the tiles of the release, not those of make build.
site: data/tiles.tar node_modules/.package-lock.json
	shasum -a 256 --check web/tiles.sha256
	rm -rf data/release
	mkdir data/release
	tar -xf data/tiles.tar -C data/release
	SITE=$(CURDIR)/data/release npm run build

# Frames and weight of the map, on the tiles written by make build. Needs a graphics card and an idle machine.
measure-map: node_modules/.package-lock.json
	npm run chromium
	npm run measure

# The pictures of the README, on the tiles written by make build for the full sky.
pictures: node_modules/.package-lock.json
	npm run chromium
	npm run pictures

sizes:
	uv run --locked python -m pocket_galaxy.sizes docs/column_sizes.csv

hr:
	uv run --locked python -m pocket_galaxy.hr $(REGION_0010) data/hr
	cp data/hr/physical.png docs/hr.png
	cp data/hr/comparison.png docs/hr-comparison.png

survey:
	uv run --locked python -m pocket_galaxy.survey docs/survey

layers:
	uv run --locked python -m pocket_galaxy.survey.layers docs/survey/layers.csv

# The names of the stars and the lines of the constellations, on the sources of the site.
landmarks:
	uv run --locked python -m pocket_galaxy.landmarks data/site web/src/landmarks.json

# The files that the map reads at ESA, with their sizes.
esa-files:
	uv run --locked python -m pocket_galaxy.fetch.region_sizes web/src/esa-files.json

# The files that the tests read. The tiles come from make fetch and make build.
extracts:
	uv run --locked python -c "from pocket_galaxy.database import connect; [connect().execute(open(f'tests/data/{name}.sql').read()) for name in ('pleiades', 'esa', 'sky', 'blocks', 'distances')]"
	cp data/site/journey/6/0.parquet tests/data/journey-6-0.parquet
	cp data/site/science/8/1.parquet tests/data/science-8-1.parquet
	uv run --locked python tests/generate/limits.py 'data/lsdb/dataset/*/*/*.parquet' tests/data/limits.parquet

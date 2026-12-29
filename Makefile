.PHONY: check sizes hr survey

check:
	uv run --locked ruff format --check
	uv run --locked ruff check
	uv run --locked mypy
	uv run --locked pytest

sizes:
	uv run --locked python -m pocket_galaxy.sizes docs/column_sizes.csv

hr:
	uv run --locked python -m pocket_galaxy.hr data/region=0010/*/*.parquet data/hr.png

survey:
	uv run --locked python -m pocket_galaxy.survey docs/survey

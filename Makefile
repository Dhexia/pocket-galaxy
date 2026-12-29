.PHONY: check sizes

check:
	uv run --locked ruff format --check
	uv run --locked ruff check
	uv run --locked mypy
	uv run --locked pytest

sizes:
	uv run --locked python -m pocket_galaxy.sizes docs/column_sizes.csv

# The local API: make api. The map has no server.
FROM ghcr.io/astral-sh/uv:0.12.5-python3.13-trixie-slim@sha256:d1e005e6f5aac724b7554db95f1c128a77d8d35b59ebe70e188852b4bdad3a3d AS build
WORKDIR /project
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY LICENSE pyproject.toml uv.lock ./
RUN uv sync --locked --no-default-groups --group api --no-install-project
COPY src src
RUN uv sync --locked --no-default-groups --group api --no-editable

FROM python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f
COPY --from=build /project/.venv /project/.venv
USER nobody
EXPOSE 8000
ENTRYPOINT ["/project/.venv/bin/python", "-m", "pocket_galaxy.api", "/rows", "0.0.0.0"]

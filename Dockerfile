# The local API, started by compose.yaml. The map has no server.

# Fixed by digest, since a tag can move.
ARG UV_IMAGE=ghcr.io/astral-sh/uv:0.12.5-python3.13-trixie-slim@sha256:d1e005e6f5aac724b7554db95f1c128a77d8d35b59ebe70e188852b4bdad3a3d
ARG PYTHON_IMAGE=python:3.13-slim-trixie@sha256:8ecf205d1da0963036b80808e1d91b2a92c6eb305ecf9e663b5b4934e33d0f1f


FROM ${UV_IMAGE} AS builder

WORKDIR /project
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# The dependencies have their own layer: a change in src does not install them again.
COPY LICENSE pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-default-groups --group api --no-install-project

COPY src src
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-default-groups --group api --no-editable


FROM ${PYTHON_IMAGE} AS runner

COPY --from=builder /project/.venv /project/.venv
ENV PATH=/project/.venv/bin:$PATH

USER nobody
EXPOSE 8000

ENTRYPOINT ["python", "-m", "pocket_galaxy.api"]
CMD ["/rows", "0.0.0.0"]

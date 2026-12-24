# syntax=docker/dockerfile:1

FROM python:3.12-slim AS builder

ENV UV_VERSION=0.13.5 \
    UV_INSTALL_DIR=/usr/local/bin \
    UV_NO_CACHE=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates \
    && curl -LsSf https://astral.sh/uv/install.sh | sh \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install third-party dependencies first for better layer caching
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project

# Copy source and install the application package into .venv
COPY src ./src
RUN uv sync --frozen --no-dev --no-editable


FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    XDG_CACHE_HOME=/app/.cache \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app

RUN groupadd --system appuser && useradd --system --create-home --gid appuser appuser

COPY --from=builder --chown=appuser:appuser /app/.venv /app/.venv
COPY --chown=appuser:appuser alembic.ini ./
COPY --chown=appuser:appuser migrations ./migrations
COPY --chown=appuser:appuser docker/entrypoint.sh ./entrypoint.sh

RUN sed -i 's/\r$//' /app/entrypoint.sh && chmod +x /app/entrypoint.sh \
    && mkdir -p /app/.cache && chown -R appuser:appuser /app/.cache

USER appuser

# Pre-warm RenderCV's Typst package cache (@preview/fontawesome) at build time
RUN python -c "import tempfile, pathlib, subprocess; d=tempfile.mkdtemp(); p=pathlib.Path(d)/'w.yaml'; p.write_text('cv:\n  name: Warmup\n'); subprocess.run(['rendercv', 'render', str(p), '-nomd', '-nohtml', '-nopng', '-pdf', str(pathlib.Path(d)/'w.pdf'), '-q'], check=True)"

EXPOSE 8000

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]

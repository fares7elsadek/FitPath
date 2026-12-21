#!/bin/sh
set -e

echo "Running database migrations..."
alembic upgrade heads

if [ -n "${SEED_USER_EMAIL:-}" ] && [ -n "${SEED_USER_PASSWORD:-}" ]; then
    echo "Seeding predefined user..."
    fitpath seed-user
fi

exec "$@"

#!/bin/sh
set -eu

python manage.py migrate --noinput
python manage.py seed_roles
python manage.py collectstatic --noinput

PORT="${PORT:-8000}"
WORKERS="${GUNICORN_WORKERS:-2}"

exec gunicorn config.wsgi:application \
  --bind "0.0.0.0:${PORT}" \
  --workers "${WORKERS}" \
  --threads 2 \
  --timeout 60 \
  --access-logfile - \
  --error-logfile -

#!/bin/bash
set -euo pipefail
psql -v ON_ERROR_STOP=1 -v pw="$PREFECT_DB_PASSWORD" --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE prefect LOGIN PASSWORD :'pw';
CREATE DATABASE prefect OWNER prefect;
SQL
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname prefect -c 'CREATE EXTENSION IF NOT EXISTS pg_trgm;'

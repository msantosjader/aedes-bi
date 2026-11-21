#!/bin/bash
# Aplica, em ordem e uma única vez, os arquivos de db/migrations.
set -euo pipefail
export PGPASSWORD="$POSTGRES_PASSWORD"
P=(psql -v ON_ERROR_STOP=1 -h db -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q)
"${P[@]}" -c 'CREATE TABLE IF NOT EXISTS public.schema_migrations (arquivo text PRIMARY KEY, aplicado_em timestamptz NOT NULL DEFAULT now());'
for f in /migrations/*.sql; do
  n=$(basename "$f")
  if [ "$("${P[@]}" -tAc "SELECT 1 FROM public.schema_migrations WHERE arquivo='$n'")" = "1" ]; then continue; fi
  echo "aplicando $n"
  "${P[@]}" -1 -f "$f" -c "INSERT INTO public.schema_migrations(arquivo) VALUES ('$n')"
done
echo "migrações em dia"

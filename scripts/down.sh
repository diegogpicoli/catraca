#!/usr/bin/env bash
# Derruba tudo que a subida iniciou. Mantém o volume com os dados (catraca-db).
# Por garantia, derruba também o projeto dos gates se tiver ficado de pé.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "erro: docker não encontrado." >&2
  exit 1
fi

docker compose down --remove-orphans
docker compose -f compose.gates.yaml down -v --remove-orphans
echo "Catraca derrubada."

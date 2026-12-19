#!/usr/bin/env bash
# Sobe o banco e a aplicação (migrações e seed rodam no início do container app).
# Termina com código 0 só quando o app está saudável.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "erro: docker não encontrado. Instale o Docker (com Compose v2) e tente de novo." >&2
  exit 1
fi

docker compose up -d --build --wait

export WEB="http://localhost:3000"
export API="http://localhost:3000"
echo "Catraca no ar."
echo "WEB=$WEB"
echo "API=$API"

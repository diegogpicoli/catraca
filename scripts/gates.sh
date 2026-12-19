#!/usr/bin/env bash
# Gates: (1) checagem de rastreabilidade no host; (2) testes automatizados em container,
# num projeto Compose separado (catraca-gates) com banco descartável.
# Código 0 só se as duas etapas passarem. Não usa a porta 3000 nem os dados do produto.
set -euo pipefail
cd "$(dirname "$0")/.."

for comando in docker node; do
  if ! command -v "$comando" >/dev/null 2>&1; then
    echo "erro: $comando não encontrado." >&2
    exit 1
  fi
done

status=0

echo "== Gate 1: rastreabilidade =="
if node scripts/rastreabilidade.mjs; then
  echo "rastreabilidade: aprovada"
else
  echo "rastreabilidade: REPROVADA" >&2
  status=1
fi

echo
echo "== Gate 2: testes automatizados (container, projeto catraca-gates) =="
limpar() {
  docker compose -f compose.gates.yaml down -v --remove-orphans >/dev/null 2>&1 || true
}
trap limpar EXIT
if docker compose -f compose.gates.yaml run --rm --build teste; then
  echo "testes: aprovados"
else
  echo "testes: REPROVADOS" >&2
  status=1
fi

echo
if [ "$status" -eq 0 ]; then
  echo "GATES: OK"
else
  echo "GATES: FALHARAM" >&2
fi
exit "$status"

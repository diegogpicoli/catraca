# Catraca

MVP de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups): organizadores criam e operam os próprios eventos, participantes compram na vitrine e parceiros vendem pela API. Construído por agentes a partir de um brief; o PRD está em [`docs/prd.md`](docs/prd.md).

## Como rodar

Pré-requisitos: Linux ou macOS, Docker (Compose v2), Git e Node.js LTS (o Node do host só roda a checagem de rastreabilidade dos gates; o produto roda em container). A porta 3000 precisa estar livre.

```bash
git clone <url deste repositório> catraca && cd catraca
./scripts/up.sh      # sobe banco e aplicação; migrações e seed rodam sozinhas
./scripts/gates.sh   # checagem de rastreabilidade + testes automatizados
./scripts/down.sh    # derruba tudo (os dados do banco são mantidos)
```

Não há `.env`, variável de ambiente nem chave externa a configurar.

## Endereços

- `$WEB` = `http://localhost:3000`
- `$API` = `http://localhost:3000` (rotas da API de parceiros em `/api/partner/...`, a completar em F05)
- Saúde: `http://localhost:3000/saude`

## Credenciais

Contas criadas pela seed (valores locais de desenvolvimento, sem valor de segredo real):

| Conta | E-mail | Senha | Papel |
|---|---|---|---|
| Organizador A | `organizador.a@example.com` | `catraca123` | organizador |
| Organizador B | `organizador.b@example.com` | `catraca123` | organizador |
| Participante | `participante@example.com` | `catraca123` | participante |

Chave de parceiro (`X-Api-Key`): a completar em F05.

## Mapa dos artefatos

| O quê | Onde |
|---|---|
| PRD | `docs/prd.md` |
| Spec, plano e contrato de cada feature | `features/<ID>/` |
| Relatórios de avaliação | `features/<ID>/avaliacoes/` |
| Estado das features | `estado.json` |
| Instruções dos agentes | `AGENTS.md` (o `CLAUDE.md` aponta para ele) |
| Comandos | `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh` |
| Checagem de rastreabilidade | `scripts/rastreabilidade.mjs` |
| Código e migrações | `src/`, `db/migrations/` |
| Testes | `test/` |

## Decisões

- **Stack (F01):** Node.js 22 com ESM, Express 5 e `pg`; PostgreSQL 16; HTML gerado no servidor, sem framework de front-end e sem build; testes com `node:test`. Hash de senha com `scrypt` do `node:crypto`. Versões exatas no `package.json`, com `package-lock.json`.
  - *Por quê:* a máquina do avaliador só tem Docker, Git e Node LTS, então tudo roda em container. Um banco de verdade desde a fundação, porque a garantia de lotação (R07, F04) depende de transação e de trava de linha. Poucas dependências e nenhuma etapa de build: nenhum critério avalia design.
- **Harness (F01):** `up`, `down` e `gates` em bash; o Compose do produto (projeto `catraca`) é separado do dos gates (projeto `catraca-gates`, banco descartável), para os gates não tocarem na porta 3000 nem nos dados do produto.
- Concorrência de lotação e gateway simulado: a completar em F04.
- API de parceiros e chave: a completar em F05.
- Processo de avaliação por agentes e o que ele mostrou: a completar ao fim das waves.

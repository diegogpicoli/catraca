# Catraca

MVP de venda de ingressos para eventos pequenos (shows em bar, workshops, meetups): organizadores criam e operam os próprios eventos, participantes compram na vitrine e parceiros vendem pela API. Construído por agentes a partir de um brief; o PRD está em [`docs/prd.md`](docs/prd.md).

## Como rodar

Pré-requisitos: Linux ou macOS, Docker (Compose v2), Git e Node.js LTS (o Node do host só roda a checagem de rastreabilidade dos gates; o produto roda em container). A porta 3000 precisa estar livre.

```bash
git clone https://github.com/diegogpicoli/catraca.git catraca && cd catraca
./scripts/up.sh      # sobe banco e aplicação; migrações e seed rodam sozinhas
./scripts/gates.sh   # checagem de rastreabilidade + testes automatizados
./scripts/down.sh    # derruba tudo (os dados do banco são mantidos)
```

Não há `.env`, variável de ambiente nem chave externa a configurar.

## Endereços

- `$WEB` = `http://localhost:3000`
- `$API` = `http://localhost:3000`, com a API de parceiros em `/api/partner/...`:
  - `GET $API/api/partner/events`: eventos à venda (`id`, `name`, `startsAt`, `priceCents`, `availableSeats`);
  - `POST $API/api/partner/events/{eventId}/purchases`: compra, com corpo JSON `{"buyerEmail", "cardNumber"}`; responde `202` com `ticketId`, `code` e `status`;
  - `GET $API/api/partner/tickets/{ticketId}`: consulta de ingresso (`ticketId`, `code`, `eventId`, `status`, `checkedIn`).
- Saúde: `http://localhost:3000/saude`

## Credenciais

Contas criadas pela seed (valores locais de desenvolvimento, sem valor de segredo real):

| Conta | E-mail | Senha | Papel |
|---|---|---|---|
| Organizador A | `organizador.a@example.com` | `catraca123` | organizador |
| Organizador B | `organizador.b@example.com` | `catraca123` | organizador |
| Participante | `participante@example.com` | `catraca123` | participante |

Chave de parceiro, enviada no cabeçalho `X-Api-Key` das três rotas da API (sem ela, ou com outra, a resposta é `401`):

```bash
curl -s -H "X-Api-Key: catraca-parceiro-dev" "$API/api/partner/events"
```

A chave `catraca-parceiro-dev` é um valor local de desenvolvimento, sem valor de segredo real.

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
| PRs da wave paralela (W5) | [F05, API de parceiros: PR 5](https://github.com/diegogpicoli/catraca/pull/5), [F06, check-in: PR 6](https://github.com/diegogpicoli/catraca/pull/6) e [F07, painel: PR 7](https://github.com/diegogpicoli/catraca/pull/7) |

## Decisões

- **Stack (F01):** Node.js 22 com ESM, Express 5 e `pg`; PostgreSQL 16; HTML gerado no servidor, sem framework de front-end e sem build; testes com `node:test`. Hash de senha com `scrypt` do `node:crypto`. Versões exatas no `package.json`, com `package-lock.json`.
  - *Por quê:* a máquina do avaliador só tem Docker, Git e Node LTS, então tudo roda em container. Um banco de verdade desde a fundação, porque a garantia de lotação (R07, F04) depende de transação e de trava de linha. Poucas dependências e nenhuma etapa de build: nenhum critério avalia design.
- **Harness (F01):** `up`, `down` e `gates` em bash; o Compose do produto (projeto `catraca`) é separado do dos gates (projeto `catraca-gates`, banco descartável), para os gates não tocarem na porta 3000 nem nos dados do produto.
- **Como R07 se mantém sob concorrência (F04):** toda compra trava a linha do evento (`SELECT ... FOR UPDATE`), conta dentro da mesma transação os ingressos `pending` e `confirmed` e só então grava o ingresso; a edição de lotação trava a mesma linha e recusa um valor abaixo das vagas ocupadas. Vitrine e API usam o mesmo núcleo (`src/compras.js`).
  - *Por quê:* as compras simultâneas do mesmo evento são serializadas no banco, então a segunda só conta depois do commit da primeira. Não há contador desnormalizado que possa divergir dos ingressos.
- **Como o gateway assíncrono foi construído (F04):** a compra grava junto com o ingresso a decisão (pelo final do cartão) e o instante da resposta, e responde sem esperar; um aplicador dentro da aplicação roda a cada 250 ms e aplica as respostas vencidas só em ingressos ainda `pending` (`WHERE status = 'pending'`), então uma resposta tardia não muda um ingresso que já saiu desse status. A variável `GATEWAY_ESCALA_ATRASO` encurta o atraso e existe só para os testes: o `compose.gates.yaml` a define, o produto não (escala 1, os tempos de R08).
  - *Por quê:* como a resposta pendente está no banco, ela sobrevive a reinício, e não é preciso fila nem outro serviço.
- **API de parceiros e chave (F05):** a API reusa o núcleo de compra da vitrine (`src/compras.js`), com `canal` igual a `api` e sem conta de comprador, então os dois canais dividem a mesma lotação e a garantia de R07 vale para os dois. A chave é uma só e fixa (`catraca-parceiro-dev`), checada antes de qualquer leitura do corpo, e as rotas não leem sessão nem formulário. As falhas seguem a ordem chave (`401`), corpo (`422`), evento (`404`) e vaga (`409`).
  - *Por quê:* o produto é local e nenhum critério pede mais de uma chave, então uma chave fixa documentada basta; reusar o núcleo evita que vitrine e API divirjam na contagem de vagas.
- **Como a avaliação foi isolada da implementação:** cada feature passou por sessões separadas do Claude Code. Uma sessão orquestradora escreveu PRD, specs, planos e contratos; uma sessão nova implementou; outra sessão nova, sem acesso à conversa da implementação, avaliou. O avaliador recebeu só o commit, o contrato e a spec, trabalhou num clone limpo em outra pasta, julgou o produto rodando e commitou um único arquivo, o relatório. Ele não podia alterar código, contrato nem `estado.json`.
  - *Por quê:* quem implementa tende a confirmar o próprio trabalho. O contrato é escrito antes do código, então o que será cobrado não se adapta ao que foi feito.
  - *O que o processo mostrou:* as oito features foram aprovadas na primeira avaliação formal. Os problemas apareceram antes dela, quando a sessão orquestradora conferiu cada entrega: na F07, a Receita estourava o inteiro do banco acima de R$ 21.474.836,47, e um teste falhava às vezes porque outro arquivo de teste confirmava os ingressos pendentes dele. Na F08, a spec já previa uma trava cruzada entre o gateway e o cancelamento, e o implementador a reproduziu com o código antigo antes de corrigir.

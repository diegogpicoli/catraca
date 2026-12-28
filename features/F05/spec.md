# F05. API de parceiros: spec

Critérios do PRD: F05-C01 a F05-C07, X07 (F03 → F05) e X08 (F04 → F05). Também prepara a parte de F05 em X15, X16 e X17, que o contrato de F08 cobra.

## Objetivo

Dar ao parceiro três rotas de contrato fixo: listar os eventos à venda, comprar um ingresso e consultar um ingresso. A venda usa o núcleo de F04, então vitrine e API dividem a mesma lotação.

## Decisões técnicas

### Módulo e montagem

- As rotas ficam em `src/parceiros.js`, num `express.Router()` exportado como `parceiros`.
- `src/app.js` monta `app.use('/api/partner', parceiros)` **antes** do `express.urlencoded` global e do `carregarUsuario`: a API não lê formulário nem sessão.
- Nada muda em `src/compras.js`, `src/eventos.js` e `src/gateway.js`. A feature só usa `comprar`, `validarCartao`, `vagasDisponiveis`, `listarVitrine` e `paraIsoComOffset`.
- Não há migração: `ingressos` já tem `canal`, `comprador_id` nulo e `checked_in`.

### Chave (F05-C01)

- A chave é fixa: `CHAVE_PARCEIRO = 'catraca-parceiro-dev'`, exportada por `src/parceiros.js`. É um valor de desenvolvimento documentado no README, não um segredo.
- O primeiro middleware do router compara o cabeçalho `X-Api-Key` com a chave. Ausente ou diferente: `401` com `{"error":"unauthorized"}`.
- A checagem vem antes da leitura do corpo. Um corpo inválido sem chave responde `401`, não `422`.

### Rotas

**`GET /api/partner/events`** responde `200` com um array, ordenado por início. Sem eventos, o array é vazio. Cada item tem exatamente estes campos:

| Campo | Origem |
|---|---|
| `id` | `eventos.id` |
| `name` | `eventos.nome` |
| `startsAt` | `paraIsoComOffset(inicio)`, por exemplo `2026-12-05T21:00:00-03:00` |
| `priceCents` | `eventos.preco_cents`, número inteiro |
| `availableSeats` | `vagasDisponiveis(evento)`, número inteiro |

**`POST /api/partner/events/:eventId/purchases`** recebe `{ "buyerEmail", "cardNumber" }`, lido com `express.json()` só neste router. As checagens seguem esta ordem:

| Ordem | Situação | Resposta |
|---|---|---|
| 1 | Corpo inválido | `422` com `{"error":"invalid_request"}` |
| 2 | `comprar` devolve `indisponivel` (inexistente, rascunho ou cancelado) | `404` com `{"error":"event_not_available"}` |
| 3 | `comprar` devolve `esgotado` | `409` com `{"error":"sold_out"}` |
| 4 | Sucesso | `202` com `{ "ticketId", "code", "status": "pending" }` |

É corpo inválido:
- JSON malformado, corpo ausente, `Content-Type` que não é JSON, ou JSON que não é um objeto;
- `buyerEmail` ausente, que não é texto, ou fora de `^[^\s@]+@[^\s@]+\.[^\s@]+$`;
- `cardNumber` ausente, que não é texto, ou que `validarCartao` recusa.

Qualquer erro do leitor de JSON (`4xx` do `express.json`) vira o mesmo `422`, e não uma página de erro do Express.

A compra chama `comprar({ eventoId, compradorId: null, compradorEmail, canal: 'api', cartao })`, com o e-mail em minúsculas. Mesmo que o e-mail seja o de uma conta, `comprador_id` fica nulo, e o ingresso não aparece em "Meus ingressos" de ninguém (F05-C07).

**`GET /api/partner/tickets/:ticketId`** responde `200` para ingresso de qualquer canal, com exatamente `{ "ticketId", "code", "eventId", "status", "checkedIn" }`. O `status` é o valor guardado no banco e `checkedIn` é booleano. Ingresso inexistente: `404` com `{"error":"ticket_not_found"}`.

**Erro inesperado** nas rotas da API: `500` com `{"error":"internal_error"}`, com o erro no log do servidor.

### Testes (`test/parceiros.test.js`)

Os helpers próprios da feature ficam no próprio arquivo de teste. `test/apoio.js` não muda, porque F05, F06 e F07 são implementadas ao mesmo tempo.

Casos mínimos:
- `401` nas três rotas, sem chave e com chave errada, inclusive com corpo inválido;
- os campos exatos de cada resposta de sucesso;
- rascunho fora da lista e com `404` na compra; publicado na lista;
- cada caso de corpo inválido com `422`, inclusive JSON malformado e evento inexistente com corpo inválido;
- `409` sem criar ingresso;
- compra na vitrine baixando `availableSeats`, e compra pela API esgotando a vitrine;
- recusa liberando a vaga nos dois canais;
- consulta de ingresso da vitrine e da API, inexistente, e com `checked_in` verdadeiro;
- compra com o e-mail de um participante que não aparece em "Meus ingressos" dele;
- **rajada (F05-C05):** 5 rodadas, cada uma num evento novo com lotação 5, com 30 compras simultâneas pela API, dando exatamente 5 `202` e 25 `409`, e 5 ingressos ocupando vaga no banco;
- **rajada mista:** num evento com lotação 5, 15 compras pela vitrine e 15 pela API ao mesmo tempo, com exatamente 5 aceitas no total.

### README

Só os três trechos marcados "a completar em F05":
- **Endereços:** as três rotas da API.
- **Credenciais:** a chave `catraca-parceiro-dev`, no cabeçalho `X-Api-Key`.
- **Decisões:** a API reusa o núcleo de compra da vitrine, e a chave é fixa por o produto ser local.

## Fora desta feature

- O registro do check-in (F06), o painel (F07) e o cancelamento (F08).
- Mais de uma chave, limite de requisições e paginação.

# F08. Cancelamento de evento: spec

Critérios do PRD: F08-C01 a F08-C05, X13 (F03 → F08), X14 (F04 → F08), X15 (F05 → F08), X16 (F06 → F08) e X17 (F07 → F08).

## Objetivo

O organizador cancela um evento publicado pela página de gestão. O cancelamento é irreversível e vale na hora em todas as partes do produto: vitrine, API, compra, edição, check-in e painel.

## O que já existe e não muda

As features anteriores já leem o status do evento e dos ingressos. F08 grava os status e não repete estas regras:

- a vitrine, a página do evento e a listagem da API mostram só eventos `publicado` (F03, F05);
- `comprar` recusa evento que não está `publicado`, lendo o status depois de travar a linha do evento (F04);
- `publicarEvento` só muda evento em `rascunho` (F03);
- `vagasDisponiveis` devolve zero em evento `cancelado` (F04);
- o check-in responde `Evento cancelado` na ordem de R10 (F06), e o campo continua disponível;
- o painel conta pelo status dos ingressos (F07);
- "Meus ingressos" já tem os rótulos `cancelado` e `estornado` (F04).

Não há migração: os status já são aceitos pelos `CHECK` de `eventos` e `ingressos`.

## Decisões técnicas

### Módulo e montagem

- A regra, a seção 60 e a rota ficam em `src/cancelamento.js`, num `express.Router()` exportado como `cancelamento`, montado em `src/app.js` junto de `gestao`, `checkin` e depois da guarda de `/organizador`.

### Regra (`cancelarEvento(eventoId, organizadorId)`)

Numa transação, nesta ordem:

1. Trava o evento do organizador com `SELECT status FROM eventos WHERE id = $1 AND organizador_id = $2 FOR UPDATE`.
2. Se não existe ou não está `publicado`, não grava nada e devolve `null`.
3. Muda o evento para `cancelado`.
4. Numa única instrução, muda os ingressos do evento: `confirmed` vira `refunded` e `pending` vira `cancelled`. `declined` não muda. `checked_in` e `resolvido_em` também não mudam.
5. Devolve a linha do evento.

Evento e ingressos mudam no mesmo commit, então o prazo de 10 segundos de R11 é cumprido na própria resposta, sem processo em segundo plano.

**Por que as travas:**
- A compra e a edição travam a mesma linha com `FOR UPDATE`. Uma compra em andamento termina antes, e o passo 4, que é outra instrução, já enxerga o ingresso dela. Uma compra que chega depois lê `cancelado` e é recusada. Nenhum ingresso fica `pending` ou `confirmed` num evento cancelado.
- O check-in segura o evento com `FOR SHARE`: ou termina antes do cancelamento, ou responde `Evento cancelado`.

### Gateway (`src/gateway.js`, de F04)

O `WHERE status = 'pending'` já impede que uma resposta tardia mude um ingresso cancelado (F08-C04). Falta evitar uma trava cruzada: o aplicador muda ingressos de vários eventos numa instrução, e o cancelamento muda vários ingressos de um evento. Em ordens diferentes, um pode esperar o outro, e o Postgres derrubaria um dos dois com erro.

- `processarRespostas` passa a escolher os ingressos vencidos com `SELECT id ... WHERE status = 'pending' AND gateway_resolve_em <= now() FOR UPDATE SKIP LOCKED` e a mudar só esses. O `UPDATE` continua com `status = 'pending'` na condição.
- Assim o aplicador nunca espera por um ingresso travado: ele o pula e o pega no ciclo seguinte, 250 ms depois, se ainda estiver `pending`.
- O retorno (quantos ingressos mudaram), o intervalo e os atrasos não mudam.

### Edição e publicação (`src/eventos.js` e `src/gestao.js`, de F03)

- `atualizarEvento` lê o status junto com a trava que já faz. Se for `cancelado`, não grava nada e devolve `{ erro: 'cancelado' }`.
- `POST /organizador/eventos/:id/editar` num evento cancelado responde `409` com a página de gestão no estado atual, qualquer que seja o corpo: o status é checado antes da validação dos campos, e de novo dentro da trava. Isso cobre quem ainda tem aberta a página de antes do cancelamento.
- **Seção 20 (edição)** em evento cancelado: sem formulário, com o texto `Este evento foi cancelado e não pode mais ser editado.`
- **Seção 30 (publicação)** em evento cancelado: não aparece.
- `POST /organizador/eventos/:id/publicar` não muda: em evento cancelado, responde `303` para a página de gestão sem mudar nada.

### Seção e rota

- **Seção 60:** título `Cancelamento`.
  - Evento `publicado`: o aviso `O cancelamento é irreversível: o evento sai de venda, os ingressos confirmados são estornados e os pendentes são cancelados.` e um formulário `POST /organizador/eventos/:id/cancelar` com o botão `Cancelar evento`.
  - Evento `rascunho` ou `cancelado`: a seção não aparece.
- **`POST /organizador/eventos/:id/cancelar`:** passa por `eventoDoDono`, então evento de outro organizador responde `404` sem dados (R13). Chama `cancelarEvento` e responde `303` para a página de gestão. Em rascunho ou evento já cancelado, responde o mesmo `303` sem mudar nada, como a publicação.
- O texto `Evento cancelado` fica reservado à mensagem de R10. Nenhuma outra parte da página de gestão o usa, para não confundir a leitura do resultado do check-in.

### Testes (`test/cancelamento.test.js`)

O banco dos testes é dividido entre arquivos que rodam ao mesmo tempo, e qualquer um pode chamar `processarRespostas`. Ingresso que precisa continuar `pending` durante o teste tem `gateway_resolve_em` adiado em uma hora.

Casos mínimos:

- `cancelarEvento`: muda o evento, os confirmados e os pendentes, e deixa os recusados como estão; rascunho, cancelado, inexistente e de outro organizador devolvem `null` sem gravar nada;
- ingressos de outro evento não mudam;
- resposta tardia: depois do cancelamento, com `gateway_resolve_em` vencido, `processarRespostas` não muda nenhum ingresso do evento, tanto com decisão de aprovar quanto de recusar;
- compras dos dois canais e cancelamento ao mesmo tempo, em 5 eventos novos: no fim, nenhum ingresso `pending` ou `confirmed`, e toda compra respondeu aceita ou indisponível;
- check-ins e cancelamento ao mesmo tempo: toda mensagem é `Entrada liberada` ou `Evento cancelado`, e todo ingresso termina `refunded`;
- cancelamento e `processarRespostas` ao mesmo tempo, com muitos ingressos vencidos, em várias rodadas: nenhum erro, e no fim só `refunded`, `cancelled` e `declined`;
- `processarRespostas` não espera um ingresso travado por outra transação e o aplica depois que ela termina;
- edição: `409` em evento cancelado com corpo válido e com corpo inválido, sem gravar; `atualizarEvento` devolve `{ erro: 'cancelado' }`;
- página de gestão: a seção 60 só em `publicado`; em `cancelado`, sem formulário de edição, de publicação nem de cancelamento;
- pela rota, com vendas da vitrine e da API e um check-in: vitrine, listagem da API, compra nos dois canais, consulta de ingresso, "Meus ingressos", check-in e painel depois do cancelamento;
- acesso: organizador B `404` sem dados, participante `403`, visitante `303` para a entrada, e o evento continua `publicado`.

## Fora desta feature

- Cancelamento ou transferência de ingresso pelo participante, e cancelamento de rascunho.
- Aviso por e-mail e devolução de dinheiro num gateway real.

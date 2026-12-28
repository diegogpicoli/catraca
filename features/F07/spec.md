# F07. Painel do evento: spec

Critérios do PRD: F07-C01 a F07-C04, X11 (F03 → F07) e X12 (F04 → F07). Também prepara a parte de F07 em X17, que o contrato de F08 cobra.

## Objetivo

Mostrar, na página de gestão, os seis números do evento, sempre calculados a partir dos ingressos e iguais para vendas da vitrine e da API.

## Decisões técnicas

### Módulo e montagem

- Tudo fica em `src/painel.js`: o cálculo e a seção da página de gestão.
- O módulo registra a seção com `registrarSecao(50, ...)`, a ordem reservada em F03. `src/app.js` só precisa importá-lo (`import './painel.js'`): não há rota nova.
- Não há migração nem número guardado. Tudo é calculado na hora, sobre `ingressos`, para nada poder divergir.

### Números (`calcularPainel(evento)`)

| Rótulo | Cálculo |
|---|---|
| `Confirmados` | ingressos `confirmed`, com ou sem check-in |
| `Pendentes` | ingressos `pending` |
| `Check-ins` | ingressos `confirmed` com `checked_in` verdadeiro |
| `Vagas disponíveis` | `vagasDisponiveis(evento)` de F04 (R05) |
| `Receita` | soma de `preco_cents` dos ingressos `confirmed`, com `formatarReais` |
| `Estornados` | ingressos `refunded` |

- As contagens e a soma saem de uma única consulta, com `count(*) FILTER (...)` e `coalesce(sum(preco_cents) FILTER (...), 0)`.
- A Receita soma o `preco_cents` gravado em cada ingresso, nunca o preço atual do evento (R03).
- Um ingresso estornado que já tinha passado pelo check-in não conta em Check-ins nem na Receita, porque o status deixou de ser `confirmed`.
- `declined` e `cancelled` não contam em nenhum número.
- O canal da venda não entra no cálculo: vitrine e API contam igual (R12).

### Seção 50

- Título `Painel` e uma lista `<ul id="painel">` com um item por número, na ordem da tabela, no formato `Rótulo: valor`. Por exemplo: `<li>Confirmados: 3</li>` e `<li>Receita: R$ 350,00</li>`.
- Aparece em qualquer status do evento. Um rascunho mostra zeros, Receita `R$ 0,00` e Vagas disponíveis igual à lotação.
- A página já passa por `eventoDoDono` (F03), então só o dono vê o painel (F07-C04).
- Para ver números novos, basta recarregar a página.

### Testes (`test/painel.test.js`)

Os helpers próprios da feature ficam no próprio arquivo de teste. `test/apoio.js` não muda, porque F05, F06 e F07 são implementadas ao mesmo tempo.

Casos mínimos:
- evento sem vendas, em rascunho e publicado;
- um evento com ingressos em todos os status, conferindo os seis números;
- Receita com compras antes e depois de mudar o preço;
- check-in contado, e um estornado com `checked_in` verdadeiro não contado;
- venda do canal `api`, criada com `comprar`, somada à da vitrine;
- evento cancelado com Vagas disponíveis 0;
- organizador B, participante e visitante sem nenhum número do painel.

O check-in e o cancelamento são simulados nos testes direto no banco, porque são de F06 e F08.

## Fora desta feature

- O registro do check-in (F06) e a mudança de status no cancelamento (F08).
- Gráficos, exportação e atualização em tempo real.

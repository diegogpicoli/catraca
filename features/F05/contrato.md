# F05. API de parceiros: contrato

## Pré-requisitos

- Os mesmos de F01: Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`; porta 3000 livre; nenhum container dos projetos `catraca` ou `catraca-gates` rodando; nenhuma variável de ambiente do projeto definida.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado, com `./scripts/up.sh` executado. `$WEB` e `$API` são `http://localhost:3000`.
- `$KEY` é a chave de parceiro, lida na seção Credenciais do README.
- Cookies de sessão do organizador A e do participante da seed, obtidos com `POST /entrar`, senha `catraca123`.
- Eventos criados e publicados pelo organizador A como em F03, com data futura e a lotação pedida em cada item.
- Cartões: `4000000000000001` (aprovado rápido), `4000000000000003` (aprovado lento) e `4000000000000004` (recusado lento).
- No Git Bash do Windows, valores que começam com `/` em argumentos do `curl` podem ser reescritos pelo MSYS: use `MSYS_NO_PATHCONV=1`, com caminho relativo para os arquivos de cookies.

## Itens verificáveis

- **F05-I01. Chave ausente ou inválida.**
  Como verificar: nas três rotas (`GET /api/partner/events`, `POST /api/partner/events/<id>/purchases` e `GET /api/partner/tickets/<id>`), chamar sem o cabeçalho e com `X-Api-Key: errada`. No `POST`, repetir sem a chave e com corpo inválido.
  Esperado: `401` com `{"error":"unauthorized"}` em todas as chamadas.

- **F05-I02. Listagem dos eventos à venda.**
  Como verificar: criar um evento com nome próprio, lotação 2, preço `100,00` e início conhecido; publicar; `curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"`.
  Esperado:
  - `200` com `Content-Type` JSON e um array;
  - o evento aparece com exatamente os campos `id`, `name`, `startsAt`, `priceCents` e `availableSeats`;
  - `priceCents` é `10000`, `availableSeats` é `2`, e `startsAt` é a data digitada, em ISO 8601 com `-03:00`.

- **F05-I03. Rascunho fora da API (X07).**
  Como verificar: criar um evento sem publicar; listar; tentar comprá-lo pela API; publicar; listar de novo.
  Esperado:
  - em rascunho, o evento não aparece na listagem, e a compra responde `404` com `{"error":"event_not_available"}`;
  - publicado, aparece com `priceCents` igual ao preço em centavos e `availableSeats` igual à lotação.

- **F05-I04. Compra pela API.**
  Como verificar: `curl -s -w "\n%{http_code} %{time_total}\n" -X POST "$API/api/partner/events/<id>/purchases" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"t1@example.com","cardNumber":"4000000000000003"}'`.
  Esperado: `202` em menos de 1 segundo, com exatamente `ticketId`, `code` e `status`, e `status` igual a `pending`.

- **F05-I05. Ordem e formato dos erros.**
  Como verificar, com a chave certa:
  1. num evento publicado: sem `buyerEmail`; sem `cardNumber`; `buyerEmail` igual a `semarroba`; `cardNumber` igual a `123`; JSON malformado; corpo vazio;
  2. corpo inválido (`"cardNumber":"123"`) num evento inexistente e num evento esgotado;
  3. corpo válido num evento inexistente;
  4. corpo válido num evento esgotado.
  Contar os ingressos no banco antes e depois.
  Esperado:
  - casos 1 e 2: `422` com `{"error":"invalid_request"}`;
  - caso 3: `404` com `{"error":"event_not_available"}`;
  - caso 4: `409` com `{"error":"sold_out"}`;
  - a contagem de ingressos não muda.

- **F05-I06. Vitrine e API dividem a mesma lotação (X08).**
  Como verificar: num evento publicado com lotação 2:
  1. comprar pela vitrine, como participante, com `4000000000000001`, e listar pela API;
  2. comprar pela API com `4000000000000004`, listar, tentar outra compra pela API e abrir `GET /eventos/<id>` como participante, tudo antes de 30 segundos;
  3. passados 45 segundos da compra do passo 2, consultar o ingresso, listar e abrir a página do evento de novo.
  Esperado:
  - passo 1: `availableSeats` cai para `1`;
  - passo 2: `availableSeats` é `0`, a nova compra responde `409` `sold_out`, e a vitrine mostra `Ingressos esgotados`;
  - passo 3: o ingresso está `declined`, `availableSeats` volta a `1`, e a página volta a oferecer `Comprar`.

- **F05-I07. Rajada de compras simultâneas.**
  Como verificar: duas rodadas, cada uma num evento novo com lotação 5: `seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API/api/partner/events/<id>/purchases" -H "X-Api-Key: $KEY" -H "Content-Type: application/json" -d '{"buyerEmail":"carga{}@example.com","cardNumber":"4000000000000001"}' | sort | uniq -c`. Contar no banco os ingressos do evento.
  Esperado: em cada rodada, exatamente 5 respostas `202` e 25 respostas `409`, e 5 ingressos no evento.

- **F05-I08. Consulta de ingresso de qualquer canal.**
  Como verificar: consultar `GET /api/partner/tickets/<ticketId>` para um ingresso comprado pela API, para um comprado na vitrine (o `id` vem do banco, pelo código) e para `tkt_inexistente`. Marcar um ingresso confirmado com `update ingressos set checked_in = true where id = '<id>'` e consultar de novo.
  Esperado:
  - `200` com exatamente `ticketId`, `code`, `eventId`, `status` e `checkedIn`, com os valores do banco;
  - `checkedIn` é `false` antes e `true` depois da marcação;
  - inexistente: `404` com `{"error":"ticket_not_found"}`.

- **F05-I09. Compra pela API não vira ingresso de conta.**
  Como verificar: comprar pela API com `"buyerEmail":"participante@example.com"` e abrir `GET /meus-ingressos` como o participante da seed.
  Esperado: o código do ingresso não aparece na página.

- **F05-I10. Testes automatizados e README.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"`; ler os testes da API em `test/` e as seções Endereços, Credenciais e Decisões do README.
  Esperado:
  - `saida=0`, com testes da chave, dos erros, da rajada pela API em várias rodadas e da rajada mista entre vitrine e API;
  - o README traz a chave de parceiro e as rotas, e nenhum trecho marcado "a completar em F05".

## Mapeamento

| Critério | Itens |
|---|---|
| F05-C01 | F05-I01, F05-I10 |
| F05-C02 | F05-I02, F05-I03 |
| F05-C03 | F05-I04 |
| F05-C04 | F05-I05, F05-I10 |
| F05-C05 | F05-I07, F05-I10 |
| F05-C06 | F05-I08 |
| F05-C07 | F05-I09 |
| X07 | F05-I03 |
| X08 | F05-I06 |

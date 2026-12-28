# F07. Painel do evento: contrato

## Pré-requisitos

- Os mesmos de F01: Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`; porta 3000 livre; nenhum container dos projetos `catraca` ou `catraca-gates` rodando; nenhuma variável de ambiente do projeto definida.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado, com `./scripts/up.sh` executado. `$WEB` é `http://localhost:3000`.
- Cookies de sessão do organizador A, do organizador B e do participante da seed, obtidos com `POST /entrar`, senha `catraca123`.
- Eventos criados e publicados pelo organizador A como em F03. Os ingressos são comprados na vitrine pelo participante (`POST /eventos/<id>/comprar`).
- Cartões: `4000000000000001` (aprovado rápido), `4000000000000002` (recusado rápido) e `4000000000000003` (aprovado lento).
- O check-in é de F06, a venda pela API é de F05 e o cancelamento é de F08. Aqui, eles são simulados no banco com `docker compose exec -T db psql -U catraca -d catraca -c "<update>"`, como cada item indica.
- No Git Bash do Windows, valores que começam com `/` em argumentos do `curl` podem ser reescritos pelo MSYS: use `MSYS_NO_PATHCONV=1`, com caminho relativo para os arquivos de cookies.

## Itens verificáveis

- **F07-I01. Painel na página de gestão (X11).**
  Como verificar: como organizador A, abrir a página de gestão de um evento em rascunho com lotação 3 e preço `100,00`; publicar e abrir de novo.
  Esperado: nas duas vezes, a seção `Painel` mostra `Confirmados: 0`, `Pendentes: 0`, `Check-ins: 0`, `Vagas disponíveis: 3`, `Receita: R$ 0,00` e `Estornados: 0`.

- **F07-I02. Receita pelo preço vigente em cada compra (X12).**
  Como verificar: no evento de F07-I01:
  1. comprar 2 ingressos com `4000000000000001` e esperar a confirmação;
  2. mudar o preço para `150,00` e abrir o painel;
  3. comprar mais 1 com `4000000000000001`, esperar a confirmação e abrir o painel.
  Esperado:
  - depois de mudar o preço: `Confirmados: 2`, `Vagas disponíveis: 1` e `Receita: R$ 200,00`;
  - no fim: `Confirmados: 3`, `Pendentes: 0`, `Vagas disponíveis: 0` e `Receita: R$ 350,00`.

- **F07-I03. Pendentes contam, recusados não (X12).**
  Como verificar: num evento novo com lotação 5 e preço `10,00`:
  1. comprar com `4000000000000003` e com `4000000000000002`;
  2. esperar o segundo ficar `recusado` e abrir o painel antes de 30 segundos da primeira compra;
  3. abrir de novo 41 segundos depois da primeira compra.
  Esperado:
  - antes: `Confirmados: 0`, `Pendentes: 1`, `Vagas disponíveis: 4`, `Receita: R$ 0,00` e `Estornados: 0`;
  - depois: `Confirmados: 1`, `Pendentes: 0`, `Vagas disponíveis: 4` e `Receita: R$ 10,00`.

- **F07-I04. Check-ins.**
  Como verificar: marcar 1 dos 3 ingressos confirmados de F07-I02 com `update ingressos set checked_in = true where codigo = '<código>'` e abrir o painel.
  Esperado: `Check-ins: 1`, `Confirmados: 3` e `Receita: R$ 350,00`.

- **F07-I05. Estornados e evento cancelado.**
  Como verificar: no evento de F07-I04, simular o cancelamento no banco com `update eventos set status='cancelado' where id='<id>'` e `update ingressos set status='refunded' where evento_id='<id>' and status='confirmed'`, e abrir o painel.
  Esperado: `Confirmados: 0`, `Pendentes: 0`, `Check-ins: 0`, `Vagas disponíveis: 0`, `Receita: R$ 0,00` e `Estornados: 3`.

- **F07-I06. Vendas da API contam igual.**
  Como verificar: ler em `src/painel.js` a consulta do painel; num evento novo com 2 ingressos confirmados da vitrine, mudar um deles com `update ingressos set canal='api', comprador_id=null where codigo='<código>'` e comparar o painel antes e depois.
  Esperado: a consulta não filtra por canal nem por comprador, e os seis números não mudam.

- **F07-I07. Painel só para o dono (X11).**
  Como verificar: abrir o endereço da página de gestão de um evento de A com vendas como organizador B, como participante e sem cookie.
  Esperado:
  - organizador B: `404` com `Evento não encontrado.`;
  - participante: `403`; visitante: `303` para a entrada;
  - nenhuma das respostas tem número, rótulo do painel ou dado do evento.

- **F07-I08. Testes automatizados da feature.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"` e ler os testes do painel em `test/`.
  Esperado: `saida=0`, com testes dos seis números com ingressos em todos os status, da Receita com preço mudado, do canal `api` e do acesso.

## Mapeamento

| Critério | Itens |
|---|---|
| F07-C01 | F07-I01, F07-I04, F07-I05, F07-I06, F07-I08 |
| F07-C02 | F07-I02, F07-I08 |
| F07-C03 | F07-I02, F07-I03, F07-I08 |
| F07-C04 | F07-I07, F07-I08 |
| X11 | F07-I01, F07-I07 |
| X12 | F07-I02, F07-I03 |

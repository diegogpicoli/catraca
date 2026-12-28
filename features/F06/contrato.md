# F06. Check-in: contrato

## Pré-requisitos

- Os mesmos de F01: Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`; porta 3000 livre; nenhum container dos projetos `catraca` ou `catraca-gates` rodando; nenhuma variável de ambiente do projeto definida.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado, com `./scripts/up.sh` executado. `$WEB` é `http://localhost:3000`.
- Cookies de sessão do organizador A, do organizador B e do participante da seed, obtidos com `POST /entrar`, senha `catraca123`.
- Dois eventos publicados do organizador A, E1 e E2, com data futura e lotação 5. Os ingressos são comprados na vitrine pelo participante (`POST /eventos/<id>/comprar`), e o código aparece em "Meus ingressos".
- Cartões: `4000000000000001` (aprovado rápido), `4000000000000002` (recusado rápido) e `4000000000000003` (aprovado lento).
- O cancelamento pelo produto é de F08. Aqui, o evento cancelado é simulado no banco: `docker compose exec -T db psql -U catraca -d catraca -c "update eventos set status='cancelado' where id='<id>'"`.
- No Git Bash do Windows, valores que começam com `/` em argumentos do `curl` podem ser reescritos pelo MSYS: use `MSYS_NO_PATHCONV=1`, com caminho relativo para os arquivos de cookies.

## Itens verificáveis

- **F06-I01. Check-in na página de gestão (X09).**
  Como verificar: como organizador A, abrir `GET /organizador/eventos/<E1>`.
  Esperado: a página tem a seção `Check-in`, com o campo do código e o botão `Registrar entrada`, junto das seções de F03.

- **F06-I02. Ingresso confirmado entra uma vez (X10).**
  Como verificar:
  1. Comprar E1 na vitrine com `4000000000000001` e esperar `confirmado`.
  2. Como A, enviar o código no check-in de E1 duas vezes (`POST /organizador/eventos/<E1>/checkin`, campo `codigo`).
  3. Depois de cada envio, consultar `select status, checked_in from ingressos where codigo='<código>'`.
  Esperado:
  - o primeiro envio mostra `Entrada liberada`, e o banco tem `confirmed|t`;
  - o segundo mostra `Ingresso já utilizado`, e o banco continua `confirmed|t`.

- **F06-I03. Ingresso não confirmado (X10).**
  Como verificar: comprar E1 com `4000000000000003` e enviar o código antes de 30 segundos; comprar com `4000000000000002`, esperar `recusado` e enviar o código.
  Esperado: `Ingresso não confirmado` nos dois casos, com `checked_in` falso no banco.

- **F06-I04. Código inexistente ou de outro evento (X10).**
  Como verificar: no check-in de E1, enviar `ZZZZZZZZ`, um código vazio e o código de um ingresso confirmado de E2.
  Esperado: `Ingresso inválido para este evento` nos três casos, e o ingresso de E2 continua com `checked_in` falso.

- **F06-I05. Evento cancelado, na ordem de R10.**
  Como verificar: num terceiro evento de A, com um ingresso confirmado e um pendente (`4000000000000003`), mudar o status para `cancelado` no banco e enviar: o código confirmado, o código pendente, `ZZZZZZZZ` e o código de um ingresso de E2.
  Esperado:
  - `Evento cancelado` para os dois códigos do próprio evento;
  - `Ingresso inválido para este evento` para os outros dois;
  - nenhum ingresso com `checked_in` verdadeiro.

- **F06-I06. Check-ins simultâneos do mesmo código.**
  Como verificar: com um ingresso confirmado novo de E1, disparar 10 envios do mesmo código em paralelo e contar as mensagens.
  Esperado: exatamente 1 `Entrada liberada` e 9 `Ingresso já utilizado`.

- **F06-I07. Só o dono faz check-in (X09).**
  Como verificar: com um ingresso confirmado de E1 ainda não usado, enviar o código para o check-in de E1 como organizador B, como participante e sem cookie. Consultar `checked_in` no banco.
  Esperado:
  - organizador B: `404` com `Evento não encontrado.`, sem nenhum dado de E1;
  - participante: `403` com `Acesso negado: esta área é só para organizadores.`;
  - visitante: `303` para a entrada;
  - `checked_in` continua falso.

- **F06-I08. Testes automatizados da feature.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"` e ler os testes de check-in em `test/`.
  Esperado: `saida=0`, com testes das cinco mensagens, da ordem entre elas, de check-ins simultâneos, de ingresso do canal `api` e de acesso.

## Mapeamento

| Critério | Itens |
|---|---|
| F06-C01 | F06-I02, F06-I03, F06-I04, F06-I05, F06-I08 |
| F06-C02 | F06-I02, F06-I06, F06-I08 |
| F06-C03 | F06-I07, F06-I08 |
| X09 | F06-I01, F06-I07 |
| X10 | F06-I02, F06-I03, F06-I04 |

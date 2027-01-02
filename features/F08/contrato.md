# F08. Cancelamento de evento: contrato

## Pré-requisitos

- Os mesmos de F01: Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`; porta 3000 livre; nenhum container dos projetos `catraca` ou `catraca-gates` rodando; nenhuma variável de ambiente do projeto definida.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado, com `./scripts/up.sh` executado. `$WEB` e `$API` são `http://localhost:3000`.
- Cookies de sessão do organizador A, do organizador B e do participante da seed, obtidos com `POST /entrar`, senha `catraca123`. Chave de parceiro: `catraca-parceiro-dev`, no cabeçalho `X-Api-Key`.
- Cartões: `4000000000000001` (aprovado rápido), `4000000000000002` (recusado rápido), `4000000000000003` (aprovado lento) e `4000000000000004` (recusado lento).
- Nada é simulado no banco: todas as features anteriores estão na `main`, e o cancelamento é sempre feito pela página de gestão. O banco só é consultado (`docker compose exec -T db psql -U catraca -d catraca -c "<select>"`).
- **Evento E**, usado em F08-I02 a F08-I08: de A, publicado, lotação 6, preço `50,00`. Antes de cancelar:
  1. comprar na vitrine com `4000000000000001` (V1) e pela API com `4000000000000001` (P1) e com `4000000000000002` (P2); esperar V1 e P1 confirmados e P2 recusado;
  2. fazer o check-in de P1;
  3. comprar pela API com `4000000000000003` (P3) e com `4000000000000004` (P4), e anotar a hora;
  4. guardar o que o formulário de edição de E envia, para reenviar depois;
  5. cancelar E antes de completar 30 segundos da compra de P3.
- No Git Bash do Windows, valores que começam com `/` em argumentos do `curl` podem ser reescritos pelo MSYS: use `MSYS_NO_PATHCONV=1`, com caminho relativo para os arquivos de cookies.

## Itens verificáveis

- **F08-I01. Cancelamento só em evento publicado (X13).**
  Como verificar: como A, abrir a página de gestão de um evento em rascunho; enviar `POST /organizador/eventos/<id>/cancelar` para ele; publicar e abrir de novo.
  Esperado:
  - em rascunho, a página não tem o botão `Cancelar evento`, e o envio direto não muda nada: o evento continua `rascunho`;
  - depois de publicado, a página tem a seção `Cancelamento`, com o aviso de que é irreversível e o botão `Cancelar evento`.

- **F08-I02. Ingressos depois do cancelamento (X14, X15).**
  Como verificar: cancelar E e, em até 10 segundos, consultar P1, P2, P3 e P4 em `GET /api/partner/tickets/<id>` e abrir "Meus ingressos" do participante.
  Esperado: P1 `refunded`; P2 `declined`; P3 e P4 `cancelled`; V1 aparece como `estornado`.

- **F08-I03. Resposta tardia do gateway (X14).**
  Como verificar: 45 segundos depois da compra de P4, consultar P1, P3 e P4 de novo.
  Esperado: P1 `refunded`; P3 e P4 `cancelled`.

- **F08-I04. Fora da vitrine e da API, sem venda (X13, X14, X15).**
  Como verificar: depois do cancelamento, abrir `GET /` e `GET /eventos/<E>` deslogado; listar `GET /api/partner/events`; comprar E pela vitrine, como participante, e pela API, com `4000000000000001`.
  Esperado:
  - E não está na vitrine nem na listagem da API, e a página dele responde `404`;
  - a compra na vitrine responde `404`, e a da API, `404` com `{"error":"event_not_available"}`;
  - nenhum ingresso novo de E no banco.

- **F08-I05. Irreversível (X13).**
  Como verificar: na página de gestão de E, procurar os formulários de editar, publicar e cancelar. Enviar direto: a edição guardada antes do cancelamento, uma edição com nome vazio, `POST .../publicar` e `POST .../cancelar`.
  Esperado:
  - nenhum dos três formulários aparece, e a página diz `Este evento foi cancelado e não pode mais ser editado.`;
  - as duas edições respondem `409`;
  - depois dos quatro envios, nome, preço, lotação e status (`cancelado`) de E são os mesmos de antes deles, e os ingressos também.

- **F08-I06. Check-in em evento cancelado (X16).**
  Como verificar: antes do cancelamento, consultar P1 na API depois do check-in. Depois do cancelamento, enviar no check-in de E os códigos de V1, P1, P2 e P3, o código de um ingresso confirmado de outro evento e `ZZZZZZZZ`.
  Esperado:
  - antes: P1 `confirmed`, com `checkedIn` verdadeiro;
  - depois: `Evento cancelado` para os quatro códigos de E, e `Ingresso inválido para este evento` para os outros dois;
  - nenhum check-in novo no banco.

- **F08-I07. Painel do evento cancelado (X17).**
  Como verificar: abrir a página de gestão de E antes e depois do cancelamento.
  Esperado:
  - antes: `Confirmados: 2`, `Pendentes: 2`, `Check-ins: 1`, `Vagas disponíveis: 2`, `Receita: R$ 100,00` e `Estornados: 0`;
  - depois: `Confirmados: 0`, `Pendentes: 0`, `Check-ins: 0`, `Vagas disponíveis: 0`, `Receita: R$ 0,00` e `Estornados: 2`.

- **F08-I08. Só o dono cancela.**
  Como verificar: antes do passo 3 da preparação de E, enviar `POST /organizador/eventos/<E>/cancelar` como organizador B, como participante e sem cookie.
  Esperado: `404` com `Evento não encontrado.` para B, sem nenhum dado de E; `403` para o participante; `303` para a entrada para o visitante; E continua publicado, e os ingressos não mudam.

- **F08-I09. Cancelamento no meio de uma rajada.**
  Como verificar: em três eventos novos com lotação 30, disparar 30 compras simultâneas pela API com `4000000000000001` e, ao mesmo tempo, o cancelamento. Dez segundos depois, contar os ingressos de cada evento por status no banco.
  Esperado: cada compra respondeu `202` ou `404`; nenhum ingresso `pending` ou `confirmed`; a quantidade de ingressos é igual à de respostas `202`; nenhum erro nos logs da aplicação (`docker compose logs app`).

- **F08-I10. Testes automatizados da feature.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"` e ler os testes de cancelamento em `test/`.
  Esperado: `saida=0`, com testes da resposta tardia, do cancelamento ao mesmo tempo que compras, check-ins e respostas do gateway, da edição bloqueada, do painel e do acesso.

## Mapeamento

| Critério | Itens |
|---|---|
| F08-C01 | F08-I01, F08-I08, F08-I10 |
| F08-C02 | F08-I04, F08-I05, F08-I10 |
| F08-C03 | F08-I02, F08-I09, F08-I10 |
| F08-C04 | F08-I03, F08-I10 |
| F08-C05 | F08-I07, F08-I10 |
| X13 | F08-I01, F08-I04, F08-I05 |
| X14 | F08-I02, F08-I03, F08-I04 |
| X15 | F08-I02, F08-I04 |
| X16 | F08-I06 |
| X17 | F08-I07 |

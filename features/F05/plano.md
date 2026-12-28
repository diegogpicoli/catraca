# F05. API de parceiros: plano

Branch: `feat/F05-api-parceiros`, a partir da `main`, em worktree próprio. É implementada ao mesmo tempo que F06 e F07. Cada etapa termina com um commit e com o que a comprova.

1. **Router e chave.** `src/parceiros.js` com a checagem de `X-Api-Key`, montado em `src/app.js` antes do leitor de formulário e da sessão. Comprova: testes de `401` nas três rotas, sem chave e com chave errada.
2. **Listagem.** `GET /api/partner/events`. Comprova: testes dos campos exatos, de `startsAt` com offset, de rascunho fora e publicado dentro.
3. **Compra.** `POST /api/partner/events/:eventId/purchases` com a ordem de erros da spec. Comprova: testes de `202`, de cada `422`, de `404` e de `409`.
4. **Consulta de ingresso.** `GET /api/partner/tickets/:ticketId`. Comprova: testes com ingresso dos dois canais, inexistente e com `checked_in` verdadeiro.
5. **Os dois canais juntos.** Comprova: testes de lotação dividida, recusa liberando a vaga, "Meus ingressos" sem compras da API, rajada pela API e rajada mista.
6. **README.** Endereços, chave de parceiro e decisão da API. Comprova: `./scripts/gates.sh` com código 0.
7. **Prova final da feature.** Num clone limpo da branch, em pasta vazia: subir, percorrer os itens do contrato com `curl`, rodar os gates e derrubar tudo o que subiu.

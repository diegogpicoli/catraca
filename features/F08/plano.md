# F08. Cancelamento de evento: plano

Branch: `feat/F08-cancelamento`, a partir da `main` já com F05, F06 e F07. Cada etapa termina com um commit e com o que a comprova.

1. **Gateway sem espera.** `processarRespostas` com `FOR UPDATE SKIP LOCKED`. Comprova: os testes de F04 continuam passando, e um teste novo mostra que o aplicador pula um ingresso travado e o aplica depois.
2. **Regra.** `cancelarEvento` em `src/cancelamento.js`. Comprova: testes do que muda, do que não muda e da resposta tardia.
3. **Edição bloqueada.** `atualizarEvento`, a rota de edição e as seções 20 e 30 em evento cancelado. Comprova: testes com `409`, com corpo válido e inválido.
4. **Seção e rota.** Seção 60 e `POST /organizador/eventos/:id/cancelar`, montadas em `src/app.js`. Comprova: testes da página em cada status e de acesso.
5. **Simultâneos.** Comprova: testes de cancelamento ao mesmo tempo que compras, check-ins e respostas do gateway.
6. **As features juntas.** Comprova: teste pela rota com vendas dos dois canais, check-in, cancelamento e painel; `./scripts/gates.sh` com código 0.
7. **Prova final da feature.** Num clone limpo da branch, em pasta vazia: subir, percorrer os itens do contrato com `curl`, rodar os gates e derrubar tudo o que subiu.

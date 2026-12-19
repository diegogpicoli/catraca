# F03. Eventos do organizador: plano

Branch: `feat/F03-eventos`, a partir da `main`. Cada etapa termina com o que a comprova.

1. **Datas e dinheiro.** `src/datas.js` e `src/dinheiro.js`. Comprova: testes de conversão de `datetime-local` para `Date` e de volta, formato `DD/MM/AAAA HH:MM`, ISO com `-03:00` conferido contra `Intl` com `America/Sao_Paulo`, reais para centavos (válidos e inválidos) e `R$ 1.234,50` com espaço comum.
2. **Tabela e dados.** Migração `003_eventos.sql` e `src/eventos.js`, com `atualizarEvento` em transação e `SELECT ... FOR UPDATE`. Comprova: testes das funções de dados, inclusive `buscarDoDono` devolvendo `null` para outro organizador e `publicarEvento` só a partir de rascunho.
3. **Criação e lista.** `GET /organizador` com a lista, `GET /organizador/eventos/novo`, `POST /organizador/eventos` com validação e mensagens. Comprova: um teste por mensagem, o evento criado como rascunho na lista do dono e fora da lista do outro organizador.
4. **Página de gestão.** `src/gestao.js` (`eventoDoDono`, `registrarSecao`, `renderizarGestao`) e as seções 10, 20 e 30: dados, edição com validação e publicação. Comprova: testes de edição refletida, data no passado na edição, publicação, aumento de lotação em evento publicado e `404` sem dados para o outro organizador no `GET`, na edição e na publicação.
5. **Vitrine.** `GET /` com os eventos publicados e `GET /eventos/:id`. Comprova: testes de rascunho fora e publicado dentro, visto pelo visitante, e `404` para rascunho em `/eventos/:id`. O teste de F01 sobre `GET /` continua passando.
6. **Apoio de testes.** `entrarOrganizador`, `criarEvento` e `publicarEvento` em `test/apoio.js`. Comprova: `./scripts/gates.sh` com código 0.
7. **Prova final da feature.** Num clone limpo da branch, em pasta vazia: `./scripts/up.sh`, os itens do contrato com `curl`, inclusive a persistência depois de `./scripts/down.sh` e `./scripts/up.sh` de F03-I09, `./scripts/gates.sh` e `./scripts/down.sh`. Derrubar tudo o que subiu ao terminar.

# F06. Check-in: plano

Branch: `feat/F06-checkin`, a partir da `main`, em worktree próprio. É implementada ao mesmo tempo que F05 e F07. Cada etapa termina com um commit e com o que a comprova.

1. **Regra.** `registrarCheckin` em `src/checkin.js`, com as travas e a ordem de R10. Comprova: testes de cada mensagem, da ordem entre elas e do que é gravado.
2. **Seção e rota.** Seção 40 na página de gestão e `POST /organizador/eventos/:id/checkin`, montados em `src/app.js`. Comprova: testes pela rota, com a mensagem na página.
3. **Acesso.** Comprova: testes de organizador B com `404` sem dados, participante com `403` e visitante para a entrada.
4. **Simultâneos e canais.** Comprova: teste de 10 check-ins simultâneos do mesmo código e teste com ingresso do canal `api`; `./scripts/gates.sh` com código 0.
5. **Prova final da feature.** Num clone limpo da branch, em pasta vazia: subir, percorrer os itens do contrato com `curl`, rodar os gates e derrubar tudo o que subiu.

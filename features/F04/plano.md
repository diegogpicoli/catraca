# F04. Compra na vitrine e gateway simulado: plano

Branch: `feat/F04-compra`, a partir da `main`. Cada etapa termina com o que a comprova.

1. **Tabela de ingressos.** Migração `004_ingressos.sql`. Comprova: um teste aplica as migrações e confere as restrições de status, canal, código único e `checked_in` falso por padrão.
2. **Gateway simulado.** `src/gateway.js`: decisão e atraso por final de cartão, escala por `GATEWAY_ESCALA_ATRASO`, `processarRespostas()` com `WHERE status = 'pending'`, `iniciarGateway()` e `pararGateway()`. Adicionar `GATEWAY_ESCALA_ATRASO: "0.01"` ao serviço `teste` do `compose.gates.yaml`. Comprova: testes das decisões e faixas na escala 1, da escala lida da variável e de uma resposta vencida que não muda um ingresso já `cancelled`.
3. **Núcleo de compra.** `src/compras.js`: `validarCartao`, `comprar` (trava do evento, contagem, inserção com código único), `contarOcupadas`, `vagasDisponiveis` e `ROTULO_STATUS`. Comprova: testes do núcleo e o teste de rajada de 5 rodadas com 30 compras e lotação 5 (direto no `comprar`).
4. **Compra na vitrine.** Vagas na lista e na página do evento, formulário de compra, `POST /eventos/:id/comprar` com os códigos de resposta da spec, e o aplicador iniciado e parado no `src/servidor.js`. Comprova: testes de compra pendente, cartão inválido, rascunho com `404`, `Ingressos esgotados` com `409`, visitante para a entrada, organizador com `403`, e a rajada repetida pela rota HTTP.
5. **Meus ingressos.** `GET /meus-ingressos` com evento, rótulo do status, código e preço, só os ingressos do próprio participante. Comprova: testes com dois participantes e com o status mudando depois de `processarRespostas()`.
6. **Lotação e preço na edição.** A regra de lotação dentro de `atualizarEvento` e a mensagem na página de gestão. Comprova: testes de redução rejeitada, aumento reabrindo a compra, edição concorrente com compras e preço gravado no ingresso.
7. **Apoio de testes e README.** `comprarNaVitrine` e `esperarStatus` em `test/apoio.js`, e os dois itens de Decisões no README. Comprova: `./scripts/gates.sh` com código 0.
8. **Prova final da feature.** Num clone limpo da branch, em pasta vazia: `./scripts/up.sh` sem nenhuma variável, os itens do contrato com `curl`, inclusive os tempos reais do gateway, `./scripts/gates.sh` e `./scripts/down.sh`. Derrubar tudo o que subiu ao terminar.

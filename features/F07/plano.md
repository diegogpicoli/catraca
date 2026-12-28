# F07. Painel do evento: plano

Branch: `feat/F07-painel`, a partir da `main`, em worktree próprio. É implementada ao mesmo tempo que F05 e F06. Cada etapa termina com um commit e com o que a comprova.

1. **Cálculo.** `calcularPainel` em `src/painel.js`, com uma consulta sobre `ingressos` e `vagasDisponiveis`. Comprova: testes com ingressos em todos os status e com estornado que tinha check-in.
2. **Seção.** Seção 50 na página de gestão, importada em `src/app.js`. Comprova: testes do HTML com os seis rótulos e valores, em rascunho, publicado e cancelado.
3. **Receita, canais e acesso.** Comprova: testes de preço mudado entre compras, de venda do canal `api` e de organizador B, participante e visitante sem números; `./scripts/gates.sh` com código 0.
4. **Prova final da feature.** Num clone limpo da branch, em pasta vazia: subir, percorrer os itens do contrato com `curl`, rodar os gates e derrubar tudo o que subiu.

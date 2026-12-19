# F01. Fundação e harness: plano

Branch: `feat/F01-fundacao`. Cada etapa termina com o que a comprova.

1. **Projeto Node.** `package.json` (ESM, `engines.node >=22`, scripts `start` e `test`), `express` e `pg` com versão exata, `package-lock.json`, `.gitignore` (`node_modules/`, `.env`). Comprova: `npm ci` sem erro.
2. **Banco e migrações.** `src/db.js`, `src/ids.js`, `src/migrar.js`, `db/migrations/001_usuarios.sql`. Comprova: teste que aplica as migrações duas vezes sem erro e confere a tabela `usuarios`.
3. **Senha e seed.** `src/senha.js` e `src/seed.js`. Comprova: testes de `gerarHash`/`conferirSenha` e de seed rodada duas vezes (três contas, sem duplicar, sem apagar dados criados depois).
4. **App base.** `src/html.js`, `src/app.js` (`GET /` e `GET /saude`), `src/servidor.js`, e o comando de início do container (migrar, seed, servidor). Comprova: teste que sobe `criarApp()` numa porta efêmera e recebe `200` nas duas rotas.
5. **Containers.** `Dockerfile`, `.dockerignore`, `compose.yaml` (projeto `catraca`, `db` sem porta no host, volume `catraca-db`, healthchecks), `compose.gates.yaml` (projeto `catraca-gates`, banco descartável, serviço de teste). Comprova: `docker compose config` válido para os dois arquivos.
6. **Scripts.** `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh`, executáveis (`git update-index --chmod=+x`). Comprova: subir, `curl $WEB/saude`, derrubar, porta 3000 fechada e nenhum container do projeto; subir de novo sem erro.
7. **Artefatos de processo.** `estado.json` com as oito features do PRD (F01 `em_implementacao`, as outras `pendente`), `scripts/rastreabilidade.mjs` e os testes dela em `test/`. Comprova: a checagem passa no repositório e falha nos casos de teste com regra sem critério, aresta sem critério cross-feature, critério fora do mapeamento e caminho de relatório inexistente.
8. **Documentação.** `AGENTS.md`, `CLAUDE.md` e `README.md` conforme a spec. Comprova: os comandos citados existem e funcionam.
9. **Prova final da feature.** Em um clone limpo da branch, numa pasta vazia: `./scripts/up.sh`, `curl` em `/saude`, `./scripts/gates.sh` (código 0), `./scripts/down.sh` e as verificações do contrato. Derrubar tudo ao terminar.

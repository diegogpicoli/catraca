# F02. Contas e acesso: plano

Branch: `feat/F02-contas`, a partir da `main`. Cada etapa termina com o que a comprova.

1. **Sessões no banco.** Migração `db/migrations/002_sessoes.sql` e `src/sessao.js` (`criarSessao`, `usuarioDaSessao`, `encerrarSessao`, leitura do cookie). Comprova: um teste cria a sessão, lê o usuário, encerra e confere `null`; uma sessão com `expira_em` no passado vale `null`.
2. **Middlewares de acesso.** `src/acesso.js` (`carregarUsuario`, `exigirLogin`, `exigirOrganizador`, validação de `volta`), o `express.urlencoded` e a guarda montada no prefixo `/organizador` em `src/app.js`. Comprova: testes de visitante (`303` para a entrada), participante (`403` `Acesso negado`) e organizador (`200`) em `/organizador` e num caminho qualquer abaixo dele.
3. **Cadastro.** `GET` e `POST /cadastro`, com as validações e mensagens da spec, o papel sempre `participante` e o tratamento do `23505`. Comprova: um teste por mensagem, um cadastro com `papel=organizador` no corpo que cria participante, e o duplicado com outra caixa de letras.
4. **Entrada e saída.** `GET` e `POST /entrar`, `POST /sair`, redirecionamento por papel e por `volta`. Comprova: os testes de entrada certa e errada para as três contas da seed, saída que invalida a sessão e `volta` externo ignorado.
5. **Layout e área do organizador.** `pagina()` com `Entrar`/`Criar conta` para o visitante e nome, papel e `Sair` para quem está logado; `GET /organizador` com o título "Área do organizador". Comprova: os testes de layout, inclusive o de F01, passam.
6. **Apoio de testes.** `test/apoio.js` (`subirApp`, `entrar`, `criarParticipante`), usado pelos testes desta feature. Comprova: `./scripts/gates.sh` com código 0.
7. **Prova final da feature.** Num clone limpo da branch, em pasta vazia: `./scripts/up.sh`, os itens do contrato com `curl`, `./scripts/gates.sh` e `./scripts/down.sh`. Derrubar tudo o que subiu ao terminar.

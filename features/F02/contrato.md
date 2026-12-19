# F02. Contas e acesso: contrato

## Pré-requisitos

- Os mesmos de F01: Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`; porta 3000 livre; nenhum container dos projetos `catraca` ou `catraca-gates` rodando; nenhuma variável de ambiente do projeto definida.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado, com `./scripts/up.sh` executado. `$WEB` é `http://localhost:3000`.
- Os passos com `curl` usam um arquivo de cookies por pessoa (`-c` e `-b`), por exemplo `/tmp/a.txt`. Um e-mail novo por execução, por exemplo `p$(date +%s)@example.com`.
- O avaliador pode usar navegador no lugar de `curl`; a evidência registra o que foi visto.

## Itens verificáveis

- **F02-I01. Cadastro de participante.**
  Como verificar: `curl -s -c /tmp/p.txt -o /dev/null -w "%{http_code} %{redirect_url}\n" -d "nome=Pessoa Nova&email=$EMAIL&senha=s3nha" $WEB/cadastro`; depois `curl -s -b /tmp/p.txt $WEB/`; e `docker compose exec -T db psql -U catraca -d catraca -Atc "select papel from usuarios where email='$EMAIL'"`.
  Esperado: `303` para `/`; a página mostra `Pessoa Nova (participante)` e `Sair`; o banco tem uma linha com `participante`.

- **F02-I02. Cadastro rejeitado com mensagem.**
  Como verificar: `POST /cadastro` com:
  1. nome vazio;
  2. `email=semarroba`;
  3. o e-mail de F02-I01 em maiúsculas;
  4. senha vazia;
  5. os quatro campos vazios.

  Em cada caso, registrar o código HTTP e procurar as mensagens no HTML.
  Esperado: `422` em todos os casos, sem cookie de sessão, com estas mensagens:
  1. `Informe o nome.`
  2. `Informe um e-mail válido.`
  3. `Este e-mail já está cadastrado.`
  4. `Informe a senha.`
  5. `Informe o nome.`, `Informe um e-mail válido.` e `Informe a senha.`

  Nenhuma linha nova em `usuarios`.

- **F02-I03. Cadastro só cria participante.**
  Como verificar: `curl -s -o /dev/null -w "%{http_code}\n" -d "nome=Quer Ser Org&email=$EMAIL2&senha=x&papel=organizador" $WEB/cadastro`, depois o papel de `$EMAIL2` no banco; e procurar no código (`grep -rn "organizador" src`) alguma rota ou formulário que crie conta de organizador.
  Esperado: `303`; o papel é `participante`; as únicas contas de organizador vêm da seed (`src/seed.js`).

- **F02-I04. Entrada e saída.**
  Como verificar:
  1. Entrar com `participante@example.com` / `catraca123` (`POST /entrar`, cookie em `/tmp/pa.txt`).
  2. `GET /` com o cookie.
  3. `POST /sair` com o cookie.
  4. `GET /` de novo com o mesmo arquivo de cookies.
  5. Repetir o `GET /` mandando o token antigo, copiado antes da saída (`-H "Cookie: catraca_sessao=<token>"`).
  Esperado:
  1. A entrada responde `303` para `/`.
  2. A página mostra `Participante (participante)` e `Sair`.
  3. A saída responde `303` para `/`.
  4. A página mostra `Entrar` e não mostra `Sair`.
  5. O token antigo vale como visitante.

- **F02-I05. Credenciais erradas.**
  Como verificar: `POST /entrar` com a senha errada para `organizador.a@example.com` e com um e-mail que não existe.
  Esperado: `401` nos dois casos, com a mensagem `E-mail ou senha incorretos.` e sem cookie de sessão.

- **F02-I06. Contas da seed entram com o seu papel (X01).**
  Como verificar: com o ambiente subido só por `./scripts/up.sh`, entrar pela tela de entrada (`POST /entrar`) com cada uma das três contas da seed, senha `catraca123`, e abrir `GET /` com o cookie de cada uma.
  Esperado:
  - os dois organizadores recebem `303` para `/organizador`, e o participante recebe `303` para `/`;
  - as páginas mostram `Organizador A (organizador)`, `Organizador B (organizador)` e `Participante (participante)`.

- **F02-I07. Área de organizador fechada para visitante e participante.**
  Como verificar:
  1. Sem cookie: `GET /organizador` e `GET /organizador/eventos/evt_qualquer`.
  2. Com o cookie do participante: os mesmos dois caminhos.
  3. Com o cookie do organizador A: `GET /organizador`.
  Esperado:
  1. O visitante recebe `303` para `/entrar?volta=...`, com o caminho pedido.
  2. O participante recebe `403`, e a página mostra `Acesso negado: esta área é só para organizadores.` e nenhum dado de evento.
  3. O organizador recebe `200` com `Área do organizador`.

- **F02-I08. Volta depois da entrada, só para dentro do produto.**
  Como verificar: `POST /entrar` como organizador A com `volta=/`; depois com `volta=//exemplo.com` e com `volta=https://exemplo.com`.
  Esperado: o primeiro responde `303` para `/`, o caminho pedido no lugar do padrão do papel; os outros dois ignoram o `volta` e respondem `303` para `/organizador`, o padrão do papel, nunca para outro host.

- **F02-I09. Testes automatizados da feature.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"` e conferir em `test/` os testes de cadastro, entrada, saída e guarda.
  Esperado: `saida=0`; há testes que cobrem as mensagens do cadastro, o papel sempre participante, a entrada certa e errada e a guarda de `/organizador` para visitante, participante e organizador.

## Mapeamento

| Critério | Itens |
|---|---|
| F02-C01 | F02-I01, F02-I02, F02-I09 |
| F02-C02 | F02-I04, F02-I05, F02-I09 |
| F02-C03 | F02-I07, F02-I09 |
| F02-C04 | F02-I03, F02-I09 |
| X01 | F02-I06 |

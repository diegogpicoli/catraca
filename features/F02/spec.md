# F02. Contas e acesso: spec

Critérios do PRD: F02-C01 a F02-C04 e X01 (F01 → F02). Também prepara a parte de F02 em X03 e X05, que os contratos de F03 e F04 cobram.

## Objetivo

Dar identidade a quem usa o produto: o visitante cria uma conta de participante, participante e organizador entram e saem, e a sessão carrega o papel. A área de organizador fica guardada desde já, para F03 só acrescentar rotas dentro dela.

## Decisões técnicas

### Sessão

- Sessão guardada no banco, na tabela `sessoes` (migração `002_sessoes.sql`):
  - `id` (texto): hash SHA-256, em hex, do token. O token em si nunca é guardado.
  - `usuario_id`, com referência a `usuarios(id)` e `ON DELETE CASCADE`.
  - `criada_em` e `expira_em` (7 dias depois da criação).
- Token: 32 bytes de `randomBytes`, em hex, no cookie `catraca_sessao` com `HttpOnly`, `SameSite=Lax`, `Path=/` e `Max-Age` de 7 dias. Sem `Secure`, porque o produto roda em `http://localhost`.
- Sessão no banco, e não em memória, para sobreviver a reinício do container.
- Sem biblioteca de sessão ou de cookie. O cabeçalho `Cookie` é lido por uma função própria, e o `Set-Cookie` é montado com `res.cookie` e `res.clearCookie` do Express.
- Sessão expirada ou inexistente vale como visitante; a linha expirada pode ser apagada quando for encontrada.
- O código fica em `src/sessao.js`:
  - `criarSessao(usuarioId)` devolve o token;
  - `usuarioDaSessao(token)` devolve `{ id, nome, email, papel }` ou `null`;
  - `encerrarSessao(token)`.

### Middlewares (`src/acesso.js`)

- **`carregarUsuario`:** global, em todas as rotas. Põe em `req.usuario` o usuário da sessão ou `null`.
- **`exigirLogin`:** um visitante recebe `303` para `/entrar?volta=<caminho pedido>`. F04 usa este middleware na compra e em "Meus ingressos".
- **`exigirOrganizador`:**
  - o visitante recebe o mesmo redirecionamento de `exigirLogin`;
  - um usuário logado sem papel `organizador` recebe `403` com uma página de título `Acesso negado` e o texto `Acesso negado: esta área é só para organizadores.`, sem nenhum outro conteúdo.
- **Toda a área de organizador fica sob o prefixo `/organizador`,** e a guarda é montada uma vez no prefixo: `app.use('/organizador', exigirOrganizador)`. Toda rota que F03 e as seguintes criarem sob `/organizador`, inclusive a página de gestão, passa pela guarda sem precisar repeti-la. A checagem de dono do evento (R13 entre organizadores) é de F03.
- **`volta`:** só é aceito um caminho que comece com `/` e não com `//`, para não haver redirecionamento aberto. Qualquer outro valor é ignorado.

### Rotas

Os formulários são HTML simples, com `POST` e corpo `application/x-www-form-urlencoded`, lido com `express.urlencoded({ extended: false })`.

| Rota | Quem | Comportamento |
|---|---|---|
| `GET /cadastro` | todos | Formulário "Criar conta" com os campos `nome`, `email` e `senha` (tipo `password`). Um usuário logado é levado para `/`. |
| `POST /cadastro` | todos | Valida (abaixo). Com erro, responde `422` e mostra o formulário de novo, com as mensagens e os valores digitados, menos a senha. Sem erro, cria o usuário com papel `participante`, abre a sessão e responde `303` para `/`. |
| `GET /entrar` | todos | Formulário "Entrar" com `email`, `senha` e um campo oculto `volta`. |
| `POST /entrar` | todos | Confere o e-mail (normalizado) e a senha com `conferirSenha`. Com erro, responde `401` e mostra o formulário com `E-mail ou senha incorretos.` Sem erro, abre a sessão e responde `303` para o `volta` válido; sem `volta`, vai para `/organizador` se for organizador ou para `/` se for participante. |
| `POST /sair` | todos | Apaga a sessão do banco, limpa o cookie e responde `303` para `/`. |
| `GET /organizador` | organizador | Página "Área do organizador". F03 põe nela a lista de eventos. |

### Validação do cadastro

As mensagens são estas, exatamente; os testes e o contrato comparam o texto.

| Situação | Mensagem |
|---|---|
| `nome` vazio depois de `trim` | `Informe o nome.` |
| `email` vazio ou fora de `^[^\s@]+@[^\s@]+\.[^\s@]+$`, depois de `trim` | `Informe um e-mail válido.` |
| `email` já cadastrado (comparado em minúsculas) | `Este e-mail já está cadastrado.` |
| `senha` vazia (sem `trim`: espaços contam como senha) | `Informe a senha.` |

- Todos os erros que se aplicam aparecem juntos.
- O e-mail é guardado com `trim` e em minúsculas.
- O papel é sempre `participante`: o cadastro ignora qualquer campo `papel` ou parecido enviado no corpo (F02-C04). Não existe rota nem formulário que crie organizador.
- Duas requisições simultâneas com o mesmo e-mail: a violação de unicidade (`23505`) do banco vira a mensagem `Este e-mail já está cadastrado.`, com `422`, e não erro 500.

### Layout

`pagina()` em `src/html.js` continua com os mesmos links: Vitrine, Meus ingressos e Área do organizador.

- Para o visitante, mostra também `Entrar` e `Criar conta`.
- Para o usuário logado, mostra o nome e o papel (`Organizador A (organizador)`) e o botão `Sair`.
- O papel visível é o que X01 confere.
- O teste existente de `pagina` continua passando.

### Testes

- Os testes de integração sobem `criarApp()` numa porta efêmera, como `test/app.test.js`, e usam o banco dos gates com as migrações aplicadas.
- Os arquivos de teste rodam em paralelo no mesmo banco, então cada teste cria contas com e-mail único (por exemplo, com `Date.now()` e um sufixo aleatório) e não depende de tabela vazia.
- **`test/apoio.js`**, para as próximas features reusarem:
  - `subirApp()` devolve `{ base, fechar }`;
  - `entrar(base, email, senha)` devolve o valor do cookie de sessão;
  - `criarParticipante(base)` cadastra um participante novo e devolve `{ email, senha, cookie }`.
- **Casos mínimos:**
  - cada mensagem de validação;
  - um cadastro com `papel=organizador` no corpo cria um participante;
  - e-mail duplicado com outra caixa de letras;
  - entrada certa e errada para os três papéis da seed;
  - saída invalida a sessão (o cookie antigo vale como visitante);
  - visitante em `/organizador` e em `/organizador/qualquer-coisa` recebe `303` para a entrada;
  - participante nos mesmos caminhos recebe `403` `Acesso negado`;
  - organizador recebe `200` em `/organizador`;
  - `volta` externo (`//exemplo.com`, `https://exemplo.com`) é ignorado.

## Fora desta feature

- Eventos e a checagem de dono do evento (F03); compra e "Meus ingressos" (F04).
- Recuperação de senha, edição de perfil, verificação de e-mail e proteção contra CSRF além do `SameSite=Lax` (fora de escopo no PRD).

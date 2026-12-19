# F01. Fundação e harness: spec

Critérios do PRD: F01-C01 a F01-C08, e a parte de F01 em X01, X02 e X04.

## Objetivo

Deixar o ambiente que todas as outras features usam e que não depende de ninguém: um comando sobe tudo a partir de um clone limpo, um derruba, um roda os gates. Também fixa o formato dos artefatos de processo (contrato, relatório, estado) e a checagem automática que impede o PRD, os contratos e o estado de se desconectarem.

## Decisões técnicas

### Stack

- **Node.js 22 (LTS) com ESM** (`"type": "module"`), **Express 5** e **`pg`** (node-postgres). Versões exatas no `package.json` (sem `^` nem `~`) e `package-lock.json` commitado.
- **PostgreSQL 16** (`postgres:16-alpine`). A garantia de lotação de R07 (F04) depende de transação e trava de linha, por isso um banco de verdade desde a fundação.
- **HTML gerado no servidor**, com template strings e uma função de escape. Sem framework de front-end e sem build: nenhum critério avalia design.
- **Testes com `node:test`** (o runner nativo do Node), sem dependência de teste.
- Nenhuma outra dependência de runtime nesta feature. Hash de senha com `node:crypto` (`scrypt`), sem biblioteca externa.

Por que: a máquina do avaliador só tem Docker, Git e Node LTS. Node no host não é usado para rodar o produto; tudo roda em container, e o mesmo Node da imagem roda os testes.

### Containers e portas

- `compose.yaml` na raiz, com dois serviços:
  - `db`: `postgres:16-alpine`, usuário, senha e banco `catraca` (valores locais, sem valor de segredo real), volume nomeado `catraca-db` para os dados sobreviverem a derrubar e subir (X02), healthcheck com `pg_isready`. **Sem porta publicada no host.**
  - `app`: imagem do `Dockerfile` (`node:22-alpine`, `npm ci --omit=dev`, `COPY` do código), porta `3000:3000`, `depends_on: db` com `condition: service_healthy`, healthcheck em `GET /saude`.
- Nome do projeto Compose fixo: `catraca` (`name: catraca` no `compose.yaml`), para o `down` achar tudo independentemente da pasta.
- `.dockerignore` exclui `node_modules`, `.git`, `features/`, `docs/` e relatórios.
- O container `app` executa, nesta ordem: migrações, seed, servidor. Se migração ou seed falhar, o processo termina com código diferente de 0 e o `up` falha.

### Comandos do harness (bash, `#!/usr/bin/env bash`, `set -euo pipefail`, LF)

- `./scripts/up.sh`: confere que `docker` existe; `docker compose up -d --build --wait`; imprime `$WEB` e `$API` (`http://localhost:3000`). Termina com código 0 só quando o `app` está saudável.
- `./scripts/down.sh`: `docker compose down --remove-orphans` (mantém o volume dos dados) e, por garantia, derruba o projeto dos gates se ele tiver ficado de pé. Depois dele, a porta 3000 não responde e `docker ps --filter label=com.docker.compose.project=catraca` não lista nada.
- `./scripts/gates.sh`:
  1. checagem de rastreabilidade: `node scripts/rastreabilidade.mjs` no host (só biblioteca padrão do Node; o avaliador tem Node LTS);
  2. testes automatizados em container, num projeto Compose separado (`catraca-gates`, arquivo `compose.gates.yaml`), com banco próprio e descartável (`down -v` no fim, inclusive em falha, via `trap`); o container de teste roda `npm test` (`node --test`).
  O código de saída é 0 só se as duas etapas passarem. Os gates não usam a porta 3000 e não tocam nos dados do produto.
- Os scripts funcionam a partir de qualquer pasta (`cd "$(dirname "$0")/.."`).

### Banco e migrações

- Migrações em SQL puro em `db/migrations/NNN_nome.sql`, aplicadas em ordem por `src/migrar.js`, registradas na tabela `schema_migrations` (nome e data). Cada arquivo roda numa transação; um `pg_advisory_lock` impede duas aplicações simultâneas. Rodar de novo não faz nada.
- Migração `001_usuarios.sql`: tabela `usuarios` com `id` (texto, prefixo `usr_`), `nome`, `email` (único, guardado em minúsculas), `senha_hash`, `papel` (`participante` ou `organizador`, com `CHECK`), `criado_em`.
- IDs públicos são texto com prefixo e parte aleatória (`usr_`, `evt_`, `tkt_`); a função que os gera fica em `src/ids.js` para as outras features usarem.

### Seed

- `src/seed.js` cria, se não existirem (`INSERT ... ON CONFLICT (email) DO NOTHING`), três contas:

  | Conta | E-mail | Senha | Papel |
  |---|---|---|---|
  | Organizador A | `organizador.a@example.com` | `catraca123` | organizador |
  | Organizador B | `organizador.b@example.com` | `catraca123` | organizador |
  | Participante | `participante@example.com` | `catraca123` | participante |

- Rodar de novo não duplica nem altera nada, inclusive dados criados depois (eventos, ingressos).
- Senha com `scrypt` de `node:crypto` e sal aleatório, no formato `scrypt$<sal>$<hash>`. As funções `gerarHash` e `conferirSenha` ficam em `src/senha.js` para F02.

### Aplicação base

- `src/app.js` exporta `criarApp()` (a app Express, sem abrir porta), para os testes subirem a app numa porta efêmera; `src/servidor.js` abre a porta `3000`.
- `src/db.js` exporta o pool (`DATABASE_URL` com padrão para o banco do Compose) e um helper `transacao(fn)`.
- `src/html.js` exporta `esc()` (escape de HTML) e `pagina({ titulo, usuario, conteudo })`, o layout comum com a navegação (Vitrine, Entrar/Sair, Meus ingressos, Área do organizador), que as próximas features preenchem.
- Rotas desta feature: `GET /saude` responde `200` com `{"ok":true}` depois de consultar o banco (`SELECT 1`); `GET /` responde `200` com o layout e o título "Catraca" (a vitrine de verdade é de F03).
- Configuração por variável de ambiente, sempre com padrão que funciona sem nada definido (F01-C06). Variáveis previstas: `DATABASE_URL`, `PORT` e, para F04, `GATEWAY_ESCALA_ATRASO` (só os gates a definem).

### Artefatos de processo

- **Contrato** (`features/<ID>/contrato.md`), com três seções fixas:
  - `## Pré-requisitos`: o que precisa estar de pé antes de verificar.
  - `## Itens verificáveis`: itens com ID `<ID>-I<NN>`, cada um com **Como verificar** (comando, requisição HTTP ou passo na interface) e **Esperado** (saída ou efeito observável).
  - `## Mapeamento`: tabela `| Critério | Itens |`, com uma linha para cada critério da feature no PRD e para cada critério cross-feature que este contrato cobre.
- **Relatório de avaliação** (`features/<ID>/avaliacoes/AAAA-MM-DD-HHMM-<commit curto>.md`): data e hora, commit avaliado (hash completo), branch, ferramenta e modelo do avaliador, tabela com o veredito (`aprovado` ou `reprovado`) e a evidência de cada item do contrato (saída de comando, resposta HTTP ou screenshot), e o veredito geral. Um relatório nunca é editado depois de commitado; uma nova avaliação gera um arquivo novo.
- **`estado.json`** na raiz: `{"features":[{"id":"F01","nome":"...","wave":"W1","status":"...","relatorio":null}]}`, com uma entrada para cada feature do PRD. Status: `pendente`, `em_implementacao`, `em_avaliacao`, `em_correcao`, `concluida`. `relatorio` é o caminho do relatório mais recente, ou `null` se ainda não houver.

### Checagem de rastreabilidade (`scripts/rastreabilidade.mjs`)

Lê `docs/prd.md`, os contratos e o `estado.json` e falha (código 1, com a lista de problemas) se:

1. alguma regra de R01 a R13 não aparece em nenhum critério da seção de critérios do PRD;
2. alguma aresta do grafo (`Fxx --> Fyy` no bloco mermaid) não tem critério cross-feature `X..` com aquela aresta;
3. num contrato que existe, algum critério da própria feature não está no mapeamento, ou o mapeamento cita um item que não existe no contrato;
4. algum critério cross-feature não está no mapeamento de nenhum contrato, **quando os contratos das duas features da aresta já existem**;
5. o `estado.json` não tem exatamente as features do PRD, tem status fora da lista, tem feature `concluida` sem relatório, ou cita caminho de relatório que não existe.

As regras 3 e 4 só valem para contratos já escritos, para os gates passarem na `main` durante as waves; quando todas as features têm contrato, a checagem fica completa. Testes da própria checagem ficam em `test/` (casos de PRD e contrato mínimos em pasta temporária).

### Documentação

- **`AGENTS.md`** na raiz, a porta de entrada dos agentes:
  - os três comandos e os endereços;
  - as regras do projeto: seguir a spec, o plano e o contrato da feature; quem implementa não avalia; relatório de avaliação nunca é editado (avaliação nova, arquivo novo); só tocar nos arquivos da sua feature; testes automatizados acompanham cada feature e os gates passam antes de pedir avaliação; LF; nenhum segredo real; nada de chave de pagamento; mensagens e rótulos visíveis exatamente como no PRD;
  - o fluxo de uma feature: branch `feat/<ID>-<nome>`, implementação, gates, avaliação independente com relatório, correção se preciso, PR para a `main`;
  - o mapa dos artefatos (PRD, pasta de cada feature, `estado.json`, scripts, código, testes).
- **`CLAUDE.md`** na raiz com uma linha que importa o `AGENTS.md` (`@AGENTS.md`) e diz que ele é a fonte das instruções.
- **`README.md`** com as seções do entregável já criadas: Como rodar (pré-requisitos e os três comandos), Endereços, Credenciais (as três contas da seed; a chave de parceiro entra com F05), Mapa dos artefatos, Decisões (stack e por quê; as demais decisões entram com F04, F05 e o processo). As seções que dependem de outras features ficam marcadas como "a completar em F0X".

## Fora desta feature

Telas de entrada e cadastro (F02), eventos (F03) e qualquer regra de R01 a R13. A tabela `usuarios` e a seed ficam aqui porque o harness precisa das contas da seed desde a primeira subida.

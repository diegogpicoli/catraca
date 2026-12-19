# F03. Eventos do organizador: spec

Critérios do PRD: F03-C01 a F03-C06, X02 (F01 → F03) e X03 (F02 → F03). Também prepara a parte de F03 em X06, X07, X09, X11 e X13, que os contratos de F04 a F08 cobram.

## Objetivo

O organizador cria, edita e publica os próprios eventos numa página de gestão com endereço próprio. A vitrine pública mostra os eventos publicados. A página de gestão nasce pronta para receber as seções das próximas features: check-in, painel e cancelamento.

## Decisões técnicas

### Banco (migração `003_eventos.sql`)

Tabela `eventos`:

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `TEXT` PK | prefixo `evt_` (`gerarId('evt')`) |
| `organizador_id` | `TEXT NOT NULL` | referência a `usuarios(id)` |
| `nome` | `TEXT NOT NULL` | |
| `inicio` | `TIMESTAMPTZ NOT NULL` | |
| `local` | `TEXT NOT NULL` | |
| `lotacao` | `INTEGER NOT NULL` | `CHECK (lotacao >= 1)` |
| `preco_cents` | `INTEGER NOT NULL` | `CHECK (preco_cents > 0)` |
| `status` | `TEXT NOT NULL DEFAULT 'rascunho'` | `CHECK (status IN ('rascunho', 'publicado', 'cancelado'))` |
| `criado_em` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |

Também um índice em `organizador_id`. O valor `cancelado` já está no `CHECK`, mas só F08 o usa.

### Datas e dinheiro

**`src/datas.js`** cuida das datas:

| Função | Faz |
|---|---|
| `deEntradaLocal(texto)` | Lê o valor de um `<input type="datetime-local">` (`AAAA-MM-DDTHH:MM`) como horário de `America/Sao_Paulo` e devolve um `Date`, ou `null` se o texto for inválido. |
| `paraEntradaLocal(date)` | Faz o inverso, para preencher o formulário de edição. |
| `formatarData(date)` | Devolve `DD/MM/AAAA HH:MM` no fuso `America/Sao_Paulo`. |
| `paraIsoComOffset(date)` | Devolve `AAAA-MM-DDTHH:MM:SS-03:00`, para o `startsAt` da API (F05). |

- O Brasil não tem horário de verão desde 2019, então o fuso de `America/Sao_Paulo` é fixo em `-03:00`.
- As funções usam esse offset fixo e não dependem do fuso do container.
- Um teste confere as funções com `Intl.DateTimeFormat` e `timeZone: 'America/Sao_Paulo'`.

**`src/dinheiro.js`** cuida dos valores:

- `reaisParaCentavos(texto)`:
  - aceita `^\d+([.,]\d{1,2})?$` depois do `trim`, por exemplo `45`, `45,5`, `45,50` e `45.50`;
  - devolve um inteiro de centavos, ou `null` se o texto for inválido.
- `formatarReais(cents)` devolve `R$ 45,00`, com espaço comum (nunca o espaço não separável do `Intl`), vírgula decimal e ponto de milhar (`R$ 1.234,50`). F07 usa a mesma função na Receita.

### Regras do evento e mensagens

Os campos do formulário são `nome`, `inicio`, `local`, `lotacao` e `preco`. As mensagens são estas, exatamente:

| Situação | Mensagem |
|---|---|
| `nome` vazio depois de `trim` | `Informe o nome do evento.` |
| `inicio` vazio ou inválido | `Informe a data e a hora de início.` |
| `inicio` válido, mas não depois de agora | `A data de início precisa estar no futuro.` |
| `local` vazio depois de `trim` | `Informe o local.` |
| `lotacao` que não é inteiro (`^\d+$`) ou é menor que 1 | `A lotação precisa ser um número inteiro de no mínimo 1.` |
| `preco` inválido ou não maior que zero | `O preço precisa ser um valor em reais maior que zero.` |

- Todos os erros que se aplicam aparecem juntos.
- Com erro, a resposta é `422` e o formulário volta com os valores digitados e nada é gravado.
- As mesmas regras valem ao criar e ao editar (R01), inclusive a data no futuro ao editar.

### Funções de dados (`src/eventos.js`)

| Função | Faz |
|---|---|
| `criarEvento(organizadorId, dados)` | Cria o evento com status `rascunho`. |
| `listarDoOrganizador(organizadorId)` | Lista os eventos do organizador, ordenados por `inicio`. |
| `buscarDoDono(id, organizadorId)` | Devolve o evento só se for do organizador; senão, `null`. |
| `atualizarEvento(id, organizadorId, dados)` | Atualiza os dados do evento. |
| `publicarEvento(id, organizadorId)` | Faz `UPDATE ... SET status='publicado' WHERE status='rascunho'`. |
| `listarVitrine()` | Lista os eventos com status `publicado`, ordenados por `inicio`. |
| `buscarPublicado(id)` | Devolve o evento só se estiver publicado; senão, `null`. |

- `atualizarEvento` roda numa transação (`transacao()` de `src/db.js`): primeiro trava o evento com `SELECT ... FOR UPDATE`, depois faz o `UPDATE`.
- Essa trava é o ponto onde F04 acrescenta a regra de lotação de R03: "a lotação nova não pode ficar abaixo das vagas ocupadas".
- Nesta feature ainda não há ingressos, então qualquer lotação válida é aceita. Isso inclui aumentar a lotação de evento publicado (F03-C06).

### Página de gestão e seções (`src/gestao.js`)

- **Endereço:** cada evento tem a página `GET /organizador/eventos/:id` (R04). Ela fica sob `/organizador`, então a guarda de F02 já barra o visitante e o participante.
- **`eventoDoDono`:** middleware que carrega `req.evento` com `buscarDoDono(req.params.id, req.usuario.id)`.
  - Se não achar, responde `404` com o título `Evento não encontrado` e o texto `Evento não encontrado.`, sem nenhum dado de evento.
  - Vale para evento que não existe e para evento de outro organizador: os dois casos são indistinguíveis (R13).
  - Toda rota de gestão desta e das próximas features usa esse middleware: `GET` da página, edição, publicação e, depois, check-in, cancelamento etc.
- **Seções:** a página é montada por seções registradas com `registrarSecao(ordem, render)`.
  - `render(evento, req, contexto)` devolve HTML, de forma síncrona ou assíncrona.
  - `renderizarGestao(req, res, { status = 200, contexto = {} })` monta a página com as seções em ordem crescente.
  - As seções de cada feature ficam no seu próprio módulo, que se registra quando é importado.
  - Ordens reservadas:

    | Ordem | Seção | Feature |
    |---|---|---|
    | 10 | Dados e status | F03 |
    | 20 | Edição | F03 |
    | 30 | Publicação | F03 |
    | 40 | Check-in | F06 |
    | 50 | Painel | F07 |
    | 60 | Cancelamento | F08 |

- **Seções de F03:**
  - **Dados (10):** título com o nome do evento e `Status: rascunho` ou `Status: publicado`; data (`formatarData`), local, lotação e preço (`formatarReais`).
  - **Edição (20):** formulário `POST /organizador/eventos/:id/editar`, preenchido com os valores atuais. O preço vem no formato `45,00`. Os erros vêm em `contexto.errosEdicao` e os valores digitados em `contexto.valoresEdicao`. Sucesso: `303` para a página de gestão. Erro: `422` com a página de gestão e as mensagens.
  - **Publicação (30):** só em rascunho, um botão `Publicar` (`POST /organizador/eventos/:id/publicar`, `303` para a página de gestão). Em evento publicado, a seção mostra `Evento publicado na vitrine.`

### Área do organizador

- `GET /organizador` passa a listar os eventos do organizador logado.
  - É uma tabela com nome, data, status (`rascunho`, `publicado` ou `cancelado`) e o link `Gerenciar` para a página de gestão.
  - Sem eventos, a página mostra `Você ainda não criou eventos.`
  - Tem também o link `Novo evento`.
- `GET /organizador/eventos/novo` mostra o formulário de criação.
- `POST /organizador/eventos` cria o evento e responde `303` para `/organizador/eventos/<id>`.

### Vitrine pública

- `GET /` passa a ser a vitrine e substitui a página provisória de F01.
  - Lista os eventos publicados, com nome, data, local e preço, cada um com link para `/eventos/:id`.
  - Sem eventos, mostra `Nenhum evento à venda no momento.`
  - Visitante e usuários logados veem a mesma lista.
- `GET /eventos/:id` é a página pública do evento, com nome, data, local e preço.
  - Responde só para evento publicado.
  - Rascunho, cancelado ou inexistente: `404` com `Evento não encontrado.`
  - F04 põe a compra nesta página.
- O título da vitrine continua `Catraca`, e o layout continua com a navegação de F02. O teste de F01 sobre `GET /` continua passando.

### Testes

- Testes de integração com `test/apoio.js`. Os arquivos rodam em paralelo no mesmo banco, então nenhum teste supõe vitrine ou lista vazia: cada um confere os eventos que ele mesmo criou.
- Acrescentar ao `test/apoio.js`, para F04 em diante:
  - `entrarOrganizador(base, 'a' | 'b')` devolve o cookie;
  - `criarEvento(base, cookie, dados?)` cria por `POST /organizador/eventos` e devolve o `id`. Os dados padrão são válidos, com data daqui a 30 dias, lotação 10 e preço `50,00`.
  - `publicarEvento(base, cookie, id)`.
- Casos mínimos:
  - cada mensagem de validação, ao criar e ao editar;
  - data no passado ao criar e ao editar;
  - rascunho fora da vitrine e fora de `/eventos/:id`;
  - publicado na vitrine para o visitante;
  - edição refletida na página de gestão;
  - aumento de lotação em evento publicado;
  - organizador B recebe `404` no `GET`, na edição e na publicação do evento de A, sem o nome do evento no HTML, e o evento fica inalterado;
  - lista de B sem o evento de A;
  - `datas.js` e `dinheiro.js` com casos de borda.

## Fora desta feature

- Compra, ingressos, vagas ocupadas e a regra de lotação contra vagas ocupadas (F04).
- Check-in (F06), painel (F07) e cancelamento, inclusive o bloqueio de edição de evento cancelado (F08).

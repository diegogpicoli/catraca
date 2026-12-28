# F04. Compra na vitrine e gateway simulado: spec

Critérios do PRD: F04-C01 a F04-C10, X04 (F01 → F04), X05 (F02 → F04) e X06 (F03 → F04). Também prepara a parte de F04 em X08, X10, X12 e X14, que os contratos de F05 a F08 cobram.

## Objetivo

Vender ingressos sem nunca passar da lotação, mesmo com compras simultâneas. A compra responde na hora, com o ingresso pendente. O gateway simulado decide depois, de forma assíncrona, e o participante acompanha os seus ingressos em "Meus ingressos". O núcleo de compra é um módulo único, que a API de parceiros (F05) reusa, para vitrine e API dividirem a mesma lotação.

## Decisões técnicas

### Banco (migração `004_ingressos.sql`)

Tabela `ingressos`:

| Coluna | Tipo | Regra |
|---|---|---|
| `id` | `TEXT` PK | prefixo `tkt_` |
| `evento_id` | `TEXT NOT NULL` | referência a `eventos(id)` |
| `comprador_id` | `TEXT NULL` | referência a `usuarios(id)`; `NULL` nas compras da API (F05) |
| `comprador_email` | `TEXT NOT NULL` | e-mail do participante, ou o `buyerEmail` da API |
| `canal` | `TEXT NOT NULL` | `CHECK (canal IN ('vitrine', 'api'))` |
| `codigo` | `TEXT NOT NULL UNIQUE` | 8 caracteres (abaixo) |
| `status` | `TEXT NOT NULL DEFAULT 'pending'` | `CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded'))` |
| `preco_cents` | `INTEGER NOT NULL` | preço do evento no momento da compra (R03) |
| `cartao_final` | `TEXT NOT NULL` | só os 4 últimos dígitos; o número completo nunca é guardado nem registrado em log |
| `gateway_decisao` | `TEXT NOT NULL` | `CHECK (gateway_decisao IN ('aprovar', 'recusar'))` |
| `gateway_resolve_em` | `TIMESTAMPTZ NOT NULL` | quando a resposta do gateway "chega" |
| `checked_in` | `BOOLEAN NOT NULL DEFAULT false` | usado por F05 e F06; nasce aqui para as duas não dependerem uma da outra |
| `criado_em` | `TIMESTAMPTZ NOT NULL DEFAULT now()` | |
| `resolvido_em` | `TIMESTAMPTZ NULL` | quando o gateway aplicou a resposta |

Índices em `(evento_id, status)` e em `comprador_id`.

**Status:** o banco guarda os valores da API. A interface mostra os rótulos do glossário do PRD, que ficam em `ROTULO_STATUS` (`src/compras.js`):

| Valor | Rótulo |
|---|---|
| `pending` | `pendente` |
| `confirmed` | `confirmado` |
| `declined` | `recusado` |
| `cancelled` | `cancelado` |
| `refunded` | `estornado` |

**Código do ingresso (R09):**
- 8 caracteres sorteados com `randomInt` de `node:crypto`, do alfabeto `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, sem `0`, `O`, `1` e `I`.
- Unicidade garantida pela restrição `UNIQUE` e por `INSERT ... ON CONFLICT (codigo) DO NOTHING RETURNING`, que não aborta a transação.
- Se o código já existir, sorteia outro, até 5 tentativas.

### Núcleo de compra (`src/compras.js`)

**`validarCartao(texto)`** tira espaços e hífens e aceita só `^\d{16}$`. Devolve os 16 dígitos ou `null`. A mensagem da vitrine para cartão inválido é `Informe um cartão com 16 dígitos.`

**`comprar({ eventoId, compradorId, compradorEmail, canal, cartao })`** recebe o cartão já validado. Numa transação, faz nesta ordem:
1. `SELECT ... FROM eventos WHERE id = $1 FOR UPDATE`. Se o evento não existir ou não estiver `publicado`, devolve `{ erro: 'indisponivel' }`.
2. Conta as vagas ocupadas, ou seja, os ingressos `pending` e `confirmed` do evento (R05). Se forem iguais ou maiores que a lotação, devolve `{ erro: 'esgotado' }` (R07).
3. Calcula a resposta do gateway (abaixo) e insere o ingresso `pending`, com o `preco_cents` atual do evento e o código único.
4. Devolve `{ ingresso }`.

**Por que isso garante R07 sob concorrência:**
- Toda compra do mesmo evento trava a mesma linha de `eventos` antes de contar.
- Assim, as compras simultâneas são serializadas: a segunda só conta depois que a primeira fez commit e já vê o ingresso dela.
- A edição de lotação (abaixo) trava a mesma linha, então também não corre em paralelo com uma compra.
- Não há contador desnormalizado que possa divergir: a contagem é sempre feita sobre `ingressos`, dentro da trava.

**`contarOcupadas(eventoId, client = pool)`** e **`vagasDisponiveis(evento, client = pool)`**: as vagas disponíveis são zero se o evento estiver `cancelado`; senão, a lotação menos as ocupadas, com mínimo 0 (R05). F05 e F07 usam estas funções; ninguém recalcula vagas por conta própria.

### Gateway simulado (`src/gateway.js`)

**Decisão (R08, F04-C03)**, pelos 4 últimos dígitos do cartão:

| Final | Decisão | Atraso no modo padrão |
|---|---|---|
| `0001` | aprovar | 2,0 a 4,5 s |
| `0002` | recusar | 2,0 a 4,5 s |
| `0003` | aprovar | 30 a 39 s |
| `0004` | recusar | 30 a 39 s |
| qualquer outro | recusar | 2,0 a 4,5 s |

- O atraso é sorteado de forma uniforme dentro da faixa.
- As faixas ficam um pouco dentro de "2 a 5 s" e "30 a 40 s", para sobrar margem para o intervalo de aplicação. Assim, um `0001` fica confirmado em até 5 s (X04).

**Resposta assíncrona:**
- Na compra, a decisão e o instante da resposta (`gateway_resolve_em = now() + atraso`) são gravados junto com o ingresso.
- Um aplicador roda dentro do processo da aplicação a cada 250 ms: `processarRespostas()`, que executa:

  ```sql
  UPDATE ingressos
     SET status = CASE gateway_decisao WHEN 'aprovar' THEN 'confirmed' ELSE 'declined' END,
         resolvido_em = now()
   WHERE status = 'pending' AND gateway_resolve_em <= now()
  ```

- A cláusula `WHERE status = 'pending'` é a proteção de R11: se o ingresso já mudou de status (F08 cancela os pendentes), a resposta tardia não muda nada.
- Como tudo está no banco, uma resposta pendente sobrevive a reinício. Na subida, as respostas vencidas são aplicadas no primeiro ciclo.
- `iniciarGateway()` e `pararGateway()` ficam em `src/gateway.js`. O `src/servidor.js` inicia o aplicador depois da seed e o para no `SIGTERM`.
- A compra não espera o gateway: a resposta HTTP sai logo depois do `INSERT` (R06).

**Escala do atraso (F04-C10):**
- A variável `GATEWAY_ESCALA_ATRASO` multiplica o atraso.
  - Sem a variável, ou com um valor que não é número maior que 0 e menor ou igual a 1, a escala é `1`, o modo padrão.
  - Um valor inválido gera um aviso no log.
- Só o `compose.gates.yaml` a define, com `GATEWAY_ESCALA_ATRASO: "0.01"` no serviço `teste`.
- O `compose.yaml` do produto não a define, e o README diz que ela é só dos testes.

### Vitrine e compra

- **Lista da vitrine (`GET /`):** cada evento mostra também `Vagas disponíveis: N` ou, sem vaga, `Ingressos esgotados`.
- **Página do evento (`GET /eventos/:id`):** mostra os dados de F03 e `Vagas disponíveis: N`. Depois:
  - **sem vaga:** `Ingressos esgotados`, no lugar do formulário (R07);
  - **participante logado:** formulário `POST /eventos/:id/comprar` com o campo `cartao` e o botão `Comprar`;
  - **visitante:** link `Entrar para comprar`, para `/entrar?volta=/eventos/<id>`;
  - **organizador:** `Só participantes compram ingressos.`, sem formulário.
- **`POST /eventos/:id/comprar`:**

  | Situação | Resposta |
  |---|---|
  | Visitante | `303` para `/entrar?volta=/eventos/<id>` |
  | Logado sem papel `participante` | `403` com `Só participantes compram ingressos.` |
  | Cartão inválido | `422`, com a página do evento e `Informe um cartão com 16 dígitos.` |
  | `comprar` devolve `indisponivel` (rascunho, cancelado ou inexistente, F04-C09) | `404` com `Evento não encontrado.` |
  | `comprar` devolve `esgotado` | `409`, com a página do evento e `Ingressos esgotados` |
  | Sucesso | `303` para `/meus-ingressos` |

  - A ordem de validação é a da API: cartão, depois evento, depois vaga.
  - No `404`, no `409` e no `422`, nenhum ingresso é criado.

### Meus ingressos (R09)

- `GET /meus-ingressos` passa por `exigirLogin`: o visitante vai para a entrada.
- Mostra uma tabela com os ingressos em que `comprador_id` é o usuário logado, do mais novo para o mais antigo. As colunas são `Evento` (nome), `Status` (rótulo), `Código` e `Preço` (`formatarReais`).
- Sem ingressos, mostra `Você ainda não tem ingressos.`
- Compras da API (`comprador_id` nulo) nunca aparecem, nem que o `buyerEmail` seja o de uma conta (F05-C07).
- Para ver o status novo, basta recarregar a página. Atualização em tempo real está fora de escopo.

### Regra de lotação na edição (R03, F04-C08)

- `atualizarEvento` (F03) já trava o evento com `FOR UPDATE`. Dentro dessa transação, F04 conta as vagas ocupadas com `contarOcupadas(id, client)`.
- Se a lotação nova for menor que as ocupadas, nada é gravado. A função devolve `{ erro: 'lotacao_abaixo_ocupadas', ocupadas }`, e a rota responde `422` com a página de gestão e a mensagem `A lotação não pode ficar menor que as vagas ocupadas (N).`, onde `N` é o número de vagas ocupadas.
- Aumentar a lotação reabre a compra na hora, porque as vagas são sempre calculadas a partir da lotação atual (X06).
- **Preço:** a mudança vale só para as compras seguintes, porque cada ingresso grava o `preco_cents` vigente na compra. Nenhum ingresso já criado é alterado.

### Testes

**Ambiente:**
- Os gates rodam com `GATEWAY_ESCALA_ATRASO=0.01`.
- Testes que esperam a resposta do gateway chamam `processarRespostas()` em laço, com tempo limite, em vez de depender do aplicador de outro processo.

**Acrescentar ao `test/apoio.js`:**
- `comprarNaVitrine(base, cookie, eventoId, cartao)` devolve a resposta.
- `esperarStatus(ticketId, status, ms)` consulta o banco até o status mudar ou o tempo acabar.

**Rajada (F04-C06):** em 5 rodadas, cada uma num evento novo com lotação 5:
- disparar 30 compras simultâneas pela vitrine (`Promise.all`);
- esperar exatamente 5 respostas `303` e 25 respostas `409`;
- conferir no banco exatamente 5 ingressos `pending` ou `confirmed` no evento.

**Edição concorrente (F04-C08):** num evento com lotação 10, disparar ao mesmo tempo 10 compras e uma edição que baixa a lotação para 5. Em 5 rodadas, conferir que, no fim, as vagas ocupadas nunca passam da lotação gravada.

**Casos mínimos:**
- decisão e faixa de atraso de cada final de cartão, na escala 1, sem esperar o atraso;
- a escala lida da variável, com padrão 1 e valor inválido virando 1;
- pendente ocupa vaga e recusa libera;
- `Ingressos esgotados` na página e o `409`;
- cartão inválido;
- rascunho com `404`;
- visitante redirecionado para a entrada;
- organizador barrado com `403`;
- "Meus ingressos" só com os ingressos do próprio participante;
- códigos únicos;
- preço gravado no ingresso antes e depois de mudar o preço do evento;
- redução de lotação abaixo das vagas ocupadas rejeitada;
- aumento de lotação reabrindo a compra;
- resposta tardia que não muda um ingresso que já não está `pending`.

### README

Na seção Decisões, substituir "a completar em F04" por dois itens:
- **Como R07 se mantém sob concorrência:** a trava da linha do evento, a contagem dentro da transação e a mesma trava na edição de lotação.
- **Como o gateway assíncrono foi construído:** a decisão e o instante da resposta gravados na compra, o aplicador periódico com `WHERE status = 'pending'` e a escala só nos gates.

## Fora desta feature

- API de parceiros (F05): ela reusa `comprar`, `validarCartao` e `vagasDisponiveis`.
- Check-in (F06), painel (F07) e cancelamento (F08), que muda os status dos ingressos.

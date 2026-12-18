# PRD: Catraca

A Catraca vende ingressos para eventos pequenos (shows em bar, workshops, meetups). Este PRD transforma o brief da fundadora em features com ID, dependências, waves e critérios de aceite. As regras do brief são citadas pelos identificadores R01 a R13, reproduzidos na seção [Regras do brief](#regras-do-brief).

## Objetivo do MVP

Organizadores criam e operam os próprios eventos; participantes compram ingressos na vitrine; parceiros vendem pela API. A lotação, o check-in, o cancelamento e o painel precisam valer juntos, qualquer que seja o canal de venda.

## Quem usa

- **Visitante:** sem login, vê a vitrine.
- **Participante:** cria a própria conta (nome, e-mail e senha), entra, sai, compra ingressos e vê os próprios ingressos.
- **Organizador:** contas criadas só pela seed. Cria e opera os próprios eventos.
- **Parceiro:** sistema externo que vende pela API de parceiros, autenticado pelo cabeçalho `X-Api-Key`.

## Glossário

**Status do ingresso** (rótulo na interface / valor na API):

| Rótulo | Valor | Quando |
|---|---|---|
| pendente | `pending` | compra criada, aguardando o gateway |
| confirmado | `confirmed` | o gateway aprovou |
| recusado | `declined` | o gateway recusou |
| cancelado | `cancelled` | estava pendente quando o evento foi cancelado |
| estornado | `refunded` | estava confirmado quando o evento foi cancelado |

- **Check-in:** não é status; é o campo `checkedIn` do ingresso.
- **Vagas ocupadas:** ingressos pendentes mais confirmados (R05).
- **Vagas disponíveis:** lotação menos vagas ocupadas; zero em evento cancelado (R05).
- **Status do evento:** rascunho, publicado ou cancelado.

## Premissas

- Endereços: `$WEB` = `http://localhost:3000` e `$API` = `http://localhost:3000` (as rotas da API ficam em `/api/partner/...`).
- A chave de parceiro é fixa e documentada no README. Não é segredo: o produto é local e sem pagamento real.
- Fuso de exibição e de digitação das datas: `America/Sao_Paulo`. Na API, `startsAt` sai em ISO 8601 com offset.
- Preço digitado em reais na interface; guardado e exposto na API em centavos (`priceCents`).
- Comandos do harness: `./scripts/up.sh` (subir), `./scripts/down.sh` (derrubar) e `./scripts/gates.sh` (gates). A máquina do avaliador tem Linux ou macOS, Docker, Git e Node.js LTS.

## Features

| ID | Feature | Wave | Provê | Consome |
|---|---|---|---|---|
| F01 | Fundação e harness | W1 | Aplicação base com layout HTML, banco com migrações, seed idempotente (organizador A, organizador B, participante), comandos `up`, `down` e `gates`, `AGENTS.md`, `estado.json` e a checagem de rastreabilidade dos artefatos | — |
| F02 | Contas e acesso | W2 | Cadastro de participante, entrada e saída, sessão com papel (participante ou organizador), guarda da área de organizador | F01 |
| F03 | Eventos do organizador | W3 | Criação, edição e publicação de evento, lista dos eventos do organizador, página de gestão com endereço próprio e restrita ao dono, vitrine pública | F01, F02 |
| F04 | Compra na vitrine e gateway simulado | W4 | Núcleo de compra (vaga ocupada sob concorrência, código único, preço vigente gravado no ingresso), gateway simulado com resposta assíncrona, compra na vitrine, "Meus ingressos", regra de lotação na edição | F01, F02, F03 |
| F05 | API de parceiros | W5 | `GET /api/partner/events`, `POST /api/partner/events/{eventId}/purchases`, `GET /api/partner/tickets/{ticketId}` com autenticação por chave | F03, F04 |
| F06 | Check-in | W5 | Check-in por código na página de gestão, com as mensagens de R10, e o registro de `checkedIn` | F03, F04 |
| F07 | Painel do evento | W5 | Painel na página de gestão com Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados | F03, F04 |
| F08 | Cancelamento de evento | W6 | Cancelamento irreversível, transição de pendentes e confirmados, bloqueio da resposta tardia do gateway | F03, F04, F05, F06, F07 |

## Grafo de dependências

Cada seta vai de quem provê para quem consome. Cada aresta tem pelo menos um critério cross-feature na seção [Critérios cross-feature](#critérios-cross-feature).

```mermaid
graph LR
  F01 --> F02
  F01 --> F03
  F02 --> F03
  F01 --> F04
  F02 --> F04
  F03 --> F04
  F03 --> F05
  F04 --> F05
  F03 --> F06
  F04 --> F06
  F03 --> F07
  F04 --> F07
  F03 --> F08
  F04 --> F08
  F05 --> F08
  F06 --> F08
  F07 --> F08
```

| Aresta | Critérios cross-feature |
|---|---|
| F01 → F02 | X01 |
| F01 → F03 | X02 |
| F02 → F03 | X03 |
| F01 → F04 | X04 |
| F02 → F04 | X05 |
| F03 → F04 | X06 |
| F03 → F05 | X07 |
| F04 → F05 | X08 |
| F03 → F06 | X09 |
| F04 → F06 | X10 |
| F03 → F07 | X11 |
| F04 → F07 | X12 |
| F03 → F08 | X13 |
| F04 → F08 | X14 |
| F05 → F08 | X15 |
| F06 → F08 | X16 |
| F07 → F08 | X17 |

## Waves

| Wave | Features | Execução |
|---|---|---|
| W1 | F01 | sequencial |
| W2 | F02 | sequencial |
| W3 | F03 | sequencial |
| W4 | F04 | sequencial |
| W5 | F05, F06, F07 | **em paralelo**: cada feature na sua branch e no seu worktree, ao mesmo tempo, integradas à `main` por PRs |
| W6 | F08 | sequencial |

F05, F06 e F07 consomem só F03 e F04, e nenhuma consome as outras duas; por isso podem ser implementadas ao mesmo tempo. Os conflitos de merge esperados estão nas rotas e no template da página de gestão, que F06 e F07 estendem.

## Critérios de aceite por feature

Cada critério tem um ID. O contrato de cada feature mapeia cada critério da feature a pelo menos um item verificável.

### F01. Fundação e harness

- **F01-C01.** Em um clone limpo, `./scripts/up.sh` sobe o banco e a aplicação, aplica as migrações e roda a seed, sem nenhum outro passo, e `$WEB` responde.
- **F01-C02.** `./scripts/down.sh` encerra tudo que a subida iniciou: nenhuma porta do produto responde e nenhum container do projeto continua rodando.
- **F01-C03.** Depois de derrubar, `./scripts/up.sh` sobe de novo sem erro; a seed roda outra vez sem erro e sem duplicar usuários.
- **F01-C04.** A seed cria o organizador A, o organizador B e um participante, com as credenciais documentadas no README.
- **F01-C05.** `./scripts/gates.sh` roda os testes automatizados e a checagem de rastreabilidade, termina com código 0 quando tudo passa e com código diferente de 0 quando algo falha.
- **F01-C06.** A subida não exige nenhuma variável de ambiente, arquivo de configuração ou chave externa além do que está no repositório.
- **F01-C07.** O `AGENTS.md` da raiz traz os comandos de subir, derrubar e gates, as regras do projeto e o mapa dos artefatos; o `CLAUDE.md` aponta para o `AGENTS.md`.
- **F01-C08.** A checagem de rastreabilidade dos gates falha se alguma regra de R01 a R13 não for citada em critério do PRD, se algum critério do PRD não estiver no mapeamento de um contrato, ou se algum caminho de relatório do `estado.json` não existir.

### F02. Contas e acesso

- **F02-C01.** Um visitante cria uma conta de participante com nome, e-mail e senha; e-mail já cadastrado ou mal formado e senha vazia são rejeitados com mensagem.
- **F02-C02.** Participante e organizador entram com e-mail e senha e saem; credenciais erradas são rejeitadas.
- **F02-C03.** (R13) Participante e visitante não acessam nenhuma página da área de organizador: o visitante é levado à entrada e o participante recebe acesso negado, sem dados de evento.
- **F02-C04.** O produto não tem cadastro de organizador: toda conta criada pelo cadastro é de participante.

### F03. Eventos do organizador

- **F03-C01.** (R01) O organizador cria um evento com nome, data e hora de início, local, lotação (inteiro, mínimo 1) e preço (em reais, maior que zero); qualquer campo ausente ou fora dessas regras é rejeitado com mensagem.
- **F03-C02.** (R01) Data de início no passado é rejeitada ao criar e ao editar.
- **F03-C03.** (R02) Todo evento nasce como rascunho e fica fora da vitrine; publicado e não cancelado aparece na vitrine para qualquer visitante, com nome, data, local e preço.
- **F03-C04.** (R04) Cada evento tem uma página de gestão com endereço próprio, a partir da qual o organizador edita e publica o evento; é nela que o check-in (F06), o painel (F07) e o cancelamento (F08) aparecem.
- **F03-C05.** (R13) A lista de eventos da área de organizador mostra só os eventos do organizador logado; abrir o endereço da página de gestão de um evento de outro organizador não exibe nenhum dado dele (nome, números ou ingressos).
- **F03-C06.** (R03) A lotação pode ser aumentada a qualquer momento antes do cancelamento.

### F04. Compra na vitrine e gateway simulado

- **F04-C01.** (R06) O participante logado compra um ingresso de um evento publicado na vitrine, informando um cartão de 16 dígitos; o ingresso nasce pendente e a resposta não espera o gateway.
- **F04-C02.** Cartão com quantidade de dígitos diferente de 16 é rejeitado antes de criar o ingresso.
- **F04-C03.** (R08) No modo padrão, o gateway simulado responde conforme o final do cartão: `0001` aprova e `0002` recusa em 2 a 5 segundos; `0003` aprova e `0004` recusa em 30 a 40 segundos; qualquer outro final recusa em 2 a 5 segundos. Aprovado vira confirmado; recusado vira recusado.
- **F04-C04.** (R05, R08) O ingresso pendente ocupa vaga até a resposta do gateway; a recusa libera a vaga.
- **F04-C05.** (R07) Sem vaga disponível, a vitrine exibe `Ingressos esgotados` no lugar da compra ou como resposta à tentativa, e nenhum ingresso é criado.
- **F04-C06.** (R07) Compras simultâneas nunca fazem as vagas ocupadas passarem da lotação; o teste automatizado de rajada roda nos gates, em várias rodadas e em eventos novos.
- **F04-C07.** (R09) Cada ingresso tem um código único; em "Meus ingressos", o participante vê o evento, o status (rótulo) e o código de cada ingresso que comprou, e só os seus.
- **F04-C08.** (R03) Reduzir a lotação para menos que as vagas ocupadas é rejeitado, inclusive com compras acontecendo ao mesmo tempo; mudar o preço vale só para as compras feitas depois, porque cada ingresso guarda o preço vigente na compra.
- **F04-C09.** (R02) Evento em rascunho não aceita compra, nem pelo endereço direto.
- **F04-C10.** O atraso do gateway pode ser reduzido por configuração só no ambiente de testes; o modo padrão, sem configuração, segue os tempos de F04-C03.

### F05. API de parceiros

- **F05-C01.** Sem o cabeçalho `X-Api-Key` ou com chave inválida, as três rotas respondem `401` com `{"error":"unauthorized"}`.
- **F05-C02.** (R02, R05) `GET /api/partner/events` responde `200` com os eventos publicados e não cancelados, cada um com `id`, `name`, `startsAt`, `priceCents` e `availableSeats` igual às vagas disponíveis.
- **F05-C03.** (R06) `POST /api/partner/events/{eventId}/purchases` com `buyerEmail` e `cardNumber` válidos responde `202` com `ticketId`, `code` e `status` `pending`, sem esperar o gateway.
- **F05-C04.** Os erros da compra seguem esta ordem: corpo inválido (campo faltando, e-mail mal formado ou cartão sem 16 dígitos) responde `422` com `{"error":"invalid_request"}`; evento inexistente, em rascunho ou cancelado responde `404` com `{"error":"event_not_available"}`; falta de vaga responde `409` com `{"error":"sold_out"}`.
- **F05-C05.** (R07) Em duas rodadas, cada uma em um evento novo com lotação 5, 30 compras simultâneas pela API resultam em exatamente 5 respostas `202` e 25 respostas `409`.
- **F05-C06.** (R09) `GET /api/partner/tickets/{ticketId}` responde `200` com `ticketId`, `code`, `eventId`, `status` e `checkedIn` para ingresso de qualquer canal; ingresso inexistente responde `404` com `{"error":"ticket_not_found"}`.
- **F05-C07.** Compras pela API não ficam vinculadas a contas de participante: não aparecem em "Meus ingressos" de ninguém.

### F06. Check-in

- **F06-C01.** (R10) Na página de gestão, o organizador informa um código e vê a mensagem da primeira situação verdadeira, nesta ordem: código inexistente ou de outro evento, `Ingresso inválido para este evento`; evento cancelado, `Evento cancelado`; ingresso não confirmado, `Ingresso não confirmado`; ingresso já usado, `Ingresso já utilizado`; senão, `Entrada liberada`.
- **F06-C02.** (R10) `Entrada liberada` registra o check-in: o ingresso passa a ter `checkedIn` verdadeiro e continua confirmado.
- **F06-C03.** (R13) Só o dono do evento consegue fazer check-in nele.

### F07. Painel do evento

- **F07-C01.** (R12) A página de gestão mostra o painel com Confirmados (inclusive os que já fizeram check-in), Pendentes, Check-ins (confirmados com check-in), Vagas disponíveis, Receita e Estornados.
- **F07-C02.** (R12, R03) A Receita é a soma do valor pago pelos ingressos confirmados, cada um pelo preço vigente no momento da sua compra, exibida em reais.
- **F07-C03.** (R05, R12) Vagas disponíveis segue R05; recusados não contam em nenhum número.
- **F07-C04.** (R13) O painel de um evento só é exibido ao dono.

### F08. Cancelamento de evento

- **F08-C01.** (R11) O organizador cancela um evento publicado pela página de gestão; evento em rascunho não oferece cancelamento.
- **F08-C02.** (R11) O cancelamento é irreversível: o evento sai da vitrine, não vende mais, não pode ser editado nem republicado.
- **F08-C03.** (R11) Em até 10 segundos do cancelamento, os ingressos confirmados passam a estornados e os pendentes a cancelados.
- **F08-C04.** (R11) Resposta do gateway que chega depois do cancelamento não muda o status de nenhum ingresso.
- **F08-C05.** (R05) Em evento cancelado, as vagas disponíveis são zero.

## Critérios cross-feature

Cada critério comprova que o que uma feature provê chega e funciona na que consome. O contrato de pelo menos uma das duas features mapeia o critério; em geral, o da feature que consome.

- **X01 (F01 → F02).** Com o ambiente subido por `./scripts/up.sh`, o organizador A, o organizador B e o participante da seed entram pela tela de entrada de F02, cada um com o seu papel.
- **X02 (F01 → F03).** Um evento criado pelo organizador A continua na lista dele depois de `./scripts/down.sh` e `./scripts/up.sh`, e a seed rodada de novo não altera os eventos existentes.
- **X03 (F02 → F03).** (R13) A sessão de F02 define quem opera os eventos de F03: o organizador B não vê o evento do organizador A na lista nem pelo endereço direto; o participante e o visitante não abrem a página de gestão de nenhum evento.
- **X04 (F01 → F04).** (R08) No ambiente subido por `./scripts/up.sh`, sem nenhuma variável, uma compra com cartão final `0001` fica confirmada em até 5 segundos e uma com `0003` continua pendente depois de 25 segundos; nos gates, o atraso reduzido por configuração não vaza para o modo padrão.
- **X05 (F02 → F04).** (R09) O participante criado pelo cadastro de F02 compra na vitrine e vê o ingresso em "Meus ingressos"; outro participante não vê esse ingresso; o visitante que tenta comprar é levado à entrada.
- **X06 (F03 → F04).** (R02, R03, R07) Só evento publicado em F03 aceita compra em F04; com vagas ocupadas por compras de F04, reduzir a lotação em F03 abaixo delas é rejeitado, e aumentá-la reabre a compra para quem via `Ingressos esgotados`.
- **X07 (F03 → F05).** (R02) Evento em rascunho criado em F03 não aparece em `GET /api/partner/events` e a compra dele responde `404` `event_not_available`; depois de publicado, aparece com `priceCents` igual ao preço em centavos e `availableSeats` igual à lotação.
- **X08 (F04 → F05).** (R05, R06, R07, R08) Vitrine e API dividem a mesma lotação: a compra na vitrine reduz `availableSeats` na API; uma compra pela API com cartão `0004` ocupa a vaga, faz a vitrine exibir `Ingressos esgotados` e a API responder `409` `sold_out`, e a recusa do gateway libera a vaga nos dois canais.
- **X09 (F03 → F06).** (R10, R13) O check-in fica na página de gestão de F03; o organizador B não consegue usar o check-in do evento do organizador A.
- **X10 (F04 → F06).** (R10) Ingresso comprado na vitrine e confirmado resulta em `Entrada liberada` e depois em `Ingresso já utilizado`; ingresso pendente resulta em `Ingresso não confirmado`; código de ingresso de outro evento resulta em `Ingresso inválido para este evento`.
- **X11 (F03 → F07).** (R04, R13) O painel aparece na página de gestão de F03 e o organizador B não vê nenhum número do evento do organizador A.
- **X12 (F04 → F07).** (R03, R12) Com uma compra confirmada antes e outra depois de mudar o preço, a Receita soma cada ingresso pelo preço pago; pendentes de F04 aparecem em Pendentes e reduzem as Vagas disponíveis; recusados não aparecem.
- **X13 (F03 → F08).** (R11, R02) Depois do cancelamento, a página de gestão de F03 não permite editar nem republicar o evento, e ele sai da vitrine.
- **X14 (F04 → F08).** (R11, R08) Com um ingresso pendente de cartão `0003` e um confirmado, o cancelamento deixa o pendente cancelado e o confirmado estornado em até 10 segundos; passados 45 segundos da compra pendente, ele continua cancelado; a vitrine não vende mais o evento.
- **X15 (F05 → F08).** (R11, R02) O evento cancelado sai de `GET /api/partner/events`, a compra dele pela API responde `404` `event_not_available`, e `GET /api/partner/tickets/{ticketId}` mostra `refunded` e `cancelled` para os ingressos comprados pela API.
- **X16 (F06 → F08).** (R10, R11) Antes do cancelamento, um ingresso comprado pela API e confirmado passa pelo check-in e aparece com `checkedIn` verdadeiro na API; depois do cancelamento, o código de um ingresso do evento resulta em `Evento cancelado` (ou a mensagem aparece no lugar do campo), e um código de outro evento continua resultando em `Ingresso inválido para este evento`.
- **X17 (F07 → F08).** (R12, R11, R05) Com vendas pela vitrine e pela API, o painel de um evento cancelado mostra Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00 e Estornados igual ao número de ingressos que estavam confirmados.

## Rastreabilidade das regras

| Regra | Critérios |
|---|---|
| R01 | F03-C01, F03-C02 |
| R02 | F03-C03, F04-C09, F05-C02, X06, X07, X13, X15 |
| R03 | F03-C06, F04-C08, F07-C02, X06, X12 |
| R04 | F03-C04, X11 |
| R05 | F04-C04, F05-C02, F07-C03, F08-C05, X08, X17 |
| R06 | F04-C01, F05-C03, X08 |
| R07 | F04-C05, F04-C06, F05-C05, X06, X08 |
| R08 | F04-C03, F04-C04, X04, X08, X14 |
| R09 | F04-C07, F05-C06, X05 |
| R10 | F06-C01, F06-C02, X09, X10, X16 |
| R11 | F08-C01 a F08-C04, X13 a X17 |
| R12 | F07-C01 a F07-C03, X12, X17 |
| R13 | F02-C03, F03-C05, F06-C03, F07-C04, X03, X09, X11 |

## Fluxo do avaliador e critérios

| Passo | Critérios que o cobrem |
|---|---|
| 1 | F01-C01, F01-C04, F01-C06 |
| 2, 3, 4 | F03-C01, F03-C02, F03-C03, F05-C02, X07 |
| 5 | F02-C01, F04-C01, F04-C03, F04-C07, X05 |
| 6, 7, 8 | F05-C03, F04-C04, F04-C05, X08 |
| 9 | F03-C06, F04-C08, F07-C01, F07-C02, X06, X12 |
| 10 | F06-C01, F06-C02, X10 |
| 11 | F03-C05, F02-C03, X03, X09, X11 |
| 12, 13, 14 | F08-C01 a F08-C05, X13 a X17 |
| 15 | F04-C06, F05-C05 |
| 16 | F05-C01, F05-C04, F05-C06 |
| 17 | F01-C02, F01-C03, F01-C05 |
| 18 | F01-C07, F01-C08 e os artefatos do processo |

## Processo de entrega

- Cada feature tem, em `features/<ID>/`, a `spec.md` (decisões técnicas), o `plano.md` (etapas) e o `contrato.md` (pré-requisitos, itens verificáveis e mapeamento de critérios para itens).
- A feature é implementada por um agente e avaliada contra o contrato por outro agente, de contexto separado. Cada avaliação gera um relatório novo em `features/<ID>/avaliacoes/`, que não é alterado depois de commitado. Item reprovado volta para correção e para uma nova avaliação.
- O `estado.json` da raiz registra, para cada feature, o status e o caminho do relatório de avaliação mais recente.
- As waves seguem a ordem deste PRD; a W5 é implementada em paralelo, com um PR por feature.
- Depois do último merge, o fluxo do avaliador completo roda contra a `main`, a partir de um clone limpo.

## Fora de escopo

- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações.
- App mobile e qualidade visual: nenhum critério avalia design.
- Cadastro de organizador pelo produto.
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real: recarregar a página para ver o status novo basta.
- Cancelamento de evento em rascunho, exclusão de evento e reabertura de evento cancelado.
- Recuperação de senha, edição de perfil e verificação de e-mail.
- Fuso horário configurável: o produto usa `America/Sao_Paulo`.

## Regras do brief

- **R01.** Um evento tem nome, data e hora de início, local, lotação (inteiro, mínimo 1) e preço (em reais, maior que zero). A data de início precisa estar no futuro, ao criar e ao editar.
- **R02.** Todo evento nasce como rascunho. Só evento publicado e não cancelado aparece na vitrine e na listagem da API de parceiros e aceita compras.
- **R03.** A lotação nunca pode ficar menor que as vagas ocupadas (R05). Mudança de preço vale só para as compras feitas depois dela.
- **R04.** Cada evento tem uma página de gestão com endereço (URL) próprio, onde o organizador edita, publica, cancela, faz o check-in e vê o painel.
- **R05.** Vagas ocupadas são os ingressos pendentes mais os confirmados. Vagas disponíveis são a lotação menos as vagas ocupadas; em evento cancelado, são zero.
- **R06.** Cada compra é de um ingresso, feita pelo participante na vitrine ou pelo parceiro na API. A compra nasce pendente, já ocupa vaga e é respondida sem esperar o gateway.
- **R07.** Sem vaga disponível, a compra é recusada: a vitrine exibe `Ingressos esgotados` e a API responde `sold_out`. As vagas ocupadas nunca passam da lotação, nem com compras simultâneas.
- **R08.** Quando o gateway aprova, o ingresso fica confirmado. Quando recusa, fica recusado e a vaga é liberada.
- **R09.** Cada ingresso tem um código único, usado no check-in. Em "Meus ingressos", o participante vê o evento, o status e o código de cada ingresso que comprou.
- **R10.** Na página de gestão, o organizador informa o código de um ingresso, e a primeira situação verdadeira define a mensagem: código inexistente ou de outro evento (`Ingresso inválido para este evento`), evento cancelado (`Evento cancelado`), ingresso não confirmado (`Ingresso não confirmado`), já passou pelo check-in (`Ingresso já utilizado`), nenhuma das anteriores (`Entrada liberada`).
- **R11.** O organizador pode cancelar um evento publicado, e o cancelamento é irreversível: o evento sai da vitrine e da API, não vende mais e não pode ser editado nem republicado. Em até 10 segundos, os ingressos confirmados passam a estornados e os pendentes a cancelados. Resposta do gateway que chegue depois não muda o status de nenhum deles.
- **R12.** A página de gestão mostra o painel do evento (Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita e Estornados), contando as vendas da vitrine e da API.
- **R13.** Na área de organizador, cada organizador só vê e opera os próprios eventos, inclusive pelo endereço direto da página de gestão de outro organizador. Participante e visitante não acessam a área de organizador.

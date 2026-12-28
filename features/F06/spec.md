# F06. Check-in: spec

Critérios do PRD: F06-C01 a F06-C03, X09 (F03 → F06) e X10 (F04 → F06). Também prepara a parte de F06 em X16, que o contrato de F08 cobra.

## Objetivo

Na página de gestão, o organizador digita o código de um ingresso e vê se a entrada está liberada. A mensagem segue a ordem fixa de R10, e cada ingresso entra uma vez só.

## Decisões técnicas

### Módulo e montagem

- Tudo fica em `src/checkin.js`: a regra, a seção da página de gestão e a rota, num `express.Router()` exportado como `checkin`.
- O módulo registra a seção com `registrarSecao(40, ...)`, a ordem reservada em F03.
- `src/app.js` importa `checkin` e o monta depois da guarda de `/organizador`, junto de `gestao`.
- Não há migração: `ingressos.checked_in` já existe desde F04.

### Regra (`registrarCheckin(eventoId, codigo)`)

O código é normalizado com `trim` e maiúsculas. Numa transação:

1. Trava o evento com `SELECT status FROM eventos WHERE id = $1 FOR SHARE`.
2. Busca o ingresso pelo código **e** pelo evento, com `FOR UPDATE`.
3. Devolve a mensagem da primeira situação verdadeira:

| Ordem | Situação | Mensagem |
|---|---|---|
| 1 | Nenhum ingresso com esse código nesse evento (inclusive código vazio) | `Ingresso inválido para este evento` |
| 2 | O evento está `cancelado` | `Evento cancelado` |
| 3 | O status do ingresso não é `confirmed` | `Ingresso não confirmado` |
| 4 | `checked_in` já é verdadeiro | `Ingresso já utilizado` |
| 5 | Nenhuma das anteriores | `Entrada liberada` |

4. Só no caso 5, grava `checked_in = true`. O status continua `confirmed` (F06-C02).

**Por que as travas:**
- O `FOR UPDATE` no ingresso faz dois check-ins simultâneos do mesmo código darem uma `Entrada liberada` e uma `Ingresso já utilizado`.
- O `FOR SHARE` no evento não atrapalha check-ins de ingressos diferentes, mas espera um cancelamento em andamento (F08 trava o evento com `FOR UPDATE`). Assim ninguém entra num evento que acabou de ser cancelado.
- A ordem é sempre evento, depois ingresso, a mesma da compra e do cancelamento.

### Seção e rota

- **Seção 40:** título `Check-in` e um formulário `POST /organizador/eventos/:id/checkin`, com o campo `codigo` e o botão `Registrar entrada`. Ela aparece em qualquer status do evento, e as mensagens de R10 valem sempre.
- **`POST /organizador/eventos/:id/checkin`:** passa por `eventoDoDono`, então um evento de outro organizador responde `404` sem dados (R13). Chama `registrarCheckin` e responde `200` com a própria página de gestão, com a mensagem na seção, em `<p id="resultado-checkin">`.
- A página é montada depois da gravação, para as outras seções (o painel de F07) já mostrarem o número novo.
- As cinco mensagens são exatamente as da tabela, sem ponto final.

### Testes (`test/checkin.test.js`)

Os helpers próprios da feature ficam no próprio arquivo de teste. `test/apoio.js` não muda, porque F05, F06 e F07 são implementadas ao mesmo tempo.

Casos mínimos:
- cada mensagem de R10;
- a ordem: código de outro evento num evento cancelado dá `Ingresso inválido para este evento`; ingresso pendente ou já usado de evento cancelado dá `Evento cancelado`;
- `Ingresso não confirmado` para `pending`, `declined`, `cancelled` e `refunded`;
- `Entrada liberada` grava `checked_in` e mantém `confirmed`; as outras mensagens não gravam nada;
- código em minúsculas e com espaços nas pontas é aceito;
- 10 check-ins simultâneos do mesmo código dão exatamente uma `Entrada liberada`;
- ingresso do canal `api`, criado com `comprar`, passa como o da vitrine;
- organizador B recebe `404`, sem dados, e o ingresso não muda; participante `403`; visitante `303` para a entrada.

O evento cancelado é criado nos testes direto no banco (`status = 'cancelado'`), porque o cancelamento pelo produto é de F08.

## Fora desta feature

- O número de check-ins no painel (F07) e o campo `checkedIn` na API (F05).
- Desfazer check-in e leitura de QR code.

# F04. Compra na vitrine e gateway simulado: contrato

## Pré-requisitos

- Os mesmos de F01:
  - Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`;
  - porta 3000 livre;
  - nenhum container dos projetos `catraca` ou `catraca-gates` rodando;
  - **nenhuma variável de ambiente do projeto definida**, em especial `GATEWAY_ESCALA_ATRASO`.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado, com `./scripts/up.sh` executado. `$WEB` é `http://localhost:3000`.
- Cookies de sessão por pessoa (`curl -c`/`-b`):
  - `/tmp/a.txt` para o organizador A, entrando com `organizador.a@example.com` / `catraca123`;
  - `/tmp/p.txt` para o participante da seed, entrando com `participante@example.com` / `catraca123`;
  - `/tmp/n.txt` para um participante novo, criado por `POST /cadastro`.
- Eventos criados e publicados pelo organizador A como em F03: `POST /organizador/eventos` e `POST /organizador/eventos/<id>/publicar`, com data futura e a lotação pedida em cada item.
- Cartões de 16 dígitos com o final pedido, por exemplo `4111111111110001`.
- Status do ingresso no banco: `docker compose exec -T db psql -U catraca -d catraca -Atc "select status from ingressos where codigo='<código>'"`. Na interface, o status aparece em "Meus ingressos".
- No Git Bash do Windows:
  - valores que começam com `/` em argumentos do `curl` podem ser reescritos pelo MSYS: use `MSYS_NO_PATHCONV=1` ou o valor codificado;
  - texto acentuado deve ir codificado em UTF-8 por percentual.
- O avaliador pode usar navegador no lugar de `curl`. A evidência registra o que foi visto e quando.

## Itens verificáveis

- **F04-I01. Compra na vitrine nasce pendente, sem esperar o gateway.**
  Como verificar:
  1. Num evento publicado com lotação 5, abrir `GET /eventos/<id>` com o cookie do participante.
  2. `curl -s -b /tmp/p.txt -o /dev/null -w "%{http_code} %{redirect_url} %{time_total}\n" -d "cartao=4111111111110003" $WEB/eventos/<id>/comprar`.
  3. Logo em seguida, `GET /meus-ingressos`.

  Esperado:
  - a página do evento mostra `Vagas disponíveis: 5` e o formulário com `Comprar`;
  - a compra responde `303` para `/meus-ingressos` em menos de 1 segundo;
  - "Meus ingressos" mostra o evento, o status `pendente`, um código de 8 caracteres e o preço.

- **F04-I02. Cartão sem 16 dígitos.**
  Como verificar: `POST /eventos/<id>/comprar` com o cookie do participante e cada um destes cartões:
  1. `411111111111000`, com 15 dígitos;
  2. `41111111111100011`, com 17 dígitos;
  3. `abcd111111110001`;
  4. vazio.

  Contar os ingressos do evento no banco antes e depois.

  Esperado:
  - `422` em todos os casos, com `Informe um cartão com 16 dígitos.`;
  - a contagem não muda.

- **F04-I03. Tempos do gateway no modo padrão (X04).**
  Como verificar:
  1. Com o ambiente subido só por `./scripts/up.sh`, conferir `docker compose exec -T app env | grep GATEWAY` e `grep -n GATEWAY compose.yaml`.
  2. Num evento publicado com lotação 10, comprar com os finais `0001`, `0002`, `0003`, `0004` e `9999`, anotando a hora de cada compra.
  3. Consultar o status de cada ingresso:
     - para `0001`, `0002` e `9999`: em 1 s e em 5 s;
     - para `0003` e `0004`: em 25 s e em 41 s.

  Esperado:
  - o `grep` não encontra a variável no ambiente do container nem no `compose.yaml`;
  - `0001`: `pending` em 1 s e `confirmed` em até 5 s;
  - `0002` e `9999`: `pending` em 1 s e `declined` em até 5 s;
  - `0003`: `pending` aos 25 s e `confirmed` até os 41 s;
  - `0004`: `pending` aos 25 s e `declined` até os 41 s;
  - "Meus ingressos" mostra os rótulos `confirmado` e `recusado`.

- **F04-I04. Pendente ocupa vaga e a recusa libera.**
  Como verificar:
  1. Num evento publicado com lotação 1, comprar com o final `0004`.
  2. Logo depois, com o cookie de outro participante, abrir `GET /eventos/<id>` e tentar `POST .../comprar` com o final `0001`.
  3. Depois que o primeiro ingresso ficar `declined` (até 41 s), abrir a página de novo.

  Esperado:
  - enquanto o primeiro está `pending`: a página mostra `Ingressos esgotados` no lugar do formulário, a segunda compra responde `409` com `Ingressos esgotados`, e o evento tem 1 ingresso só;
  - depois da recusa: a página mostra `Vagas disponíveis: 1` e o formulário `Comprar` de novo.

- **F04-I05. Sem vaga, `Ingressos esgotados` e nenhum ingresso criado.**
  Como verificar:
  1. Num evento publicado com lotação 1, comprar com o final `0001` e esperar `confirmed`.
  2. Com o cookie do participante novo, abrir `GET /eventos/<id>` e `GET /`.
  3. Forçar `POST /eventos/<id>/comprar` com cartão válido.
  4. Contar os ingressos do evento.

  Esperado:
  - a página do evento mostra `Ingressos esgotados` e não mostra o botão `Comprar`;
  - a vitrine mostra `Ingressos esgotados` no evento;
  - a compra forçada responde `409` com `Ingressos esgotados`;
  - o evento continua com 1 ingresso.

- **F04-I06. Compras simultâneas não passam da lotação.**
  Como verificar:
  1. Duas rodadas, cada uma num evento novo publicado com lotação 5. Em cada rodada, disparar 30 `POST /eventos/<id>/comprar` em paralelo, com o cookie do participante e cartão final `0003`: `for i in $(seq 30); do curl -s -o /dev/null -w "%{http_code}\n" -b /tmp/p.txt -d "cartao=4111111111110003" $WEB/eventos/<id>/comprar & done; wait`. Contar os códigos.
  2. Contar no banco os ingressos `pending` ou `confirmed` do evento.
  3. Conferir nos gates o teste de rajada.

  Esperado:
  - em cada rodada, exatamente 5 respostas `303` e 25 respostas `409`;
  - exatamente 5 ingressos no evento;
  - os gates contêm o teste de rajada, com várias rodadas em eventos novos, e ele passa.

- **F04-I07. Código único e "Meus ingressos" só com os próprios ingressos (X05).**
  Como verificar:
  1. Com o participante novo, criado pelo cadastro de F02, comprar um ingresso e abrir `GET /meus-ingressos`.
  2. Abrir `GET /meus-ingressos` com o cookie do participante da seed.
  3. Sem cookie, tentar `POST /eventos/<id>/comprar` e `GET /meus-ingressos`.
  4. No banco: `select count(*), count(distinct codigo) from ingressos`.

  Esperado:
  - o participante novo vê o seu ingresso, com o nome do evento, o rótulo do status e o código;
  - o participante da seed não vê esse ingresso;
  - o visitante recebe `303` para `/entrar?volta=/eventos/<id>` na compra e `303` para a entrada em "Meus ingressos";
  - as duas contagens do banco são iguais.

- **F04-I08. Lotação contra vagas ocupadas e preço vigente na compra (X06).**
  Como verificar: num evento publicado com lotação 3 e preço `50,00`:
  1. Comprar 2 ingressos, um `0001` e um `0003`.
  2. Pela página de gestão, editar a lotação para 1 (`POST .../editar` com os outros campos atuais), depois para 2.
  3. Abrir `GET /eventos/<id>` como participante, comprar mais um ingresso `0001` e abrir a página de novo.
  4. Editar a lotação para 4 e abrir a página de novo.
  5. Editar o preço para `80,00`, comprar mais um ingresso e consultar `select codigo, preco_cents from ingressos where evento_id='<id>' order by criado_em`.

  Esperado:
  - lotação 1: `422` com `A lotação não pode ficar menor que as vagas ocupadas (2).`, e a lotação continua 3;
  - lotação 2: `303`;
  - com 2 vagas ocupadas e lotação 2, a página mostra `Ingressos esgotados` e a compra responde `409`;
  - lotação 4: a página volta a mostrar `Comprar` e `Vagas disponíveis: 2`, e a compra seguinte responde `303`;
  - os ingressos comprados antes da mudança têm `5000` e o comprado depois tem `8000`;
  - os gates têm o teste de edição de lotação concorrente com compras.

- **F04-I09. Rascunho não aceita compra, nem pelo endereço direto (X06).**
  Como verificar: com o cookie do participante e cartão válido, `GET /eventos/<id>` e `POST /eventos/<id>/comprar` num evento em rascunho. Contar os ingressos do evento.
  Esperado:
  - `404` com `Evento não encontrado.` nas duas requisições;
  - nenhum ingresso no evento.

- **F04-I10. Atraso reduzido só nos testes (X04).**
  Como verificar:
  - `grep -rn GATEWAY_ESCALA_ATRASO compose.yaml compose.gates.yaml src README.md`;
  - ler em `src/gateway.js` o valor padrão da escala.

  Esperado:
  - a variável aparece em `compose.gates.yaml` (serviço `teste`) e não em `compose.yaml`;
  - sem a variável, ou com valor inválido, a escala é `1`;
  - o README diz que ela existe só para os testes.

- **F04-I11. Testes automatizados da feature.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"` e conferir em `test/` os testes de compra.
  Esperado: `saida=0`. Há testes que cobrem:
  - a rajada em várias rodadas com eventos novos;
  - a edição de lotação concorrente com compras;
  - decisão e faixa de atraso por final de cartão;
  - a escala padrão `1`;
  - pendente ocupando vaga e recusa liberando;
  - resposta tardia que não muda ingresso fora de `pending`;
  - preço gravado no ingresso;
  - "Meus ingressos" isolado por participante.

## Mapeamento

| Critério | Itens |
|---|---|
| F04-C01 | F04-I01 |
| F04-C02 | F04-I02, F04-I11 |
| F04-C03 | F04-I03, F04-I11 |
| F04-C04 | F04-I04, F04-I11 |
| F04-C05 | F04-I05 |
| F04-C06 | F04-I06, F04-I11 |
| F04-C07 | F04-I07, F04-I11 |
| F04-C08 | F04-I08, F04-I11 |
| F04-C09 | F04-I09 |
| F04-C10 | F04-I10, F04-I11 |
| X04 | F04-I03, F04-I10 |
| X05 | F04-I07 |
| X06 | F04-I08, F04-I09 |

# F03. Eventos do organizador: contrato

## Pré-requisitos

- Os mesmos de F01:
  - Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`;
  - porta 3000 livre;
  - nenhum container dos projetos `catraca` ou `catraca-gates` rodando;
  - nenhuma variável de ambiente do projeto definida.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado, com `./scripts/up.sh` executado. `$WEB` é `http://localhost:3000`.
- Cookies de sessão por pessoa (`curl -c`/`-b`), obtidos com `POST /entrar` com as contas da seed, senha `catraca123`:
  - `/tmp/a.txt` para o organizador A;
  - `/tmp/b.txt` para o organizador B;
  - `/tmp/p.txt` para o participante.
- Datas de início no formato do formulário, por exemplo `inicio=2027-06-15T20:00`, ou qualquer data futura. O fuso de digitação e de exibição é `America/Sao_Paulo`.
- No Git Bash do Windows, valores que começam com `/` em argumentos do `curl` podem ser reescritos pelo MSYS. Use `MSYS_NO_PATHCONV=1` ou o valor codificado.
- O avaliador pode usar navegador no lugar de `curl`. A evidência registra o que foi visto.

## Itens verificáveis

- **F03-I01. Criar evento.**
  Como verificar:
  1. Como organizador A, rodar `curl -s -b /tmp/a.txt -o /dev/null -w "%{http_code} %{redirect_url}\n" -d "nome=Show de Teste&inicio=2027-06-15T20:00&local=Bar do Zé&lotacao=10&preco=45,50" $WEB/organizador/eventos`.
  2. Abrir a página de gestão do endereço devolvido e `GET /organizador`.

  Esperado:
  - `303` para `/organizador/eventos/evt_...`;
  - a página de gestão mostra `Show de Teste`, `15/06/2027 20:00`, `Bar do Zé`, a lotação `10`, `R$ 45,50` e `Status: rascunho`;
  - a lista do organizador A tem o evento, com status `rascunho` e o link `Gerenciar`.

- **F03-I02. Campos ausentes ou fora das regras.**
  Como verificar: `POST /organizador/eventos` como organizador A, uma vez para cada caso:
  1. nome vazio;
  2. `inicio` vazio;
  3. `inicio=abc`;
  4. local vazio;
  5. `lotacao=0`;
  6. `lotacao=2.5`;
  7. `lotacao=abc`;
  8. `preco=0`;
  9. `preco=-5`;
  10. `preco=abc`;
  11. os cinco campos vazios.

  Contar os eventos de A no banco antes e depois: `docker compose exec -T db psql -U catraca -d catraca -Atc "select count(*) from eventos e join usuarios u on u.id=e.organizador_id where u.email='organizador.a@example.com'"`.

  Esperado:
  - `422` em todos os casos, com a mensagem do campo:
    - `Informe o nome do evento.`
    - `Informe a data e a hora de início.`
    - `Informe o local.`
    - `A lotação precisa ser um número inteiro de no mínimo 1.`
    - `O preço precisa ser um valor em reais maior que zero.`
  - O último caso mostra as cinco mensagens juntas.
  - A contagem não muda.

- **F03-I03. Data no passado ao criar e ao editar.**
  Como verificar:
  1. `POST /organizador/eventos` com `inicio=2020-01-01T10:00` e os outros campos válidos.
  2. Na página do evento de F03-I01, `POST /organizador/eventos/<id>/editar` com os campos atuais e `inicio=2020-01-01T10:00`.
  3. Abrir a página de gestão.

  Esperado:
  - `422` com `A data de início precisa estar no futuro.` nas duas tentativas;
  - nenhum evento novo;
  - o evento de F03-I01 continua com `15/06/2027 20:00`.

- **F03-I04. Rascunho fora da vitrine; publicado dentro.**
  Como verificar:
  1. Sem cookie, abrir `GET $WEB/` e `GET $WEB/eventos/<id>` do evento de F03-I01, ainda em rascunho.
  2. Como organizador A, `POST /organizador/eventos/<id>/publicar`.
  3. Sem cookie, repetir as duas requisições.

  Esperado:
  - antes de publicar: a vitrine não tem `Show de Teste` e `/eventos/<id>` responde `404` com `Evento não encontrado.`;
  - a publicação responde `303` para a página de gestão, que passa a mostrar `Status: publicado`;
  - depois de publicar: a vitrine mostra o evento com o nome, `15/06/2027 20:00`, `Bar do Zé` e `R$ 45,50`, e `/eventos/<id>` responde `200` com os mesmos dados.

- **F03-I05. Página de gestão com endereço próprio, edição e publicação.**
  Como verificar:
  1. Como organizador A, criar um segundo evento e abrir o endereço da página de gestão.
  2. Conferir o formulário de edição preenchido e o botão `Publicar`.
  3. Editar nome, local e preço (`POST .../editar`) e recarregar a página.

  Esperado:
  - cada evento tem o seu endereço `/organizador/eventos/<id>`;
  - a página traz o formulário de edição com os valores atuais (preço no formato `45,00`) e, em rascunho, o botão `Publicar`;
  - a edição responde `303` e a página mostra os valores novos.

- **F03-I06. Cada organizador só vê e opera os próprios eventos (X03).**
  Como verificar: como organizador B, fazer:
  1. `GET /organizador`;
  2. `GET /organizador/eventos/<id do evento de A>`;
  3. `POST /organizador/eventos/<id de A>/editar` com `nome=Invadido` e os outros campos válidos;
  4. `POST /organizador/eventos/<id de A>/publicar` no segundo evento de A, ainda em rascunho;
  5. por fim, como A, abrir as duas páginas de gestão.

  Esperado:
  - a lista de B não mostra nenhum evento de A;
  - as três requisições de B respondem `404` com `Evento não encontrado.`, e o HTML não contém o nome, a data, o local, a lotação nem o preço do evento de A;
  - os eventos de A continuam como estavam: nome não é `Invadido`, e o segundo evento continua `rascunho`.

- **F03-I07. Participante e visitante fora da página de gestão (X03).**
  Como verificar: `GET /organizador/eventos/<id de A>` sem cookie e com o cookie do participante. Repetir com `POST .../publicar`.
  Esperado:
  - o visitante recebe `303` para `/entrar?volta=...`;
  - o participante recebe `403` com `Acesso negado: esta área é só para organizadores.`;
  - nenhuma resposta tem dados do evento.

- **F03-I08. Aumentar a lotação a qualquer momento antes do cancelamento.**
  Como verificar: no evento publicado de F03-I04, `POST .../editar` com `lotacao=20` e os outros campos atuais. Fazer o mesmo, com `lotacao=15`, num evento em rascunho.
  Esperado: `303` nos dois casos, e as páginas de gestão mostram as lotações novas. O evento publicado continua na vitrine.

- **F03-I09. Eventos sobrevivem a derrubar e subir, e a seed não os altera (X02).**
  Como verificar:
  1. Anotar a lista do organizador A e o resultado de `select id, nome, inicio, local, lotacao, preco_cents, status from eventos order by id`.
  2. `./scripts/down.sh` e `./scripts/up.sh`.
  3. Repetir a consulta, entrar de novo como A e abrir `GET /organizador`.
  4. Ver `docker compose logs app | grep seed`.

  Esperado:
  - a consulta devolve as mesmas linhas, com os mesmos valores;
  - a lista do organizador A mostra os mesmos eventos;
  - o log da seed diz que não havia nada a criar.

  O volume do banco se chama `catraca_catraca-db`: o Compose prefixa o nome do projeto. Ele não é removido pelo `down`.

- **F03-I10. Testes automatizados da feature.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"` e conferir em `test/` os testes de eventos.
  Esperado: `saida=0`. Há testes que cobrem:
  - as mensagens de validação ao criar e ao editar;
  - a data no passado;
  - rascunho fora e publicado dentro da vitrine;
  - o `404` sem dados para o outro organizador;
  - o aumento de lotação.

## Mapeamento

| Critério | Itens |
|---|---|
| F03-C01 | F03-I01, F03-I02, F03-I10 |
| F03-C02 | F03-I03, F03-I10 |
| F03-C03 | F03-I04, F03-I10 |
| F03-C04 | F03-I05 |
| F03-C05 | F03-I06, F03-I10 |
| F03-C06 | F03-I08, F03-I10 |
| X02 | F03-I09 |
| X03 | F03-I06, F03-I07 |

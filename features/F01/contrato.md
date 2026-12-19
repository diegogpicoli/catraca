# F01. Fundação e harness: contrato

## Pré-requisitos

- Linux, macOS ou WSL, com Docker (Compose v2), Git, Node.js LTS e `curl`.
- Porta 3000 livre e nenhum container dos projetos `catraca` ou `catraca-gates` rodando.
- Um clone limpo do repositório, numa pasta vazia, no commit avaliado. `$WEB` é `http://localhost:3000`.
- Nenhuma variável de ambiente do projeto definida na sessão (`DATABASE_URL`, `PORT`, `GATEWAY_ESCALA_ATRASO`).

## Itens verificáveis

- **F01-I01. Subida a partir do clone limpo.**
  Como verificar: `./scripts/up.sh; echo "saida=$?"` e depois `curl -s -o /dev/null -w "%{http_code}\n" $WEB/` e `curl -s $WEB/saude`.
  Esperado: `saida=0`, sem nenhum passo antes; `200` em `/`; `{"ok":true}` em `/saude`.

- **F01-I02. Seed carregada na subida.**
  Como verificar: `docker compose exec -T db psql -U catraca -d catraca -Atc "select email, papel from usuarios order by email"`.
  Esperado: exatamente `organizador.a@example.com|organizador`, `organizador.b@example.com|organizador` e `participante@example.com|participante`, e as três aparecem com a senha `catraca123` na seção Credenciais do README.

- **F01-I03. Derrubar encerra tudo.**
  Como verificar: `./scripts/down.sh; echo "saida=$?"`, depois `curl -s -m 3 -o /dev/null -w "%{http_code}\n" $WEB/saude` e `docker ps -q --filter label=com.docker.compose.project=catraca | wc -l` e o mesmo com `catraca-gates`.
  Esperado: `saida=0`; o `curl` não conecta (código `000`); `0` containers nos dois projetos.

- **F01-I04. Subir de novo e seed idempotente.**
  Como verificar: antes de derrubar, inserir um marcador (`docker compose exec -T db psql -U catraca -d catraca -c "insert into usuarios (id,nome,email,senha_hash,papel) values ('usr_teste','Teste','marcador@example.com','x','participante')"`); `./scripts/down.sh`; `./scripts/up.sh; echo "saida=$?"`; contar usuários e logs da seed (`docker compose logs app`).
  Esperado: `saida=0`; o marcador continua lá; as três contas da seed continuam uma vez cada (4 linhas na tabela); nenhum erro de seed ou migração no log.

- **F01-I05. Gates passam e rodam testes.**
  Como verificar: `./scripts/gates.sh; echo "saida=$?"`.
  Esperado: `saida=0`; a saída mostra a checagem de rastreabilidade aprovada e o resumo do `node --test` com testes executados (`# pass` maior que 0, `# fail 0`); depois, `docker ps` sem containers do projeto `catraca-gates` e a porta 3000 no mesmo estado de antes.

- **F01-I06. Gates falham quando um teste falha.**
  Como verificar: numa cópia de trabalho descartável, criar `test/falha-proposital.test.js` com um `assert.equal(1, 2)` e rodar `./scripts/gates.sh; echo "saida=$?"`; apagar o arquivo.
  Esperado: `saida` diferente de 0 e o teste aparece como falho.

- **F01-I07. Subida sem configuração externa.**
  Como verificar: no clone limpo, `ls -a` na raiz e `grep -rn "process.env" src`; conferir que a subida de F01-I01 aconteceu sem `.env` e sem variável definida.
  Esperado: não há `.env` nem arquivo de configuração a criar; toda variável lida em `src` tem valor padrão que funciona; nenhuma chave de pagamento ou de serviço externo é pedida.

- **F01-I08. Porta de entrada dos agentes.**
  Como verificar: ler `AGENTS.md` e `CLAUDE.md` na raiz.
  Esperado: o `AGENTS.md` tem os comandos `./scripts/up.sh`, `./scripts/down.sh` e `./scripts/gates.sh`, as regras do projeto (incluindo "quem implementa não avalia" e "relatório nunca é editado") e o mapa com `docs/prd.md`, `features/<ID>/` (spec, plano, contrato, avaliações) e `estado.json`; o `CLAUDE.md` aponta para o `AGENTS.md`.

- **F01-I09. Checagem de rastreabilidade pega desconexões.**
  Como verificar: `node scripts/rastreabilidade.mjs; echo "saida=$?"` no repositório; e os testes da checagem dentro de `./scripts/gates.sh` (casos de regra sem critério, aresta sem critério cross-feature, critério fora do mapeamento de contrato existente, item do mapeamento inexistente e caminho de relatório inexistente no `estado.json`). Para conferir à mão, numa cópia descartável, trocar no `estado.json` o `relatorio` de uma feature por `features/F01/avaliacoes/nao-existe.md` e rodar a checagem de novo.
  Esperado: `saida=0` no repositório; os casos de teste passam; na cópia alterada, `saida=1` com a mensagem citando o caminho inexistente.

- **F01-I10. Estado do projeto.**
  Como verificar: `node -e "const e=require('./estado.json');console.log(e.features.map(f=>f.id+':'+f.status).join(' '))"`.
  Esperado: as oito features do PRD (F01 a F08), cada uma com um status da lista da spec.

## Mapeamento

| Critério | Itens |
|---|---|
| F01-C01 | F01-I01, F01-I02 |
| F01-C02 | F01-I03 |
| F01-C03 | F01-I04 |
| F01-C04 | F01-I02 |
| F01-C05 | F01-I05, F01-I06 |
| F01-C06 | F01-I07 |
| F01-C07 | F01-I08 |
| F01-C08 | F01-I09, F01-I10 |

# AGENTS.md

Porta de entrada dos agentes que trabalham na Catraca. Leia este arquivo inteiro antes de qualquer tarefa. O `CLAUDE.md` só importa este arquivo.

## Comandos

| Para | Comando | Observação |
|---|---|---|
| Subir tudo | `./scripts/up.sh` | Banco e aplicação em Docker Compose (projeto `catraca`); migrações e seed rodam sozinhas. Termina quando a aplicação está saudável. |
| Derrubar tudo | `./scripts/down.sh` | Encerra todos os containers dos projetos `catraca` e `catraca-gates`. Mantém os dados do banco. |
| Rodar os gates | `./scripts/gates.sh` | Checagem de rastreabilidade (`node scripts/rastreabilidade.mjs`) e testes automatizados (`node --test`) num projeto separado (`catraca-gates`), com banco descartável. Código 0 só se tudo passar. |

- Endereços: produto em `http://localhost:3000` (`$WEB`) e API de parceiros em `http://localhost:3000/api/partner/...` (`$API`). Saúde em `/saude`.
- Contas da seed (senha `catraca123`): `organizador.a@example.com`, `organizador.b@example.com` (organizadores) e `participante@example.com` (participante).
- Nenhum `.env` ou chave é necessário. O gateway de pagamento é simulado.

## Regras do projeto

1. **Siga os artefatos da sua feature.** A spec decide como, o plano diz a ordem, o contrato diz o que será cobrado. Os critérios e as regras R01 a R13 estão em `docs/prd.md`. Se algo neles estiver errado ou impossível, pare e reporte; não improvise.
2. **Quem implementa não avalia.** A avaliação de uma feature é feita por um agente com contexto separado de quem a implementou (outra sessão ou um subagente novo).
3. **Relatório de avaliação nunca é editado.** Cada avaliação gera um arquivo novo em `features/<ID>/avaliacoes/`. Um relatório reprovado continua lá; a correção leva a uma avaliação nova, com relatório novo.
4. **Mexa só no que é da sua feature.** Não altere o PRD, nem spec, plano ou contrato de outra feature. Mudança em código de outra feature só quando a sua spec pede a integração.
5. **Testes acompanham cada feature**, e `./scripts/gates.sh` passa antes de pedir avaliação.
6. **Mensagens e rótulos visíveis exatamente como no PRD** (por exemplo `Ingressos esgotados`, `Entrada liberada` e os rótulos de status). O avaliador compara o texto.
7. **Sem segredo real e sem chave de pagamento.** Credenciais da seed, senha do Postgres local e chave de parceiro são valores de desenvolvimento documentados no README.
8. **Arquivos em LF.** Scripts em bash (`#!/usr/bin/env bash`), executáveis no git. A máquina do avaliador tem só Linux ou macOS, Docker, Git e Node LTS: tudo que o produto precisa roda em container.
9. **Containers e processos:** derrube só o que você subiu, com `./scripts/down.sh`. Nunca rode `docker system prune` nem apague volumes ou imagens de outros projetos.

## Fluxo de uma feature

1. **Implementação:** branch `feat/<ID>-<nome>` a partir da `main`; commits por etapa do plano; `./scripts/gates.sh` passando; prova da feature num clone limpo da branch.
2. **Avaliação:** um agente separado percorre cada item do contrato no commit da branch, a partir de um clone limpo, e commita um relatório novo em `features/<ID>/avaliacoes/AAAA-MM-DD-HHMM-<commit curto>.md`.
3. **Correção:** item reprovado volta para a implementação, e depois para uma avaliação nova, até o relatório mais recente aprovar todos os itens.
4. **Integração:** o `estado.json` é atualizado com o status e o caminho do relatório mais recente, e a branch entra na `main` por PR.
5. **Wave paralela (W5):** F05, F06 e F07 são implementadas ao mesmo tempo, cada uma no seu worktree e na sua branch, e integradas à `main` por PRs separados.

### Relatório de avaliação

Cada relatório registra:

- data e hora da avaliação;
- commit avaliado (hash completo) e branch;
- ferramenta e modelo do avaliador;
- uma tabela com cada item do contrato, o veredito (`aprovado` ou `reprovado`) e a evidência (saída de comando, resposta HTTP ou screenshot);
- o veredito geral (`aprovado` só se todos os itens forem aprovados).

## Mapa dos artefatos

| O quê | Onde |
|---|---|
| PRD: features, dependências, waves, critérios e regras R01 a R13 | `docs/prd.md` |
| Spec, plano e contrato de cada feature | `features/<ID>/spec.md`, `features/<ID>/plano.md`, `features/<ID>/contrato.md` |
| Relatórios de avaliação | `features/<ID>/avaliacoes/` |
| Estado do projeto (status e relatório mais recente de cada feature) | `estado.json` |
| Comandos do harness | `scripts/up.sh`, `scripts/down.sh`, `scripts/gates.sh` |
| Checagem de rastreabilidade | `scripts/rastreabilidade.mjs` |
| Código da aplicação | `src/` (`app.js`, `servidor.js`, `db.js`, `html.js`, `migrar.js`, `seed.js`) |
| Migrações | `db/migrations/` |
| Testes automatizados | `test/` |
| Containers | `Dockerfile`, `compose.yaml` (produto), `compose.gates.yaml` (gates) |
| Como rodar, credenciais e decisões | `README.md` |

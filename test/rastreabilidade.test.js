import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verificar } from '../scripts/rastreabilidade.mjs';

const RAIZ_REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = join(RAIZ_REPO, 'scripts', 'rastreabilidade.mjs');
const REGRAS = Array.from({ length: 13 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`);

const pastas = [];
afterEach(() => {
  while (pastas.length) rmSync(pastas.pop(), { recursive: true, force: true });
});

function prdMinimo({ regrasNoCriterio = REGRAS, comCross = true } = {}) {
  return `# PRD mínimo

## Features

| ID | Feature | Wave | Provê | Consome |
|---|---|---|---|---|
| F01 | Base | W1 | tudo | — |
| F02 | Contas | W2 | contas | F01 |

## Grafo de dependências

\`\`\`mermaid
graph LR
  F01 --> F02
\`\`\`

## Critérios de aceite por feature

### F01. Base

- **F01-C01.** (${regrasNoCriterio.join(', ')}) A base sobe.
- **F01-C02.** Outra coisa.

### F02. Contas

- **F02-C01.** Cadastro.

## Critérios cross-feature

${comCross ? '- **X01 (F01 → F02).** A seed entra pela tela.' : ''}

## Regras do brief

${REGRAS.map((r) => `- **${r}.** Regra ${r}.`).join('\n')}
`;
}

function contrato({ itens = ['F01-I01', 'F01-I02'], mapa }) {
  const linhas = Object.entries(mapa).map(([c, i]) => `| ${c} | ${i.join(', ')} |`);
  return `# Contrato

## Pré-requisitos

- nada

## Itens verificáveis

${itens.map((i) => `- **${i}. Item.**\n  Como verificar: x.\n  Esperado: y.`).join('\n\n')}

## Mapeamento

| Critério | Itens |
|---|---|
${linhas.join('\n')}
`;
}

function estado(sobrescritas = {}) {
  const ids = ['F01', 'F02'];
  return {
    features: ids.map((id) => ({
      id,
      nome: id,
      wave: 'W1',
      status: 'pendente',
      relatorio: null,
      ...(sobrescritas[id] ?? {}),
    })),
  };
}

// Monta um repositório mínimo numa pasta temporária.
function montar({ prd = prdMinimo(), contratos = {}, estadoJson = estado(), extras = {} } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), 'catraca-rastro-'));
  pastas.push(raiz);
  mkdirSync(join(raiz, 'docs'), { recursive: true });
  writeFileSync(join(raiz, 'docs', 'prd.md'), prd);
  for (const [id, texto] of Object.entries(contratos)) {
    mkdirSync(join(raiz, 'features', id), { recursive: true });
    writeFileSync(join(raiz, 'features', id, 'contrato.md'), texto);
  }
  writeFileSync(join(raiz, 'estado.json'), JSON.stringify(estadoJson));
  for (const [caminho, texto] of Object.entries(extras)) {
    mkdirSync(dirname(join(raiz, caminho)), { recursive: true });
    writeFileSync(join(raiz, caminho), texto);
  }
  return raiz;
}

const contratoF01Ok = () => contrato({ mapa: { 'F01-C01': ['F01-I01'], 'F01-C02': ['F01-I02'] } });

test('PRD, contrato e estado coerentes não geram problema', () => {
  const raiz = montar({ contratos: { F01: contratoF01Ok() } });
  assert.deepEqual(verificar(raiz), []);
});

test('regra do brief sem critério é pega', () => {
  const raiz = montar({ prd: prdMinimo({ regrasNoCriterio: REGRAS.filter((r) => r !== 'R07') }) });
  const problemas = verificar(raiz);
  assert.equal(problemas.length, 1);
  assert.match(problemas[0], /R07/);
});

test('aresta do grafo sem critério cross-feature é pega', () => {
  const raiz = montar({ prd: prdMinimo({ comCross: false }) });
  const problemas = verificar(raiz);
  assert.equal(problemas.length, 1);
  assert.match(problemas[0], /F01 --> F02/);
});

test('critério da feature fora do mapeamento do contrato é pego', () => {
  const raiz = montar({
    contratos: { F01: contrato({ mapa: { 'F01-C01': ['F01-I01'] } }) },
  });
  const problemas = verificar(raiz);
  assert.equal(problemas.length, 1);
  assert.match(problemas[0], /F01-C02 não está no mapeamento/);
});

test('critério com a célula de itens vazia conta como fora do mapeamento', () => {
  const raiz = montar({
    contratos: { F01: contrato({ mapa: { 'F01-C01': ['F01-I01'], 'F01-C02': [] } }) },
  });
  assert.match(verificar(raiz).join('\n'), /F01-C02 não está no mapeamento/);
});

test('mapeamento que cita item inexistente no contrato é pego', () => {
  const raiz = montar({
    contratos: {
      F01: contrato({ mapa: { 'F01-C01': ['F01-I01'], 'F01-C02': ['F01-I09'] } }),
    },
  });
  const problemas = verificar(raiz);
  assert.equal(problemas.length, 1);
  assert.match(problemas[0], /F01-I09.*não existe no contrato/);
});

test('mapeamento que cita critério inexistente no PRD é pego', () => {
  const raiz = montar({
    contratos: {
      F01: contrato({
        mapa: { 'F01-C01': ['F01-I01'], 'F01-C02': ['F01-I02'], 'F01-C99': ['F01-I01'] },
      }),
    },
  });
  assert.match(verificar(raiz).join('\n'), /F01-C99.*não existe no PRD/);
});

test('cross-feature sem mapeamento só é cobrado quando os dois contratos existem', () => {
  const f01 = contratoF01Ok();
  const f02Sem = contrato({ itens: ['F02-I01'], mapa: { 'F02-C01': ['F02-I01'] } });
  // só o contrato de F01 existe: X01 ainda não é cobrado
  assert.deepEqual(verificar(montar({ contratos: { F01: f01 } })), []);
  // os dois existem e nenhum mapeia X01
  const problemas = verificar(montar({ contratos: { F01: f01, F02: f02Sem } }));
  assert.equal(problemas.length, 1);
  assert.match(problemas[0], /X01 \(F01 → F02\)/);
  // o contrato de F02 mapeia X01: passa
  const f02Com = contrato({
    itens: ['F02-I01'],
    mapa: { 'F02-C01': ['F02-I01'], X01: ['F02-I01'] },
  });
  assert.deepEqual(verificar(montar({ contratos: { F01: f01, F02: f02Com } })), []);
});

test('estado.json com caminho de relatório inexistente é pego', () => {
  const raiz = montar({
    estadoJson: estado({ F01: { relatorio: 'features/F01/avaliacoes/nao-existe.md' } }),
  });
  const problemas = verificar(raiz);
  assert.equal(problemas.length, 1);
  assert.match(problemas[0], /features\/F01\/avaliacoes\/nao-existe\.md/);
});

test('estado.json com relatório que existe passa', () => {
  const caminho = 'features/F01/avaliacoes/2026-01-01-1200-abc1234.md';
  const raiz = montar({
    estadoJson: estado({ F01: { status: 'concluida', relatorio: caminho } }),
    extras: { [caminho]: '# relatório' },
  });
  assert.deepEqual(verificar(raiz), []);
});

test('estado.json: concluida sem relatório, status inválido, feature faltando e a mais', () => {
  const concluida = verificar(montar({ estadoJson: estado({ F01: { status: 'concluida' } }) }));
  assert.match(concluida.join('\n'), /F01 está concluida sem relatório/);

  const invalido = verificar(montar({ estadoJson: estado({ F02: { status: 'pronta' } }) }));
  assert.match(invalido.join('\n'), /F02 com status inválido "pronta"/);

  const faltando = verificar(montar({ estadoJson: { features: estado().features.slice(0, 1) } }));
  assert.match(faltando.join('\n'), /falta a feature F02/);

  const maisUma = estado();
  maisUma.features.push({ id: 'F09', nome: 'x', wave: 'W9', status: 'pendente', relatorio: null });
  assert.match(verificar(montar({ estadoJson: maisUma })).join('\n'), /F09 não existe no PRD/);

  const repetida = estado();
  repetida.features.push({ ...repetida.features[0] });
  assert.match(verificar(montar({ estadoJson: repetida })).join('\n'), /F01 repetida/);
});

test('estado.json ausente ou inválido é pego', () => {
  const raiz = montar();
  rmSync(join(raiz, 'estado.json'));
  assert.match(verificar(raiz).join('\n'), /estado\.json não encontrado/);
  writeFileSync(join(raiz, 'estado.json'), '{ quebrado');
  assert.match(verificar(raiz).join('\n'), /estado\.json inválido/);
});

test('a linha de comando sai com 1 e cita o problema; com 0 quando está tudo certo', () => {
  const ruim = montar({
    estadoJson: estado({ F01: { relatorio: 'features/F01/avaliacoes/nao-existe.md' } }),
  });
  const r1 = spawnSync(process.execPath, [SCRIPT, ruim], { encoding: 'utf8' });
  assert.equal(r1.status, 1);
  assert.match(r1.stderr, /nao-existe\.md/);

  const bom = montar({ contratos: { F01: contratoF01Ok() } });
  const r0 = spawnSync(process.execPath, [SCRIPT, bom], { encoding: 'utf8' });
  assert.equal(r0.status, 0);
  assert.match(r0.stdout, /Rastreabilidade OK/);
});

test(
  'o repositório real passa na checagem',
  { skip: !existsSync(join(RAIZ_REPO, 'docs', 'prd.md')) && 'sem docs/prd.md (imagem de teste)' },
  () => {
    assert.deepEqual(verificar(RAIZ_REPO), []);
  },
);

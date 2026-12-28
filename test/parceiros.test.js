// F05: API de parceiros. Os testes rodam em paralelo com os outros arquivos no mesmo banco:
// nenhum supõe tabela vazia, cada um confere só o que ele mesmo criou.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { CHAVE_PARCEIRO } from '../src/parceiros.js';
import { subirApp, entrarOrganizador } from './apoio.js';

let app;
let base;
let cookieA;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrarOrganizador(base, 'a');
});

after(async () => {
  await app.fechar();
  await pool.end();
});

const CARTAO_RAPIDO = '4000000000000001';

// Chamada à API de parceiros. `chave` troca o cabeçalho X-Api-Key (undefined = chave certa,
// null = sem cabeçalho); `corpo` é objeto (vira JSON) ou texto cru; `tipo` troca o Content-Type.
async function api(metodo, caminho, { chave, corpo, tipo = 'application/json' } = {}) {
  const headers = {};
  if (chave !== null) headers['x-api-key'] = chave ?? CHAVE_PARCEIRO;
  let body;
  if (corpo !== undefined) {
    body = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    if (tipo) headers['content-type'] = tipo;
  }
  const r = await fetch(`${base}/api/partner${caminho}`, { method: metodo, headers, body });
  const texto = await r.text();
  let json;
  try {
    json = JSON.parse(texto);
  } catch {
    json = undefined;
  }
  return { status: r.status, tipo: r.headers.get('content-type') ?? '', json, texto };
}

test('F05-C01: a chave de parceiro é a documentada', () => {
  assert.equal(CHAVE_PARCEIRO, 'catraca-parceiro-dev');
});

for (const [metodo, caminho] of [
  ['GET', '/events'],
  ['POST', '/events/evt_qualquer/purchases'],
  ['GET', '/tickets/tkt_qualquer'],
]) {
  const corpo = metodo === 'POST' ? { buyerEmail: 'a@example.com', cardNumber: CARTAO_RAPIDO } : undefined;
  test(`F05-C01: ${metodo} ${caminho} sem chave ou com chave errada responde 401`, async () => {
    for (const chave of [null, 'errada', '', CHAVE_PARCEIRO.toUpperCase()]) {
      const r = await api(metodo, caminho, { chave, corpo });
      assert.equal(r.status, 401, `chave ${JSON.stringify(chave)}`);
      assert.deepEqual(r.json, { error: 'unauthorized' });
      assert.match(r.tipo, /application\/json/);
    }
  });
}

test('F05-C01: corpo inválido sem chave responde 401, não 422', async () => {
  for (const corpo of ['{malformado', '', '[]', { buyerEmail: 'semarroba', cardNumber: '123' }]) {
    for (const chave of [null, 'errada']) {
      const r = await api('POST', '/events/evt_qualquer/purchases', { chave, corpo });
      assert.equal(r.status, 401);
      assert.deepEqual(r.json, { error: 'unauthorized' });
    }
  }
  const semTipo = await api('POST', '/events/evt_qualquer/purchases', { chave: null, corpo: 'x', tipo: null });
  assert.equal(semTipo.status, 401);
});

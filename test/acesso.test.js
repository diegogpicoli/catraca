import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { criarSessao } from '../src/sessao.js';
import { voltaValida } from '../src/acesso.js';

let servidor;
let base;
const cookies = {};

async function cookieDe(email) {
  const { rows } = await pool.query('SELECT id FROM usuarios WHERE email = $1', [email]);
  return `catraca_sessao=${await criarSessao(rows[0].id)}`;
}

const pedir = (caminho, cookie) =>
  fetch(`${base}${caminho}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });

before(async () => {
  await migrar();
  await semear();
  servidor = criarApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
  cookies.organizador = await cookieDe('organizador.a@example.com');
  cookies.participante = await cookieDe('participante@example.com');
});

after(async () => {
  await new Promise((r) => servidor.close(r));
  await pool.end();
});

for (const caminho of ['/organizador', '/organizador/qualquer-coisa', '/organizador/eventos/evt_x?a=1']) {
  test(`visitante em ${caminho} é levado à entrada com a volta`, async () => {
    const r = await pedir(caminho);
    assert.equal(r.status, 303);
    assert.equal(r.headers.get('location'), `/entrar?volta=${encodeURIComponent(caminho)}`);
  });

  test(`participante em ${caminho} recebe 403 Acesso negado`, async () => {
    const r = await pedir(caminho, cookies.participante);
    assert.equal(r.status, 403);
    const html = await r.text();
    assert.match(html, /<title>Acesso negado<\/title>/);
    assert.ok(html.includes('Acesso negado: esta área é só para organizadores.'));
  });
}

test('organizador recebe 200 em /organizador', async () => {
  const r = await pedir('/organizador', cookies.organizador);
  assert.equal(r.status, 200);
  assert.ok((await r.text()).includes('Área do organizador'));
});

test('organizador passa a guarda num caminho qualquer abaixo do prefixo (404, não 303 nem 403)', async () => {
  const r = await pedir('/organizador/qualquer-coisa', cookies.organizador);
  assert.equal(r.status, 404);
});

test('cookie desconhecido vale como visitante', async () => {
  const r = await pedir('/organizador', `catraca_sessao=${'0'.repeat(64)}`);
  assert.equal(r.status, 303);
});

test('voltaValida só aceita caminho interno', () => {
  assert.equal(voltaValida('/'), '/');
  assert.equal(voltaValida('/organizador/eventos?x=1'), '/organizador/eventos?x=1');
  for (const ruim of ['//exemplo.com', 'https://exemplo.com', '/\\exemplo.com', 'exemplo', '', undefined, ['/a'], '/a\r\nSet-Cookie: x=1']) {
    assert.equal(voltaValida(ruim), null, String(ruim));
  }
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { esc, pagina } from '../src/html.js';

let servidor;
let base;

before(async () => {
  // GET / agora lê a tabela eventos: o banco precisa estar migrado (os testes rodam em paralelo).
  await migrar();
  servidor = criarApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((r) => servidor.close(r));
  await pool.end();
});

test('GET /saude responde 200 com {"ok":true}', async () => {
  const r = await fetch(`${base}/saude`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
});

test('GET / responde 200 com o layout e o título Catraca', async () => {
  const r = await fetch(`${base}/`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  const html = await r.text();
  assert.match(html, /<title>Catraca<\/title>/);
  for (const rotulo of ['Vitrine', 'Entrar', 'Meus ingressos', 'Área do organizador']) {
    assert.ok(html.includes(rotulo), `falta ${rotulo} na navegação`);
  }
});

test('esc escapa os caracteres perigosos', () => {
  assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(esc(null), '');
  assert.equal(esc(42), '42');
});

test('pagina escapa o título e mostra Sair quando há usuário', () => {
  const html = pagina({ titulo: '<x>', usuario: { nome: 'Ana <b>' }, conteudo: '<p>oi</p>' });
  assert.ok(html.includes('<title>&lt;x&gt;</title>'));
  assert.ok(html.includes('Ana &lt;b&gt;'));
  assert.ok(html.includes('Sair'));
  assert.ok(!html.includes('Entrar'));
  assert.ok(html.includes('<p>oi</p>'));
});

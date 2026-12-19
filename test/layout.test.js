import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear, SENHA_SEED } from '../src/seed.js';
import { pagina } from '../src/html.js';

let servidor;
let base;

before(async () => {
  await migrar();
  await semear();
  servidor = criarApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((r) => servidor.close(r));
  await pool.end();
});

const LINKS = ['Vitrine', 'Meus ingressos', 'Área do organizador'];

async function cookieDe(email) {
  const r = await fetch(`${base}/entrar`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, senha: SENHA_SEED }),
  });
  return r.headers.getSetCookie()[0].split(';')[0];
}

test('visitante vê Entrar e Criar conta, e não vê Sair', async () => {
  const html = await (await fetch(`${base}/`)).text();
  for (const rotulo of [...LINKS, 'Entrar', 'Criar conta']) assert.ok(html.includes(rotulo), rotulo);
  assert.ok(!html.includes('Sair'));
});

test('usuário logado vê nome, papel e Sair, com os mesmos links, sem Entrar nem Criar conta', async () => {
  const cookie = await cookieDe('organizador.a@example.com');
  const html = await (await fetch(`${base}/`, { headers: { cookie } })).text();
  for (const rotulo of [...LINKS, 'Organizador A (organizador)', 'Sair']) {
    assert.ok(html.includes(rotulo), rotulo);
  }
  assert.ok(!html.includes('Entrar'));
  assert.ok(!html.includes('Criar conta'));
});

test('GET /organizador tem o título e o cabeçalho Área do organizador', async () => {
  const cookie = await cookieDe('organizador.b@example.com');
  const r = await fetch(`${base}/organizador`, { headers: { cookie } });
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<title>Área do organizador<\/title>/);
  assert.match(html, /<h1>Área do organizador<\/h1>/);
  assert.ok(html.includes('Organizador B (organizador)'));
});

test('pagina escapa nome e papel', () => {
  const html = pagina({ titulo: 't', usuario: { nome: '<i>', papel: 'p&q' }, conteudo: '' });
  assert.ok(html.includes('&lt;i&gt; (p&amp;q)'));
});

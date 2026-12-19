import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';

let servidor;
let base;

before(async () => {
  await migrar();
  servidor = criarApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((r) => servidor.close(r));
  await pool.end();
});

const unico = (p) => `${p}${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
const emailUnico = (p = 'cad') => `${unico(p)}@example.com`;

const cadastrar = (campos) =>
  fetch(`${base}/cadastro`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(campos),
  });

const papelDe = async (email) =>
  (await pool.query('SELECT papel FROM usuarios WHERE email = $1', [email])).rows[0]?.papel;

test('GET /cadastro mostra o formulário com nome, e-mail e senha (password)', async () => {
  const r = await fetch(`${base}/cadastro`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes('Criar conta'));
  assert.match(html, /name="nome"/);
  assert.match(html, /name="email"/);
  assert.match(html, /type="password"[^>]*name="senha"/);
});

test('cadastro válido cria participante, abre a sessão e responde 303 para /', async () => {
  const email = emailUnico();
  const r = await cadastrar({ nome: '  Pessoa Nova ', email: `  ${email.toUpperCase()} `, senha: 's3nha' });
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/');
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith('catraca_sessao='));
  assert.ok(cookie, 'falta o cookie de sessão');
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /Max-Age=604800/);
  assert.doesNotMatch(cookie, /Secure/i);
  assert.equal(await papelDe(email), 'participante');
  const { rows } = await pool.query('SELECT nome, email FROM usuarios WHERE email = $1', [email]);
  assert.deepEqual(rows[0], { nome: 'Pessoa Nova', email });
});

test('nome vazio: 422 com Informe o nome., sem cookie e sem linha nova', async () => {
  const email = emailUnico();
  const r = await cadastrar({ nome: '   ', email, senha: 'x' });
  assert.equal(r.status, 422);
  assert.equal(r.headers.getSetCookie().length, 0);
  assert.ok((await r.text()).includes('Informe o nome.'));
  assert.equal(await papelDe(email), undefined);
});

test('e-mail mal formado ou vazio: 422 com Informe um e-mail válido.', async () => {
  for (const email of ['semarroba', 'a@b', 'a b@c.com', '', '   ']) {
    const r = await cadastrar({ nome: 'Ana', email, senha: 'x' });
    assert.equal(r.status, 422, email);
    assert.ok((await r.text()).includes('Informe um e-mail válido.'), email);
  }
});

test('senha vazia: 422 com Informe a senha.; espaços contam como senha', async () => {
  const r = await cadastrar({ nome: 'Ana', email: emailUnico(), senha: '' });
  assert.equal(r.status, 422);
  assert.ok((await r.text()).includes('Informe a senha.'));
  const email = emailUnico();
  const ok = await cadastrar({ nome: 'Ana', email, senha: '   ' });
  assert.equal(ok.status, 303);
  assert.equal(await papelDe(email), 'participante');
});

test('os quatro campos vazios: as três mensagens aparecem juntas', async () => {
  const r = await cadastrar({ nome: '', email: '', senha: '' });
  assert.equal(r.status, 422);
  const html = await r.text();
  for (const m of ['Informe o nome.', 'Informe um e-mail válido.', 'Informe a senha.']) {
    assert.ok(html.includes(m), m);
  }
  assert.ok(!html.includes('já está cadastrado'));
  const sem = await fetch(`${base}/cadastro`, { method: 'POST', redirect: 'manual' });
  assert.equal(sem.status, 422);
});

test('e-mail já cadastrado, inclusive com outra caixa de letras: 422 e nenhuma linha nova', async () => {
  const email = emailUnico();
  assert.equal((await cadastrar({ nome: 'A', email, senha: 'x' })).status, 303);
  const antes = await pool.query('SELECT count(*) FROM usuarios WHERE email = $1', [email]);
  for (const variante of [email, email.toUpperCase(), ` ${email.toUpperCase()} `]) {
    const r = await cadastrar({ nome: 'B', email: variante, senha: 'x' });
    assert.equal(r.status, 422);
    assert.equal(r.headers.getSetCookie().length, 0);
    assert.ok((await r.text()).includes('Este e-mail já está cadastrado.'));
  }
  const depois = await pool.query('SELECT count(*) FROM usuarios WHERE email = $1', [email]);
  assert.equal(depois.rows[0].count, antes.rows[0].count);
});

test('mais de um erro ao mesmo tempo: duplicado, nome e senha vazios', async () => {
  const email = emailUnico();
  await cadastrar({ nome: 'A', email, senha: 'x' });
  const html = await (await cadastrar({ nome: '', email, senha: '' })).text();
  for (const m of ['Informe o nome.', 'Este e-mail já está cadastrado.', 'Informe a senha.']) {
    assert.ok(html.includes(m), m);
  }
});

test('o formulário reapresentado traz nome e e-mail digitados, escapados, e nunca a senha', async () => {
  const r = await cadastrar({ nome: '<b>"Ana"</b>', email: 'ruim@', senha: 'segredo-123' });
  assert.equal(r.status, 422);
  const html = await r.text();
  assert.ok(html.includes('value="&lt;b&gt;&quot;Ana&quot;&lt;/b&gt;"'));
  assert.ok(html.includes('value="ruim@"'));
  assert.ok(!html.includes('segredo-123'));
});

test('campo papel=organizador no corpo é ignorado: a conta é de participante', async () => {
  for (const extra of [{ papel: 'organizador' }, { role: 'organizador', tipo: 'organizador' }]) {
    const email = emailUnico();
    const r = await cadastrar({ nome: 'Quer Ser Org', email, senha: 'x', ...extra });
    assert.equal(r.status, 303);
    assert.equal(await papelDe(email), 'participante');
  }
});

test('cadastros simultâneos com o mesmo e-mail: um 303, os outros 422, nunca 500', async () => {
  const email = emailUnico();
  const rs = await Promise.all(
    Array.from({ length: 6 }, () => cadastrar({ nome: 'Corrida', email, senha: 'x' })),
  );
  const codigos = rs.map((r) => r.status).sort();
  assert.deepEqual(codigos, [303, 422, 422, 422, 422, 422]);
  for (const r of rs.filter((x) => x.status === 422)) {
    assert.ok((await r.text()).includes('Este e-mail já está cadastrado.'));
  }
  const { rowCount } = await pool.query('SELECT 1 FROM usuarios WHERE email = $1', [email]);
  assert.equal(rowCount, 1);
});

test('usuário logado em GET /cadastro é levado para /', async () => {
  const email = emailUnico();
  const r = await cadastrar({ nome: 'A', email, senha: 'x' });
  const cookie = r.headers.getSetCookie()[0].split(';')[0];
  const g = await fetch(`${base}/cadastro`, { redirect: 'manual', headers: { cookie } });
  assert.equal(g.status, 303);
  assert.equal(g.headers.get('location'), '/');
});

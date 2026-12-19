import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { SENHA_SEED } from '../src/seed.js';
import { subirApp, entrar, criarParticipante, pegar, emailUnico } from './apoio.js';

let app;
before(async () => {
  app = await subirApp();
});
after(async () => {
  await app.fechar();
  await pool.end();
});

test('subirApp devolve base e fechar, e a app responde', async () => {
  assert.match(app.base, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(typeof app.fechar, 'function');
  assert.equal((await pegar(app.base, '/saude')).status, 200);
});

test('entrar devolve o cookie de sessão de uma conta da seed e lança com senha errada', async () => {
  const cookie = await entrar(app.base, 'organizador.a@example.com', SENHA_SEED);
  assert.match(cookie, /^[0-9a-f]{64}$/);
  assert.equal((await pegar(app.base, '/organizador', cookie)).status, 200);
  await assert.rejects(entrar(app.base, 'organizador.a@example.com', 'errada'), /falhou/);
});

test('criarParticipante cadastra uma conta nova que depois entra com a senha devolvida', async () => {
  const a = await criarParticipante(app.base);
  const b = await criarParticipante(app.base);
  assert.notEqual(a.email, b.email);
  assert.match(a.cookie, /^[0-9a-f]{64}$/);
  const cookie = await entrar(app.base, a.email, a.senha);
  assert.ok((await (await pegar(app.base, '/', cookie)).text()).includes('(participante)'));
});

test('emailUnico não repete', () => {
  assert.notEqual(emailUnico(), emailUnico());
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { SENHA_SEED } from '../src/seed.js';
import {
  subirApp,
  entrar,
  criarParticipante,
  pegar,
  emailUnico,
  entrarOrganizador,
  criarEvento,
  publicarEvento,
} from './apoio.js';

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

test('entrarOrganizador devolve o cookie do organizador A ou B e recusa outro valor', async () => {
  const a = await entrarOrganizador(app.base, 'a');
  const b = await entrarOrganizador(app.base, 'b');
  assert.ok((await (await pegar(app.base, '/organizador', a)).text()).includes('Organizador A (organizador)'));
  assert.ok((await (await pegar(app.base, '/organizador', b)).text()).includes('Organizador B (organizador)'));
  assert.throws(() => entrarOrganizador(app.base, 'c'), /desconhecido/);
});

test('criarEvento cria rascunho válido com os dados padrão e devolve o id', async () => {
  const cookie = await entrarOrganizador(app.base, 'a');
  const id = await criarEvento(app.base, cookie);
  assert.match(id, /^evt_[0-9a-f]{16}$/);
  const { rows } = await pool.query('SELECT * FROM eventos WHERE id = $1', [id]);
  assert.equal(rows[0].status, 'rascunho');
  assert.equal(rows[0].lotacao, 10);
  assert.equal(rows[0].preco_cents, 5000);
  const dias = (rows[0].inicio.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
  assert.ok(dias > 29.9 && dias < 30.1, `início daqui a ${dias} dias`);
  const outro = await criarEvento(app.base, cookie);
  assert.notEqual(outro, id);
  assert.notEqual(
    (await pool.query('SELECT nome FROM eventos WHERE id = $1', [outro])).rows[0].nome,
    rows[0].nome,
  );
});

test('criarEvento aceita dados no lugar dos padrões e lança quando a criação é recusada', async () => {
  const cookie = await entrarOrganizador(app.base, 'b');
  const id = await criarEvento(app.base, cookie, { nome: 'Nome fixo', lotacao: '3', preco: '12,5' });
  const { rows } = await pool.query('SELECT * FROM eventos WHERE id = $1', [id]);
  assert.equal(rows[0].nome, 'Nome fixo');
  assert.equal(rows[0].lotacao, 3);
  assert.equal(rows[0].preco_cents, 1250);
  await assert.rejects(criarEvento(app.base, cookie, { lotacao: '0' }), /422/);
});

test('publicarEvento publica o evento e lança se o organizador não for o dono', async () => {
  const a = await entrarOrganizador(app.base, 'a');
  const b = await entrarOrganizador(app.base, 'b');
  const id = await criarEvento(app.base, a);
  await assert.rejects(publicarEvento(app.base, b, id), /404/);
  await publicarEvento(app.base, a, id);
  const { rows } = await pool.query('SELECT status FROM eventos WHERE id = $1', [id]);
  assert.equal(rows[0].status, 'publicado');
});

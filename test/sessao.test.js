import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { criarSessao, usuarioDaSessao, encerrarSessao, lerCookie } from '../src/sessao.js';

before(async () => {
  await migrar();
  await semear();
});
after(() => pool.end());

const idDoParticipante = async () =>
  (await pool.query("SELECT id FROM usuarios WHERE email = 'participante@example.com'")).rows[0].id;

test('cria a sessão, lê o usuário, encerra e confere null', async () => {
  const token = await criarSessao(await idDoParticipante());
  assert.match(token, /^[0-9a-f]{64}$/);
  const usuario = await usuarioDaSessao(token);
  assert.deepEqual(Object.keys(usuario).sort(), ['email', 'id', 'nome', 'papel']);
  assert.equal(usuario.email, 'participante@example.com');
  assert.equal(usuario.papel, 'participante');
  await encerrarSessao(token);
  assert.equal(await usuarioDaSessao(token), null);
});

test('o token não é guardado: o banco tem só o hash', async () => {
  const token = await criarSessao(await idDoParticipante());
  const { rowCount } = await pool.query('SELECT 1 FROM sessoes WHERE id = $1', [token]);
  assert.equal(rowCount, 0);
  const { rows } = await pool.query(
    `SELECT id, expira_em - criada_em AS duracao FROM sessoes
      WHERE id = encode(sha256($1::bytea), 'hex')`,
    [token],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].duracao.days, 7);
  await encerrarSessao(token);
});

test('sessão com expira_em no passado vale null e é apagada', async () => {
  const token = await criarSessao(await idDoParticipante());
  await pool.query(
    "UPDATE sessoes SET expira_em = now() - interval '1 second' WHERE id = encode(sha256($1::bytea), 'hex')",
    [token],
  );
  assert.equal(await usuarioDaSessao(token), null);
  const { rowCount } = await pool.query("SELECT 1 FROM sessoes WHERE id = encode(sha256($1::bytea), 'hex')", [token]);
  assert.equal(rowCount, 0);
});

test('token inexistente, vazio ou de outro tipo vale null', async () => {
  assert.equal(await usuarioDaSessao('0'.repeat(64)), null);
  assert.equal(await usuarioDaSessao(''), null);
  assert.equal(await usuarioDaSessao(undefined), null);
  assert.equal(await usuarioDaSessao(['a']), null);
  await encerrarSessao(undefined);
});

test('apagar o usuário apaga as sessões dele (ON DELETE CASCADE)', async () => {
  const id = `usr_sessao_${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  await pool.query(
    "INSERT INTO usuarios (id, nome, email, senha_hash, papel) VALUES ($1, 'S', $2, 'x', 'participante')",
    [id, `${id}@example.com`],
  );
  const token = await criarSessao(id);
  assert.ok(await usuarioDaSessao(token));
  await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
  assert.equal(await usuarioDaSessao(token), null);
});

test('lerCookie acha o cookie certo entre vários e ignora ausentes', () => {
  const req = (cookie) => ({ headers: cookie === undefined ? {} : { cookie } });
  assert.equal(lerCookie(req('a=1; catraca_sessao=abc123; b=2')), 'abc123');
  assert.equal(lerCookie(req('catraca_sessao=abc123')), 'abc123');
  assert.equal(lerCookie(req('outro=1')), undefined);
  assert.equal(lerCookie(req(undefined)), undefined);
  assert.equal(lerCookie(req('xcatraca_sessao=1')), undefined);
});

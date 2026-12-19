import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear, CONTAS_SEED, SENHA_SEED } from '../src/seed.js';
import { conferirSenha } from '../src/senha.js';

after(() => pool.end());

const emails = CONTAS_SEED.map((c) => c.email);
const contas = () =>
  pool.query('SELECT * FROM usuarios WHERE email = ANY($1) ORDER BY email', [emails]);

test('a seed cria as três contas com papel e senha previstos', async () => {
  await migrar();
  await semear();
  const { rows } = await contas();
  assert.deepEqual(
    rows.map((r) => `${r.email}|${r.papel}`),
    [
      'organizador.a@example.com|organizador',
      'organizador.b@example.com|organizador',
      'participante@example.com|participante',
    ],
  );
  for (const r of rows) assert.equal(await conferirSenha(SENHA_SEED, r.senha_hash), true);
});

test('rodar a seed de novo não duplica nem altera as contas', async () => {
  await migrar();
  await semear();
  const antes = (await contas()).rows;
  const criadas = await semear();
  assert.deepEqual(criadas, []);
  const depois = (await contas()).rows;
  assert.equal(depois.length, 3);
  assert.deepEqual(depois, antes);
});

test('a seed não remove dados criados depois dela', async () => {
  await migrar();
  await semear();
  const id = `usr_marcador_${Date.now()}`;
  await pool.query(
    "INSERT INTO usuarios (id, nome, email, senha_hash, papel) VALUES ($1, 'M', $2, 'x', 'participante')",
    [id, `${id}@example.com`],
  );
  await semear();
  const { rowCount } = await pool.query('SELECT 1 FROM usuarios WHERE id = $1', [id]);
  assert.equal(rowCount, 1);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
});

test('seed concorrente não gera erro nem duplicata', async () => {
  await migrar();
  await Promise.all([semear(), semear(), semear()]);
  assert.equal((await contas()).rows.length, 3);
});

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';

after(() => pool.end());

test('aplica as migrações duas vezes sem erro e a segunda não aplica nada', async () => {
  await migrar();
  const segunda = await migrar();
  assert.deepEqual(segunda, []);
  const { rows } = await pool.query('SELECT nome FROM schema_migrations ORDER BY nome');
  assert.ok(rows.some((r) => r.nome === '001_usuarios.sql'));
});

test('duas aplicações simultâneas não colidem', async () => {
  await Promise.all([migrar(), migrar(), migrar()]);
});

test('a tabela usuarios tem as colunas da spec', async () => {
  await migrar();
  const { rows } = await pool.query(
    `SELECT column_name FROM information_schema.columns
      WHERE table_name = 'usuarios' ORDER BY column_name`,
  );
  assert.deepEqual(
    rows.map((r) => r.column_name),
    ['criado_em', 'email', 'id', 'nome', 'papel', 'senha_hash'],
  );
});

test('papel só aceita participante ou organizador, e e-mail é único e em minúsculas', async () => {
  await migrar();
  const ins = (id, email, papel) =>
    pool.query(
      'INSERT INTO usuarios (id, nome, email, senha_hash, papel) VALUES ($1, $2, $3, $4, $5)',
      [id, 'T', email, 'x', papel],
    );
  const sufixo = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  await assert.rejects(ins(`usr_t1_${sufixo}`, `a${sufixo}@example.com`, 'admin'), /check/i);
  await assert.rejects(ins(`usr_t2_${sufixo}`, `A${sufixo}@Example.com`, 'participante'), /check/i);
  await ins(`usr_t3_${sufixo}`, `m${sufixo}@example.com`, 'participante');
  await assert.rejects(ins(`usr_t4_${sufixo}`, `m${sufixo}@example.com`, 'participante'), /unique|duplicate/i);
  await pool.query('DELETE FROM usuarios WHERE id = $1', [`usr_t3_${sufixo}`]);
});

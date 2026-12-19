import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

const PASTA = fileURLToPath(new URL('../db/migrations/', import.meta.url));
// Chave fixa do pg_advisory_lock: impede duas aplicações migrando ao mesmo tempo.
const CHAVE_TRAVA = 727001;

// Aplica, em ordem, as migrações ainda não registradas em schema_migrations.
// Cada arquivo roda numa transação. Rodar de novo não faz nada. Devolve os nomes aplicados.
export async function migrar() {
  const client = await pool.connect();
  const aplicadas = [];
  try {
    await client.query('SELECT pg_advisory_lock($1)', [CHAVE_TRAVA]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        nome TEXT PRIMARY KEY,
        aplicada_em TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
    const { rows } = await client.query('SELECT nome FROM schema_migrations');
    const feitas = new Set(rows.map((r) => r.nome));
    const arquivos = (await readdir(PASTA)).filter((a) => /^\d+_.+\.sql$/.test(a)).sort();
    for (const arquivo of arquivos) {
      if (feitas.has(arquivo)) continue;
      const sql = await readFile(PASTA + arquivo, 'utf8');
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (nome) VALUES ($1)', [arquivo]);
        await client.query('COMMIT');
      } catch (erro) {
        await client.query('ROLLBACK');
        erro.message = `migração ${arquivo} falhou: ${erro.message}`;
        throw erro;
      }
      aplicadas.push(arquivo);
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [CHAVE_TRAVA]);
    } catch {
      // conexão já quebrada: a trava morre com ela
    }
    client.release();
  }
  return aplicadas;
}

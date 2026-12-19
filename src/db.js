import pg from 'pg';

// Padrão: o banco do Compose (serviço "db"). Os gates sobrescrevem só no compose.gates.yaml.
export const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://catraca:catraca@db:5432/catraca';

export const pool = new pg.Pool({ connectionString: DATABASE_URL });

// Executa fn(client) dentro de uma transação: COMMIT se resolver, ROLLBACK se lançar.
export async function transacao(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (erro) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // a falha original é a que importa
    }
    throw erro;
  } finally {
    client.release();
  }
}

export async function fecharPool() {
  await pool.end();
}

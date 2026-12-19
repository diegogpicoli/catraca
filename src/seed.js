import { pool } from './db.js';
import { gerarId } from './ids.js';
import { gerarHash } from './senha.js';

// Valores de desenvolvimento, documentados no README (não são segredo).
export const CONTAS_SEED = [
  { nome: 'Organizador A', email: 'organizador.a@example.com', papel: 'organizador' },
  { nome: 'Organizador B', email: 'organizador.b@example.com', papel: 'organizador' },
  { nome: 'Participante', email: 'participante@example.com', papel: 'participante' },
];
export const SENHA_SEED = 'catraca123';

// Cria as contas que ainda não existem. Não altera nem apaga nada que já esteja no banco.
// Devolve os e-mails efetivamente criados.
export async function semear() {
  const criadas = [];
  for (const conta of CONTAS_SEED) {
    const { rowCount } = await pool.query('SELECT 1 FROM usuarios WHERE email = $1', [conta.email]);
    if (rowCount > 0) continue;
    const senhaHash = await gerarHash(SENHA_SEED);
    const r = await pool.query(
      `INSERT INTO usuarios (id, nome, email, senha_hash, papel)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email) DO NOTHING`,
      [gerarId('usr'), conta.nome, conta.email, senhaHash, conta.papel],
    );
    if (r.rowCount > 0) criadas.push(conta.email);
  }
  return criadas;
}

import { createHash, randomBytes } from 'node:crypto';
import { pool } from './db.js';

export const NOME_COOKIE = 'catraca_sessao';
export const DURACAO_MS = 7 * 24 * 60 * 60 * 1000;

// No banco fica só o hash SHA-256 (hex) do token; o token em si nunca é guardado.
const hashDoToken = (token) => createHash('sha256').update(token).digest('hex');

// Abre uma sessão de 7 dias para o usuário e devolve o token (32 bytes em hex).
export async function criarSessao(usuarioId) {
  const token = randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO sessoes (id, usuario_id, expira_em)
     VALUES ($1, $2, now() + make_interval(secs => $3))`,
    [hashDoToken(token), usuarioId, DURACAO_MS / 1000],
  );
  return token;
}

// Devolve { id, nome, email, papel } do dono da sessão, ou null (token ausente, desconhecido ou expirado).
// Uma sessão expirada encontrada aqui é apagada.
export async function usuarioDaSessao(token) {
  if (typeof token !== 'string' || token === '') return null;
  const id = hashDoToken(token);
  const { rows } = await pool.query(
    `SELECT u.id, u.nome, u.email, u.papel, (s.expira_em > now()) AS valida
       FROM sessoes s
       JOIN usuarios u ON u.id = s.usuario_id
      WHERE s.id = $1`,
    [id],
  );
  if (rows.length === 0) return null;
  const { valida, ...usuario } = rows[0];
  if (!valida) {
    await pool.query('DELETE FROM sessoes WHERE id = $1', [id]);
    return null;
  }
  return usuario;
}

export async function encerrarSessao(token) {
  if (typeof token !== 'string' || token === '') return;
  await pool.query('DELETE FROM sessoes WHERE id = $1', [hashDoToken(token)]);
}

// Lê um cookie do cabeçalho Cookie (sem biblioteca). Devolve undefined se não houver.
export function lerCookie(req, nome = NOME_COOKIE) {
  const cabecalho = req.headers.cookie;
  if (!cabecalho) return undefined;
  for (const parte of cabecalho.split(';')) {
    const i = parte.indexOf('=');
    if (i < 0) continue;
    if (parte.slice(0, i).trim() !== nome) continue;
    const valor = parte.slice(i + 1).trim();
    try {
      return decodeURIComponent(valor);
    } catch {
      return valor;
    }
  }
  return undefined;
}

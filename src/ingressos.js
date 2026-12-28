import express from 'express';
import { pool } from './db.js';
import { esc, pagina } from './html.js';
import { formatarReais } from './dinheiro.js';
import { exigirLogin } from './acesso.js';
import { ROTULO_STATUS } from './compras.js';

// "Meus ingressos" (R09): só os ingressos com comprador_id igual ao usuário logado. Compras da API
// (comprador_id nulo) nunca aparecem, mesmo que o buyerEmail seja o de uma conta.
export const ingressos = express.Router();

export async function listarDoComprador(usuarioId) {
  const { rows } = await pool.query(
    `SELECT i.codigo, i.status, i.preco_cents, e.nome AS evento_nome
       FROM ingressos i
       JOIN eventos e ON e.id = i.evento_id
      WHERE i.comprador_id = $1
      ORDER BY i.criado_em DESC, i.id DESC`,
    [usuarioId],
  );
  return rows;
}

ingressos.get('/meus-ingressos', exigirLogin, async (req, res) => {
  const meus = await listarDoComprador(req.usuario.id);
  const lista =
    meus.length === 0
      ? '<p>Você ainda não tem ingressos.</p>'
      : `<table>
<thead><tr><th>Evento</th><th>Status</th><th>Código</th><th>Preço</th></tr></thead>
<tbody>
${meus
  .map(
    (i) =>
      `<tr><td>${esc(i.evento_nome)}</td><td>${esc(ROTULO_STATUS[i.status])}</td><td>${esc(i.codigo)}</td><td>${esc(formatarReais(i.preco_cents))}</td></tr>`,
  )
  .join('\n')}
</tbody>
</table>`;
  res.type('html').send(
    pagina({
      titulo: 'Meus ingressos',
      usuario: req.usuario,
      conteudo: `<h1>Meus ingressos</h1>\n${lista}`,
    }),
  );
});

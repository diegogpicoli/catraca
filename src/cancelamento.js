// Cancelamento de evento (F08, R11): o organizador cancela um evento publicado pela página de gestão
// e os ingressos mudam de status no mesmo commit. É irreversível: nenhuma rota reabre o evento.
import express from 'express';
import { transacao } from './db.js';
import { esc } from './html.js';
import { eventoDoDono, registrarSecao } from './gestao.js';

// Cancela o evento publicado do organizador e devolve a linha do evento; ou null, sem gravar nada,
// se o evento não for dele ou não estiver publicado. confirmed vira refunded, pending vira
// cancelled, e o resto (declined, checked_in, resolvido_em) não muda.
export async function cancelarEvento(eventoId, organizadorId) {
  return transacao(async (client) => {
    // A mesma trava da compra e da edição (e a que o check-in compartilha): a compra em andamento
    // termina antes, e a instrução seguinte já enxerga o ingresso dela; a que chega depois lê
    // cancelado e é recusada.
    const { rows } = await client.query(
      'SELECT status FROM eventos WHERE id = $1 AND organizador_id = $2 FOR UPDATE',
      [eventoId, organizadorId],
    );
    if (rows[0]?.status !== 'publicado') return null;
    const { rows: cancelado } = await client.query(
      "UPDATE eventos SET status = 'cancelado' WHERE id = $1 RETURNING *",
      [eventoId],
    );
    await client.query(
      `UPDATE ingressos
          SET status = CASE status WHEN 'confirmed' THEN 'refunded' ELSE 'cancelled' END
        WHERE evento_id = $1 AND status IN ('confirmed', 'pending')`,
      [eventoId],
    );
    return cancelado[0];
  });
}

// 60. Cancelamento: só em evento publicado.
registrarSecao(60, (evento) => {
  if (evento.status !== 'publicado') return '';
  return `<section id="cancelamento">
<h2>Cancelamento</h2>
<p>O cancelamento é irreversível: o evento sai de venda, os ingressos confirmados são estornados e os pendentes são cancelados.</p>
<form method="post" action="/organizador/eventos/${esc(evento.id)}/cancelar">
<p><button type="submit">Cancelar evento</button></p>
</form>
</section>`;
});

export const cancelamento = express.Router();

// eventoDoDono responde 404 sem dados para evento inexistente ou de outro organizador (R13). Em
// rascunho ou já cancelado nada muda, e a resposta é o mesmo 303, como na publicação.
cancelamento.post('/organizador/eventos/:id/cancelar', eventoDoDono, async (req, res) => {
  await cancelarEvento(req.evento.id, req.usuario.id);
  res.redirect(303, `/organizador/eventos/${req.evento.id}`);
});

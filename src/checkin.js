// Check-in (F06, R10): o organizador informa o código de um ingresso na página de gestão do evento
// e a primeira situação verdadeira, na ordem fixa abaixo, define a mensagem.
import express from 'express';
import { transacao } from './db.js';
import { esc } from './html.js';
import { eventoDoDono, registrarSecao, renderizarGestao } from './gestao.js';

export const MSG_CHECKIN = Object.freeze({
  invalido: 'Ingresso inválido para este evento',
  cancelado: 'Evento cancelado',
  naoConfirmado: 'Ingresso não confirmado',
  jaUtilizado: 'Ingresso já utilizado',
  liberada: 'Entrada liberada',
});

// Registra o check-in do ingresso `codigo` no evento `eventoId` e devolve a mensagem de R10.
// Só `Entrada liberada` grava (checked_in = true); o status do ingresso continua confirmed.
// Travas, sempre nesta ordem (a mesma da compra e do cancelamento): evento, depois ingresso.
// - FOR SHARE no evento: check-ins de ingressos diferentes não se bloqueiam, mas esperam um
//   cancelamento em andamento (que trava o evento com FOR UPDATE).
// - FOR UPDATE no ingresso: dois check-ins do mesmo código se serializam, e o segundo vê
//   checked_in já verdadeiro.
export async function registrarCheckin(eventoId, codigo) {
  const normalizado = typeof codigo === 'string' ? codigo.trim().toUpperCase() : '';
  return transacao(async (client) => {
    const { rows: eventos } = await client.query(
      'SELECT status FROM eventos WHERE id = $1 FOR SHARE',
      [eventoId],
    );
    if (eventos.length === 0) return MSG_CHECKIN.invalido;

    // Busca pelo código e pelo evento: código de outro evento é igual a código inexistente.
    const { rows: ingressos } = await client.query(
      'SELECT id, status, checked_in FROM ingressos WHERE codigo = $1 AND evento_id = $2 FOR UPDATE',
      [normalizado, eventoId],
    );
    const ingresso = ingressos[0];
    if (!ingresso) return MSG_CHECKIN.invalido;
    if (eventos[0].status === 'cancelado') return MSG_CHECKIN.cancelado;
    if (ingresso.status !== 'confirmed') return MSG_CHECKIN.naoConfirmado;
    if (ingresso.checked_in) return MSG_CHECKIN.jaUtilizado;

    await client.query('UPDATE ingressos SET checked_in = true WHERE id = $1', [ingresso.id]);
    return MSG_CHECKIN.liberada;
  });
}

// 40. Check-in: aparece em qualquer status do evento. `contexto.resultadoCheckin` leva a mensagem
// da última tentativa, quando a página é a resposta de um envio.
registrarSecao(40, (evento, req, contexto) => {
  const resultado = contexto.resultadoCheckin
    ? `\n<p id="resultado-checkin">${esc(contexto.resultadoCheckin)}</p>`
    : '';
  return `<section id="checkin">
<h2>Check-in</h2>
<form method="post" action="/organizador/eventos/${esc(evento.id)}/checkin">
<p><label>Código do ingresso <input type="text" name="codigo" autocomplete="off"></label></p>
<p><button type="submit">Registrar entrada</button></p>
</form>${resultado}
</section>`;
});

export const checkin = express.Router();

// eventoDoDono responde 404 sem dados para evento inexistente ou de outro organizador (R13).
// A página é montada depois da gravação, para as outras seções já mostrarem o número novo.
checkin.post('/organizador/eventos/:id/checkin', eventoDoDono, async (req, res) => {
  const resultadoCheckin = await registrarCheckin(req.evento.id, req.body?.codigo);
  return renderizarGestao(req, res, { contexto: { resultadoCheckin } });
});

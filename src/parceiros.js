// API de parceiros (F05): listar eventos à venda, comprar e consultar ingresso. A compra usa o
// mesmo núcleo da vitrine (src/compras.js), então os dois canais dividem a mesma lotação (X08).
// Não lê formulário nem sessão: a identificação é só a chave no cabeçalho X-Api-Key.
import express from 'express';
import { pool } from './db.js';
import { paraIsoComOffset } from './datas.js';
import { listarVitrine } from './eventos.js';
import { comprar, validarCartao, vagasDisponiveis } from './compras.js';

// Valor de desenvolvimento documentado no README; o produto é local, então a chave é fixa.
export const CHAVE_PARCEIRO = 'catraca-parceiro-dev';

export const parceiros = express.Router();

// Primeiro middleware: a chave é checada antes de ler o corpo (corpo inválido sem chave dá 401).
parceiros.use((req, res, next) => {
  if (req.get('x-api-key') !== CHAVE_PARCEIRO) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
});

// Eventos à venda (publicados), por início. Os cancelados já ficam de fora: só publicado entra.
parceiros.get('/events', async (req, res) => {
  const eventos = await listarVitrine();
  const vagas = await Promise.all(eventos.map((e) => vagasDisponiveis(e)));
  res.json(
    eventos.map((e, i) => ({
      id: e.id,
      name: e.nome,
      startsAt: paraIsoComOffset(e.inicio),
      priceCents: e.preco_cents,
      availableSeats: vagas[i],
    })),
  );
});

const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Corpo da compra: devolve { email, cartao } (e-mail em minúsculas, cartão com 16 dígitos) ou null.
function lerCompra(corpo) {
  if (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo)) return null;
  const { buyerEmail, cardNumber } = corpo;
  if (typeof buyerEmail !== 'string' || !EMAIL_VALIDO.test(buyerEmail)) return null;
  const cartao = validarCartao(cardNumber);
  if (!cartao) return null;
  return { email: buyerEmail.toLowerCase(), cartao };
}

// Compra pela API (R06): o corpo é validado antes de olhar o evento (422, 404, 409, nesta ordem).
// `comprador_id` fica nulo: o ingresso não é de nenhuma conta, mesmo com o e-mail de uma (F05-C07).
parceiros.post('/events/:eventId/purchases', express.json(), async (req, res) => {
  const compra = lerCompra(req.body);
  if (!compra) return res.status(422).json({ error: 'invalid_request' });
  const resultado = await comprar({
    eventoId: req.params.eventId,
    compradorId: null,
    compradorEmail: compra.email,
    canal: 'api',
    cartao: compra.cartao,
  });
  if (resultado.erro === 'indisponivel') return res.status(404).json({ error: 'event_not_available' });
  if (resultado.erro === 'esgotado') return res.status(409).json({ error: 'sold_out' });
  const { id, codigo, status } = resultado.ingresso;
  res.status(202).json({ ticketId: id, code: codigo, status });
});

// Consulta de ingresso de qualquer canal: o status é o guardado no banco (R09).
parceiros.get('/tickets/:ticketId', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT id, codigo, evento_id, status, checked_in FROM ingressos WHERE id = $1',
    [req.params.ticketId],
  );
  if (rows.length === 0) return res.status(404).json({ error: 'ticket_not_found' });
  const t = rows[0];
  res.json({
    ticketId: t.id,
    code: t.codigo,
    eventId: t.evento_id,
    status: t.status,
    checkedIn: t.checked_in,
  });
});

// Erros das rotas da API: o leitor de JSON (4xx) vira 422; o resto é 500 com o erro no log.
// eslint-disable-next-line no-unused-vars
parceiros.use((erro, req, res, next) => {
  const status = erro?.status ?? erro?.statusCode;
  if (status >= 400 && status < 500) return res.status(422).json({ error: 'invalid_request' });
  console.error(erro);
  res.status(500).json({ error: 'internal_error' });
});

// Painel do evento (F07): os seis números da página de gestão, sempre calculados na hora sobre
// `ingressos`, sem migração e sem número guardado, para nada poder divergir (R12).
import { pool } from './db.js';
import { formatarReais } from './dinheiro.js';
import { vagasDisponiveis } from './compras.js';

// Números do evento, na ordem de exibição. `evento` é a linha de eventos (id, status, lotacao).
// A consulta não filtra por canal nem por comprador: vitrine e API contam igual (R12).
// A Receita soma o preço gravado em cada ingresso confirmado, nunca o preço atual do evento (R03).
// Recusados e cancelados não entram em nenhum número.
export async function calcularPainel(evento, client = pool) {
  const { rows } = await client.query(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmados,
            count(*) FILTER (WHERE status = 'pending')::int AS pendentes,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in)::int AS checkins,
            coalesce(sum(preco_cents) FILTER (WHERE status = 'confirmed'), 0)::int AS receita_cents,
            count(*) FILTER (WHERE status = 'refunded')::int AS estornados
       FROM ingressos
      WHERE evento_id = $1`,
    [evento.id],
  );
  const r = rows[0];
  return {
    confirmados: r.confirmados,
    pendentes: r.pendentes,
    checkins: r.checkins,
    vagas: await vagasDisponiveis(evento, client),
    receitaCents: r.receita_cents,
    receita: formatarReais(r.receita_cents),
    estornados: r.estornados,
  };
}

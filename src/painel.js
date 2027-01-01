// Painel do evento (F07): os seis números da página de gestão, sempre calculados na hora sobre
// `ingressos`, sem migração e sem número guardado, para nada poder divergir (R12).
import { pool } from './db.js';
import { formatarReais } from './dinheiro.js';
import { vagasDisponiveis } from './compras.js';
import { esc } from './html.js';
import { registrarSecao } from './gestao.js';

// Números do evento, na ordem de exibição. `evento` é a linha de eventos (id, status, lotacao).
// A consulta não filtra por canal nem por comprador: vitrine e API contam igual (R12).
// A Receita soma o preço gravado em cada ingresso confirmado, nunca o preço atual do evento (R03).
// Recusados e cancelados não entram em nenhum número.
export async function calcularPainel(evento, client = pool) {
  const { rows } = await client.query(
    `SELECT count(*) FILTER (WHERE status = 'confirmed')::int AS confirmados,
            count(*) FILTER (WHERE status = 'pending')::int AS pendentes,
            count(*) FILTER (WHERE status = 'confirmed' AND checked_in)::int AS checkins,
            coalesce(sum(preco_cents) FILTER (WHERE status = 'confirmed'), 0) AS receita_cents,
            count(*) FILTER (WHERE status = 'refunded')::int AS estornados
       FROM ingressos
      WHERE evento_id = $1`,
    [evento.id],
  );
  const r = rows[0];
  // O sum de INTEGER é BIGINT: o pg o devolve como texto, e um ::int estouraria acima de 2.147.483.647.
  const receitaCents = Number(r.receita_cents);
  return {
    confirmados: r.confirmados,
    pendentes: r.pendentes,
    checkins: r.checkins,
    vagas: await vagasDisponiveis(evento, client),
    receitaCents,
    receita: formatarReais(receitaCents),
    estornados: r.estornados,
  };
}

// 50. Painel: título e uma lista com um item por número, no formato `Rótulo: valor`. Aparece em
// qualquer status do evento. A página já passa por eventoDoDono (F03), então só o dono a vê (R13).
registrarSecao(50, async (evento) => {
  const p = await calcularPainel(evento);
  const itens = [
    ['Confirmados', p.confirmados],
    ['Pendentes', p.pendentes],
    ['Check-ins', p.checkins],
    ['Vagas disponíveis', p.vagas],
    ['Receita', p.receita],
    ['Estornados', p.estornados],
  ];
  return `<section id="painel-evento">
<h2>Painel</h2>
<ul id="painel">
${itens.map(([rotulo, valor]) => `<li>${esc(rotulo)}: ${esc(valor)}</li>`).join('\n')}
</ul>
</section>`;
});

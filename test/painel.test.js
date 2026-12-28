import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { gerarId } from '../src/ids.js';
import { gerarCodigo } from '../src/compras.js';
import { calcularPainel } from '../src/painel.js';
import { subirApp, criarEvento, entrarOrganizador, publicarEvento } from './apoio.js';

let app;
let base;
let cookieA;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrarOrganizador(base, 'a');
});

after(async () => {
  await app.fechar();
  await pool.end();
});

// Evento novo do organizador A (rascunho; publicado se `publicar`), com a lotação e o preço pedidos.
async function novoEvento({ lotacao = '5', preco = '100,00', publicar = true } = {}) {
  const id = await criarEvento(base, cookieA, { lotacao, preco });
  if (publicar) await publicarEvento(base, cookieA, id);
  return id;
}

// Grava um ingresso direto no banco (compra, check-in e estorno são de outras features).
async function inserirIngresso(eventoId, { status = 'confirmed', precoCents = 10000, canal = 'vitrine', checkedIn = false } = {}) {
  const codigo = gerarCodigo();
  await pool.query(
    `INSERT INTO ingressos (id, evento_id, comprador_id, comprador_email, canal, codigo, status,
                            preco_cents, cartao_final, gateway_decisao, gateway_resolve_em, checked_in)
     VALUES ($1, $2, NULL, 'painel@example.com', $3, $4, $5, $6, '0001', 'aprovar', now(), $7)`,
    [gerarId('tkt'), eventoId, canal, codigo, status, precoCents, checkedIn],
  );
  return codigo;
}

const eventoDe = async (id) =>
  (await pool.query('SELECT id, status, lotacao, preco_cents FROM eventos WHERE id = $1', [id])).rows[0];

test('evento sem vendas, em rascunho e publicado, mostra zeros e a lotação toda', async () => {
  for (const publicar of [false, true]) {
    const id = await novoEvento({ lotacao: '3', publicar });
    const p = await calcularPainel(await eventoDe(id));
    assert.deepEqual(p, {
      confirmados: 0,
      pendentes: 0,
      checkins: 0,
      vagas: 3,
      receitaCents: 0,
      receita: 'R$ 0,00',
      estornados: 0,
    });
  }
});

test('ingressos em todos os status: cada número conta só o que deve', async () => {
  const id = await novoEvento({ lotacao: '20' });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 10000 });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 10000 });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 15000, checkedIn: true });
  await inserirIngresso(id, { status: 'pending', precoCents: 10000 });
  await inserirIngresso(id, { status: 'pending', precoCents: 10000 });
  await inserirIngresso(id, { status: 'declined', precoCents: 10000 });
  await inserirIngresso(id, { status: 'cancelled', precoCents: 10000 });
  await inserirIngresso(id, { status: 'refunded', precoCents: 10000 });
  const p = await calcularPainel(await eventoDe(id));
  assert.equal(p.confirmados, 3, 'confirmados inclui o que fez check-in');
  assert.equal(p.pendentes, 2);
  assert.equal(p.checkins, 1);
  assert.equal(p.vagas, 15, 'lotação 20 menos 3 confirmados e 2 pendentes');
  assert.equal(p.receita, 'R$ 350,00', 'só confirmados somam');
  assert.equal(p.estornados, 1);
});

test('estornado que já tinha feito check-in não conta em Check-ins nem na Receita', async () => {
  const id = await novoEvento();
  await inserirIngresso(id, { status: 'confirmed', precoCents: 10000, checkedIn: true });
  await inserirIngresso(id, { status: 'refunded', precoCents: 10000, checkedIn: true });
  const p = await calcularPainel(await eventoDe(id));
  assert.equal(p.confirmados, 1);
  assert.equal(p.checkins, 1);
  assert.equal(p.receita, 'R$ 100,00');
  assert.equal(p.estornados, 1);
});

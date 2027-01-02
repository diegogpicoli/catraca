import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { gerarId } from '../src/ids.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { criarEvento, publicarEvento } from '../src/eventos.js';
import { gerarCodigo } from '../src/compras.js';
import { processarRespostas } from '../src/gateway.js';
import { cancelarEvento } from '../src/cancelamento.js';
import { esperarStatus } from './apoio.js';

// O banco é dividido entre arquivos de teste que rodam ao mesmo tempo, e qualquer um pode chamar
// processarRespostas: ingresso que precisa continuar pending tem a resposta adiada em uma hora.

let organizadorId;

before(async () => {
  await migrar();
  await semear();
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  organizadorId = rows[0].id;
});

after(() => pool.end());

async function novoEvento({ publicar = true, lotacao = 1000 } = {}) {
  const evento = await criarEvento(organizadorId, {
    nome: `Evento de cancelamento ${gerarId('n')}`,
    inicio: new Date('2099-01-01T12:00:00Z'),
    local: 'Local',
    lotacao,
    precoCents: 5000,
  });
  return publicar ? publicarEvento(evento.id, organizadorId) : evento;
}

// Grava um ingresso direto no banco. `venceEm` é o prazo da resposta do gateway, em segundos.
async function inserirIngresso(
  eventoId,
  { status = 'pending', decisao = 'aprovar', venceEm = 3600, checkedIn = false } = {},
) {
  const id = gerarId('tkt');
  const { rows } = await pool.query(
    `INSERT INTO ingressos (id, evento_id, comprador_email, canal, codigo, status, preco_cents,
                            cartao_final, gateway_decisao, gateway_resolve_em, checked_in)
     VALUES ($1, $2, 'cancelamento@example.com', 'api', $3, $4, 5000, '0001', $5,
             now() + make_interval(secs => $6), $7)
     RETURNING *`,
    [id, eventoId, gerarCodigo(), status, decisao, venceEm, checkedIn],
  );
  return rows[0];
}

const ingressoDe = async (id) => (await pool.query('SELECT * FROM ingressos WHERE id = $1', [id])).rows[0];
const ingressosDo = async (eventoId) =>
  (await pool.query('SELECT * FROM ingressos WHERE evento_id = $1 ORDER BY id', [eventoId])).rows;
const statusDoEvento = async (id) =>
  (await pool.query('SELECT status FROM eventos WHERE id = $1', [id])).rows[0]?.status;
// Antecipa a resposta do gateway de todos os ingressos do evento, qualquer que seja o status.
const vencerRespostas = (eventoId) =>
  pool.query("UPDATE ingressos SET gateway_resolve_em = now() - interval '1 second' WHERE evento_id = $1", [
    eventoId,
  ]);

// ---- Gateway sem espera ----

// Insere um ingresso já vencido e o trava numa transação aberta, ainda pending. Outro arquivo de
// teste pode aplicar a resposta entre a inserção e a trava; então tenta com outro ingresso.
async function travarVencido(client, eventoId) {
  for (let tentativa = 0; tentativa < 20; tentativa += 1) {
    const { id } = await inserirIngresso(eventoId, { venceEm: -1 });
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT status FROM ingressos WHERE id = $1 FOR UPDATE', [id]);
    if (rows[0].status === 'pending') return id;
    await client.query('ROLLBACK');
  }
  throw new Error('não foi possível travar um ingresso pending vencido');
}

test('processarRespostas não espera um ingresso travado e o aplica depois que a trava sai', async () => {
  const evento = await novoEvento();
  const client = await pool.connect();
  let aplicacao;
  try {
    const id = await travarVencido(client, evento.id);
    aplicacao = processarRespostas();
    const terminou = await Promise.race([
      aplicacao.then(() => true),
      new Promise((r) => setTimeout(r, 3_000, false)),
    ]);
    assert.ok(terminou, 'processarRespostas ficou esperando o ingresso travado');
    assert.equal((await ingressoDe(id)).status, 'pending', 'o ingresso travado é pulado');
    await client.query('COMMIT');
    assert.equal(await esperarStatus(id, 'confirmed'), 'confirmed');
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await aplicacao;
  }
});

// ---- A regra ----

test('cancelarEvento: confirmados viram estornados, pendentes viram cancelados e recusados ficam', async () => {
  const evento = await novoEvento();
  const confirmado = await inserirIngresso(evento.id, { status: 'confirmed' });
  const usado = await inserirIngresso(evento.id, { status: 'confirmed', checkedIn: true });
  const pendente = await inserirIngresso(evento.id, { status: 'pending' });
  const recusado = await inserirIngresso(evento.id, { status: 'declined' });
  await pool.query("UPDATE ingressos SET resolvido_em = '2020-01-01T00:00:00Z' WHERE id = $1", [confirmado.id]);

  const cancelado = await cancelarEvento(evento.id, organizadorId);
  assert.equal(cancelado.id, evento.id);
  assert.equal(cancelado.status, 'cancelado');
  assert.equal(await statusDoEvento(evento.id), 'cancelado');

  const depois = async (i) => {
    const { status, checked_in, resolvido_em } = await ingressoDe(i.id);
    return { status, checked_in, resolvido_em: resolvido_em?.toISOString() ?? null };
  };
  assert.deepEqual(await depois(confirmado), {
    status: 'refunded',
    checked_in: false,
    resolvido_em: '2020-01-01T00:00:00.000Z',
  });
  assert.deepEqual(await depois(usado), { status: 'refunded', checked_in: true, resolvido_em: null });
  assert.deepEqual(await depois(pendente), { status: 'cancelled', checked_in: false, resolvido_em: null });
  assert.deepEqual(await depois(recusado), { status: 'declined', checked_in: false, resolvido_em: null });
});

test('cancelarEvento: rascunho, cancelado, inexistente e de outro organizador dão null sem gravar', async () => {
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.b@example.com'");
  const outroOrganizador = rows[0].id;

  const rascunho = await novoEvento({ publicar: false });
  const publicado = await novoEvento();
  const cancelado = await novoEvento();
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [cancelado.id]);
  for (const e of [rascunho, publicado, cancelado]) {
    await inserirIngresso(e.id, { status: 'confirmed' });
    await inserirIngresso(e.id, { status: 'pending' });
  }
  const antes = await Promise.all([rascunho, publicado, cancelado].map((e) => ingressosDo(e.id)));

  assert.equal(await cancelarEvento(rascunho.id, organizadorId), null);
  assert.equal(await cancelarEvento(cancelado.id, organizadorId), null);
  assert.equal(await cancelarEvento(publicado.id, outroOrganizador), null);
  assert.equal(await cancelarEvento('evt_0000000000000000', organizadorId), null);

  assert.deepEqual(await Promise.all([rascunho, publicado, cancelado].map((e) => ingressosDo(e.id))), antes);
  assert.equal(await statusDoEvento(rascunho.id), 'rascunho');
  assert.equal(await statusDoEvento(publicado.id), 'publicado');
  assert.equal(await statusDoEvento(cancelado.id), 'cancelado');
});

test('cancelarEvento não muda ingressos de outro evento', async () => {
  const evento = await novoEvento();
  const outro = await novoEvento();
  await inserirIngresso(evento.id, { status: 'confirmed' });
  await inserirIngresso(outro.id, { status: 'confirmed', checkedIn: true });
  await inserirIngresso(outro.id, { status: 'pending' });
  await inserirIngresso(outro.id, { status: 'declined' });
  const antes = await ingressosDo(outro.id);
  await cancelarEvento(evento.id, organizadorId);
  assert.deepEqual(await ingressosDo(outro.id), antes);
  assert.equal(await statusDoEvento(outro.id), 'publicado');
});

test('resposta tardia do gateway, de aprovar ou de recusar, não muda nenhum ingresso do evento', async () => {
  const evento = await novoEvento();
  await inserirIngresso(evento.id, { status: 'pending', decisao: 'aprovar' });
  await inserirIngresso(evento.id, { status: 'pending', decisao: 'recusar' });
  await inserirIngresso(evento.id, { status: 'confirmed', decisao: 'aprovar' });
  await inserirIngresso(evento.id, { status: 'declined', decisao: 'recusar' });
  await cancelarEvento(evento.id, organizadorId);
  await vencerRespostas(evento.id);
  const antes = await ingressosDo(evento.id);

  await processarRespostas();

  const depois = await ingressosDo(evento.id);
  assert.deepEqual(depois, antes);
  assert.deepEqual(depois.map((i) => i.status).sort(), ['cancelled', 'cancelled', 'declined', 'refunded']);
});

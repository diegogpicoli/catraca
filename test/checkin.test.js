import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { criarEvento, publicarEvento } from '../src/eventos.js';
import { comprar } from '../src/compras.js';
import { MSG_CHECKIN, registrarCheckin } from '../src/checkin.js';

let organizadorId;

before(async () => {
  await migrar();
  await semear();
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  organizadorId = rows[0].id;
});

after(() => pool.end());

// Cada teste cria os próprios eventos e ingressos e só confere o que criou (os arquivos rodam em
// paralelo no mesmo banco). Cartão aprovado lento: o gateway nunca resolve durante o teste.
const CARTAO = '4111111111110003';

async function novoEvento({ lotacao = 10 } = {}) {
  const evento = await criarEvento(organizadorId, {
    nome: 'Evento de check-in',
    inicio: new Date('2099-01-01T12:00:00Z'),
    local: 'Local',
    lotacao,
    precoCents: 5000,
  });
  return publicarEvento(evento.id, organizadorId);
}

// Compra um ingresso e o põe no status pedido, direto no banco. Devolve a linha de ingressos.
async function novoIngresso(eventoId, status = 'confirmed', { canal = 'vitrine', checkedIn = false } = {}) {
  const { ingresso } = await comprar({
    eventoId,
    compradorEmail: 'comprador@example.com',
    canal,
    cartao: CARTAO,
  });
  const { rows } = await pool.query(
    'UPDATE ingressos SET status = $2, checked_in = $3 WHERE id = $1 RETURNING *',
    [ingresso.id, status, checkedIn],
  );
  return rows[0];
}

const cancelarNoBanco = (eventoId) =>
  pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [eventoId]);
const estado = async (id) =>
  (await pool.query('SELECT status, checked_in FROM ingressos WHERE id = $1', [id])).rows[0];

test('as cinco mensagens de R10, sem ponto final', () => {
  assert.deepEqual(
    { ...MSG_CHECKIN },
    {
      invalido: 'Ingresso inválido para este evento',
      cancelado: 'Evento cancelado',
      naoConfirmado: 'Ingresso não confirmado',
      jaUtilizado: 'Ingresso já utilizado',
      liberada: 'Entrada liberada',
    },
  );
});

test('Entrada liberada grava checked_in e mantém o ingresso confirmado; o segundo envio é Ingresso já utilizado', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Entrada liberada');
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Ingresso já utilizado');
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
});

test('código inexistente, vazio ou de outro evento: Ingresso inválido para este evento, sem gravar', async () => {
  const evento = await novoEvento();
  const outro = await novoEvento();
  const doOutro = await novoIngresso(outro.id);
  for (const codigo of ['ZZZZZZZZ', '', '   ', undefined, null, doOutro.codigo]) {
    assert.equal(
      await registrarCheckin(evento.id, codigo),
      'Ingresso inválido para este evento',
      String(codigo),
    );
  }
  assert.equal((await estado(doOutro.id)).checked_in, false);
});

test('Ingresso não confirmado para pending, declined, cancelled e refunded, sem gravar', async () => {
  const evento = await novoEvento();
  for (const status of ['pending', 'declined', 'cancelled', 'refunded']) {
    const ingresso = await novoIngresso(evento.id, status);
    assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Ingresso não confirmado', status);
    assert.deepEqual(await estado(ingresso.id), { status, checked_in: false }, status);
  }
});

test('evento cancelado: Evento cancelado para os ingressos do próprio evento, sem gravar', async () => {
  const evento = await novoEvento();
  const confirmado = await novoIngresso(evento.id, 'confirmed');
  const pendente = await novoIngresso(evento.id, 'pending');
  const usado = await novoIngresso(evento.id, 'confirmed', { checkedIn: true });
  await cancelarNoBanco(evento.id);
  for (const ingresso of [confirmado, pendente, usado]) {
    assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Evento cancelado');
  }
  assert.equal((await estado(confirmado.id)).checked_in, false);
  assert.equal((await estado(pendente.id)).checked_in, false);
});

test('a ordem de R10: inválido vem antes de cancelado, cancelado antes de não confirmado e de já utilizado', async () => {
  const evento = await novoEvento();
  const outro = await novoEvento();
  const doOutro = await novoIngresso(outro.id);
  const usado = await novoIngresso(evento.id, 'confirmed', { checkedIn: true });
  const pendente = await novoIngresso(evento.id, 'pending');

  // Evento ativo: não confirmado vem antes de já utilizado.
  const pendenteUsado = await novoIngresso(evento.id, 'pending', { checkedIn: true });
  assert.equal(await registrarCheckin(evento.id, pendenteUsado.codigo), 'Ingresso não confirmado');
  assert.equal(await registrarCheckin(evento.id, usado.codigo), 'Ingresso já utilizado');

  await cancelarNoBanco(evento.id);
  assert.equal(await registrarCheckin(evento.id, doOutro.codigo), 'Ingresso inválido para este evento');
  assert.equal(await registrarCheckin(evento.id, 'ZZZZZZZZ'), 'Ingresso inválido para este evento');
  assert.equal(await registrarCheckin(evento.id, ''), 'Ingresso inválido para este evento');
  assert.equal(await registrarCheckin(evento.id, pendente.codigo), 'Evento cancelado');
  assert.equal(await registrarCheckin(evento.id, usado.codigo), 'Evento cancelado');
  assert.equal(await registrarCheckin(evento.id, pendenteUsado.codigo), 'Evento cancelado');
  assert.equal((await estado(doOutro.id)).checked_in, false);
});

test('código em minúsculas e com espaços nas pontas é aceito', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  assert.equal(
    await registrarCheckin(evento.id, `  ${ingresso.codigo.toLowerCase()}\t`),
    'Entrada liberada',
  );
  assert.equal((await estado(ingresso.id)).checked_in, true);
});

test('10 check-ins simultâneos do mesmo código dão exatamente uma Entrada liberada', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  const mensagens = await Promise.all(
    Array.from({ length: 10 }, () => registrarCheckin(evento.id, ingresso.codigo)),
  );
  assert.equal(mensagens.filter((m) => m === 'Entrada liberada').length, 1);
  assert.equal(mensagens.filter((m) => m === 'Ingresso já utilizado').length, 9);
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
});

test('check-ins simultâneos de ingressos diferentes liberam todos', async () => {
  const evento = await novoEvento();
  const ingressos = await Promise.all(Array.from({ length: 5 }, () => novoIngresso(evento.id)));
  const mensagens = await Promise.all(ingressos.map((i) => registrarCheckin(evento.id, i.codigo)));
  assert.deepEqual(mensagens, Array(5).fill('Entrada liberada'));
});

test('ingresso do canal api passa como o da vitrine', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id, 'confirmed', { canal: 'api' });
  assert.equal(ingresso.canal, 'api');
  assert.equal(ingresso.comprador_id, null);
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Entrada liberada');
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Ingresso já utilizado');
});

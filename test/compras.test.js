import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { criarEvento, publicarEvento } from '../src/eventos.js';
import {
  ROTULO_STATUS,
  comprar,
  contarOcupadas,
  gerarCodigo,
  validarCartao,
  vagasDisponiveis,
} from '../src/compras.js';
import { processarRespostas } from '../src/gateway.js';

let organizadorId;

before(async () => {
  await migrar();
  await semear();
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  organizadorId = rows[0].id;
});

after(() => pool.end());

const CARTAO_APROVA_LENTO = '4111111111110003';
const CARTAO_RECUSA_LENTO = '4111111111110004';

async function novoEvento({ lotacao = 5, precoCents = 5000, publicar = true } = {}) {
  const evento = await criarEvento(organizadorId, {
    nome: 'Evento de compra',
    inicio: new Date('2099-01-01T12:00:00Z'),
    local: 'Local',
    lotacao,
    precoCents,
  });
  return publicar ? publicarEvento(evento.id, organizadorId) : evento;
}

const comprarEm = (eventoId, cartao = CARTAO_APROVA_LENTO, extra = {}) =>
  comprar({ eventoId, compradorEmail: 'alguem@example.com', canal: 'api', cartao, ...extra });

const ingressosDo = async (eventoId) =>
  (await pool.query('SELECT * FROM ingressos WHERE evento_id = $1 ORDER BY criado_em', [eventoId])).rows;

// Segura a resposta do gateway para o teste observar o ingresso pendente sem corrida.
const adiar = (id) =>
  pool.query("UPDATE ingressos SET gateway_resolve_em = now() + interval '1 hour' WHERE id = $1", [id]);

test('validarCartao tira espaços e hífens e exige 16 dígitos', () => {
  assert.equal(validarCartao('4111 1111-1111 0001'), '4111111111110001');
  assert.equal(validarCartao('4111111111110001'), '4111111111110001');
  for (const invalido of ['411111111111000', '41111111111100011', 'abcd111111110001', '', '  ', undefined, ['1']]) {
    assert.equal(validarCartao(invalido), null, String(invalido));
  }
});

test('rótulos do glossário', () => {
  assert.deepEqual(ROTULO_STATUS, {
    pending: 'pendente',
    confirmed: 'confirmado',
    declined: 'recusado',
    cancelled: 'cancelado',
    refunded: 'estornado',
  });
});

test('a compra nasce pendente, com preço vigente, código de 8 caracteres e só o final do cartão', async () => {
  const evento = await novoEvento({ precoCents: 4321 });
  const { ingresso } = await comprarEm(evento.id, '4111222233330003');
  assert.match(ingresso.id, /^tkt_/);
  assert.equal(ingresso.status, 'pending');
  assert.equal(ingresso.preco_cents, 4321);
  assert.equal(ingresso.cartao_final, '0003');
  assert.equal(ingresso.canal, 'api');
  assert.equal(ingresso.comprador_id, null);
  assert.equal(ingresso.gateway_decisao, 'aprovar');
  assert.match(ingresso.codigo, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/);
  assert.ok(!JSON.stringify(ingresso).includes('4111222233330003'));
  assert.ok(ingresso.gateway_resolve_em > ingresso.criado_em);
});

test('os códigos gerados não repetem e não usam 0, O, 1 nem I', () => {
  const codigos = new Set(Array.from({ length: 2000 }, gerarCodigo));
  assert.equal(codigos.size, 2000);
  for (const codigo of codigos) assert.match(codigo, /^[A-HJ-NP-Z2-9]{8}$/);
});

test('código já existente leva a um novo sorteio, sem abortar a transação', async () => {
  const evento = await novoEvento();
  const { ingresso: primeiro } = await comprarEm(evento.id);
  const sorteios = [primeiro.codigo, primeiro.codigo, gerarCodigo()];
  const esperado = sorteios[2];
  const { ingresso } = await comprar(
    { eventoId: evento.id, compradorEmail: 'x@example.com', canal: 'api', cartao: CARTAO_APROVA_LENTO },
    { sortearCodigo: () => sorteios.shift() },
  );
  assert.equal(ingresso.codigo, esperado);
});

test('evento em rascunho, cancelado ou inexistente é indisponível e nada é gravado', async () => {
  const rascunho = await novoEvento({ publicar: false });
  const cancelado = await novoEvento();
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [cancelado.id]);
  for (const id of [rascunho.id, cancelado.id, 'evt_0000000000000000']) {
    assert.deepEqual(await comprarEm(id), { erro: 'indisponivel' });
  }
  assert.equal((await ingressosDo(rascunho.id)).length, 0);
  assert.equal((await ingressosDo(cancelado.id)).length, 0);
});

test('pendente ocupa vaga e a recusa libera (R05, R08)', async () => {
  const evento = await novoEvento({ lotacao: 1 });
  const { ingresso } = await comprarEm(evento.id, CARTAO_RECUSA_LENTO);
  await adiar(ingresso.id);
  assert.equal(await contarOcupadas(evento.id), 1);
  assert.equal(await vagasDisponiveis(evento), 0);
  assert.deepEqual(await comprarEm(evento.id), { erro: 'esgotado' });
  assert.equal((await ingressosDo(evento.id)).length, 1);

  await pool.query('UPDATE ingressos SET gateway_resolve_em = now() WHERE id = $1', [ingresso.id]);
  await processarRespostas();
  assert.equal((await ingressosDo(evento.id))[0].status, 'declined');
  assert.equal(await vagasDisponiveis(evento), 1);
  assert.ok((await comprarEm(evento.id)).ingresso);
});

test('cancelados e estornados não ocupam vaga; evento cancelado tem zero vagas', async () => {
  const evento = await novoEvento({ lotacao: 3 });
  const { ingresso: a } = await comprarEm(evento.id);
  const { ingresso: b } = await comprarEm(evento.id);
  await pool.query("UPDATE ingressos SET status = 'cancelled' WHERE id = $1", [a.id]);
  await pool.query("UPDATE ingressos SET status = 'refunded' WHERE id = $1", [b.id]);
  assert.equal(await contarOcupadas(evento.id), 0);
  assert.equal(await vagasDisponiveis(evento), 3);
  assert.equal(await vagasDisponiveis({ ...evento, status: 'cancelado' }), 0);
});

test('rajada: 5 rodadas de 30 compras simultâneas num evento novo com lotação 5 (R07)', async () => {
  for (let rodada = 1; rodada <= 5; rodada += 1) {
    const evento = await novoEvento({ lotacao: 5 });
    const resultados = await Promise.all(Array.from({ length: 30 }, () => comprarEm(evento.id)));
    assert.equal(resultados.filter((r) => r.ingresso).length, 5, `rodada ${rodada}`);
    assert.equal(resultados.filter((r) => r.erro === 'esgotado').length, 25, `rodada ${rodada}`);
    const ocupando = (await ingressosDo(evento.id)).filter((i) => ['pending', 'confirmed'].includes(i.status));
    assert.equal(ocupando.length, 5, `rodada ${rodada}`);
  }
});

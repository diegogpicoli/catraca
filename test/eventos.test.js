import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import {
  criarEvento,
  listarDoOrganizador,
  buscarDoDono,
  atualizarEvento,
  publicarEvento,
  listarVitrine,
  buscarPublicado,
  validarEvento,
  MSG_EVENTO,
} from '../src/eventos.js';

let a;
let b;

before(async () => {
  await migrar();
  await semear();
  const id = async (email) =>
    (await pool.query('SELECT id FROM usuarios WHERE email = $1', [email])).rows[0].id;
  a = await id('organizador.a@example.com');
  b = await id('organizador.b@example.com');
});
after(() => pool.end());

const emDias = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);
const dados = (extra = {}) => ({
  nome: `Evento dados ${Math.random().toString(36).slice(2, 10)}`,
  inicio: emDias(30),
  local: 'Bar do Zé',
  lotacao: 10,
  precoCents: 5000,
  ...extra,
});

test('criarEvento cria rascunho com id evt_ e os dados informados', async () => {
  const d = dados();
  const e = await criarEvento(a, d);
  assert.match(e.id, /^evt_[0-9a-f]{16}$/);
  assert.equal(e.organizador_id, a);
  assert.equal(e.nome, d.nome);
  assert.equal(e.inicio.getTime(), d.inicio.getTime());
  assert.equal(e.local, 'Bar do Zé');
  assert.equal(e.lotacao, 10);
  assert.equal(e.preco_cents, 5000);
  assert.equal(e.status, 'rascunho');
});

test('o banco recusa lotação 0, preço 0 e status desconhecido', async () => {
  await assert.rejects(criarEvento(a, dados({ lotacao: 0 })), { code: '23514' });
  await assert.rejects(criarEvento(a, dados({ precoCents: 0 })), { code: '23514' });
  const e = await criarEvento(a, dados());
  await assert.rejects(pool.query("UPDATE eventos SET status = 'x' WHERE id = $1", [e.id]), { code: '23514' });
  // 'cancelado' já é aceito pelo CHECK (só F08 o usa).
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [e.id]);
});

test('listarDoOrganizador traz só os do dono, por início', async () => {
  const tarde = await criarEvento(a, dados({ inicio: emDias(60) }));
  const cedo = await criarEvento(a, dados({ inicio: emDias(5) }));
  const deB = await criarEvento(b, dados());
  const listaA = (await listarDoOrganizador(a)).map((e) => e.id);
  assert.ok(listaA.includes(cedo.id) && listaA.includes(tarde.id));
  assert.ok(listaA.indexOf(cedo.id) < listaA.indexOf(tarde.id));
  assert.ok(!listaA.includes(deB.id));
  assert.ok((await listarDoOrganizador(b)).some((e) => e.id === deB.id));
});

test('buscarDoDono devolve o evento do dono e null para outro organizador ou id inexistente', async () => {
  const e = await criarEvento(a, dados());
  assert.equal((await buscarDoDono(e.id, a)).id, e.id);
  assert.equal(await buscarDoDono(e.id, b), null);
  assert.equal(await buscarDoDono('evt_inexistente', a), null);
});

test('atualizarEvento altera os dados do dono, inclusive aumentando a lotação de evento publicado', async () => {
  const e = await criarEvento(a, dados());
  await publicarEvento(e.id, a);
  const novo = dados({ nome: 'Nome novo', lotacao: 20, precoCents: 7550, local: 'Outro lugar' });
  const r = await atualizarEvento(e.id, a, novo);
  assert.equal(r.nome, 'Nome novo');
  assert.equal(r.lotacao, 20);
  assert.equal(r.preco_cents, 7550);
  assert.equal(r.local, 'Outro lugar');
  assert.equal(r.status, 'publicado');
  const lido = await buscarDoDono(e.id, a);
  assert.equal(lido.nome, 'Nome novo');
  assert.equal(lido.lotacao, 20);
});

test('atualizarEvento devolve null e não altera nada para outro organizador', async () => {
  const e = await criarEvento(a, dados());
  assert.equal(await atualizarEvento(e.id, b, dados({ nome: 'Invadido' })), null);
  assert.equal((await buscarDoDono(e.id, a)).nome, e.nome);
});

test('atualizarEvento trava a linha (FOR UPDATE) e serializa edições simultâneas', async () => {
  const e = await criarEvento(a, dados());
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM eventos WHERE id = $1 FOR UPDATE', [e.id]);
    let terminou = false;
    const edicao = atualizarEvento(e.id, a, dados({ nome: 'Depois da trava' })).then((r) => {
      terminou = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(terminou, false, 'a edição esperou a trava');
    await client.query('COMMIT');
    assert.equal((await edicao).nome, 'Depois da trava');
  } finally {
    client.release();
  }
});

test('publicarEvento só publica rascunho do dono', async () => {
  const e = await criarEvento(a, dados());
  assert.equal(await publicarEvento(e.id, b), null);
  assert.equal((await buscarDoDono(e.id, a)).status, 'rascunho');
  assert.equal((await publicarEvento(e.id, a)).status, 'publicado');
  assert.equal(await publicarEvento(e.id, a), null, 'já publicado');
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [e.id]);
  assert.equal(await publicarEvento(e.id, a), null, 'cancelado não volta');
  assert.equal((await buscarDoDono(e.id, a)).status, 'cancelado');
});

test('vitrine e buscarPublicado só têm evento publicado', async () => {
  const rascunho = await criarEvento(a, dados());
  const publicado = await criarEvento(b, dados());
  await publicarEvento(publicado.id, b);
  const cancelado = await criarEvento(a, dados());
  await publicarEvento(cancelado.id, a);
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [cancelado.id]);

  const ids = (await listarVitrine()).map((e) => e.id);
  assert.ok(ids.includes(publicado.id));
  assert.ok(!ids.includes(rascunho.id));
  assert.ok(!ids.includes(cancelado.id));

  assert.equal((await buscarPublicado(publicado.id)).id, publicado.id);
  assert.equal(await buscarPublicado(rascunho.id), null);
  assert.equal(await buscarPublicado(cancelado.id), null);
  assert.equal(await buscarPublicado('evt_inexistente'), null);
});

test('validarEvento: dados válidos viram dados normalizados', () => {
  const r = validarEvento({ nome: '  Show  ', inicio: '2099-06-15T20:00', local: ' Bar ', lotacao: ' 10 ', preco: '45,50' });
  assert.deepEqual(r.erros, []);
  assert.equal(r.dados.nome, 'Show');
  assert.equal(r.dados.local, 'Bar');
  assert.equal(r.dados.lotacao, 10);
  assert.equal(r.dados.precoCents, 4550);
  assert.equal(r.dados.inicio.toISOString(), '2099-06-15T23:00:00.000Z');
});

test('validarEvento: cada mensagem, isolada', () => {
  const ok = { nome: 'N', inicio: '2099-06-15T20:00', local: 'L', lotacao: '10', preco: '5' };
  const caso = (troca) => validarEvento({ ...ok, ...troca }).erros;
  assert.deepEqual(caso({ nome: '   ' }), [MSG_EVENTO.nome]);
  assert.deepEqual(caso({ inicio: '' }), [MSG_EVENTO.inicio]);
  assert.deepEqual(caso({ inicio: 'abc' }), [MSG_EVENTO.inicio]);
  assert.deepEqual(caso({ inicio: '2020-01-01T10:00' }), [MSG_EVENTO.inicioPassado]);
  assert.deepEqual(caso({ local: '' }), [MSG_EVENTO.local]);
  for (const lotacao of ['0', '2.5', 'abc', '', '-1', '99999999999']) {
    assert.deepEqual(caso({ lotacao }), [MSG_EVENTO.lotacao], lotacao);
  }
  for (const preco of ['0', '0,00', '-5', 'abc', '']) {
    assert.deepEqual(caso({ preco }), [MSG_EVENTO.preco], preco);
  }
});

test('validarEvento: tudo vazio mostra as cinco mensagens juntas; campos de tipo errado viram vazio', () => {
  const r = validarEvento({ nome: '', inicio: '', local: '', lotacao: '', preco: '' });
  assert.deepEqual(r.erros, [MSG_EVENTO.nome, MSG_EVENTO.inicio, MSG_EVENTO.local, MSG_EVENTO.lotacao, MSG_EVENTO.preco]);
  assert.equal(r.dados, null);
  assert.equal(validarEvento({ nome: ['a', 'b'] }).erros.length, 5);
  assert.equal(validarEvento(undefined).erros.length, 5);
});

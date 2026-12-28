import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { comprar } from '../src/compras.js';
import {
  subirApp,
  comprarNaVitrine,
  criarEvento,
  criarParticipante,
  entrarOrganizador,
  esperarStatus,
  pegar,
  publicarEvento,
} from './apoio.js';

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

async function novoEvento(dados = {}) {
  const nome = `Evento meus ${Math.random().toString(36).slice(2, 10)}`;
  const id = await criarEvento(base, cookieA, { nome, preco: '45,50', ...dados });
  await publicarEvento(base, cookieA, id);
  return { id, nome };
}

const meus = async (cookie) => {
  const r = await pegar(base, '/meus-ingressos', cookie);
  assert.equal(r.status, 200);
  return r.text();
};

const doEvento = async (eventoId) =>
  (await pool.query('SELECT * FROM ingressos WHERE evento_id = $1', [eventoId])).rows;

test('visitante é levado à entrada', async () => {
  const r = await pegar(base, '/meus-ingressos');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/entrar?volta=%2Fmeus-ingressos');
});

test('sem ingressos, mostra a mensagem', async () => {
  const { cookie } = await criarParticipante(base);
  assert.ok((await meus(cookie)).includes('Você ainda não tem ingressos.'));
});

test('cada participante vê só os seus, com evento, rótulo, código e preço (R09)', async () => {
  const um = await criarParticipante(base);
  const dois = await criarParticipante(base);
  const eventoUm = await novoEvento();
  const eventoDois = await novoEvento();
  assert.equal((await comprarNaVitrine(base, um.cookie, eventoUm.id, '4111111111110001')).status, 303);
  assert.equal((await comprarNaVitrine(base, dois.cookie, eventoDois.id, '4111111111110002')).status, 303);
  const [ingressoUm] = await doEvento(eventoUm.id);
  const [ingressoDois] = await doEvento(eventoDois.id);

  const paginaUm = await meus(um.cookie);
  for (const dado of [eventoUm.nome, ingressoUm.codigo, 'R$ 45,50']) assert.ok(paginaUm.includes(dado), dado);
  for (const dado of [eventoDois.nome, ingressoDois.codigo]) assert.ok(!paginaUm.includes(dado), dado);
  const paginaDois = await meus(dois.cookie);
  assert.ok(paginaDois.includes(ingressoDois.codigo));
  assert.ok(!paginaDois.includes(ingressoUm.codigo));
  assert.notEqual(ingressoUm.codigo, ingressoDois.codigo);

  // O rótulo muda depois da resposta do gateway; basta recarregar.
  assert.equal(await esperarStatus(ingressoUm.id, 'confirmed'), 'confirmed');
  assert.equal(await esperarStatus(ingressoDois.id, 'declined'), 'declined');
  assert.ok((await meus(um.cookie)).includes('<td>confirmado</td>'));
  assert.ok((await meus(dois.cookie)).includes('<td>recusado</td>'));
});

test('ingresso recém-comprado aparece como pendente, e o mais novo vem primeiro', async () => {
  const { cookie } = await criarParticipante(base);
  const antigo = await novoEvento();
  const novo = await novoEvento();
  for (const e of [antigo, novo]) {
    await comprarNaVitrine(base, cookie, e.id, '4111111111110003');
    await pool.query(
      "UPDATE ingressos SET gateway_resolve_em = now() + interval '1 hour' WHERE evento_id = $1",
      [e.id],
    );
  }
  const html = await meus(cookie);
  assert.ok(html.includes('<td>pendente</td>'));
  assert.ok(html.indexOf(novo.nome) < html.indexOf(antigo.nome));
});

test('compra da API não aparece em Meus ingressos, mesmo com o e-mail da conta', async () => {
  const { cookie, email } = await criarParticipante(base);
  const evento = await novoEvento();
  const { ingresso } = await comprar({
    eventoId: evento.id,
    compradorEmail: email,
    canal: 'api',
    cartao: '4111111111110001',
  });
  const html = await meus(cookie);
  assert.ok(html.includes('Você ainda não tem ingressos.'));
  assert.ok(!html.includes(ingresso.codigo));
});

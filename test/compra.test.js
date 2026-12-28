import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import {
  subirApp,
  comprarNaVitrine,
  criarEvento,
  criarParticipante,
  entrarOrganizador,
  pegar,
  postarForm,
  publicarEvento,
} from './apoio.js';

let app;
let base;
let cookieA;
let cookieP;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrarOrganizador(base, 'a');
  cookieP = (await criarParticipante(base)).cookie;
});

after(async () => {
  await app.fechar();
  await pool.end();
});

const APROVA_LENTO = '4111111111110003';

async function novoEvento({ lotacao = 5, publicar = true, dados = {} } = {}) {
  const id = await criarEvento(base, cookieA, { lotacao: String(lotacao), ...dados });
  if (publicar) await publicarEvento(base, cookieA, id);
  return id;
}

const contar = async (eventoId) =>
  (await pool.query('SELECT count(*)::int AS n FROM ingressos WHERE evento_id = $1', [eventoId])).rows[0].n;

const itemDaVitrine = async (id) => {
  const html = await (await pegar(base, '/')).text();
  const trecho = html.slice(html.indexOf(`/eventos/${id}"`));
  return trecho.slice(0, trecho.indexOf('</li>'));
};

test('a vitrine e a página do evento mostram as vagas e o formulário do participante', async () => {
  const id = await novoEvento({ lotacao: 5 });
  assert.ok((await itemDaVitrine(id)).includes('Vagas disponíveis: 5'));
  const html = await (await pegar(base, `/eventos/${id}`, cookieP)).text();
  assert.ok(html.includes('Vagas disponíveis: 5'));
  assert.ok(html.includes(`action="/eventos/${id}/comprar"`));
  assert.ok(html.includes('name="cartao"'));
  assert.ok(html.includes('>Comprar</button>'));
});

test('visitante vê o link para entrar; organizador vê o aviso, sem formulário', async () => {
  const id = await novoEvento();
  const visitante = await (await pegar(base, `/eventos/${id}`)).text();
  assert.ok(visitante.includes(`<a href="/entrar?volta=/eventos/${id}">Entrar para comprar</a>`));
  assert.ok(!visitante.includes('name="cartao"'));
  const organizador = await (await pegar(base, `/eventos/${id}`, cookieA)).text();
  assert.ok(organizador.includes('Só participantes compram ingressos.'));
  assert.ok(!organizador.includes('name="cartao"'));
});

test('a compra responde 303 para Meus ingressos e o ingresso nasce pendente (R06)', async () => {
  const id = await novoEvento({ lotacao: 5 });
  const inicio = Date.now();
  const r = await comprarNaVitrine(base, cookieP, id, '4111 1111-1111 0003');
  assert.ok(Date.now() - inicio < 1_000, 'a resposta não espera o gateway');
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/meus-ingressos');
  const { rows } = await pool.query('SELECT * FROM ingressos WHERE evento_id = $1', [id]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].canal, 'vitrine');
  assert.equal(rows[0].cartao_final, '0003');
  assert.ok(rows[0].comprador_id);
  assert.match(rows[0].comprador_email, /@example\.com$/);
});

test('cartão sem 16 dígitos: 422 com a mensagem e nenhum ingresso', async () => {
  const id = await novoEvento();
  for (const cartao of ['411111111111000', '41111111111100011', 'abcd111111110001', '']) {
    const r = await comprarNaVitrine(base, cookieP, id, cartao);
    assert.equal(r.status, 422, cartao);
    assert.ok((await r.text()).includes('Informe um cartão com 16 dígitos.'), cartao);
  }
  const semCampo = await postarForm(base, `/eventos/${id}/comprar`, {}, cookieP);
  assert.equal(semCampo.status, 422);
  assert.equal(await contar(id), 0);
});

test('rascunho, cancelado e inexistente: 404 com Evento não encontrado. e nenhum ingresso', async () => {
  const rascunho = await novoEvento({ publicar: false });
  const cancelado = await novoEvento();
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [cancelado]);
  for (const id of [rascunho, cancelado, 'evt_0000000000000000']) {
    const r = await comprarNaVitrine(base, cookieP, id, APROVA_LENTO);
    assert.equal(r.status, 404, id);
    assert.ok((await r.text()).includes('Evento não encontrado.'));
    assert.equal((await pegar(base, `/eventos/${id}`, cookieP)).status, 404);
    assert.equal(await contar(id), 0);
  }
});

test('visitante que tenta comprar vai para a entrada; organizador recebe 403', async () => {
  const id = await novoEvento();
  const visitante = await comprarNaVitrine(base, undefined, id, APROVA_LENTO);
  assert.equal(visitante.status, 303);
  assert.equal(visitante.headers.get('location'), `/entrar?volta=/eventos/${id}`);
  const organizador = await comprarNaVitrine(base, cookieA, id, APROVA_LENTO);
  assert.equal(organizador.status, 403);
  assert.ok((await organizador.text()).includes('Só participantes compram ingressos.'));
  assert.equal(await contar(id), 0);
});

test('sem vaga: Ingressos esgotados no lugar do formulário, 409 e nenhum ingresso novo (R07)', async () => {
  const id = await novoEvento({ lotacao: 1 });
  assert.equal((await comprarNaVitrine(base, cookieP, id, APROVA_LENTO)).status, 303);
  const outro = (await criarParticipante(base)).cookie;

  const pagina = await (await pegar(base, `/eventos/${id}`, outro)).text();
  assert.ok(pagina.includes('Ingressos esgotados'));
  assert.ok(!pagina.includes('name="cartao"'));
  assert.ok(!pagina.includes('>Comprar</button>'));
  assert.ok((await itemDaVitrine(id)).includes('Ingressos esgotados'));

  const r = await comprarNaVitrine(base, outro, id, APROVA_LENTO);
  assert.equal(r.status, 409);
  assert.ok((await r.text()).includes('Ingressos esgotados'));
  assert.equal(await contar(id), 1);
});

test('rajada pela rota: 5 rodadas de 30 compras simultâneas, lotação 5, dão 5×303 e 25×409 (R07)', async () => {
  for (let rodada = 1; rodada <= 5; rodada += 1) {
    const id = await novoEvento({ lotacao: 5 });
    const respostas = await Promise.all(
      Array.from({ length: 30 }, () => comprarNaVitrine(base, cookieP, id, APROVA_LENTO)),
    );
    await Promise.all(respostas.map((r) => r.arrayBuffer()));
    const codigos = respostas.map((r) => r.status);
    assert.equal(codigos.filter((c) => c === 303).length, 5, `rodada ${rodada}: ${codigos}`);
    assert.equal(codigos.filter((c) => c === 409).length, 25, `rodada ${rodada}: ${codigos}`);
    const { rows } = await pool.query(
      "SELECT count(*)::int AS n FROM ingressos WHERE evento_id = $1 AND status IN ('pending', 'confirmed')",
      [id],
    );
    assert.equal(rows[0].n, 5, `rodada ${rodada}`);
  }
});

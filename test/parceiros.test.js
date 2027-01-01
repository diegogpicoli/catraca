// F05: API de parceiros. Os testes rodam em paralelo com os outros arquivos no mesmo banco:
// nenhum supõe tabela vazia, cada um confere só o que ele mesmo criou.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { CHAVE_PARCEIRO } from '../src/parceiros.js';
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

// Cria um evento (rascunho) do organizador A; `dados` troca campos do formulário; `publicar` o publica.
async function novoEvento(dados = {}, { publicar = true } = {}) {
  const id = await criarEvento(base, cookieA, dados);
  if (publicar) await publicarEvento(base, cookieA, id);
  return id;
}

const CARTAO_RAPIDO = '4000000000000001';

// Os arquivos de teste rodam em paralelo no mesmo banco e qualquer um deles pode aplicar as
// respostas vencidas do gateway. Todo teste que observa o ingresso pendente o segura logo após a
// compra (adiar) e só antecipa a resposta quando quer ver o resultado (antecipar).
const adiar = (ticketId) =>
  pool.query("UPDATE ingressos SET gateway_resolve_em = now() + interval '1 hour' WHERE id = $1", [ticketId]);
const antecipar = (ticketId) =>
  pool.query('UPDATE ingressos SET gateway_resolve_em = now() WHERE id = $1', [ticketId]);

// Chamada à API de parceiros. `chave` troca o cabeçalho X-Api-Key (undefined = chave certa,
// null = sem cabeçalho); `corpo` é objeto (vira JSON) ou texto cru; `tipo` troca o Content-Type.
async function api(metodo, caminho, { chave, corpo, tipo = 'application/json' } = {}) {
  const headers = {};
  if (chave !== null) headers['x-api-key'] = chave ?? CHAVE_PARCEIRO;
  let body;
  if (corpo !== undefined) {
    body = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
    if (tipo) headers['content-type'] = tipo;
  }
  const r = await fetch(`${base}/api/partner${caminho}`, { method: metodo, headers, body });
  const texto = await r.text();
  let json;
  try {
    json = JSON.parse(texto);
  } catch {
    json = undefined;
  }
  return { status: r.status, tipo: r.headers.get('content-type') ?? '', json, texto };
}

test('F05-C01: a chave de parceiro é a documentada', () => {
  assert.equal(CHAVE_PARCEIRO, 'catraca-parceiro-dev');
});

for (const [metodo, caminho] of [
  ['GET', '/events'],
  ['POST', '/events/evt_qualquer/purchases'],
  ['GET', '/tickets/tkt_qualquer'],
]) {
  const corpo = metodo === 'POST' ? { buyerEmail: 'a@example.com', cardNumber: CARTAO_RAPIDO } : undefined;
  test(`F05-C01: ${metodo} ${caminho} sem chave ou com chave errada responde 401`, async () => {
    for (const chave of [null, 'errada', '', CHAVE_PARCEIRO.toUpperCase()]) {
      const r = await api(metodo, caminho, { chave, corpo });
      assert.equal(r.status, 401, `chave ${JSON.stringify(chave)}`);
      assert.deepEqual(r.json, { error: 'unauthorized' });
      assert.match(r.tipo, /application\/json/);
    }
  });
}

test('F05-C01: corpo inválido sem chave responde 401, não 422', async () => {
  for (const corpo of ['{malformado', '', '[]', { buyerEmail: 'semarroba', cardNumber: '123' }]) {
    for (const chave of [null, 'errada']) {
      const r = await api('POST', '/events/evt_qualquer/purchases', { chave, corpo });
      assert.equal(r.status, 401);
      assert.deepEqual(r.json, { error: 'unauthorized' });
    }
  }
  const semTipo = await api('POST', '/events/evt_qualquer/purchases', { chave: null, corpo: 'x', tipo: null });
  assert.equal(semTipo.status, 401);
});

const CAMPOS_DO_EVENTO = ['availableSeats', 'id', 'name', 'priceCents', 'startsAt'];

test('F05-C02: a listagem traz os campos exatos, com preço em centavos, vagas e início com offset', async () => {
  const nome = `Evento API ${Math.random().toString(36).slice(2, 10)}`;
  const id = await novoEvento({ nome, inicio: '2099-06-15T20:30', lotacao: '2', preco: '100,00' });
  const r = await api('GET', '/events');
  assert.equal(r.status, 200);
  assert.match(r.tipo, /application\/json/);
  assert.ok(Array.isArray(r.json));
  const evento = r.json.find((e) => e.id === id);
  assert.deepEqual(Object.keys(evento).sort(), CAMPOS_DO_EVENTO);
  assert.deepEqual(evento, {
    id,
    name: nome,
    startsAt: '2099-06-15T20:30:00-03:00',
    priceCents: 10000,
    availableSeats: 2,
  });
  assert.ok(Number.isInteger(evento.priceCents) && Number.isInteger(evento.availableSeats));
});

test('F05-C02, X07: rascunho fica fora da listagem; publicado entra', async () => {
  const id = await novoEvento({ lotacao: '4', preco: '12,34' }, { publicar: false });
  const antes = await api('GET', '/events');
  assert.equal(antes.status, 200);
  assert.equal(antes.json.some((e) => e.id === id), false);
  await publicarEvento(base, cookieA, id);
  const depois = await api('GET', '/events');
  const evento = depois.json.find((e) => e.id === id);
  assert.equal(evento.priceCents, 1234);
  assert.equal(evento.availableSeats, 4);
});

test('F05-C02: a listagem vem ordenada por início', async () => {
  const tarde = await novoEvento({ inicio: '2098-12-01T22:00' });
  const cedo = await novoEvento({ inicio: '2098-12-01T08:00' });
  const { json } = await api('GET', '/events');
  const ids = json.map((e) => e.id);
  assert.ok(ids.indexOf(cedo) < ids.indexOf(tarde));
  const inicios = json.map((e) => e.startsAt);
  assert.deepEqual(inicios, [...inicios].sort());
});

const compraValida = (sufixo = '') => ({
  buyerEmail: `parceiro${sufixo}.${Math.random().toString(36).slice(2, 8)}@example.com`,
  cardNumber: CARTAO_RAPIDO,
});
const comprarApi = (eventoId, corpo = compraValida(), opcoes = {}) =>
  api('POST', `/events/${eventoId}/purchases`, { corpo, ...opcoes });
const ingressosDe = async (eventoId) =>
  (await pool.query('SELECT count(*)::int AS n FROM ingressos WHERE evento_id = $1', [eventoId])).rows[0].n;

test('F05-C03: compra válida responde 202 com ticketId, code e status pending, sem esperar o gateway', async () => {
  const id = await novoEvento();
  const antes = Date.now();
  const r = await comprarApi(id, { buyerEmail: 'T1@Example.com', cardNumber: '4000000000000003' });
  assert.ok(Date.now() - antes < 1000);
  assert.equal(r.status, 202);
  await adiar(r.json.ticketId);
  assert.match(r.tipo, /application\/json/);
  assert.deepEqual(Object.keys(r.json).sort(), ['code', 'status', 'ticketId']);
  assert.equal(r.json.status, 'pending');
  const { rows } = await pool.query('SELECT * FROM ingressos WHERE id = $1', [r.json.ticketId]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].evento_id, id);
  assert.equal(rows[0].codigo, r.json.code);
  assert.equal(rows[0].canal, 'api');
  assert.equal(rows[0].comprador_id, null);
  assert.equal(rows[0].comprador_email, 't1@example.com');
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].cartao_final, '0003');
});

test('F05-C04: cada corpo inválido responde 422 invalid_request e não cria ingresso', async () => {
  const id = await novoEvento();
  const ok = compraValida();
  const casos = [
    ['sem buyerEmail', { cardNumber: ok.cardNumber }],
    ['sem cardNumber', { buyerEmail: ok.buyerEmail }],
    ['e-mail sem arroba', { ...ok, buyerEmail: 'semarroba' }],
    ['e-mail sem ponto no domínio', { ...ok, buyerEmail: 'a@b' }],
    ['e-mail com espaço', { ...ok, buyerEmail: 'a b@example.com' }],
    ['e-mail que não é texto', { ...ok, buyerEmail: 42 }],
    ['cartão curto', { ...ok, cardNumber: '123' }],
    ['cartão com letras', { ...ok, cardNumber: '40000000000000ab' }],
    ['cartão que não é texto', { ...ok, cardNumber: 4000000000000001 }],
    ['cartão com 17 dígitos', { ...ok, cardNumber: '40000000000000011' }],
    ['JSON malformado', '{"buyerEmail": '],
    ['corpo vazio', ''],
    ['JSON que é array', []],
    ['JSON que é texto', '"texto"'],
    ['JSON null', 'null'],
    ['objeto vazio', {}],
  ];
  for (const [nome, corpo] of casos) {
    const r = await comprarApi(id, corpo);
    assert.equal(r.status, 422, nome);
    assert.deepEqual(r.json, { error: 'invalid_request' }, nome);
    assert.match(r.tipo, /application\/json/, nome);
  }
  const semTipo = await comprarApi(id, JSON.stringify(ok), { tipo: null });
  assert.equal(semTipo.status, 422);
  const tipoErrado = await comprarApi(id, JSON.stringify(ok), { tipo: 'text/plain' });
  assert.equal(tipoErrado.status, 422);
  const form = await comprarApi(id, `buyerEmail=${ok.buyerEmail}&cardNumber=${ok.cardNumber}`, {
    tipo: 'application/x-www-form-urlencoded',
  });
  assert.equal(form.status, 422);
  assert.equal(await ingressosDe(id), 0);
});

test('F05-C04: o corpo é validado antes do evento (422 num evento inexistente, rascunho ou esgotado)', async () => {
  const rascunho = await novoEvento({}, { publicar: false });
  const esgotado = await novoEvento({ lotacao: '1' });
  assert.equal((await comprarApi(esgotado)).status, 202);
  const invalido = { buyerEmail: 'a@example.com', cardNumber: '123' };
  for (const id of ['evt_inexistente', rascunho, esgotado]) {
    const r = await comprarApi(id, invalido);
    assert.equal(r.status, 422, id);
    assert.deepEqual(r.json, { error: 'invalid_request' });
  }
  const malformado = await comprarApi('evt_inexistente', '{ruim');
  assert.equal(malformado.status, 422);
});

test('F05-C04, X07: evento inexistente ou em rascunho responde 404 event_not_available', async () => {
  const rascunho = await novoEvento({}, { publicar: false });
  for (const id of ['evt_inexistente', rascunho]) {
    const r = await comprarApi(id);
    assert.equal(r.status, 404, id);
    assert.deepEqual(r.json, { error: 'event_not_available' });
  }
  assert.equal(await ingressosDe(rascunho), 0);
});

test('F05-C04: sem vaga responde 409 sold_out e não cria ingresso', async () => {
  const id = await novoEvento({ lotacao: '2' });
  assert.equal((await comprarApi(id)).status, 202);
  assert.equal((await comprarApi(id)).status, 202);
  for (let i = 0; i < 3; i += 1) {
    const r = await comprarApi(id);
    assert.equal(r.status, 409);
    assert.deepEqual(r.json, { error: 'sold_out' });
  }
  assert.equal(await ingressosDe(id), 2);
});

test('F05: erro inesperado nas rotas vira 500 internal_error em JSON', async () => {
  const silencio = console.error;
  console.error = () => {};
  try {
    const r = await comprarApi('%00');
    assert.equal(r.status, 500);
    assert.deepEqual(r.json, { error: 'internal_error' });
  } finally {
    console.error = silencio;
  }
});

const consultar = (ticketId, opcoes) => api('GET', `/tickets/${ticketId}`, opcoes);

test('F05-C06: consulta de ingresso comprado pela API, com os campos exatos', async () => {
  const id = await novoEvento();
  const compra = await comprarApi(id);
  await adiar(compra.json.ticketId);
  const r = await consultar(compra.json.ticketId);
  assert.equal(r.status, 200);
  assert.match(r.tipo, /application\/json/);
  assert.deepEqual(Object.keys(r.json).sort(), ['checkedIn', 'code', 'eventId', 'status', 'ticketId']);
  assert.deepEqual(r.json, {
    ticketId: compra.json.ticketId,
    code: compra.json.code,
    eventId: id,
    status: 'pending',
    checkedIn: false,
  });
});

test('F05-C06: consulta de ingresso comprado na vitrine (id vem do banco, pelo código)', async () => {
  const id = await novoEvento();
  const participante = await criarParticipante(base);
  const compra = await comprarNaVitrine(base, participante.cookie, id, CARTAO_RAPIDO);
  assert.equal(compra.status, 303);
  const { rows } = await pool.query(
    'SELECT id, codigo FROM ingressos WHERE evento_id = $1 AND comprador_email = $2',
    [id, participante.email],
  );
  assert.equal(rows.length, 1);
  await adiar(rows[0].id);
  const r = await consultar(rows[0].id);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, {
    ticketId: rows[0].id,
    code: rows[0].codigo,
    eventId: id,
    status: 'pending',
    checkedIn: false,
  });
});

test('F05-C06: o status é o do banco (confirmed) e checkedIn acompanha checked_in', async () => {
  const id = await novoEvento();
  const { json } = await comprarApi(id);
  assert.equal(await esperarStatus(json.ticketId, 'confirmed'), 'confirmed');
  const confirmado = await consultar(json.ticketId);
  assert.equal(confirmado.json.status, 'confirmed');
  assert.equal(confirmado.json.checkedIn, false);
  await pool.query('UPDATE ingressos SET checked_in = true WHERE id = $1', [json.ticketId]);
  const marcado = await consultar(json.ticketId);
  assert.equal(marcado.json.checkedIn, true);
  assert.equal(marcado.json.status, 'confirmed');
});

test('F05-C06: ingresso inexistente responde 404 ticket_not_found', async () => {
  const r = await consultar('tkt_inexistente');
  assert.equal(r.status, 404);
  assert.deepEqual(r.json, { error: 'ticket_not_found' });
});

// ---- Os dois canais juntos (X08, F05-C05, F05-C07) ----

const CARTAO_RECUSA_LENTA = '4000000000000004';
const vagasNaApi = async (id) => (await api('GET', '/events')).json.find((e) => e.id === id)?.availableSeats;
const paginaDoEvento = async (id, cookie) => (await pegar(base, `/eventos/${id}`, cookie)).text();

test('X08: a compra na vitrine reduz availableSeats na API', async () => {
  const id = await novoEvento({ lotacao: '2' });
  const participante = await criarParticipante(base);
  assert.equal(await vagasNaApi(id), 2);
  const compra = await comprarNaVitrine(base, participante.cookie, id, CARTAO_RAPIDO);
  assert.equal(compra.status, 303);
  assert.equal(await vagasNaApi(id), 1);
});

test('X08: a compra pela API esgota a vitrine, e a recusa do gateway libera a vaga nos dois canais', async () => {
  const id = await novoEvento({ lotacao: '1' });
  const participante = await criarParticipante(base);
  const compra = await comprarApi(id, { buyerEmail: 'lento@example.com', cardNumber: CARTAO_RECUSA_LENTA });
  assert.equal(compra.status, 202);
  await adiar(compra.json.ticketId);

  // Pendente ocupa a vaga: a API e a vitrine veem o evento esgotado.
  assert.equal(await vagasNaApi(id), 0);
  const outra = await comprarApi(id);
  assert.equal(outra.status, 409);
  assert.deepEqual(outra.json, { error: 'sold_out' });
  assert.match(await paginaDoEvento(id, participante.cookie), /Ingressos esgotados/);
  const naVitrine = await comprarNaVitrine(base, participante.cookie, id, CARTAO_RAPIDO);
  assert.equal(naVitrine.status, 409);

  // A recusa libera a vaga nos dois canais.
  await antecipar(compra.json.ticketId);
  assert.equal(await esperarStatus(compra.json.ticketId, 'declined'), 'declined');
  assert.equal((await consultar(compra.json.ticketId)).json.status, 'declined');
  assert.equal(await vagasNaApi(id), 1);
  const pagina = await paginaDoEvento(id, participante.cookie);
  assert.doesNotMatch(pagina, /Ingressos esgotados/);
  assert.match(pagina, /Comprar/);
  const depois = await comprarApi(id);
  assert.equal(depois.status, 202);
});

test('F05-C07: compra pela API com o e-mail de uma conta não aparece em "Meus ingressos"', async () => {
  const id = await novoEvento();
  const participante = await criarParticipante(base);
  const compra = await comprarApi(id, { buyerEmail: participante.email, cardNumber: CARTAO_RAPIDO });
  assert.equal(compra.status, 202);
  const { rows } = await pool.query('SELECT comprador_id, comprador_email FROM ingressos WHERE id = $1', [
    compra.json.ticketId,
  ]);
  assert.equal(rows[0].comprador_id, null);
  assert.equal(rows[0].comprador_email, participante.email);

  const pagina = await pegar(base, '/meus-ingressos', participante.cookie);
  assert.equal(pagina.status, 200);
  assert.doesNotMatch(await pagina.text(), new RegExp(compra.json.code));

  // A compra da vitrine, essa sim, aparece.
  const outro = await novoEvento();
  assert.equal((await comprarNaVitrine(base, participante.cookie, outro, CARTAO_RAPIDO)).status, 303);
  const { rows: meus } = await pool.query(
    'SELECT codigo FROM ingressos WHERE evento_id = $1 AND comprador_id IS NOT NULL',
    [outro],
  );
  const depois = await (await pegar(base, '/meus-ingressos', participante.cookie)).text();
  assert.match(depois, new RegExp(meus[0].codigo));
  assert.doesNotMatch(depois, new RegExp(compra.json.code));
});

const ocupadasNoBanco = async (id) =>
  (
    await pool.query(
      "SELECT count(*)::int AS n FROM ingressos WHERE evento_id = $1 AND status IN ('pending', 'confirmed')",
      [id],
    )
  ).rows[0].n;

const contar = (codigos) => codigos.reduce((m, c) => m.set(c, (m.get(c) ?? 0) + 1), new Map());

test('F05-C05, R07: 30 compras simultâneas pela API em 5 rodadas dão 5 respostas 202 e 25 respostas 409 em cada', async () => {
  for (let rodada = 1; rodada <= 5; rodada += 1) {
    const id = await novoEvento({ lotacao: '5' });
    const respostas = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        comprarApi(id, { buyerEmail: `carga${i}@example.com`, cardNumber: CARTAO_RAPIDO }),
      ),
    );
    const por = contar(respostas.map((r) => r.status));
    assert.equal(por.get(202), 5, `rodada ${rodada}: 202`);
    assert.equal(por.get(409), 25, `rodada ${rodada}: 409`);
    assert.equal(por.size, 2, `rodada ${rodada}: só 202 e 409`);
    for (const r of respostas.filter((x) => x.status === 409)) assert.deepEqual(r.json, { error: 'sold_out' });
    assert.equal(await ingressosDe(id), 5, `rodada ${rodada}: ingressos`);
    assert.equal(await ocupadasNoBanco(id), 5, `rodada ${rodada}: vagas ocupadas`);
    assert.equal(await vagasNaApi(id), 0);
  }
});

test('F05-C05, R07: rajada mista, 15 compras na vitrine e 15 pela API aceitam exatamente 5 no total', async () => {
  const id = await novoEvento({ lotacao: '5' });
  const participantes = await Promise.all(Array.from({ length: 15 }, () => criarParticipante(base)));
  const [vitrine, parceiros] = await Promise.all([
    Promise.all(participantes.map((p) => comprarNaVitrine(base, p.cookie, id, CARTAO_RAPIDO))),
    Promise.all(Array.from({ length: 15 }, () => comprarApi(id))),
  ]);
  const naVitrine = vitrine.filter((r) => r.status === 303).length;
  const naApi = parceiros.filter((r) => r.status === 202).length;
  assert.equal(naVitrine + naApi, 5);
  assert.equal(vitrine.filter((r) => r.status === 409).length, 15 - naVitrine);
  assert.equal(parceiros.filter((r) => r.status === 409).length, 15 - naApi);
  assert.equal(await ingressosDe(id), 5);
  assert.equal(await ocupadasNoBanco(id), 5);
  const { rows } = await pool.query(
    'SELECT canal, count(*)::int AS n FROM ingressos WHERE evento_id = $1 GROUP BY canal',
    [id],
  );
  assert.equal(rows.find((l) => l.canal === 'vitrine')?.n ?? 0, naVitrine);
  assert.equal(rows.find((l) => l.canal === 'api')?.n ?? 0, naApi);
});

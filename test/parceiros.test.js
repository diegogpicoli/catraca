// F05: API de parceiros. Os testes rodam em paralelo com os outros arquivos no mesmo banco:
// nenhum supõe tabela vazia, cada um confere só o que ele mesmo criou.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { CHAVE_PARCEIRO } from '../src/parceiros.js';
import { subirApp, entrarOrganizador, criarEvento, publicarEvento } from './apoio.js';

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

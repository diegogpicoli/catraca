import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { subirApp, entrar, postarForm, pegar } from './apoio.js';
import { SENHA_SEED } from '../src/seed.js';
import { MSG_EVENTO } from '../src/eventos.js';

let app;
let base;
let cookieA;
let cookieB;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrar(base, 'organizador.a@example.com', SENHA_SEED);
  cookieB = await entrar(base, 'organizador.b@example.com', SENHA_SEED);
});

after(async () => {
  await app.fechar();
  await pool.end();
});

const unico = () => Math.random().toString(36).slice(2, 10);
const campos = (extra = {}) => ({
  nome: `Evento criação ${unico()}`,
  inicio: '2099-06-15T20:00',
  local: 'Bar do Zé',
  lotacao: '10',
  preco: '45,50',
  ...extra,
});
const textoDe = (html) => html.replaceAll('&#39;', "'");

test('criar evento: 303 para a gestão, rascunho, e aparece na lista do dono', async () => {
  const c = campos();
  const r = await postarForm(base, '/organizador/eventos', c, cookieA);
  assert.equal(r.status, 303);
  const local = r.headers.get('location');
  assert.match(local, /^\/organizador\/eventos\/evt_[0-9a-f]{16}$/);
  const id = local.split('/').pop();

  const { rows } = await pool.query('SELECT * FROM eventos WHERE id = $1', [id]);
  assert.equal(rows[0].status, 'rascunho');
  assert.equal(rows[0].nome, c.nome);
  assert.equal(rows[0].inicio.toISOString(), '2099-06-15T23:00:00.000Z');
  assert.equal(rows[0].lotacao, 10);
  assert.equal(rows[0].preco_cents, 4550);

  const lista = await (await pegar(base, '/organizador', cookieA)).text();
  assert.ok(lista.includes(c.nome));
  assert.ok(lista.includes('15/06/2099 20:00'));
  assert.ok(lista.includes('<td>rascunho</td>'));
  assert.ok(lista.includes(`href="/organizador/eventos/${id}">Gerenciar</a>`));
  assert.ok(lista.includes('href="/organizador/eventos/novo">Novo evento</a>'));
});

test('a lista de B não mostra o evento de A', async () => {
  const c = campos();
  await postarForm(base, '/organizador/eventos', c, cookieA);
  const listaB = await (await pegar(base, '/organizador', cookieB)).text();
  assert.ok(!listaB.includes(c.nome));
  assert.match(listaB, /<title>Área do organizador<\/title>/);
});

test('organizador sem eventos vê a mensagem de lista vazia', async () => {
  // organizador novo no banco (papel só se muda por SQL): lista vazia garantida
  const email = `org.vazio.${unico()}@example.com`;
  await postarForm(base, '/cadastro', { nome: 'Org Vazio', email, senha: 'x' });
  await pool.query("UPDATE usuarios SET papel = 'organizador' WHERE email = $1", [email]);
  const cookie = await entrar(base, email, 'x');
  const html = await (await pegar(base, '/organizador', cookie)).text();
  assert.ok(html.includes('Você ainda não criou eventos.'));
  assert.ok(!html.includes('<table>'));
});

test('GET /organizador/eventos/novo mostra o formulário com os cinco campos', async () => {
  const r = await pegar(base, '/organizador/eventos/novo', cookieA);
  assert.equal(r.status, 200);
  const html = await r.text();
  for (const nome of ['nome', 'inicio', 'local', 'lotacao', 'preco']) {
    assert.match(html, new RegExp(`name="${nome}"`));
  }
  assert.match(html, /action="\/organizador\/eventos"/);
  assert.match(html, /type="datetime-local"/);
});

const CASOS = [
  ['nome vazio', { nome: '' }, [MSG_EVENTO.nome]],
  ['nome só com espaços', { nome: '   ' }, [MSG_EVENTO.nome]],
  ['inicio vazio', { inicio: '' }, [MSG_EVENTO.inicio]],
  ['inicio inválido', { inicio: 'abc' }, [MSG_EVENTO.inicio]],
  ['inicio no passado', { inicio: '2020-01-01T10:00' }, [MSG_EVENTO.inicioPassado]],
  ['local vazio', { local: '' }, [MSG_EVENTO.local]],
  ['lotação 0', { lotacao: '0' }, [MSG_EVENTO.lotacao]],
  ['lotação 2.5', { lotacao: '2.5' }, [MSG_EVENTO.lotacao]],
  ['lotação abc', { lotacao: 'abc' }, [MSG_EVENTO.lotacao]],
  ['preço 0', { preco: '0' }, [MSG_EVENTO.preco]],
  ['preço -5', { preco: '-5' }, [MSG_EVENTO.preco]],
  ['preço abc', { preco: 'abc' }, [MSG_EVENTO.preco]],
  [
    'cinco campos vazios',
    { nome: '', inicio: '', local: '', lotacao: '', preco: '' },
    [MSG_EVENTO.nome, MSG_EVENTO.inicio, MSG_EVENTO.local, MSG_EVENTO.lotacao, MSG_EVENTO.preco],
  ],
];

for (const [descricao, troca, mensagens] of CASOS) {
  test(`criar com ${descricao}: 422 com a mensagem e nada gravado`, async () => {
    const c = campos(troca);
    const r = await postarForm(base, '/organizador/eventos', c, cookieA);
    assert.equal(r.status, 422);
    const html = textoDe(await r.text());
    for (const m of mensagens) assert.ok(html.includes(`<li>${m}</li>`), m);
    const todas = Object.values(MSG_EVENTO);
    for (const m of todas.filter((m) => !mensagens.includes(m))) assert.ok(!html.includes(m), `sobrou ${m}`);
    // o formulário volta com o que foi digitado
    if (c.nome.trim() !== '') assert.ok(html.includes(`value="${c.nome}"`));
    const { rowCount } = await pool.query('SELECT 1 FROM eventos WHERE nome = $1', [c.nome]);
    assert.equal(rowCount, 0, 'nada foi gravado');
  });
}

test('o nome digitado é escapado ao voltar no formulário com erro', async () => {
  const r = await postarForm(base, '/organizador/eventos', campos({ nome: '"><script>x</script>', local: '' }), cookieA);
  assert.equal(r.status, 422);
  const html = await r.text();
  assert.ok(!html.includes('<script>x</script>'));
  assert.ok(html.includes('&quot;&gt;&lt;script&gt;'));
});

test('visitante e participante não criam nem veem o formulário', async () => {
  const antes = await pool.query('SELECT count(*)::int AS n FROM eventos');
  let r = await postarForm(base, '/organizador/eventos', campos());
  assert.equal(r.status, 303);
  assert.match(r.headers.get('location'), /^\/entrar\?volta=/);
  const p = await entrar(base, 'participante@example.com', SENHA_SEED);
  r = await postarForm(base, '/organizador/eventos', campos(), p);
  assert.equal(r.status, 403);
  r = await pegar(base, '/organizador/eventos/novo', p);
  assert.equal(r.status, 403);
  const depois = await pool.query('SELECT count(*)::int AS n FROM eventos');
  assert.ok(depois.rows[0].n >= antes.rows[0].n);
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { subirApp, entrar, postarForm, pegar } from './apoio.js';
import { SENHA_SEED } from '../src/seed.js';
import { MSG_EVENTO } from '../src/eventos.js';
import { registrarSecao } from '../src/gestao.js';

let app;
let base;
let cookieA;
let cookieB;
let cookieP;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrar(base, 'organizador.a@example.com', SENHA_SEED);
  cookieB = await entrar(base, 'organizador.b@example.com', SENHA_SEED);
  cookieP = await entrar(base, 'participante@example.com', SENHA_SEED);
});

after(async () => {
  await app.fechar();
  await pool.end();
});

const unico = () => Math.random().toString(36).slice(2, 10);
const campos = (extra = {}) => ({
  nome: `Evento gestão ${unico()}`,
  inicio: '2099-06-15T20:00',
  local: `Local ${unico()}`,
  lotacao: '10',
  preco: '45,50',
  ...extra,
});
async function criar(cookie = cookieA, extra = {}) {
  const c = campos(extra);
  const r = await postarForm(base, '/organizador/eventos', c, cookie);
  assert.equal(r.status, 303);
  return { ...c, id: r.headers.get('location').split('/').pop() };
}
const gestao = (id, cookie = cookieA) => pegar(base, `/organizador/eventos/${id}`, cookie);
const linha = (id) => pool.query('SELECT * FROM eventos WHERE id = $1', [id]).then((r) => r.rows[0]);

test('a página de gestão mostra dados, status, edição preenchida e o botão Publicar', async () => {
  const e = await criar();
  const r = await gestao(e.id);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes(`<title>${e.nome}</title>`));
  assert.ok(html.includes(`<h1>${e.nome}</h1>`));
  assert.ok(html.includes('Status: rascunho'));
  assert.ok(html.includes('15/06/2099 20:00'));
  assert.ok(html.includes(e.local));
  assert.ok(html.includes('Lotação: 10'));
  assert.ok(html.includes('R$ 45,50'));
  assert.match(html, new RegExp(`action="/organizador/eventos/${e.id}/editar"`));
  assert.ok(html.includes(`name="nome" value="${e.nome}"`));
  assert.ok(html.includes('name="inicio" value="2099-06-15T20:00"'));
  assert.ok(html.includes('name="lotacao" value="10"'));
  assert.ok(html.includes('name="preco" value="45,50"'));
  assert.match(html, new RegExp(`action="/organizador/eventos/${e.id}/publicar"`));
  assert.ok(html.includes('<button type="submit">Publicar</button>'));
  assert.ok(!html.includes('Evento publicado na vitrine.'));
});

test('preço de milhar aparece formatado na página e sem ponto no campo de edição', async () => {
  const e = await criar(cookieA, { preco: '1234,5' });
  const html = await (await gestao(e.id)).text();
  assert.ok(html.includes('R$ 1.234,50'));
  assert.ok(html.includes('name="preco" value="1234,50"'));
});

test('as seções saem em ordem: dados, edição, publicação', async () => {
  const e = await criar();
  const html = await (await gestao(e.id)).text();
  const i = ['id="dados"', 'id="edicao"', 'id="publicacao"'].map((s) => html.indexOf(s));
  assert.ok(i[0] >= 0 && i[0] < i[1] && i[1] < i[2], String(i));
});

test('registrarSecao: seções de outras features entram na ordem pedida', async () => {
  registrarSecao(60, () => '<p>SECAO-60</p>');
  registrarSecao(40, async () => '<p>SECAO-40</p>');
  registrarSecao(25, () => '<p>SECAO-25</p>');
  // As seções são do módulo desta app (mesmo processo): uma gestão qualquer já as traz.
  const e = await criar();
  const html = await (await gestao(e.id)).text();
  const pos = (s) => html.indexOf(s);
  assert.ok(pos('id="edicao"') < pos('SECAO-25') && pos('SECAO-25') < pos('id="publicacao"'));
  assert.ok(pos('id="publicacao"') < pos('SECAO-40') && pos('SECAO-40') < pos('SECAO-60'));
});

test('editar: 303 e a página mostra os valores novos', async () => {
  const e = await criar();
  const novo = campos({ inicio: '2099-07-01T09:30', lotacao: '12', preco: '60' });
  const r = await postarForm(base, `/organizador/eventos/${e.id}/editar`, novo, cookieA);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), `/organizador/eventos/${e.id}`);
  const html = await (await gestao(e.id)).text();
  assert.ok(html.includes(`<h1>${novo.nome}</h1>`));
  assert.ok(html.includes(novo.local));
  assert.ok(html.includes('01/07/2099 09:30'));
  assert.ok(html.includes('Lotação: 12'));
  assert.ok(html.includes('R$ 60,00'));
  assert.ok(html.includes('name="preco" value="60,00"'));
  assert.ok(!html.includes(e.nome));
});

const CASOS = [
  ['nome vazio', { nome: '' }, MSG_EVENTO.nome],
  ['início vazio', { inicio: '' }, MSG_EVENTO.inicio],
  ['início inválido', { inicio: 'abc' }, MSG_EVENTO.inicio],
  ['início no passado', { inicio: '2020-01-01T10:00' }, MSG_EVENTO.inicioPassado],
  ['local vazio', { local: '' }, MSG_EVENTO.local],
  ['lotação 0', { lotacao: '0' }, MSG_EVENTO.lotacao],
  ['lotação 2.5', { lotacao: '2.5' }, MSG_EVENTO.lotacao],
  ['lotação abc', { lotacao: 'abc' }, MSG_EVENTO.lotacao],
  ['preço 0', { preco: '0' }, MSG_EVENTO.preco],
  ['preço -5', { preco: '-5' }, MSG_EVENTO.preco],
  ['preço abc', { preco: 'abc' }, MSG_EVENTO.preco],
];
for (const [descricao, troca, mensagem] of CASOS) {
  test(`editar com ${descricao}: 422 com a mensagem, valores digitados e nada alterado`, async () => {
    const e = await criar();
    const tentativa = campos({ nome: `Tentativa ${unico()}`, ...troca });
    const r = await postarForm(base, `/organizador/eventos/${e.id}/editar`, tentativa, cookieA);
    assert.equal(r.status, 422);
    const html = (await r.text()).replaceAll('&#39;', "'");
    assert.ok(html.includes(`<li>${mensagem}</li>`), mensagem);
    assert.ok(html.includes('<h1>' + e.nome + '</h1>'), 'dados continuam os atuais');
    if (tentativa.nome !== '') assert.ok(html.includes(`name="nome" value="${tentativa.nome}"`));
    const no = await linha(e.id);
    assert.equal(no.nome, e.nome);
    assert.equal(no.inicio.toISOString(), '2099-06-15T23:00:00.000Z');
    assert.equal(no.lotacao, 10);
    assert.equal(no.preco_cents, 4550);
  });
}

test('editar com tudo vazio mostra as cinco mensagens juntas', async () => {
  const e = await criar();
  const r = await postarForm(
    base,
    `/organizador/eventos/${e.id}/editar`,
    { nome: '', inicio: '', local: '', lotacao: '', preco: '' },
    cookieA,
  );
  assert.equal(r.status, 422);
  const html = (await r.text()).replaceAll('&#39;', "'");
  for (const m of [MSG_EVENTO.nome, MSG_EVENTO.inicio, MSG_EVENTO.local, MSG_EVENTO.lotacao, MSG_EVENTO.preco]) {
    assert.ok(html.includes(`<li>${m}</li>`), m);
  }
});

test('publicar: 303 para a gestão, Status: publicado e a seção de publicação muda', async () => {
  const e = await criar();
  const r = await postarForm(base, `/organizador/eventos/${e.id}/publicar`, {}, cookieA);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), `/organizador/eventos/${e.id}`);
  const html = await (await gestao(e.id)).text();
  assert.ok(html.includes('Status: publicado'));
  assert.ok(html.includes('Evento publicado na vitrine.'));
  assert.ok(!html.includes('<button type="submit">Publicar</button>'));
  // publicar de novo não quebra nem muda nada
  const de_novo = await postarForm(base, `/organizador/eventos/${e.id}/publicar`, {}, cookieA);
  assert.equal(de_novo.status, 303);
  assert.equal((await linha(e.id)).status, 'publicado');
});

test('aumentar a lotação de evento publicado e de rascunho é aceito', async () => {
  const pub = await criar();
  await postarForm(base, `/organizador/eventos/${pub.id}/publicar`, {}, cookieA);
  let r = await postarForm(base, `/organizador/eventos/${pub.id}/editar`, { ...pub, lotacao: '20' }, cookieA);
  assert.equal(r.status, 303);
  assert.ok((await (await gestao(pub.id)).text()).includes('Lotação: 20'));
  const no = await linha(pub.id);
  assert.equal(no.lotacao, 20);
  assert.equal(no.status, 'publicado');

  const rasc = await criar();
  r = await postarForm(base, `/organizador/eventos/${rasc.id}/editar`, { ...rasc, lotacao: '15' }, cookieA);
  assert.equal(r.status, 303);
  assert.ok((await (await gestao(rasc.id)).text()).includes('Lotação: 15'));
});

test('organizador B recebe 404 sem dados no GET, na edição e na publicação; o evento fica igual', async () => {
  const e = await criar();
  const antes = await linha(e.id);
  const semDados = async (r) => {
    assert.equal(r.status, 404);
    const html = await r.text();
    assert.ok(html.includes('<title>Evento não encontrado</title>'));
    assert.ok(html.includes('Evento não encontrado.'));
    for (const dado of [e.nome, e.local, '15/06/2099', 'R$ 45,50', 'Lotação', 'rascunho', e.id]) {
      assert.ok(!html.includes(dado), `vazou ${dado}`);
    }
  };
  await semDados(await gestao(e.id, cookieB));
  await semDados(
    await postarForm(base, `/organizador/eventos/${e.id}/editar`, campos({ nome: 'Invadido' }), cookieB),
  );
  await semDados(await postarForm(base, `/organizador/eventos/${e.id}/publicar`, {}, cookieB));
  assert.deepEqual(await linha(e.id), antes);
});

test('evento inexistente dá o mesmo 404 que o de outro organizador', async () => {
  const e = await criar();
  const deOutro = await gestao(e.id, cookieB);
  const inexistente = await gestao('evt_0000000000000000', cookieB);
  assert.equal(inexistente.status, 404);
  const norm = (h) => h.replace(/\s+/g, ' ');
  assert.equal(norm(await inexistente.text()), norm(await deOutro.text()));
});

test('visitante vai para a entrada e participante recebe 403, sem dados, no GET e no publicar', async () => {
  const e = await criar();
  for (const [metodo, caminho] of [
    ['GET', `/organizador/eventos/${e.id}`],
    ['POST', `/organizador/eventos/${e.id}/publicar`],
    ['POST', `/organizador/eventos/${e.id}/editar`],
  ]) {
    const chamar = (cookie) =>
      metodo === 'GET' ? pegar(base, caminho, cookie) : postarForm(base, caminho, campos(), cookie);
    const visitante = await chamar(undefined);
    assert.equal(visitante.status, 303, caminho);
    assert.match(visitante.headers.get('location'), /^\/entrar\?volta=/);
    const participante = await chamar(cookieP);
    assert.equal(participante.status, 403, caminho);
    const html = await participante.text();
    assert.ok(html.includes('Acesso negado: esta área é só para organizadores.'));
    assert.ok(!html.includes(e.nome));
  }
  assert.equal((await linha(e.id)).status, 'rascunho');
});

test('nome e local com HTML são escapados na página de gestão', async () => {
  const e = await criar(cookieA, { nome: '<b>Ousado</b> & cia', local: '<i>aqui</i>' });
  const html = await (await gestao(e.id)).text();
  assert.ok(!html.includes('<b>Ousado</b>'));
  assert.ok(html.includes('&lt;b&gt;Ousado&lt;/b&gt; &amp; cia'));
  assert.ok(html.includes('&lt;i&gt;aqui&lt;/i&gt;'));
});

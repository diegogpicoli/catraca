import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { subirApp, entrar, postarForm, pegar } from './apoio.js';
import { SENHA_SEED } from '../src/seed.js';

let app;
let base;
let cookieA;
let cookieP;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrar(base, 'organizador.a@example.com', SENHA_SEED);
  cookieP = await entrar(base, 'participante@example.com', SENHA_SEED);
});

after(async () => {
  await app.fechar();
  await pool.end();
});

const unico = () => Math.random().toString(36).slice(2, 10);
async function criar(extra = {}) {
  const c = {
    nome: `Evento vitrine ${unico()}`,
    inicio: '2099-06-15T20:00',
    local: `Bar ${unico()}`,
    lotacao: '10',
    preco: '45,50',
    ...extra,
  };
  const r = await postarForm(base, '/organizador/eventos', c, cookieA);
  assert.equal(r.status, 303);
  return { ...c, id: r.headers.get('location').split('/').pop() };
}
const publicar = (id) => postarForm(base, `/organizador/eventos/${id}/publicar`, {}, cookieA);

test('GET / continua com título Catraca e navegação, para visitante', async () => {
  const r = await pegar(base, '/');
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<title>Catraca<\/title>/);
  assert.match(html, /<h1>Catraca<\/h1>/);
  for (const rotulo of ['Vitrine', 'Entrar', 'Meus ingressos', 'Área do organizador']) {
    assert.ok(html.includes(rotulo), rotulo);
  }
});

test('rascunho fica fora da vitrine e de /eventos/:id (404 com Evento não encontrado.)', async () => {
  const e = await criar();
  const vitrine = await (await pegar(base, '/')).text();
  assert.ok(!vitrine.includes(e.nome));
  const r = await pegar(base, `/eventos/${e.id}`);
  assert.equal(r.status, 404);
  const html = await r.text();
  assert.ok(html.includes('Evento não encontrado.'));
  assert.ok(!html.includes(e.nome));
});

test('publicado aparece na vitrine para o visitante, com nome, data, local e preço, e em /eventos/:id', async () => {
  const e = await criar();
  await publicar(e.id);
  const vitrine = await (await pegar(base, '/')).text();
  assert.ok(vitrine.includes(`<a href="/eventos/${e.id}">${e.nome}</a>`));
  const item = vitrine.slice(vitrine.indexOf(`/eventos/${e.id}`));
  const bloco = item.slice(0, item.indexOf('</li>'));
  for (const dado of ['15/06/2099 20:00', e.local, 'R$ 45,50']) assert.ok(bloco.includes(dado), dado);

  const r = await pegar(base, `/eventos/${e.id}`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.ok(html.includes(`<h1>${e.nome}</h1>`));
  for (const dado of ['15/06/2099 20:00', e.local, 'R$ 45,50']) assert.ok(html.includes(dado), dado);
});

test('visitante e usuários logados veem o mesmo evento publicado', async () => {
  const e = await criar();
  await publicar(e.id);
  for (const cookie of [undefined, cookieP, cookieA]) {
    const vitrine = await (await pegar(base, '/', cookie)).text();
    assert.ok(vitrine.includes(e.nome));
    assert.equal((await pegar(base, `/eventos/${e.id}`, cookie)).status, 200);
  }
});

test('evento cancelado ou inexistente: 404 em /eventos/:id e fora da vitrine', async () => {
  const e = await criar();
  await publicar(e.id);
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [e.id]);
  assert.ok(!(await (await pegar(base, '/')).text()).includes(e.nome));
  assert.equal((await pegar(base, `/eventos/${e.id}`)).status, 404);
  assert.equal((await pegar(base, '/eventos/evt_0000000000000000')).status, 404);
});

test('vitrine lista por data de início e escapa o HTML do nome', async () => {
  const marca = unico();
  const depois = await criar({ nome: `Depois ${marca}`, inicio: '2099-09-01T10:00' });
  const antes = await criar({ nome: `<b>Antes</b> ${marca}`, inicio: '2099-08-01T10:00' });
  await publicar(depois.id);
  await publicar(antes.id);
  const html = await (await pegar(base, '/')).text();
  assert.ok(html.includes(`&lt;b&gt;Antes&lt;/b&gt; ${marca}`));
  assert.ok(!html.includes(`<b>Antes</b>`));
  assert.ok(html.indexOf(`Antes&lt;/b&gt; ${marca}`) < html.indexOf(`Depois ${marca}`));
});

test('edição de evento publicado aparece na vitrine; aumento de lotação mantém na vitrine', async () => {
  const e = await criar();
  await publicar(e.id);
  const r = await postarForm(
    base,
    `/organizador/eventos/${e.id}/editar`,
    { ...e, nome: `${e.nome} editado`, lotacao: '30', preco: '50' },
    cookieA,
  );
  assert.equal(r.status, 303);
  const html = await (await pegar(base, `/eventos/${e.id}`)).text();
  assert.ok(html.includes(`${e.nome} editado`));
  assert.ok(html.includes('R$ 50,00'));
  assert.ok((await (await pegar(base, '/')).text()).includes(`${e.nome} editado`));
});

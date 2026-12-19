import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { criarApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear, SENHA_SEED } from '../src/seed.js';

let servidor;
let base;

before(async () => {
  await migrar();
  await semear();
  servidor = criarApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((r) => servidor.close(r));
  await pool.end();
});

const post = (caminho, campos, cookie) =>
  fetch(`${base}${caminho}`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie } : {}),
    },
    body: new URLSearchParams(campos),
  });

const get = (caminho, cookie) =>
  fetch(`${base}${caminho}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });

const sessaoDe = (r) => r.headers.getSetCookie().find((c) => c.startsWith('catraca_sessao='));
const cookieDe = (r) => sessaoDe(r).split(';')[0];

const CONTAS = [
  ['organizador.a@example.com', 'Organizador A (organizador)', '/organizador'],
  ['organizador.b@example.com', 'Organizador B (organizador)', '/organizador'],
  ['participante@example.com', 'Participante (participante)', '/'],
];

for (const [email, rotulo, destino] of CONTAS) {
  test(`entrada certa de ${email}: 303 para ${destino} e a página mostra ${rotulo}`, async () => {
    const r = await post('/entrar', { email, senha: SENHA_SEED });
    assert.equal(r.status, 303);
    assert.equal(r.headers.get('location'), destino);
    const cookie = sessaoDe(r);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Lax/i);
    const html = await (await get('/', cookieDe(r))).text();
    assert.ok(html.includes(rotulo), rotulo);
    assert.ok(html.includes('Sair'));
  });

  test(`entrada errada de ${email}: 401, mensagem e sem cookie`, async () => {
    const r = await post('/entrar', { email, senha: 'errada' });
    assert.equal(r.status, 401);
    assert.equal(sessaoDe(r), undefined);
    assert.ok((await r.text()).includes('E-mail ou senha incorretos.'));
  });
}

test('e-mail inexistente: 401 com a mesma mensagem e sem cookie', async () => {
  const r = await post('/entrar', { email: `nao.existe.${Date.now()}@example.com`, senha: 'x' });
  assert.equal(r.status, 401);
  assert.equal(sessaoDe(r), undefined);
  assert.ok((await r.text()).includes('E-mail ou senha incorretos.'));
});

test('o e-mail da entrada é normalizado (caixa e espaços)', async () => {
  const r = await post('/entrar', { email: '  Participante@Example.COM ', senha: SENHA_SEED });
  assert.equal(r.status, 303);
});

test('GET /entrar mostra o formulário com email, senha e o campo oculto volta', async () => {
  const html = await (await get('/entrar?volta=/organizador/eventos')).text();
  assert.ok(html.includes('Entrar'));
  assert.match(html, /name="email"/);
  assert.match(html, /type="password"[^>]*name="senha"/);
  assert.match(html, /type="hidden" name="volta" value="\/organizador\/eventos"/);
  const externo = await (await get('/entrar?volta=//exemplo.com')).text();
  assert.doesNotMatch(externo, /exemplo\.com/);
});

test('saída apaga a sessão: o cookie antigo vale como visitante', async () => {
  const entrada = await post('/entrar', { email: 'participante@example.com', senha: SENHA_SEED });
  const cookie = cookieDe(entrada);
  assert.ok((await (await get('/', cookie)).text()).includes('Participante (participante)'));

  const saida = await post('/sair', {}, cookie);
  assert.equal(saida.status, 303);
  assert.equal(saida.headers.get('location'), '/');
  assert.match(sessaoDe(saida), /^catraca_sessao=;/);
  assert.match(sessaoDe(saida), /Expires=Thu, 01 Jan 1970/);

  const html = await (await get('/', cookie)).text();
  assert.ok(!html.includes('Sair'));
  assert.ok(html.includes('Entrar'));
  assert.equal((await get('/organizador', cookie)).status, 303);
  const token = cookie.split('=')[1];
  const { rowCount } = await pool.query(
    "SELECT 1 FROM sessoes WHERE id = encode(sha256($1::bytea), 'hex')",
    [token],
  );
  assert.equal(rowCount, 0);
});

test('sair sem sessão também responde 303 para /', async () => {
  const r = await post('/sair', {});
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), '/');
});

test('volta interna é seguida; volta externa é ignorada e vai para o padrão do papel', async () => {
  const org = { email: 'organizador.a@example.com', senha: SENHA_SEED };
  const interna = await post('/entrar', { ...org, volta: '/' });
  assert.equal(interna.headers.get('location'), '/');
  const profunda = await post('/entrar', { ...org, volta: '/organizador/eventos?x=1' });
  assert.equal(profunda.headers.get('location'), '/organizador/eventos?x=1');
  for (const ruim of ['//exemplo.com', 'https://exemplo.com', '/\\exemplo.com', '']) {
    const r = await post('/entrar', { ...org, volta: ruim });
    assert.equal(r.status, 303, ruim);
    assert.equal(r.headers.get('location'), '/organizador', ruim);
  }
  const part = await post('/entrar', {
    email: 'participante@example.com',
    senha: SENHA_SEED,
    volta: '//exemplo.com',
  });
  assert.equal(part.headers.get('location'), '/');
});

test('o redirecionamento do visitante volta depois da entrada', async () => {
  const r = await get('/organizador/eventos/evt_x');
  const destino = r.headers.get('location');
  assert.equal(destino, '/entrar?volta=%2Forganizador%2Feventos%2Fevt_x');
  const volta = new URL(destino, base).searchParams.get('volta');
  const entrada = await post('/entrar', {
    email: 'organizador.a@example.com',
    senha: SENHA_SEED,
    volta,
  });
  assert.equal(entrada.headers.get('location'), '/organizador/eventos/evt_x');
});

test('o volta se mantém no formulário depois de credenciais erradas', async () => {
  const r = await post('/entrar', {
    email: 'participante@example.com',
    senha: 'x',
    volta: '/organizador',
  });
  assert.equal(r.status, 401);
  assert.match(await r.text(), /name="volta" value="\/organizador"/);
});

test('entrar de novo encerra a sessão anterior', async () => {
  const a = cookieDe(await post('/entrar', { email: 'participante@example.com', senha: SENHA_SEED }));
  const b = cookieDe(
    await post('/entrar', { email: 'participante@example.com', senha: SENHA_SEED }, a),
  );
  assert.notEqual(a, b);
  assert.ok(!(await (await get('/', a)).text()).includes('Sair'));
  assert.ok((await (await get('/', b)).text()).includes('Sair'));
});

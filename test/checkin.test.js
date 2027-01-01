import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { SENHA_SEED } from '../src/seed.js';
import { criarEvento, publicarEvento } from '../src/eventos.js';
import { comprar } from '../src/compras.js';
import { MSG_CHECKIN, registrarCheckin } from '../src/checkin.js';
import { subirApp, entrar, postarForm, pegar } from './apoio.js';

let app;
let base;
let organizadorId;
let cookieA;
let cookieB;
let cookieP;

before(async () => {
  app = await subirApp();
  base = app.base;
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  organizadorId = rows[0].id;
  cookieA = await entrar(base, 'organizador.a@example.com', SENHA_SEED);
  cookieB = await entrar(base, 'organizador.b@example.com', SENHA_SEED);
  cookieP = await entrar(base, 'participante@example.com', SENHA_SEED);
});

after(async () => {
  await app.fechar();
  await pool.end();
});

// Cada teste cria os próprios eventos e ingressos e só confere o que criou (os arquivos rodam em
// paralelo no mesmo banco). Cartão aprovado lento: o gateway nunca resolve durante o teste.
const CARTAO = '4111111111110003';

async function novoEvento({ lotacao = 10 } = {}) {
  const evento = await criarEvento(organizadorId, {
    nome: 'Evento de check-in',
    inicio: new Date('2099-01-01T12:00:00Z'),
    local: 'Local',
    lotacao,
    precoCents: 5000,
  });
  return publicarEvento(evento.id, organizadorId);
}

// Compra um ingresso e o põe no status pedido, direto no banco. Devolve a linha de ingressos.
// A resposta do gateway é adiada em 1 hora: os arquivos de teste rodam em paralelo no mesmo banco,
// e o processarRespostas() de outro deles não pode mudar o status de um ingresso deste teste.
async function novoIngresso(eventoId, status = 'confirmed', { canal = 'vitrine', checkedIn = false } = {}) {
  const { ingresso } = await comprar({
    eventoId,
    compradorEmail: 'comprador@example.com',
    canal,
    cartao: CARTAO,
  });
  const { rows } = await pool.query(
    `UPDATE ingressos
        SET status = $2, checked_in = $3, gateway_resolve_em = now() + interval '1 hour'
      WHERE id = $1 RETURNING *`,
    [ingresso.id, status, checkedIn],
  );
  return rows[0];
}

const cancelarNoBanco = (eventoId) =>
  pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [eventoId]);
const estado = async (id) =>
  (await pool.query('SELECT status, checked_in FROM ingressos WHERE id = $1', [id])).rows[0];

test('as cinco mensagens de R10, sem ponto final', () => {
  assert.deepEqual(
    { ...MSG_CHECKIN },
    {
      invalido: 'Ingresso inválido para este evento',
      cancelado: 'Evento cancelado',
      naoConfirmado: 'Ingresso não confirmado',
      jaUtilizado: 'Ingresso já utilizado',
      liberada: 'Entrada liberada',
    },
  );
});

test('Entrada liberada grava checked_in e mantém o ingresso confirmado; o segundo envio é Ingresso já utilizado', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Entrada liberada');
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Ingresso já utilizado');
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
});

test('código inexistente, vazio ou de outro evento: Ingresso inválido para este evento, sem gravar', async () => {
  const evento = await novoEvento();
  const outro = await novoEvento();
  const doOutro = await novoIngresso(outro.id);
  for (const codigo of ['ZZZZZZZZ', '', '   ', undefined, null, doOutro.codigo]) {
    assert.equal(
      await registrarCheckin(evento.id, codigo),
      'Ingresso inválido para este evento',
      String(codigo),
    );
  }
  assert.equal((await estado(doOutro.id)).checked_in, false);
});

test('Ingresso não confirmado para pending, declined, cancelled e refunded, sem gravar', async () => {
  const evento = await novoEvento();
  for (const status of ['pending', 'declined', 'cancelled', 'refunded']) {
    const ingresso = await novoIngresso(evento.id, status);
    assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Ingresso não confirmado', status);
    assert.deepEqual(await estado(ingresso.id), { status, checked_in: false }, status);
  }
});

test('evento cancelado: Evento cancelado para os ingressos do próprio evento, sem gravar', async () => {
  const evento = await novoEvento();
  const confirmado = await novoIngresso(evento.id, 'confirmed');
  const pendente = await novoIngresso(evento.id, 'pending');
  const usado = await novoIngresso(evento.id, 'confirmed', { checkedIn: true });
  await cancelarNoBanco(evento.id);
  for (const ingresso of [confirmado, pendente, usado]) {
    assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Evento cancelado');
  }
  assert.equal((await estado(confirmado.id)).checked_in, false);
  assert.equal((await estado(pendente.id)).checked_in, false);
});

test('a ordem de R10: inválido vem antes de cancelado, cancelado antes de não confirmado e de já utilizado', async () => {
  const evento = await novoEvento();
  const outro = await novoEvento();
  const doOutro = await novoIngresso(outro.id);
  const usado = await novoIngresso(evento.id, 'confirmed', { checkedIn: true });
  const pendente = await novoIngresso(evento.id, 'pending');

  // Evento ativo: não confirmado vem antes de já utilizado.
  const pendenteUsado = await novoIngresso(evento.id, 'pending', { checkedIn: true });
  assert.equal(await registrarCheckin(evento.id, pendenteUsado.codigo), 'Ingresso não confirmado');
  assert.equal(await registrarCheckin(evento.id, usado.codigo), 'Ingresso já utilizado');

  await cancelarNoBanco(evento.id);
  assert.equal(await registrarCheckin(evento.id, doOutro.codigo), 'Ingresso inválido para este evento');
  assert.equal(await registrarCheckin(evento.id, 'ZZZZZZZZ'), 'Ingresso inválido para este evento');
  assert.equal(await registrarCheckin(evento.id, ''), 'Ingresso inválido para este evento');
  assert.equal(await registrarCheckin(evento.id, pendente.codigo), 'Evento cancelado');
  assert.equal(await registrarCheckin(evento.id, usado.codigo), 'Evento cancelado');
  assert.equal(await registrarCheckin(evento.id, pendenteUsado.codigo), 'Evento cancelado');
  assert.equal((await estado(doOutro.id)).checked_in, false);
});

test('código em minúsculas e com espaços nas pontas é aceito', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  assert.equal(
    await registrarCheckin(evento.id, `  ${ingresso.codigo.toLowerCase()}\t`),
    'Entrada liberada',
  );
  assert.equal((await estado(ingresso.id)).checked_in, true);
});

test('10 check-ins simultâneos do mesmo código dão exatamente uma Entrada liberada', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  const mensagens = await Promise.all(
    Array.from({ length: 10 }, () => registrarCheckin(evento.id, ingresso.codigo)),
  );
  assert.equal(mensagens.filter((m) => m === 'Entrada liberada').length, 1);
  assert.equal(mensagens.filter((m) => m === 'Ingresso já utilizado').length, 9);
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
});

test('check-ins simultâneos de ingressos diferentes liberam todos', async () => {
  const evento = await novoEvento();
  const ingressos = await Promise.all(Array.from({ length: 5 }, () => novoIngresso(evento.id)));
  const mensagens = await Promise.all(ingressos.map((i) => registrarCheckin(evento.id, i.codigo)));
  assert.deepEqual(mensagens, Array(5).fill('Entrada liberada'));
});

test('ingresso do canal api passa como o da vitrine', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id, 'confirmed', { canal: 'api' });
  assert.equal(ingresso.canal, 'api');
  assert.equal(ingresso.comprador_id, null);
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Entrada liberada');
  assert.equal(await registrarCheckin(evento.id, ingresso.codigo), 'Ingresso já utilizado');
});

// ---- Pela rota: POST /organizador/eventos/:id/checkin ----

const enviar = (eventoId, codigo, cookie = cookieA) =>
  postarForm(base, `/organizador/eventos/${eventoId}/checkin`, { codigo }, cookie);

// Mensagem de R10 em <p id="resultado-checkin">, ou null se a página não a tem.
const mensagemDaPagina = (html) => html.match(/<p id="resultado-checkin">([^<]*)<\/p>/)?.[1] ?? null;

test('a página de gestão tem a seção Check-in com o campo do código e o botão, e ainda as de F03', async () => {
  const evento = await novoEvento();
  const r = await pegar(base, `/organizador/eventos/${evento.id}`, cookieA);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /<h2>Check-in<\/h2>/);
  assert.match(html, new RegExp(`<form method="post" action="/organizador/eventos/${evento.id}/checkin">`));
  assert.match(html, /<input type="text" name="codigo"/);
  assert.match(html, /<button type="submit">Registrar entrada<\/button>/);
  assert.equal(mensagemDaPagina(html), null);
  // vem depois das seções de F03 (dados, edição, publicação)
  assert.ok(html.indexOf('id="publicacao"') < html.indexOf('id="checkin"'));
});

test('a seção Check-in aparece também em evento rascunho e cancelado', async () => {
  const evento = await novoEvento();
  await cancelarNoBanco(evento.id);
  const html = await (await pegar(base, `/organizador/eventos/${evento.id}`, cookieA)).text();
  assert.match(html, /<h2>Check-in<\/h2>/);
  assert.ok(html.includes('Registrar entrada'));
});

test('pela rota: Entrada liberada na primeira vez, Ingresso já utilizado na segunda, na própria página de gestão', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  const r1 = await enviar(evento.id, ingresso.codigo);
  assert.equal(r1.status, 200);
  const html1 = await r1.text();
  assert.equal(mensagemDaPagina(html1), 'Entrada liberada');
  assert.ok(html1.includes('<h1>Evento de check-in</h1>'), 'é a página de gestão do evento');
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
  const r2 = await enviar(evento.id, ingresso.codigo);
  assert.equal(r2.status, 200);
  assert.equal(mensagemDaPagina(await r2.text()), 'Ingresso já utilizado');
});

test('pela rota: as cinco mensagens exatas, sem ponto final', async () => {
  const evento = await novoEvento();
  const outro = await novoEvento();
  const doOutro = await novoIngresso(outro.id);
  const pendente = await novoIngresso(evento.id, 'pending');
  const usado = await novoIngresso(evento.id, 'confirmed', { checkedIn: true });
  const confirmado = await novoIngresso(evento.id);
  const mensagem = async (e, codigo) => mensagemDaPagina(await (await enviar(e.id, codigo)).text());
  assert.equal(await mensagem(evento, 'ZZZZZZZZ'), 'Ingresso inválido para este evento');
  assert.equal(await mensagem(evento, ''), 'Ingresso inválido para este evento');
  assert.equal(await mensagem(evento, doOutro.codigo), 'Ingresso inválido para este evento');
  assert.equal(await mensagem(evento, pendente.codigo), 'Ingresso não confirmado');
  assert.equal(await mensagem(evento, usado.codigo), 'Ingresso já utilizado');
  assert.equal(await mensagem(evento, confirmado.codigo), 'Entrada liberada');
  await cancelarNoBanco(evento.id);
  assert.equal(await mensagem(evento, pendente.codigo), 'Evento cancelado');
  assert.equal(await mensagem(evento, doOutro.codigo), 'Ingresso inválido para este evento');
  assert.equal((await estado(doOutro.id)).checked_in, false);
});

test('pela rota: envio sem o campo codigo é Ingresso inválido para este evento', async () => {
  const evento = await novoEvento();
  const r = await postarForm(base, `/organizador/eventos/${evento.id}/checkin`, {}, cookieA);
  assert.equal(r.status, 200);
  assert.equal(mensagemDaPagina(await r.text()), 'Ingresso inválido para este evento');
});

test('pela rota: o código é escapado se aparecesse na página (a mensagem é sempre uma das cinco)', async () => {
  const evento = await novoEvento();
  const html = await (await enviar(evento.id, '<script>alert(1)</script>')).text();
  assert.equal(mensagemDaPagina(html), 'Ingresso inválido para este evento');
  assert.ok(!html.includes('<script>alert(1)</script>'));
});

// ---- Acesso (F06-C03, X09, R13) ----

test('organizador B recebe 404 sem dados do evento de A, e o ingresso não muda', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  const r = await enviar(evento.id, ingresso.codigo, cookieB);
  assert.equal(r.status, 404);
  const html = await r.text();
  assert.ok(html.includes('Evento não encontrado.'));
  assert.ok(!html.includes(evento.nome));
  assert.ok(!html.includes(ingresso.codigo));
  assert.equal(mensagemDaPagina(html), null);
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: false });
  // evento inexistente dá a mesma resposta
  assert.equal((await enviar('evt_inexistente', 'ABCDEFGH', cookieB)).status, 404);
  assert.equal((await enviar('evt_inexistente', 'ABCDEFGH', cookieA)).status, 404);
});

test('participante recebe 403 e visitante vai para a entrada, sem gravar', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  const rp = await enviar(evento.id, ingresso.codigo, cookieP);
  assert.equal(rp.status, 403);
  const html = await rp.text();
  assert.ok(html.includes('Acesso negado: esta área é só para organizadores.'));
  assert.ok(!html.includes(evento.nome));
  const rv = await enviar(evento.id, ingresso.codigo, null);
  assert.equal(rv.status, 303);
  assert.match(rv.headers.get('location'), /^\/entrar/);
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: false });
});

// ---- Simultâneos e canais, pela rota ----

test('pela rota: 10 envios simultâneos do mesmo código dão uma Entrada liberada e nove Ingresso já utilizado', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id);
  const respostas = await Promise.all(Array.from({ length: 10 }, () => enviar(evento.id, ingresso.codigo)));
  const mensagens = await Promise.all(respostas.map(async (r) => mensagemDaPagina(await r.text())));
  assert.equal(mensagens.filter((m) => m === 'Entrada liberada').length, 1);
  assert.equal(mensagens.filter((m) => m === 'Ingresso já utilizado').length, 9);
});

test('pela rota: ingresso do canal api passa como o da vitrine', async () => {
  const evento = await novoEvento();
  const ingresso = await novoIngresso(evento.id, 'confirmed', { canal: 'api' });
  assert.equal(mensagemDaPagina(await (await enviar(evento.id, ingresso.codigo)).text()), 'Entrada liberada');
  assert.deepEqual(await estado(ingresso.id), { status: 'confirmed', checked_in: true });
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { gerarId } from '../src/ids.js';
import { migrar } from '../src/migrar.js';
import { semear, SENHA_SEED } from '../src/seed.js';
import { atualizarEvento, criarEvento, publicarEvento } from '../src/eventos.js';
import { gerarCodigo } from '../src/compras.js';
import { processarRespostas } from '../src/gateway.js';
import { cancelarEvento } from '../src/cancelamento.js';
import { entrar, esperarStatus, pegar, postarForm, subirApp } from './apoio.js';

// O banco é dividido entre arquivos de teste que rodam ao mesmo tempo, e qualquer um pode chamar
// processarRespostas: ingresso que precisa continuar pending tem a resposta adiada em uma hora.

let app;
let base;
let organizadorId;
let cookieA;
let cookieB;
let cookieP;

before(async () => {
  await migrar();
  await semear();
  app = await subirApp();
  base = app.base;
  cookieA = await entrar(base, 'organizador.a@example.com', SENHA_SEED);
  cookieB = await entrar(base, 'organizador.b@example.com', SENHA_SEED);
  cookieP = await entrar(base, 'participante@example.com', SENHA_SEED);
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  organizadorId = rows[0].id;
});

after(async () => {
  await app.fechar();
  await pool.end();
});

async function novoEvento({ publicar = true, lotacao = 1000 } = {}) {
  const evento = await criarEvento(organizadorId, {
    nome: `Evento de cancelamento ${gerarId('n')}`,
    inicio: new Date('2099-01-01T12:00:00Z'),
    local: 'Local',
    lotacao,
    precoCents: 5000,
  });
  return publicar ? publicarEvento(evento.id, organizadorId) : evento;
}

// Grava um ingresso direto no banco. `venceEm` é o prazo da resposta do gateway, em segundos.
async function inserirIngresso(
  eventoId,
  { status = 'pending', decisao = 'aprovar', venceEm = 3600, checkedIn = false } = {},
) {
  const id = gerarId('tkt');
  const { rows } = await pool.query(
    `INSERT INTO ingressos (id, evento_id, comprador_email, canal, codigo, status, preco_cents,
                            cartao_final, gateway_decisao, gateway_resolve_em, checked_in)
     VALUES ($1, $2, 'cancelamento@example.com', 'api', $3, $4, 5000, '0001', $5,
             now() + make_interval(secs => $6), $7)
     RETURNING *`,
    [id, eventoId, gerarCodigo(), status, decisao, venceEm, checkedIn],
  );
  return rows[0];
}

const ingressoDe = async (id) => (await pool.query('SELECT * FROM ingressos WHERE id = $1', [id])).rows[0];
const ingressosDo = async (eventoId) =>
  (await pool.query('SELECT * FROM ingressos WHERE evento_id = $1 ORDER BY id', [eventoId])).rows;
const statusDoEvento = async (id) =>
  (await pool.query('SELECT status FROM eventos WHERE id = $1', [id])).rows[0]?.status;
// Antecipa a resposta do gateway de todos os ingressos do evento, qualquer que seja o status.
const vencerRespostas = (eventoId) =>
  pool.query("UPDATE ingressos SET gateway_resolve_em = now() - interval '1 second' WHERE evento_id = $1", [
    eventoId,
  ]);

// Espera até `quantos` conexões estarem paradas por causa das travas do processo `pid`, direta ou
// indiretamente (quem espera atrás de quem espera por ele também conta).
async function esperarBloqueados(pid, quantos, ms = 5_000) {
  const fim = Date.now() + ms;
  for (;;) {
    const { rows } = await pool.query(
      `WITH RECURSIVE parados(pid) AS (
         SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))
         UNION
         SELECT a.pid FROM pg_stat_activity a JOIN parados p ON p.pid = ANY(pg_blocking_pids(a.pid))
       )
       SELECT count(*)::int AS n FROM parados`,
      [pid],
    );
    if (rows[0].n >= quantos) return;
    if (Date.now() >= fim) throw new Error(`esperava ${quantos} conexões paradas, há ${rows[0].n}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

// ---- Gateway sem espera ----

// Insere um ingresso já vencido e o trava numa transação aberta, ainda pending. Outro arquivo de
// teste pode aplicar a resposta entre a inserção e a trava; então tenta com outro ingresso.
async function travarVencido(client, eventoId) {
  for (let tentativa = 0; tentativa < 20; tentativa += 1) {
    const { id } = await inserirIngresso(eventoId, { venceEm: -1 });
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT status FROM ingressos WHERE id = $1 FOR UPDATE', [id]);
    if (rows[0].status === 'pending') return id;
    await client.query('ROLLBACK');
  }
  throw new Error('não foi possível travar um ingresso pending vencido');
}

test('processarRespostas não espera um ingresso travado e o aplica depois que a trava sai', async () => {
  const evento = await novoEvento();
  const client = await pool.connect();
  let aplicacao;
  try {
    const id = await travarVencido(client, evento.id);
    aplicacao = processarRespostas();
    const terminou = await Promise.race([
      aplicacao.then(() => true),
      new Promise((r) => setTimeout(r, 3_000, false)),
    ]);
    assert.ok(terminou, 'processarRespostas ficou esperando o ingresso travado');
    assert.equal((await ingressoDe(id)).status, 'pending', 'o ingresso travado é pulado');
    await client.query('COMMIT');
    assert.equal(await esperarStatus(id, 'confirmed'), 'confirmed');
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await aplicacao;
  }
});

// ---- A regra ----

test('cancelarEvento: confirmados viram estornados, pendentes viram cancelados e recusados ficam', async () => {
  const evento = await novoEvento();
  const confirmado = await inserirIngresso(evento.id, { status: 'confirmed' });
  const usado = await inserirIngresso(evento.id, { status: 'confirmed', checkedIn: true });
  const pendente = await inserirIngresso(evento.id, { status: 'pending' });
  const recusado = await inserirIngresso(evento.id, { status: 'declined' });
  await pool.query("UPDATE ingressos SET resolvido_em = '2020-01-01T00:00:00Z' WHERE id = $1", [confirmado.id]);

  const cancelado = await cancelarEvento(evento.id, organizadorId);
  assert.equal(cancelado.id, evento.id);
  assert.equal(cancelado.status, 'cancelado');
  assert.equal(await statusDoEvento(evento.id), 'cancelado');

  const depois = async (i) => {
    const { status, checked_in, resolvido_em } = await ingressoDe(i.id);
    return { status, checked_in, resolvido_em: resolvido_em?.toISOString() ?? null };
  };
  assert.deepEqual(await depois(confirmado), {
    status: 'refunded',
    checked_in: false,
    resolvido_em: '2020-01-01T00:00:00.000Z',
  });
  assert.deepEqual(await depois(usado), { status: 'refunded', checked_in: true, resolvido_em: null });
  assert.deepEqual(await depois(pendente), { status: 'cancelled', checked_in: false, resolvido_em: null });
  assert.deepEqual(await depois(recusado), { status: 'declined', checked_in: false, resolvido_em: null });
});

test('cancelarEvento: rascunho, cancelado, inexistente e de outro organizador dão null sem gravar', async () => {
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.b@example.com'");
  const outroOrganizador = rows[0].id;

  const rascunho = await novoEvento({ publicar: false });
  const publicado = await novoEvento();
  const cancelado = await novoEvento();
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [cancelado.id]);
  for (const e of [rascunho, publicado, cancelado]) {
    await inserirIngresso(e.id, { status: 'confirmed' });
    await inserirIngresso(e.id, { status: 'pending' });
  }
  const antes = await Promise.all([rascunho, publicado, cancelado].map((e) => ingressosDo(e.id)));

  assert.equal(await cancelarEvento(rascunho.id, organizadorId), null);
  assert.equal(await cancelarEvento(cancelado.id, organizadorId), null);
  assert.equal(await cancelarEvento(publicado.id, outroOrganizador), null);
  assert.equal(await cancelarEvento('evt_0000000000000000', organizadorId), null);

  assert.deepEqual(await Promise.all([rascunho, publicado, cancelado].map((e) => ingressosDo(e.id))), antes);
  assert.equal(await statusDoEvento(rascunho.id), 'rascunho');
  assert.equal(await statusDoEvento(publicado.id), 'publicado');
  assert.equal(await statusDoEvento(cancelado.id), 'cancelado');
});

test('cancelarEvento não muda ingressos de outro evento', async () => {
  const evento = await novoEvento();
  const outro = await novoEvento();
  await inserirIngresso(evento.id, { status: 'confirmed' });
  await inserirIngresso(outro.id, { status: 'confirmed', checkedIn: true });
  await inserirIngresso(outro.id, { status: 'pending' });
  await inserirIngresso(outro.id, { status: 'declined' });
  const antes = await ingressosDo(outro.id);
  await cancelarEvento(evento.id, organizadorId);
  assert.deepEqual(await ingressosDo(outro.id), antes);
  assert.equal(await statusDoEvento(outro.id), 'publicado');
});

test('resposta tardia do gateway, de aprovar ou de recusar, não muda nenhum ingresso do evento', async () => {
  const evento = await novoEvento();
  await inserirIngresso(evento.id, { status: 'pending', decisao: 'aprovar' });
  await inserirIngresso(evento.id, { status: 'pending', decisao: 'recusar' });
  await inserirIngresso(evento.id, { status: 'confirmed', decisao: 'aprovar' });
  await inserirIngresso(evento.id, { status: 'declined', decisao: 'recusar' });
  await cancelarEvento(evento.id, organizadorId);
  await vencerRespostas(evento.id);
  const antes = await ingressosDo(evento.id);

  await processarRespostas();

  const depois = await ingressosDo(evento.id);
  assert.deepEqual(depois, antes);
  assert.deepEqual(depois.map((i) => i.status).sort(), ['cancelled', 'cancelled', 'declined', 'refunded']);
});

// ---- Edição bloqueada ----

const linhaDoEvento = async (id) => (await pool.query('SELECT * FROM eventos WHERE id = $1', [id])).rows[0];
const editar = (id, campos) => postarForm(base, `/organizador/eventos/${id}/editar`, campos, cookieA);
const EDICAO_VALIDA = {
  nome: 'Nome novo',
  inicio: '2099-07-01T09:30',
  local: 'Local novo',
  lotacao: '30',
  preco: '99,00',
};

test('edição de evento cancelado: 409 com corpo válido e com inválido, sem gravar', async () => {
  const evento = await novoEvento();
  await cancelarEvento(evento.id, organizadorId);
  const antes = await linhaDoEvento(evento.id);

  for (const campos of [EDICAO_VALIDA, { ...EDICAO_VALIDA, nome: '' }, {}]) {
    const r = await editar(evento.id, campos);
    assert.equal(r.status, 409, JSON.stringify(campos));
    const html = await r.text();
    assert.ok(html.includes('Status: cancelado'), 'é a página de gestão no estado atual');
    assert.ok(html.includes('Este evento foi cancelado e não pode mais ser editado.'));
    assert.ok(!html.includes(`action="/organizador/eventos/${evento.id}/editar"`));
    assert.ok(!html.includes('Informe o nome do evento.'));
  }
  assert.deepEqual(await linhaDoEvento(evento.id), antes);
});

test("atualizarEvento em evento cancelado devolve { erro: 'cancelado' } sem gravar", async () => {
  const evento = await novoEvento();
  await cancelarEvento(evento.id, organizadorId);
  const antes = await linhaDoEvento(evento.id);
  const resultado = await atualizarEvento(evento.id, organizadorId, {
    nome: 'Nome novo',
    inicio: new Date('2099-07-01T12:00:00Z'),
    local: 'Local novo',
    lotacao: 30,
    precoCents: 9900,
  });
  assert.deepEqual(resultado, { erro: 'cancelado' });
  assert.deepEqual(await linhaDoEvento(evento.id), antes);
});

// Segura a trava da linha do evento, manda a edição, cancela por dentro da mesma transação e solta:
// a rota já leu o evento como publicado, e só a segunda checagem, dentro da trava, o recusa.
test('edição que espera a trava do cancelamento responde 409 com a página atual', async () => {
  const evento = await novoEvento();
  const client = await pool.connect();
  let resposta;
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT pg_backend_pid() AS pid');
    await client.query('SELECT id FROM eventos WHERE id = $1 FOR UPDATE', [evento.id]);
    resposta = editar(evento.id, EDICAO_VALIDA);
    await esperarBloqueados(rows[0].pid, 1);
    await client.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [evento.id]);
    await client.query('COMMIT');
    const r = await resposta;
    assert.equal(r.status, 409);
    const html = await r.text();
    assert.ok(html.includes('Status: cancelado'));
    assert.ok(html.includes('Este evento foi cancelado e não pode mais ser editado.'));
    assert.equal((await linhaDoEvento(evento.id)).nome, evento.nome);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await resposta;
  }
});

// ---- Seção e rota ----

const AVISO =
  'O cancelamento é irreversível: o evento sai de venda, os ingressos confirmados são estornados e os pendentes são cancelados.';
const paginaDeGestao = async (id) => (await pegar(base, `/organizador/eventos/${id}`, cookieA)).text();
const cancelar = (id, cookie = cookieA) =>
  postarForm(base, `/organizador/eventos/${id}/cancelar`, {}, cookie);
const formularioDe = (html, id, acao) => html.includes(`action="/organizador/eventos/${id}/${acao}"`);

test('em rascunho não há seção Cancelamento, e o envio direto não muda nada', async () => {
  const evento = await novoEvento({ publicar: false });
  const html = await paginaDeGestao(evento.id);
  assert.ok(!html.includes('<h2>Cancelamento</h2>'));
  assert.ok(!html.includes('Cancelar evento'));

  const r = await cancelar(evento.id);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), `/organizador/eventos/${evento.id}`);
  assert.equal(await statusDoEvento(evento.id), 'rascunho');
});

test('publicado: a seção Cancelamento tem o aviso e o botão, depois do painel', async () => {
  const evento = await novoEvento();
  const html = await paginaDeGestao(evento.id);
  assert.ok(html.includes('<h2>Cancelamento</h2>'));
  assert.ok(html.includes(`<p>${AVISO}</p>`));
  assert.ok(html.includes('<button type="submit">Cancelar evento</button>'));
  assert.ok(formularioDe(html, evento.id, 'cancelar'));
  assert.ok(html.indexOf('id="painel-evento"') < html.indexOf('id="cancelamento"'));
});

test('cancelar pela rota: 303 para a gestão, que fica sem os três formulários', async () => {
  const evento = await novoEvento();
  const ingresso = await inserirIngresso(evento.id, { status: 'confirmed' });
  const r = await cancelar(evento.id);
  assert.equal(r.status, 303);
  assert.equal(r.headers.get('location'), `/organizador/eventos/${evento.id}`);
  assert.equal(await statusDoEvento(evento.id), 'cancelado');
  assert.equal((await ingressoDe(ingresso.id)).status, 'refunded');

  const html = await paginaDeGestao(evento.id);
  assert.ok(html.includes('Status: cancelado'));
  assert.ok(html.includes('Este evento foi cancelado e não pode mais ser editado.'));
  for (const acao of ['editar', 'publicar', 'cancelar']) {
    assert.ok(!formularioDe(html, evento.id, acao), acao);
  }
  assert.ok(!html.includes('<h2>Publicação</h2>'));
  assert.ok(!html.includes('<h2>Cancelamento</h2>'));
  // O texto de R10 é só o resultado do check-in.
  assert.ok(!html.includes('Evento cancelado'));

  // Publicar e cancelar de novo respondem 303 sem mudar nada.
  const antes = await linhaDoEvento(evento.id);
  const publicar = await postarForm(base, `/organizador/eventos/${evento.id}/publicar`, {}, cookieA);
  assert.equal(publicar.status, 303);
  assert.equal((await cancelar(evento.id)).status, 303);
  assert.deepEqual(await linhaDoEvento(evento.id), antes);
  assert.equal((await ingressoDe(ingresso.id)).status, 'refunded');
});

test('só o dono cancela: B 404 sem dados, participante 403, visitante vai para a entrada', async () => {
  const evento = await novoEvento();
  await inserirIngresso(evento.id, { status: 'confirmed' });
  await inserirIngresso(evento.id, { status: 'pending' });
  const antes = await ingressosDo(evento.id);

  const deB = await cancelar(evento.id, cookieB);
  assert.equal(deB.status, 404);
  const html = await deB.text();
  assert.ok(html.includes('Evento não encontrado.'));
  assert.ok(!html.includes(evento.nome));
  assert.ok(!html.includes(evento.id));

  const doParticipante = await cancelar(evento.id, cookieP);
  assert.equal(doParticipante.status, 403);
  assert.ok(!(await doParticipante.text()).includes(evento.nome));

  const doVisitante = await cancelar(evento.id, null);
  assert.equal(doVisitante.status, 303);
  assert.match(doVisitante.headers.get('location'), /^\/entrar/);

  assert.equal(await statusDoEvento(evento.id), 'publicado');
  assert.deepEqual(await ingressosDo(evento.id), antes);
});

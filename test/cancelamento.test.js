import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { gerarId } from '../src/ids.js';
import { migrar } from '../src/migrar.js';
import { semear, SENHA_SEED } from '../src/seed.js';
import { atualizarEvento, criarEvento, publicarEvento } from '../src/eventos.js';
import { gerarCodigo } from '../src/compras.js';
import { MSG_CHECKIN, registrarCheckin } from '../src/checkin.js';
import { processarRespostas } from '../src/gateway.js';
import { cancelarEvento } from '../src/cancelamento.js';
import {
  comprarNaVitrine,
  criarParticipante,
  entrar,
  esperarStatus,
  pegar,
  postarForm,
  subirApp,
} from './apoio.js';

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

// ---- Ao mesmo tempo que o cancelamento ----
// Nenhum destes testes depende de quem chega primeiro: cada um confere o estado final no banco, em
// várias rodadas, com o cancelamento entrando em pontos diferentes.

// Dispara as promessas e só chama `cancelarAgora` depois que `antes` delas terminaram (0: junto).
async function cancelarNoMeio(tarefas, antes, cancelarAgora) {
  let terminadas = 0;
  let cancelamentoFeito;
  const disparar = () => (cancelamentoFeito ??= cancelarAgora());
  const promessas = tarefas.map((tarefa) =>
    tarefa().then((resultado) => {
      terminadas += 1;
      if (terminadas >= antes) disparar();
      return resultado;
    }),
  );
  if (antes === 0) disparar();
  const resultados = await Promise.all(promessas);
  await disparar();
  return resultados;
}

const comprarNaApi = async (eventoId) => {
  const r = await fetch(`${base}/api/partner/events/${eventoId}/purchases`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': 'catraca-parceiro-dev' },
    body: JSON.stringify({ buyerEmail: 'rajada@example.com', cardNumber: '4000000000000001' }),
  });
  return { canal: 'api', status: r.status, corpo: await r.json() };
};

test('compras dos dois canais e cancelamento ao mesmo tempo, em 5 eventos novos', async () => {
  const { cookie } = await criarParticipante(base);
  const naVitrine = async (eventoId) => {
    const r = await comprarNaVitrine(base, cookie, eventoId, '4000000000000001');
    await r.arrayBuffer();
    return { canal: 'vitrine', status: r.status };
  };

  for (const [rodada, antes] of [0, 1, 4, 10, 18].entries()) {
    const evento = await novoEvento({ lotacao: 100 });
    const compras = Array.from({ length: 24 }, (_, i) =>
      i % 2 === 0 ? () => naVitrine(evento.id) : () => comprarNaApi(evento.id),
    );
    const respostas = await cancelarNoMeio(compras, antes, async () => {
      assert.equal((await cancelar(evento.id)).status, 303);
    });

    let aceitas = 0;
    for (const r of respostas) {
      if (r.status === (r.canal === 'api' ? 202 : 303)) aceitas += 1;
      else {
        assert.equal(r.status, 404, `rodada ${rodada}: ${r.canal} respondeu ${r.status}`);
        if (r.canal === 'api') assert.deepEqual(r.corpo, { error: 'event_not_available' });
      }
    }
    const ingressos = await ingressosDo(evento.id);
    assert.equal(ingressos.length, aceitas, `rodada ${rodada}`);
    for (const i of ingressos) {
      assert.ok(['refunded', 'cancelled', 'declined'].includes(i.status), `rodada ${rodada}: ${i.status}`);
    }
  }
});

test('check-ins e cancelamento ao mesmo tempo: Entrada liberada ou Evento cancelado, tudo estornado', async () => {
  for (const [rodada, antes] of [0, 1, 4, 9, 14].entries()) {
    const evento = await novoEvento();
    const ingressos = [];
    for (let i = 0; i < 16; i += 1) ingressos.push(await inserirIngresso(evento.id, { status: 'confirmed' }));

    const mensagens = await cancelarNoMeio(
      ingressos.map((i) => () => registrarCheckin(evento.id, i.codigo)),
      antes,
      () => cancelarEvento(evento.id, organizadorId),
    );

    for (const m of mensagens) {
      assert.ok([MSG_CHECKIN.liberada, MSG_CHECKIN.cancelado].includes(m), `rodada ${rodada}: ${m}`);
    }
    const depois = await ingressosDo(evento.id);
    assert.deepEqual([...new Set(depois.map((i) => i.status))], ['refunded'], `rodada ${rodada}`);
    assert.equal(
      depois.filter((i) => i.checked_in).length,
      mensagens.filter((m) => m === MSG_CHECKIN.liberada).length,
      `rodada ${rodada}`,
    );
  }
});

test('cancelamento e processarRespostas ao mesmo tempo, com muitos ingressos vencidos, em 8 rodadas', async () => {
  for (let rodada = 0; rodada < 8; rodada += 1) {
    const evento = await novoEvento();
    // 300 pendentes (metade a aprovar, metade a recusar), 10 confirmados e 10 recusados.
    await pool.query(
      `INSERT INTO ingressos (id, evento_id, comprador_email, canal, codigo, status, preco_cents,
                              cartao_final, gateway_decisao, gateway_resolve_em)
       SELECT $1 || '_' || n, $2, 'muitos@example.com', 'api', $1 || '_' || n,
              CASE WHEN n <= 300 THEN 'pending' WHEN n <= 310 THEN 'confirmed' ELSE 'declined' END,
              5000, '0001', CASE WHEN n % 2 = 0 THEN 'aprovar' ELSE 'recusar' END,
              now() + interval '1 hour'
         FROM generate_series(1, 320) AS n`,
      [gerarId('tkt'), evento.id],
    );
    await vencerRespostas(evento.id);

    const aplicar = new Promise((r) => setTimeout(r, rodada % 4)).then(processarRespostas);
    const cancela = new Promise((r) => setTimeout(r, (rodada + 2) % 4)).then(() =>
      cancelarEvento(evento.id, organizadorId),
    );
    await Promise.all([aplicar, cancela]);

    const { rows } = await pool.query(
      'SELECT status, count(*)::int AS n FROM ingressos WHERE evento_id = $1 GROUP BY status',
      [evento.id],
    );
    const por = Object.fromEntries(rows.map((r) => [r.status, r.n]));
    assert.equal(por.pending, undefined, `rodada ${rodada}`);
    assert.equal(por.confirmed, undefined, `rodada ${rodada}`);
    assert.equal((por.refunded ?? 0) + (por.cancelled ?? 0) + (por.declined ?? 0), 320, `rodada ${rodada}`);
  }
});

// Força o encontro que as rodadas acima só pegam por sorte. Três ingressos A, M e B são gravados
// nesta ordem e reescritos até a ordem física de B ficar antes da de A, enquanto o índice por evento
// continua A, M, B: o cancelamento (pelo índice) e um aplicador que varre a tabela e espera as
// travas passariam por A e B em ordens opostas. Uma terceira transação segura M, para o cancelamento
// parar no meio, já com A travado.
const posicaoDe = async (id) => {
  const { rows } = await pool.query('SELECT ctid::text AS ctid FROM ingressos WHERE id = $1', [id]);
  const [bloco, linha] = rows[0].ctid.slice(1, -1).split(',').map(Number);
  return { bloco, linha };
};
const antesNaMesmaPagina = (x, y) => x.bloco === y.bloco && x.linha < y.linha;

async function cenarioDeOrdensOpostas() {
  for (let tentativa = 0; tentativa < 30; tentativa += 1) {
    const evento = await novoEvento();
    const a = await inserirIngresso(evento.id);
    const m = await inserirIngresso(evento.id);
    const b = await inserirIngresso(evento.id);
    const indiceAB = antesNaMesmaPagina(await posicaoDe(a.id), await posicaoDe(b.id));
    // Vencidos, B primeiro: a versão nova de cada um vai para o fim da página.
    for (const id of [b.id, a.id]) {
      await pool.query("UPDATE ingressos SET gateway_resolve_em = now() - interval '1 second' WHERE id = $1", [id]);
    }
    if (indiceAB && antesNaMesmaPagina(await posicaoDe(b.id), await posicaoDe(a.id))) {
      return { evento, m };
    }
  }
  throw new Error('não foi possível montar as ordens opostas');
}

// processarRespostas numa conexão que não usa índice, para varrer a tabela na ordem física qualquer
// que seja o plano que o Postgres escolheria com as estatísticas do momento.
function processarVarrendoATabela(conexao) {
  const original = pool.query;
  pool.query = (...args) => conexao.query(...args);
  try {
    return processarRespostas();
  } finally {
    pool.query = original;
  }
}

test('respostas entregues no meio do cancelamento: nenhum dos dois falha', async () => {
  for (let rodada = 0; rodada < 3; rodada += 1) {
    const { evento, m } = await cenarioDeOrdensOpostas();
    const client = await pool.connect();
    const aplicador = await pool.connect();
    let cancela;
    let aplicar;
    try {
      await aplicador.query('SET enable_indexscan = off');
      await aplicador.query('SET enable_bitmapscan = off');
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT pg_backend_pid() AS pid');
      await client.query('SELECT id FROM ingressos WHERE id = $1 FOR UPDATE', [m.id]);

      cancela = cancelarEvento(evento.id, organizadorId);
      cancela.catch(() => {}); // o erro é conferido no allSettled
      await esperarBloqueados(rows[0].pid, 1);
      let aplicou = false;
      aplicar = processarVarrendoATabela(aplicador).finally(() => {
        aplicou = true;
      });
      aplicar.catch(() => {});
      // Solta M quando o aplicador terminar ou, se ele esperar, quando já estiver parado também.
      for (const fim = Date.now() + 5_000; !aplicou && Date.now() < fim; ) {
        if (await esperarBloqueados(rows[0].pid, 2, 0).then(() => true, () => false)) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      await client.query('COMMIT');
    } finally {
      await client.query('ROLLBACK');
      client.release();
      const resultados = await Promise.allSettled([cancela, aplicar]);
      aplicador.release(true); // descarta a conexão, com os SET
      for (const r of resultados) assert.equal(r.reason?.message, undefined, `rodada ${rodada}`);
    }

    for (const i of await ingressosDo(evento.id)) {
      assert.ok(['refunded', 'cancelled', 'declined'].includes(i.status), `rodada ${rodada}: ${i.status}`);
    }
  }
});

// ---- As features juntas, pela rota (X13 a X17) ----

const consultarNaApi = async (ticketId) => {
  const r = await fetch(`${base}/api/partner/tickets/${ticketId}`, {
    headers: { 'x-api-key': 'catraca-parceiro-dev' },
  });
  return r.json();
};
const idsNaApi = async () => {
  const r = await fetch(`${base}/api/partner/events`, { headers: { 'x-api-key': 'catraca-parceiro-dev' } });
  return (await r.json()).map((e) => e.id);
};
const painelDe = async (id) => {
  const lista = /<ul id="painel">([\s\S]*?)<\/ul>/.exec(await paginaDeGestao(id));
  return [...lista[1].matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
};
const checkinPelaRota = async (eventoId, codigo) => {
  const r = await postarForm(base, `/organizador/eventos/${eventoId}/checkin`, { codigo }, cookieA);
  return /<p id="resultado-checkin">([^<]*)<\/p>/.exec(await r.text())?.[1];
};
const adiarResposta = (id) =>
  pool.query("UPDATE ingressos SET gateway_resolve_em = now() + interval '1 hour' WHERE id = $1", [id]);

test('vendas da vitrine e da API e um check-in: depois do cancelamento, tudo reflete', async () => {
  const evento = await novoEvento({ lotacao: 6 });
  const doOutroEvento = await inserirIngresso((await novoEvento()).id, { status: 'confirmed' });
  const { cookie: comprador } = await criarParticipante(base);

  // V1 na vitrine e P1 confirmados, P2 recusado, P3 (pela API) e V2 (na vitrine) pendentes.
  const naVitrine = async (cartao) => {
    assert.equal((await comprarNaVitrine(base, comprador, evento.id, cartao)).status, 303);
    const { rows } = await pool.query(
      "SELECT id, codigo FROM ingressos WHERE evento_id = $1 AND canal = 'vitrine' ORDER BY criado_em DESC LIMIT 1",
      [evento.id],
    );
    return rows[0];
  };
  const naApi = async (cartao) => {
    const r = await fetch(`${base}/api/partner/events/${evento.id}/purchases`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': 'catraca-parceiro-dev' },
      body: JSON.stringify({ buyerEmail: 'parceiro@example.com', cardNumber: cartao }),
    });
    assert.equal(r.status, 202);
    const { ticketId, code } = await r.json();
    return { id: ticketId, codigo: code };
  };
  const v1 = await naVitrine('4000000000000001');
  const p1 = await naApi('4000000000000001');
  const p2 = await naApi('4000000000000002');
  assert.equal(await esperarStatus(v1.id, 'confirmed'), 'confirmed');
  assert.equal(await esperarStatus(p1.id, 'confirmed'), 'confirmed');
  assert.equal(await esperarStatus(p2.id, 'declined'), 'declined');
  assert.equal(await checkinPelaRota(evento.id, p1.codigo), 'Entrada liberada');
  assert.equal((await consultarNaApi(p1.id)).checkedIn, true);
  const p3 = await naApi('4000000000000003');
  await adiarResposta(p3.id);
  const v2 = await naVitrine('4000000000000004');
  await adiarResposta(v2.id);

  assert.deepEqual(await painelDe(evento.id), [
    'Confirmados: 2',
    'Pendentes: 2',
    'Check-ins: 1',
    'Vagas disponíveis: 2',
    'Receita: R$ 100,00',
    'Estornados: 0',
  ]);
  assert.ok((await idsNaApi()).includes(evento.id));

  assert.equal((await cancelar(evento.id)).status, 303);
  await vencerRespostas(evento.id);
  await processarRespostas();

  // Ingressos pela API (X14, X15) e em "Meus ingressos".
  const statusNaApi = async (i) => (await consultarNaApi(i.id)).status;
  assert.equal(await statusNaApi(v1), 'refunded');
  assert.equal(await statusNaApi(p1), 'refunded');
  assert.equal(await statusNaApi(p2), 'declined');
  assert.equal(await statusNaApi(p3), 'cancelled');
  assert.equal(await statusNaApi(v2), 'cancelled');
  const meus = await (await pegar(base, '/meus-ingressos', comprador)).text();
  assert.match(meus, new RegExp(`<td>estornado</td><td>${v1.codigo}</td>`));
  assert.match(meus, new RegExp(`<td>cancelado</td><td>${v2.codigo}</td>`));

  // Fora da vitrine e da API, sem venda (X13, X15).
  assert.ok(!(await (await pegar(base, '/')).text()).includes(evento.id));
  assert.equal((await pegar(base, `/eventos/${evento.id}`)).status, 404);
  assert.ok(!(await idsNaApi()).includes(evento.id));
  const antes = (await ingressosDo(evento.id)).length;
  assert.equal((await comprarNaVitrine(base, comprador, evento.id, '4000000000000001')).status, 404);
  const pelaApi = await comprarNaApi(evento.id);
  assert.equal(pelaApi.status, 404);
  assert.deepEqual(pelaApi.corpo, { error: 'event_not_available' });
  assert.equal((await ingressosDo(evento.id)).length, antes);

  // Check-in (X16).
  for (const i of [v1, p1, p2, p3]) {
    assert.equal(await checkinPelaRota(evento.id, i.codigo), 'Evento cancelado');
  }
  assert.equal(await checkinPelaRota(evento.id, doOutroEvento.codigo), 'Ingresso inválido para este evento');
  assert.equal(await checkinPelaRota(evento.id, 'ZZZZZZZZ'), 'Ingresso inválido para este evento');
  assert.equal((await ingressosDo(evento.id)).filter((i) => i.checked_in).length, 1);

  // Painel (X17).
  assert.deepEqual(await painelDe(evento.id), [
    'Confirmados: 0',
    'Pendentes: 0',
    'Check-ins: 0',
    'Vagas disponíveis: 0',
    'Receita: R$ 0,00',
    'Estornados: 2',
  ]);
});

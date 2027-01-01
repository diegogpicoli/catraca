import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { gerarId } from '../src/ids.js';
import { comprar, gerarCodigo } from '../src/compras.js';
import { calcularPainel } from '../src/painel.js';
import {
  subirApp,
  comprarNaVitrine,
  criarEvento,
  criarParticipante,
  entrarOrganizador,
  esperarStatus,
  pegar,
  postarForm,
  publicarEvento,
} from './apoio.js';

let app;
let base;
let cookieA;
let cookieB;
let participante;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrarOrganizador(base, 'a');
  cookieB = await entrarOrganizador(base, 'b');
  participante = await criarParticipante(base);
});

after(async () => {
  await app.fechar();
  await pool.end();
});

// Evento novo do organizador A (rascunho; publicado se `publicar`), com a lotação e o preço pedidos.
async function novoEvento({ lotacao = '5', preco = '100,00', publicar = true } = {}) {
  const id = await criarEvento(base, cookieA, { lotacao, preco });
  if (publicar) await publicarEvento(base, cookieA, id);
  return id;
}

// Grava um ingresso direto no banco (compra, check-in e estorno são de outras features). A resposta
// do gateway fica uma hora à frente: os arquivos de teste rodam em paralelo no mesmo banco, e
// quem chamar processarRespostas() nesse instante confirmaria um pendente que o teste espera pendente.
async function inserirIngresso(eventoId, { status = 'confirmed', precoCents = 10000, canal = 'vitrine', checkedIn = false } = {}) {
  const codigo = gerarCodigo();
  await pool.query(
    `INSERT INTO ingressos (id, evento_id, comprador_id, comprador_email, canal, codigo, status,
                            preco_cents, cartao_final, gateway_decisao, gateway_resolve_em, checked_in)
     VALUES ($1, $2, NULL, 'painel@example.com', $3, $4, $5, $6, '0001', 'aprovar',
            now() + interval '1 hour', $7)`,
    [gerarId('tkt'), eventoId, canal, codigo, status, precoCents, checkedIn],
  );
  return codigo;
}

const eventoDe = async (id) =>
  (await pool.query('SELECT id, status, lotacao, preco_cents FROM eventos WHERE id = $1', [id])).rows[0];

test('evento sem vendas, em rascunho e publicado, mostra zeros e a lotação toda', async () => {
  for (const publicar of [false, true]) {
    const id = await novoEvento({ lotacao: '3', publicar });
    const p = await calcularPainel(await eventoDe(id));
    assert.deepEqual(p, {
      confirmados: 0,
      pendentes: 0,
      checkins: 0,
      vagas: 3,
      receitaCents: 0,
      receita: 'R$ 0,00',
      estornados: 0,
    });
  }
});

test('ingressos em todos os status: cada número conta só o que deve', async () => {
  const id = await novoEvento({ lotacao: '20' });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 10000 });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 10000 });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 15000, checkedIn: true });
  await inserirIngresso(id, { status: 'pending', precoCents: 10000 });
  await inserirIngresso(id, { status: 'pending', precoCents: 10000 });
  await inserirIngresso(id, { status: 'declined', precoCents: 10000 });
  await inserirIngresso(id, { status: 'cancelled', precoCents: 10000 });
  await inserirIngresso(id, { status: 'refunded', precoCents: 10000 });
  const p = await calcularPainel(await eventoDe(id));
  assert.equal(p.confirmados, 3, 'confirmados inclui o que fez check-in');
  assert.equal(p.pendentes, 2);
  assert.equal(p.checkins, 1);
  assert.equal(p.vagas, 15, 'lotação 20 menos 3 confirmados e 2 pendentes');
  assert.equal(p.receita, 'R$ 350,00', 'só confirmados somam');
  assert.equal(p.estornados, 1);
});

test('estornado que já tinha feito check-in não conta em Check-ins nem na Receita', async () => {
  const id = await novoEvento();
  await inserirIngresso(id, { status: 'confirmed', precoCents: 10000, checkedIn: true });
  await inserirIngresso(id, { status: 'refunded', precoCents: 10000, checkedIn: true });
  const p = await calcularPainel(await eventoDe(id));
  assert.equal(p.confirmados, 1);
  assert.equal(p.checkins, 1);
  assert.equal(p.receita, 'R$ 100,00');
  assert.equal(p.estornados, 1);
});

const ROTULOS = ['Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados'];

// Itens `Rótulo: valor` do painel na página de gestão, na ordem em que aparecem.
async function painelNaPagina(id, cookie = cookieA) {
  const r = await pegar(base, `/organizador/eventos/${id}`, cookie);
  assert.equal(r.status, 200);
  const html = await r.text();
  const lista = /<ul id="painel">([\s\S]*?)<\/ul>/.exec(html);
  assert.ok(lista, 'a página tem a lista do painel');
  assert.match(html, /<h2>Painel<\/h2>/);
  return [...lista[1].matchAll(/<li>(.*?)<\/li>/g)].map((m) => m[1]);
}

test('a página de gestão mostra os seis rótulos, na ordem, em rascunho e publicado', async () => {
  for (const publicar of [false, true]) {
    const id = await novoEvento({ lotacao: '3', publicar });
    assert.deepEqual(await painelNaPagina(id), [
      'Confirmados: 0',
      'Pendentes: 0',
      'Check-ins: 0',
      'Vagas disponíveis: 3',
      'Receita: R$ 0,00',
      'Estornados: 0',
    ]);
  }
});

test('a página mostra os números de um evento com ingressos em vários status', async () => {
  const id = await novoEvento({ lotacao: '10' });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 10000 });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 25000, checkedIn: true });
  await inserirIngresso(id, { status: 'pending' });
  await inserirIngresso(id, { status: 'declined' });
  await inserirIngresso(id, { status: 'refunded' });
  const itens = await painelNaPagina(id);
  assert.deepEqual(itens, [
    'Confirmados: 2',
    'Pendentes: 1',
    'Check-ins: 1',
    'Vagas disponíveis: 7',
    'Receita: R$ 350,00',
    'Estornados: 1',
  ]);
  assert.deepEqual(
    itens.map((i) => i.split(':')[0]),
    ROTULOS,
  );
});

test('evento cancelado mostra Vagas disponíveis 0 e os estornados', async () => {
  const id = await novoEvento({ lotacao: '4' });
  await inserirIngresso(id, { status: 'confirmed' });
  await inserirIngresso(id, { status: 'confirmed', checkedIn: true });
  await pool.query("UPDATE eventos SET status = 'cancelado' WHERE id = $1", [id]);
  await pool.query("UPDATE ingressos SET status = 'refunded' WHERE evento_id = $1 AND status = 'confirmed'", [id]);
  assert.deepEqual(await painelNaPagina(id), [
    'Confirmados: 0',
    'Pendentes: 0',
    'Check-ins: 0',
    'Vagas disponíveis: 0',
    'Receita: R$ 0,00',
    'Estornados: 2',
  ]);
});

const APROVA_RAPIDO = '4111111111110001';

// Compra pela vitrine como o participante e espera a confirmação; devolve o id do ingresso.
async function comprarEConfirmar(eventoId) {
  const r = await comprarNaVitrine(base, participante.cookie, eventoId, APROVA_RAPIDO);
  assert.equal(r.status, 303);
  const { rows } = await pool.query(
    'SELECT id FROM ingressos WHERE evento_id = $1 AND comprador_id IS NOT NULL ORDER BY criado_em DESC LIMIT 1',
    [eventoId],
  );
  assert.equal(await esperarStatus(rows[0].id, 'confirmed', 10_000), 'confirmed');
  return rows[0].id;
}

test('Receita soma o preço pago em cada compra, mesmo depois de mudar o preço', async () => {
  const campos = {
    nome: `Evento painel preço ${Math.random().toString(36).slice(2, 10)}`,
    inicio: '2099-06-15T20:00',
    local: 'Local de teste',
    lotacao: '3',
    preco: '100,00',
  };
  const id = await criarEvento(base, cookieA, campos);
  await publicarEvento(base, cookieA, id);

  await comprarEConfirmar(id);
  await comprarEConfirmar(id);

  const editou = await postarForm(base, `/organizador/eventos/${id}/editar`, { ...campos, preco: '150,00' }, cookieA);
  assert.equal(editou.status, 303);
  assert.deepEqual(await painelNaPagina(id), [
    'Confirmados: 2',
    'Pendentes: 0',
    'Check-ins: 0',
    'Vagas disponíveis: 1',
    'Receita: R$ 200,00',
    'Estornados: 0',
  ]);

  await comprarEConfirmar(id);
  assert.deepEqual(await painelNaPagina(id), [
    'Confirmados: 3',
    'Pendentes: 0',
    'Check-ins: 0',
    'Vagas disponíveis: 0',
    'Receita: R$ 350,00',
    'Estornados: 0',
  ]);
});

test('compra pendente conta em Pendentes e ocupa vaga; recusada não aparece', async () => {
  const id = await novoEvento({ lotacao: '5', preco: '10,00' });
  const lento = await comprarNaVitrine(base, participante.cookie, id, '4111111111110003');
  assert.equal(lento.status, 303);
  const recusada = await comprarNaVitrine(base, participante.cookie, id, '4111111111110002');
  assert.equal(recusada.status, 303);
  // Nos gates o 0003 vence em cerca de 300 ms: a resposta dele é adiada já, para ele seguir pendente.
  await pool.query(
    "UPDATE ingressos SET gateway_resolve_em = now() + interval '1 hour' WHERE evento_id = $1 AND cartao_final = '0003'",
    [id],
  );
  const { rows } = await pool.query(
    "SELECT id FROM ingressos WHERE evento_id = $1 AND cartao_final = '0002'",
    [id],
  );
  assert.equal(await esperarStatus(rows[0].id, 'declined', 10_000), 'declined');
  assert.deepEqual(await painelNaPagina(id), [
    'Confirmados: 0',
    'Pendentes: 1',
    'Check-ins: 0',
    'Vagas disponíveis: 4',
    'Receita: R$ 0,00',
    'Estornados: 0',
  ]);
});

test('venda do canal api, criada com comprar, soma igual à da vitrine', async () => {
  const id = await novoEvento({ lotacao: '5', preco: '40,00' });
  await comprarEConfirmar(id);
  const { ingresso } = await comprar({
    eventoId: id,
    compradorEmail: 'parceiro@example.com',
    canal: 'api',
    cartao: APROVA_RAPIDO,
  });
  assert.equal(ingresso.canal, 'api');
  assert.equal(ingresso.comprador_id, null);
  assert.equal(await esperarStatus(ingresso.id, 'confirmed', 10_000), 'confirmed');
  assert.deepEqual(await painelNaPagina(id), [
    'Confirmados: 2',
    'Pendentes: 0',
    'Check-ins: 0',
    'Vagas disponíveis: 3',
    'Receita: R$ 80,00',
    'Estornados: 0',
  ]);
});

test('trocar o canal e o comprador de um ingresso não muda nenhum número', async () => {
  const id = await novoEvento({ lotacao: '5', preco: '60,00' });
  await comprarEConfirmar(id);
  const segundo = await comprarEConfirmar(id);
  const antes = await painelNaPagina(id);
  await pool.query("UPDATE ingressos SET canal = 'api', comprador_id = NULL WHERE id = $1", [segundo]);
  assert.deepEqual(await painelNaPagina(id), antes);
});

test('só o dono vê o painel: organizador B, participante e visitante não recebem número', async () => {
  const id = await novoEvento({ lotacao: '5', preco: '77,00' });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 7700 });
  const caminho = `/organizador/eventos/${id}`;
  const rotulos = ['Painel', 'Confirmados', 'Pendentes', 'Check-ins', 'Vagas disponíveis', 'Receita', 'Estornados', 'R$ 77,00'];

  const nome = (await pool.query('SELECT nome FROM eventos WHERE id = $1', [id])).rows[0].nome;
  const respostas = {
    outroOrganizador: await pegar(base, caminho, cookieB),
    participante: await pegar(base, caminho, participante.cookie),
    visitante: await pegar(base, caminho),
  };
  assert.equal(respostas.outroOrganizador.status, 404);
  assert.match(await respostas.outroOrganizador.clone().text(), /Evento não encontrado\./);
  assert.equal(respostas.participante.status, 403);
  assert.equal(respostas.visitante.status, 303);
  assert.match(respostas.visitante.headers.get('location'), /^\/entrar/);
  for (const [quem, r] of Object.entries(respostas)) {
    const corpo = await r.text();
    for (const termo of [...rotulos, nome]) {
      assert.ok(!corpo.includes(termo), `${quem} não deve ver "${termo}"`);
    }
  }
});

test('Receita acima do limite do INTEGER do Postgres soma certo e a página responde 200', async () => {
  // Dois ingressos de R$ 15.000.000,00 (preço que a validação aceita): 3.000.000.000 de centavos.
  const id = await novoEvento({ lotacao: '5', preco: '15000000,00' });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 1_500_000_000 });
  await inserirIngresso(id, { status: 'confirmed', precoCents: 1_500_000_000 });
  const p = await calcularPainel(await eventoDe(id));
  assert.equal(p.receitaCents, 3_000_000_000);
  assert.equal(p.receita, 'R$ 30.000.000,00');
  assert.deepEqual(await painelNaPagina(id), [
    'Confirmados: 2',
    'Pendentes: 0',
    'Check-ins: 0',
    'Vagas disponíveis: 3',
    'Receita: R$ 30.000.000,00',
    'Estornados: 0',
  ]);
});

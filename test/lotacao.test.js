import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import {
  subirApp,
  comprarNaVitrine,
  criarEvento,
  criarParticipante,
  entrarOrganizador,
  pegar,
  postarForm,
  publicarEvento,
} from './apoio.js';

let app;
let base;
let cookieA;
let cookieP;

before(async () => {
  app = await subirApp();
  base = app.base;
  cookieA = await entrarOrganizador(base, 'a');
  cookieP = (await criarParticipante(base)).cookie;
});

after(async () => {
  await app.fechar();
  await pool.end();
});

const APROVA_LENTO = '4111111111110003';
const APROVA_RAPIDO = '4111111111110001';

// Devolve os campos do formulário, para a edição repetir os valores atuais trocando só o pedido.
async function novoEvento(dados = {}) {
  const campos = {
    nome: `Evento lotação ${Math.random().toString(36).slice(2, 10)}`,
    inicio: '2099-06-15T20:00',
    local: 'Local de teste',
    lotacao: '3',
    preco: '50,00',
    ...dados,
  };
  const id = await criarEvento(base, cookieA, campos);
  await publicarEvento(base, cookieA, id);
  return { id, campos };
}

const editar = ({ id, campos }, mudancas) =>
  postarForm(base, `/organizador/eventos/${id}/editar`, { ...campos, ...mudancas }, cookieA);
const comprar = (id, cartao = APROVA_LENTO) => comprarNaVitrine(base, cookieP, id, cartao);
const lotacaoDe = async (id) =>
  (await pool.query('SELECT lotacao FROM eventos WHERE id = $1', [id])).rows[0].lotacao;
const ocupadasDe = async (id) =>
  (
    await pool.query(
      "SELECT count(*)::int AS n FROM ingressos WHERE evento_id = $1 AND status IN ('pending', 'confirmed')",
      [id],
    )
  ).rows[0].n;

test('reduzir a lotação abaixo das vagas ocupadas é rejeitado, e nada é gravado (R03)', async () => {
  const evento = await novoEvento();
  assert.equal((await comprar(evento.id, APROVA_RAPIDO)).status, 303);
  assert.equal((await comprar(evento.id)).status, 303);

  const r = await editar(evento, { lotacao: '1', nome: 'Não pode gravar' });
  assert.equal(r.status, 422);
  const html = await r.text();
  assert.ok(html.includes('A lotação não pode ficar menor que as vagas ocupadas (2).'));
  assert.ok(html.includes('name="lotacao" value="1"'), 'o formulário volta com o digitado');
  assert.equal(await lotacaoDe(evento.id), 3);
  const { rows } = await pool.query('SELECT nome FROM eventos WHERE id = $1', [evento.id]);
  assert.equal(rows[0].nome, evento.campos.nome);

  // Igual às vagas ocupadas é permitido.
  assert.equal((await editar(evento, { lotacao: '2' })).status, 303);
  assert.equal(await lotacaoDe(evento.id), 2);
});

test('aumentar a lotação reabre a compra para quem via Ingressos esgotados', async () => {
  const evento = await novoEvento({ lotacao: '1' });
  assert.equal((await comprar(evento.id)).status, 303);
  assert.equal((await comprar(evento.id)).status, 409);
  const antes = await (await pegar(base, `/eventos/${evento.id}`, cookieP)).text();
  assert.ok(antes.includes('Ingressos esgotados'));

  assert.equal((await editar(evento, { lotacao: '3' })).status, 303);
  const depois = await (await pegar(base, `/eventos/${evento.id}`, cookieP)).text();
  assert.ok(depois.includes('Vagas disponíveis: 2'));
  assert.ok(depois.includes('>Comprar</button>'));
  assert.equal((await comprar(evento.id)).status, 303);
});

test('o preço novo vale só para as compras seguintes; o ingresso guarda o da compra', async () => {
  const evento = await novoEvento();
  assert.equal((await comprar(evento.id)).status, 303);
  assert.equal((await editar(evento, { preco: '80,00' })).status, 303);
  assert.equal((await comprar(evento.id)).status, 303);
  const { rows } = await pool.query(
    'SELECT preco_cents FROM ingressos WHERE evento_id = $1 ORDER BY criado_em',
    [evento.id],
  );
  assert.deepEqual(rows.map((r) => r.preco_cents), [5000, 8000]);
});

test('edição de lotação concorrente com compras: as ocupadas nunca passam da lotação (5 rodadas)', async () => {
  for (let rodada = 1; rodada <= 5; rodada += 1) {
    const evento = await novoEvento({ lotacao: '10' });
    const compras = Array.from({ length: 10 }, () => comprar(evento.id));
    // A edição entra em posições diferentes da fila a cada rodada.
    const atraso = (rodada - 1) * 4;
    const edicao = new Promise((r) => setTimeout(r, atraso)).then(() => editar(evento, { lotacao: '5' }));
    const [resultadoEdicao, ...respostas] = await Promise.all([edicao, ...compras]);
    await Promise.all([resultadoEdicao, ...respostas].map((r) => r.arrayBuffer()));

    const lotacao = await lotacaoDe(evento.id);
    const ocupadas = await ocupadasDe(evento.id);
    assert.ok(ocupadas <= lotacao, `rodada ${rodada}: ${ocupadas} ocupadas, lotação ${lotacao}`);
    assert.equal(ocupadas, respostas.filter((r) => r.status === 303).length, `rodada ${rodada}`);
    if (resultadoEdicao.status === 303) assert.equal(lotacao, 5, `rodada ${rodada}`);
    else {
      assert.equal(resultadoEdicao.status, 422, `rodada ${rodada}`);
      assert.equal(lotacao, 10, `rodada ${rodada}`);
    }
  }
});

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { gerarId } from '../src/ids.js';
import { criarEvento } from '../src/eventos.js';
import {
  decidir,
  faixaDoCartao,
  iniciarGateway,
  lerEscala,
  pararGateway,
  processarRespostas,
} from '../src/gateway.js';
import { esperarStatus } from './apoio.js';

let eventoId;

before(async () => {
  await migrar();
  await semear();
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  const evento = await criarEvento(rows[0].id, {
    nome: 'Evento do gateway',
    inicio: new Date('2099-01-01T12:00:00Z'),
    local: 'Local',
    lotacao: 100,
    precoCents: 5000,
  });
  eventoId = evento.id;
});

after(() => pool.end());

const cartao = (final) => `411111111111${final}`;

test('decisão e faixa de atraso de cada final de cartão, na escala 1', () => {
  const casos = [
    ['0001', 'aprovar', 2_000, 4_500],
    ['0002', 'recusar', 2_000, 4_500],
    ['0003', 'aprovar', 30_000, 39_000],
    ['0004', 'recusar', 30_000, 39_000],
    ['9999', 'recusar', 2_000, 4_500],
    ['0000', 'recusar', 2_000, 4_500],
  ];
  for (const [final, decisao, minMs, maxMs] of casos) {
    assert.deepEqual(faixaDoCartao(cartao(final)), { decisao, minMs, maxMs }, final);
    assert.deepEqual(decidir(cartao(final), 1, () => 0), { decisao, atrasoMs: minMs }, final);
    assert.deepEqual(decidir(cartao(final), 1, () => 0.5), { decisao, atrasoMs: (minMs + maxMs) / 2 });
    for (let i = 0; i < 50; i += 1) {
      const { atrasoMs } = decidir(cartao(final), 1);
      assert.ok(atrasoMs >= minMs && atrasoMs <= maxMs, `${final}: ${atrasoMs}`);
    }
  }
  assert.equal(decidir(cartao('0003'), 0.01, () => 0).atrasoMs, 300);
});

test('a escala é 1 por padrão e com valor inválido', (t) => {
  const aviso = t.mock.method(console, 'warn', () => {});
  assert.equal(lerEscala(undefined), 1);
  assert.equal(aviso.mock.callCount(), 0);
  for (const invalido of ['', 'abc', '0', '-0.5', '1.5', 'NaN', 'Infinity']) {
    assert.equal(lerEscala(invalido), 1, invalido);
  }
  assert.equal(aviso.mock.callCount(), 7);
  assert.equal(lerEscala('0.01'), 0.01);
  assert.equal(lerEscala('1'), 1);
});

test('a escala é lida de GATEWAY_ESCALA_ATRASO quando o módulo carrega', () => {
  const ler = (valor) => {
    const env = { ...process.env };
    delete env.GATEWAY_ESCALA_ATRASO;
    if (valor !== undefined) env.GATEWAY_ESCALA_ATRASO = valor;
    const codigo = "import('./src/gateway.js').then((g) => console.log(g.ESCALA_ATRASO))";
    return execFileSync(process.execPath, ['-e', codigo], {
      env,
      cwd: new URL('..', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  };
  assert.equal(ler(undefined), '1');
  assert.equal(ler('muito'), '1');
  assert.equal(ler('0.25'), '0.25');
});

async function inserir(status, decisao, atrasoSegundos) {
  const id = gerarId('tkt');
  await pool.query(
    `INSERT INTO ingressos (id, evento_id, comprador_email, canal, codigo, status, preco_cents,
                            cartao_final, gateway_decisao, gateway_resolve_em)
     VALUES ($1, $2, 'gateway@example.com', 'api', $3, $4, 5000, '0001', $5,
             now() + make_interval(secs => $6))`,
    [id, eventoId, gerarId('c'), status, decisao, atrasoSegundos],
  );
  return id;
}

const statusDe = async (id) =>
  (await pool.query('SELECT status, resolvido_em FROM ingressos WHERE id = $1', [id])).rows[0];

test('processarRespostas aplica as respostas vencidas e só elas', async () => {
  const aprovado = await inserir('pending', 'aprovar', -1);
  const recusado = await inserir('pending', 'recusar', -1);
  const futuro = await inserir('pending', 'aprovar', 3600);
  // esperarStatus chama processarRespostas: o aplicador de outro arquivo de teste pode estar com a
  // linha travada, e então a resposta só aparece quando ele grava.
  assert.equal(await esperarStatus(aprovado, 'confirmed'), 'confirmed');
  assert.ok((await statusDe(aprovado)).resolvido_em);
  assert.equal(await esperarStatus(recusado, 'declined'), 'declined');
  assert.equal((await statusDe(futuro)).status, 'pending');
});

test('resposta tardia não muda um ingresso que já não está pending', async () => {
  const ids = [];
  for (const status of ['cancelled', 'refunded', 'declined', 'confirmed']) {
    ids.push([status, await inserir(status, status === 'confirmed' ? 'recusar' : 'aprovar', -1)]);
  }
  await processarRespostas();
  for (const [status, id] of ids) {
    const depois = await statusDe(id);
    assert.equal(depois.status, status);
    assert.equal(depois.resolvido_em, null);
  }
});

test('o aplicador roda sozinho depois de iniciarGateway e para com pararGateway', async () => {
  const id = await inserir('pending', 'aprovar', -1);
  iniciarGateway();
  try {
    const fim = Date.now() + 5_000;
    while ((await statusDe(id)).status === 'pending' && Date.now() < fim) {
      await new Promise((r) => setTimeout(r, 50));
    }
  } finally {
    await pararGateway();
  }
  assert.equal((await statusDe(id)).status, 'confirmed');
});

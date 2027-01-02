import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { gerarId } from '../src/ids.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { criarEvento, publicarEvento } from '../src/eventos.js';
import { gerarCodigo } from '../src/compras.js';
import { processarRespostas } from '../src/gateway.js';
import { esperarStatus } from './apoio.js';

// O banco é dividido entre arquivos de teste que rodam ao mesmo tempo, e qualquer um pode chamar
// processarRespostas: ingresso que precisa continuar pending tem a resposta adiada em uma hora.

let organizadorId;

before(async () => {
  await migrar();
  await semear();
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  organizadorId = rows[0].id;
});

after(() => pool.end());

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

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';
import { gerarId } from '../src/ids.js';
import { criarEvento } from '../src/eventos.js';

let eventoId;

before(async () => {
  await migrar();
  await semear();
  const { rows } = await pool.query("SELECT id FROM usuarios WHERE email = 'organizador.a@example.com'");
  const evento = await criarEvento(rows[0].id, {
    nome: 'Evento da tabela de ingressos',
    inicio: new Date('2099-01-01T12:00:00Z'),
    local: 'Local',
    lotacao: 5,
    precoCents: 5000,
  });
  eventoId = evento.id;
});

after(() => pool.end());

// Insere um ingresso válido, trocando as colunas de `extra`.
function inserir(extra = {}) {
  const c = {
    id: gerarId('tkt'),
    evento_id: eventoId,
    comprador_email: 'alguem@example.com',
    canal: 'vitrine',
    codigo: gerarId('c'),
    preco_cents: 5000,
    cartao_final: '0001',
    gateway_decisao: 'aprovar',
    gateway_resolve_em: new Date(Date.now() + 3600_000),
    ...extra,
  };
  const colunas = Object.keys(c);
  return pool.query(
    `INSERT INTO ingressos (${colunas.join(', ')})
     VALUES (${colunas.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
    Object.values(c),
  );
}

test('o ingresso nasce pendente e com checked_in falso', async () => {
  const { rows } = await inserir();
  assert.equal(rows[0].status, 'pending');
  assert.equal(rows[0].checked_in, false);
  assert.equal(rows[0].comprador_id, null);
  assert.equal(rows[0].resolvido_em, null);
});

test('status e canal só aceitam os valores previstos', async () => {
  for (const status of ['pending', 'confirmed', 'declined', 'cancelled', 'refunded']) {
    await inserir({ status });
  }
  await assert.rejects(inserir({ status: 'pendente' }), /check/i);
  await inserir({ canal: 'api' });
  await assert.rejects(inserir({ canal: 'balcao' }), /check/i);
  await assert.rejects(inserir({ gateway_decisao: 'talvez' }), /check/i);
});

test('o código do ingresso é único', async () => {
  const codigo = gerarId('c');
  await inserir({ codigo });
  await assert.rejects(inserir({ codigo }), /unique|duplicate/i);
});

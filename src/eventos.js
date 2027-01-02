import { pool, transacao } from './db.js';
import { gerarId } from './ids.js';
import { deEntradaLocal } from './datas.js';
import { reaisParaCentavos } from './dinheiro.js';
import { contarOcupadas } from './compras.js';

export const MSG_EVENTO = {
  nome: 'Informe o nome do evento.',
  inicio: 'Informe a data e a hora de início.',
  inicioPassado: 'A data de início precisa estar no futuro.',
  local: 'Informe o local.',
  lotacao: 'A lotação precisa ser um número inteiro de no mínimo 1.',
  preco: 'O preço precisa ser um valor em reais maior que zero.',
};

export const msgLotacaoAbaixoDasOcupadas = (ocupadas) =>
  `A lotação não pode ficar menor que as vagas ocupadas (${ocupadas}).`;

const MAX_INTEIRO = 2147483647; // limite do INTEGER do Postgres
const COLUNAS = 'id, organizador_id, nome, inicio, local, lotacao, preco_cents, status, criado_em';

// Valor de campo de formulário: só texto (campo repetido ou ausente vira vazio).
const texto = (valor) => (typeof valor === 'string' ? valor : '');

// Valida os campos do formulário de evento (R01): nome, inicio, local, lotacao, preco.
// Devolve { erros, dados, valores }:
//  - erros: todas as mensagens que se aplicam, na ordem dos campos;
//  - dados: { nome, inicio (Date), local, lotacao, precoCents } quando erros está vazio, senão null;
//  - valores: o que foi digitado (texto), para o formulário voltar preenchido.
export function validarEvento(corpo, agora = new Date()) {
  const c = corpo ?? {};
  const valores = {
    nome: texto(c.nome),
    inicio: texto(c.inicio),
    local: texto(c.local),
    lotacao: texto(c.lotacao),
    preco: texto(c.preco),
  };
  const erros = [];

  const nome = valores.nome.trim();
  if (nome === '') erros.push(MSG_EVENTO.nome);

  const inicio = deEntradaLocal(valores.inicio);
  if (inicio === null) erros.push(MSG_EVENTO.inicio);
  else if (inicio.getTime() <= agora.getTime()) erros.push(MSG_EVENTO.inicioPassado);

  const local = valores.local.trim();
  if (local === '') erros.push(MSG_EVENTO.local);

  const lotacaoTexto = valores.lotacao.trim();
  const lotacao = /^\d+$/.test(lotacaoTexto) ? Number(lotacaoTexto) : NaN;
  if (!(lotacao >= 1 && lotacao <= MAX_INTEIRO)) erros.push(MSG_EVENTO.lotacao);

  const precoCents = reaisParaCentavos(valores.preco);
  if (precoCents === null || precoCents <= 0) erros.push(MSG_EVENTO.preco);

  if (erros.length > 0) return { erros, dados: null, valores };
  return { erros, dados: { nome, inicio, local, lotacao, precoCents }, valores };
}

// Cria o evento como rascunho (R02) e devolve a linha criada.
export async function criarEvento(organizadorId, dados) {
  const { rows } = await pool.query(
    `INSERT INTO eventos (id, organizador_id, nome, inicio, local, lotacao, preco_cents)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${COLUNAS}`,
    [gerarId('evt'), organizadorId, dados.nome, dados.inicio, dados.local, dados.lotacao, dados.precoCents],
  );
  return rows[0];
}

export async function listarDoOrganizador(organizadorId) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM eventos WHERE organizador_id = $1 ORDER BY inicio, id`,
    [organizadorId],
  );
  return rows;
}

// O evento só se for do organizador; senão null (inexistente e de outro dono são indistinguíveis, R13).
export async function buscarDoDono(id, organizadorId) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM eventos WHERE id = $1 AND organizador_id = $2`,
    [id, organizadorId],
  );
  return rows[0] ?? null;
}

// Atualiza os dados do evento do organizador numa transação: trava a linha (FOR UPDATE), a mesma
// trava das compras, e só então conta as vagas ocupadas e grava. Assim a lotação nova nunca fica
// abaixo das vagas ocupadas (R03), mesmo com compras simultâneas. O preço novo vale só para as
// compras seguintes: cada ingresso guarda o seu.
// Evento cancelado não se edita (R11): o status é lido com a trava, que o cancelamento também pega.
// Devolve a linha atualizada; null se o evento não for do organizador; ou, sem gravar nada,
// { erro: 'cancelado' } ou { erro: 'lotacao_abaixo_ocupadas', ocupadas }.
export async function atualizarEvento(id, organizadorId, dados) {
  return transacao(async (client) => {
    const { rows: travado } = await client.query(
      'SELECT status FROM eventos WHERE id = $1 AND organizador_id = $2 FOR UPDATE',
      [id, organizadorId],
    );
    if (travado.length === 0) return null;
    if (travado[0].status === 'cancelado') return { erro: 'cancelado' };
    const ocupadas = await contarOcupadas(id, client);
    if (dados.lotacao < ocupadas) return { erro: 'lotacao_abaixo_ocupadas', ocupadas };
    const { rows } = await client.query(
      `UPDATE eventos
          SET nome = $3, inicio = $4, local = $5, lotacao = $6, preco_cents = $7
        WHERE id = $1 AND organizador_id = $2
      RETURNING ${COLUNAS}`,
      [id, organizadorId, dados.nome, dados.inicio, dados.local, dados.lotacao, dados.precoCents],
    );
    return rows[0];
  });
}

// Rascunho vira publicado. Devolve a linha, ou null se não for do organizador ou não estiver em rascunho.
export async function publicarEvento(id, organizadorId) {
  const { rows } = await pool.query(
    `UPDATE eventos SET status = 'publicado'
      WHERE id = $1 AND organizador_id = $2 AND status = 'rascunho'
    RETURNING ${COLUNAS}`,
    [id, organizadorId],
  );
  return rows[0] ?? null;
}

export async function listarVitrine() {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM eventos WHERE status = 'publicado' ORDER BY inicio, id`,
  );
  return rows;
}

export async function buscarPublicado(id) {
  const { rows } = await pool.query(
    `SELECT ${COLUNAS} FROM eventos WHERE id = $1 AND status = 'publicado'`,
    [id],
  );
  return rows[0] ?? null;
}

// Núcleo de compra, único para a vitrine e para a API de parceiros (F05): os dois canais dividem
// a mesma lotação. Vagas ocupadas são os ingressos pending e confirmed (R05); não há contador
// desnormalizado, a contagem é sempre feita sobre a tabela ingressos.
import { randomInt } from 'node:crypto';
import { pool, transacao } from './db.js';
import { gerarId } from './ids.js';
import { decidir } from './gateway.js';

export const MSG_COMPRA = {
  cartao: 'Informe um cartão com 16 dígitos.',
  esgotado: 'Ingressos esgotados',
};

// Status guardado no banco (o da API) para o rótulo mostrado na interface.
export const ROTULO_STATUS = Object.freeze({
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
});

// Código do ingresso (R09): 8 caracteres, sem 0, O, 1 e I, que se confundem na leitura.
const ALFABETO_CODIGO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TAMANHO_CODIGO = 8;
const TENTATIVAS_CODIGO = 5;

export function gerarCodigo() {
  let codigo = '';
  for (let i = 0; i < TAMANHO_CODIGO; i += 1) codigo += ALFABETO_CODIGO[randomInt(ALFABETO_CODIGO.length)];
  return codigo;
}

// Tira espaços e hífens e devolve os 16 dígitos, ou null se o cartão for inválido.
export function validarCartao(texto) {
  if (typeof texto !== 'string') return null;
  const digitos = texto.replace(/[\s-]/g, '');
  return /^\d{16}$/.test(digitos) ? digitos : null;
}

export async function contarOcupadas(eventoId, client = pool) {
  const { rows } = await client.query(
    `SELECT count(*)::int AS ocupadas FROM ingressos
      WHERE evento_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventoId],
  );
  return rows[0].ocupadas;
}

// Vagas disponíveis (R05): zero em evento cancelado; senão, lotação menos ocupadas, nunca negativa.
// `evento` é a linha de eventos (id, status, lotacao).
export async function vagasDisponiveis(evento, client = pool) {
  if (evento.status === 'cancelado') return 0;
  return Math.max(0, evento.lotacao - (await contarOcupadas(evento.id, client)));
}

// Compra um ingresso (R06, R07). Recebe o cartão já validado por validarCartao.
// Devolve { ingresso } (pending), ou { erro: 'indisponivel' | 'esgotado' } sem gravar nada.
export async function comprar(
  { eventoId, compradorId = null, compradorEmail, canal, cartao },
  { sortearCodigo = gerarCodigo } = {},
) {
  return transacao(async (client) => {
    // A trava da linha do evento serializa as compras do mesmo evento (e a edição de lotação):
    // só se conta depois que a compra anterior fez commit.
    const { rows: eventos } = await client.query(
      'SELECT id, status, lotacao, preco_cents FROM eventos WHERE id = $1 FOR UPDATE',
      [eventoId],
    );
    const evento = eventos[0];
    if (!evento || evento.status !== 'publicado') return { erro: 'indisponivel' };
    if ((await contarOcupadas(evento.id, client)) >= evento.lotacao) return { erro: 'esgotado' };

    const { decisao, atrasoMs } = decidir(cartao);
    for (let tentativa = 0; tentativa < TENTATIVAS_CODIGO; tentativa += 1) {
      // ON CONFLICT não aborta a transação: com código repetido, sorteia outro.
      // clock_timestamp(): o atraso conta a partir de agora, não do início da transação
      // (que pode ter esperado a trava).
      const { rows } = await client.query(
        `INSERT INTO ingressos (id, evento_id, comprador_id, comprador_email, canal, codigo,
                                preco_cents, cartao_final, gateway_decisao, gateway_resolve_em)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, clock_timestamp() + make_interval(secs => $10))
         ON CONFLICT (codigo) DO NOTHING
         RETURNING *`,
        [
          gerarId('tkt'),
          evento.id,
          compradorId,
          compradorEmail,
          canal,
          sortearCodigo(),
          evento.preco_cents,
          cartao.slice(-4),
          decisao,
          atrasoMs / 1000,
        ],
      );
      if (rows.length > 0) return { ingresso: rows[0] };
    }
    throw new Error('não foi possível gerar um código de ingresso único');
  });
}

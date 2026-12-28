// Gateway de pagamento simulado (R08). A decisão e o instante da resposta são gravados na compra;
// um aplicador periódico entrega as respostas vencidas. Como tudo fica no banco, uma resposta
// pendente sobrevive a reinício.
import { pool } from './db.js';

const INTERVALO_MS = 250;

// As faixas ficam um pouco dentro de "2 a 5 s" e "30 a 40 s", para sobrar margem para o intervalo
// de aplicação.
const RAPIDO = { minMs: 2_000, maxMs: 4_500 };
const LENTO = { minMs: 30_000, maxMs: 39_000 };
const POR_FINAL = {
  '0001': { decisao: 'aprovar', ...RAPIDO },
  '0002': { decisao: 'recusar', ...RAPIDO },
  '0003': { decisao: 'aprovar', ...LENTO },
  '0004': { decisao: 'recusar', ...LENTO },
};
const QUALQUER_OUTRO = { decisao: 'recusar', ...RAPIDO };

// { decisao, minMs, maxMs } do cartão (só os 4 últimos dígitos contam), no modo padrão.
export function faixaDoCartao(cartao) {
  return POR_FINAL[cartao.slice(-4)] ?? QUALQUER_OUTRO;
}

// GATEWAY_ESCALA_ATRASO multiplica o atraso e existe só para os testes. Sem a variável, ou com um
// valor que não é número maior que 0 e até 1, a escala é 1 (modo padrão).
export function lerEscala(valor) {
  if (valor === undefined) return 1;
  const numero = Number(valor);
  if (numero > 0 && numero <= 1) return numero;
  console.warn(`GATEWAY_ESCALA_ATRASO inválido (${JSON.stringify(valor)}): usando 1`);
  return 1;
}

export const ESCALA_ATRASO = lerEscala(process.env.GATEWAY_ESCALA_ATRASO);

// Decisão do gateway e atraso sorteado (uniforme dentro da faixa) para o cartão.
export function decidir(cartao, escala = ESCALA_ATRASO, sorteio = Math.random) {
  const { decisao, minMs, maxMs } = faixaDoCartao(cartao);
  return { decisao, atrasoMs: (minMs + sorteio() * (maxMs - minMs)) * escala };
}

// Aplica as respostas vencidas e devolve quantos ingressos mudaram. O `status = 'pending'` é a
// proteção de R11: se o ingresso já mudou de status, a resposta tardia não muda nada.
export async function processarRespostas() {
  const { rowCount } = await pool.query(
    `UPDATE ingressos
        SET status = CASE gateway_decisao WHEN 'aprovar' THEN 'confirmed' ELSE 'declined' END,
            resolvido_em = now()
      WHERE status = 'pending' AND gateway_resolve_em <= now()`,
  );
  return rowCount;
}

let temporizador = null;
let emAndamento = null;

export function iniciarGateway() {
  if (temporizador) return;
  temporizador = setInterval(() => {
    if (emAndamento) return; // um ciclo por vez
    emAndamento = processarRespostas()
      .catch((erro) => console.error('gateway: falha ao aplicar respostas:', erro.message))
      .finally(() => {
        emAndamento = null;
      });
  }, INTERVALO_MS);
}

// Para o aplicador e espera o ciclo em andamento, para o pool poder ser fechado em seguida.
export async function pararGateway() {
  clearInterval(temporizador);
  temporizador = null;
  await emAndamento;
}

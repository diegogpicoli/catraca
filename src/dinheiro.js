// Limite do INTEGER do Postgres: valor maior que isso não cabe nas colunas de centavos.
const MAX_INTEIRO = 2147483647;

// Lê um valor em reais digitado (45, 45,5, 45,50, 45.50) e devolve centavos inteiros,
// ou null se o texto for inválido. Zero é válido aqui: quem exige "maior que zero" é a regra do evento.
export function reaisParaCentavos(texto) {
  if (typeof texto !== 'string') return null;
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(texto.trim());
  if (!m) return null;
  const centavos = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(centavos) || centavos > MAX_INTEIRO) return null;
  return centavos;
}

// R$ 45,00 / R$ 1.234,50: espaço comum, vírgula decimal e ponto de milhar (nunca o espaço do Intl).
export function formatarReais(cents) {
  const negativo = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const reais = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const resto = String(abs % 100).padStart(2, '0');
  return `${negativo ? '-' : ''}R$ ${reais},${resto}`;
}

// Valor para preencher um campo de formulário: 4500 -> 45,00 (sem ponto de milhar, que
// reaisParaCentavos não aceitaria de volta).
export function centavosParaEntrada(cents) {
  return `${Math.trunc(cents / 100)},${String(cents % 100).padStart(2, '0')}`;
}

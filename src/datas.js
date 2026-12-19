// Datas do produto: sempre no fuso America/Sao_Paulo, que desde 2019 não tem horário de verão
// e fica fixo em -03:00. Por isso as contas usam esse deslocamento e não dependem do fuso do container.
const DESLOCAMENTO_MS = 3 * 60 * 60 * 1000;
const ENTRADA_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

const dois = (n) => String(n).padStart(2, '0');

// Partes (ano, mês, dia, hora, minuto, segundo) do horário de Brasília de um instante.
function partesLocais(date) {
  const d = new Date(date.getTime() - DESLOCAMENTO_MS);
  return {
    ano: String(d.getUTCFullYear()).padStart(4, '0'),
    mes: dois(d.getUTCMonth() + 1),
    dia: dois(d.getUTCDate()),
    hora: dois(d.getUTCHours()),
    minuto: dois(d.getUTCMinutes()),
    segundo: dois(d.getUTCSeconds()),
  };
}

// Lê o valor de um <input type="datetime-local"> (AAAA-MM-DDTHH:MM) como horário de
// America/Sao_Paulo. Devolve um Date, ou null se o texto for inválido (formato ou data inexistente).
export function deEntradaLocal(texto) {
  if (typeof texto !== 'string') return null;
  const m = ENTRADA_LOCAL.exec(texto.trim());
  if (!m) return null;
  const [ano, mes, dia, hora, minuto, segundo] = m.slice(1).map((v) => (v === undefined ? 0 : Number(v)));
  if (ano < 1) return null;
  const d = new Date(0);
  d.setUTCFullYear(ano, mes - 1, dia);
  d.setUTCHours(hora, minuto, segundo, 0);
  // Se o Date "arrumou" algum campo (30/02, hora 25...), a data digitada não existe.
  if (
    d.getUTCFullYear() !== ano ||
    d.getUTCMonth() !== mes - 1 ||
    d.getUTCDate() !== dia ||
    d.getUTCHours() !== hora ||
    d.getUTCMinutes() !== minuto
  ) {
    return null;
  }
  return new Date(d.getTime() + DESLOCAMENTO_MS);
}

// Inverso de deEntradaLocal: AAAA-MM-DDTHH:MM, para preencher o formulário de edição.
export function paraEntradaLocal(date) {
  const p = partesLocais(date);
  return `${p.ano}-${p.mes}-${p.dia}T${p.hora}:${p.minuto}`;
}

// DD/MM/AAAA HH:MM no horário de Brasília.
export function formatarData(date) {
  const p = partesLocais(date);
  return `${p.dia}/${p.mes}/${p.ano} ${p.hora}:${p.minuto}`;
}

// AAAA-MM-DDTHH:MM:SS-03:00, para o startsAt da API de parceiros.
export function paraIsoComOffset(date) {
  const p = partesLocais(date);
  return `${p.ano}-${p.mes}-${p.dia}T${p.hora}:${p.minuto}:${p.segundo}-03:00`;
}

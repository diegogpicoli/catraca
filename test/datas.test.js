import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deEntradaLocal, paraEntradaLocal, formatarData, paraIsoComOffset } from '../src/datas.js';
import { reaisParaCentavos, formatarReais, centavosParaEntrada } from '../src/dinheiro.js';

// Referência independente: Intl com o fuso real.
function viaIntl(date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'America/Sao_Paulo',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value]),
  );
  return p;
}

test('deEntradaLocal lê o texto como horário de Brasília (UTC-3)', () => {
  assert.equal(deEntradaLocal('2027-06-15T20:00').toISOString(), '2027-06-15T23:00:00.000Z');
  assert.equal(deEntradaLocal('2027-06-15T22:30').toISOString(), '2027-06-16T01:30:00.000Z');
  assert.equal(deEntradaLocal('2027-12-31T23:59').toISOString(), '2028-01-01T02:59:00.000Z');
  assert.equal(deEntradaLocal(' 2027-06-15T20:00 ').toISOString(), '2027-06-15T23:00:00.000Z');
  assert.equal(deEntradaLocal('2027-06-15T20:00:30').toISOString(), '2027-06-15T23:00:30.000Z');
});

test('deEntradaLocal devolve null para texto inválido', () => {
  for (const ruim of ['', 'abc', '2027-06-15', '2027-06-15 20:00', '2027-13-01T10:00', '2027-02-30T10:00',
    '2027-06-15T24:00', '2027-06-15T10:60', '27-06-15T10:00', '0000-01-01T10:00', undefined, null, 5, ['x']]) {
    assert.equal(deEntradaLocal(ruim), null, String(ruim));
  }
  assert.ok(deEntradaLocal('2028-02-29T10:00'), '2028 é bissexto');
  assert.equal(deEntradaLocal('2027-02-29T10:00'), null);
});

test('paraEntradaLocal é o inverso de deEntradaLocal', () => {
  for (const texto of ['2027-06-15T20:00', '2027-01-01T00:00', '2027-12-31T23:59', '2030-03-10T03:05']) {
    assert.equal(paraEntradaLocal(deEntradaLocal(texto)), texto);
  }
});

test('formatarData devolve DD/MM/AAAA HH:MM', () => {
  assert.equal(formatarData(deEntradaLocal('2027-06-15T20:00')), '15/06/2027 20:00');
  assert.equal(formatarData(new Date('2027-01-01T02:59:00Z')), '31/12/2026 23:59');
  assert.equal(formatarData(new Date('2027-01-01T03:00:00Z')), '01/01/2027 00:00');
});

test('paraIsoComOffset devolve AAAA-MM-DDTHH:MM:SS-03:00', () => {
  assert.equal(paraIsoComOffset(deEntradaLocal('2027-06-15T20:00')), '2027-06-15T20:00:00-03:00');
  assert.equal(paraIsoComOffset(new Date('2027-01-01T02:59:07Z')), '2026-12-31T23:59:07-03:00');
});

test('as funções batem com Intl e America/Sao_Paulo ao longo do ano', () => {
  let ms = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 800; i++, ms += 11 * 60 * 60 * 1000 + 17 * 60 * 1000 + 3000) {
    const d = new Date(ms);
    const p = viaIntl(d);
    assert.equal(formatarData(d), `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`);
    assert.equal(
      paraIsoComOffset(d),
      `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}-03:00`,
    );
    assert.equal(paraEntradaLocal(d), `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`);
  }
});

test('reaisParaCentavos aceita os formatos válidos', () => {
  assert.equal(reaisParaCentavos('45'), 4500);
  assert.equal(reaisParaCentavos('45,5'), 4550);
  assert.equal(reaisParaCentavos('45,50'), 4550);
  assert.equal(reaisParaCentavos('45.50'), 4550);
  assert.equal(reaisParaCentavos('45.05'), 4505);
  assert.equal(reaisParaCentavos('0,01'), 1);
  assert.equal(reaisParaCentavos(' 12,34 '), 1234);
  assert.equal(reaisParaCentavos('0'), 0);
});

test('reaisParaCentavos devolve null para texto inválido', () => {
  for (const ruim of ['', ' ', 'abc', '-5', '+5', '45,', ',5', '45,505', '1.234,50', '4 5', '1e3', '45,5,5',
    '99999999999', undefined, null, 4, ['5']]) {
    assert.equal(reaisParaCentavos(ruim), null, String(ruim));
  }
});

test('formatarReais usa espaço comum, vírgula decimal e ponto de milhar', () => {
  assert.equal(formatarReais(4500), 'R$ 45,00');
  assert.equal(formatarReais(4550), 'R$ 45,50');
  assert.equal(formatarReais(5), 'R$ 0,05');
  assert.equal(formatarReais(123450), 'R$ 1.234,50');
  assert.equal(formatarReais(100000000), 'R$ 1.000.000,00');
  assert.ok(!formatarReais(123450).includes('\u00a0'));
  assert.equal(formatarReais(123450).charCodeAt(2), 32);
});

test('centavosParaEntrada gera o texto do formulário e volta igual por reaisParaCentavos', () => {
  assert.equal(centavosParaEntrada(4500), '45,00');
  assert.equal(centavosParaEntrada(4550), '45,50');
  assert.equal(centavosParaEntrada(5), '0,05');
  assert.equal(centavosParaEntrada(123450), '1234,50');
  for (const c of [1, 99, 100, 4505, 123450, 2147483647]) {
    assert.equal(reaisParaCentavos(centavosParaEntrada(c)), c);
  }
});

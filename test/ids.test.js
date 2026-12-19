import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerarId } from '../src/ids.js';

test('gerarId usa o prefixo e uma parte aleatória', () => {
  const a = gerarId('usr');
  const b = gerarId('usr');
  assert.match(a, /^usr_[0-9a-f]{16}$/);
  assert.notEqual(a, b);
  assert.match(gerarId('evt'), /^evt_/);
  assert.match(gerarId('tkt'), /^tkt_/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gerarHash, conferirSenha } from '../src/senha.js';

test('gerarHash usa o formato scrypt$sal$hash e sal diferente a cada chamada', async () => {
  const a = await gerarHash('catraca123');
  const b = await gerarHash('catraca123');
  assert.match(a, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(a, b);
  assert.ok(!a.includes('catraca123'));
});

test('conferirSenha aceita a senha certa e recusa a errada', async () => {
  const hash = await gerarHash('catraca123');
  assert.equal(await conferirSenha('catraca123', hash), true);
  assert.equal(await conferirSenha('catraca124', hash), false);
  assert.equal(await conferirSenha('', hash), false);
});

test('conferirSenha recusa valor guardado malformado sem lançar erro', async () => {
  assert.equal(await conferirSenha('x', 'x'), false);
  assert.equal(await conferirSenha('x', 'scrypt$aa$bb'), false);
  assert.equal(await conferirSenha('x', 'bcrypt$aa$bb'), false);
  assert.equal(await conferirSenha('x', null), false);
});

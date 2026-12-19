import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const TAMANHO_HASH = 64;

// Formato guardado: scrypt$<sal em hex>$<hash em hex>
export async function gerarHash(senha) {
  const sal = randomBytes(16).toString('hex');
  const hash = await scryptAsync(senha, sal, TAMANHO_HASH);
  return `scrypt$${sal}$${hash.toString('hex')}`;
}

export async function conferirSenha(senha, guardado) {
  if (typeof senha !== 'string' || typeof guardado !== 'string') return false;
  const partes = guardado.split('$');
  if (partes.length !== 3 || partes[0] !== 'scrypt') return false;
  const [, sal, hashHex] = partes;
  const esperado = Buffer.from(hashHex, 'hex');
  if (esperado.length !== TAMANHO_HASH) return false;
  const calculado = await scryptAsync(senha, sal, TAMANHO_HASH);
  return timingSafeEqual(calculado, esperado);
}

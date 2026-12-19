import { randomBytes } from 'node:crypto';

// ID público: prefixo + parte aleatória (ex.: usr_3f9a1c0b7d2e4a68). Prefixos em uso: usr, evt, tkt.
export function gerarId(prefixo) {
  return `${prefixo}_${randomBytes(8).toString('hex')}`;
}

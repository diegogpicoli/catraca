// API de parceiros (F05): listar eventos à venda, comprar e consultar ingresso. A compra usa o
// mesmo núcleo da vitrine (src/compras.js), então os dois canais dividem a mesma lotação (X08).
// Não lê formulário nem sessão: a identificação é só a chave no cabeçalho X-Api-Key.
import express from 'express';

// Valor de desenvolvimento documentado no README; o produto é local, então a chave é fixa.
export const CHAVE_PARCEIRO = 'catraca-parceiro-dev';

export const parceiros = express.Router();

// Primeiro middleware: a chave é checada antes de ler o corpo (corpo inválido sem chave dá 401).
parceiros.use((req, res, next) => {
  if (req.get('x-api-key') !== CHAVE_PARCEIRO) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
});

// Erros das rotas da API: o leitor de JSON (4xx) vira 422; o resto é 500 com o erro no log.
// eslint-disable-next-line no-unused-vars
parceiros.use((erro, req, res, next) => {
  const status = erro?.status ?? erro?.statusCode;
  if (status >= 400 && status < 500) return res.status(422).json({ error: 'invalid_request' });
  console.error(erro);
  res.status(500).json({ error: 'internal_error' });
});

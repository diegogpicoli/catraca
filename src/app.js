import express from 'express';
import { pool } from './db.js';
import { pagina } from './html.js';

// Cria a app Express sem abrir porta (os testes sobem numa porta efêmera).
export function criarApp() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/saude', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

  app.get('/', (req, res) => {
    res
      .type('html')
      .send(pagina({ titulo: 'Catraca', usuario: null, conteudo: '<h1>Catraca</h1>' }));
  });

  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, next) => {
    console.error(erro);
    res.status(500).type('text').send('Erro interno');
  });

  return app;
}

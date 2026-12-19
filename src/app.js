import express from 'express';
import { pool } from './db.js';
import { pagina } from './html.js';
import { carregarUsuario, exigirOrganizador } from './acesso.js';
import { contas } from './contas.js';

// Cria a app Express sem abrir porta (os testes sobem numa porta efêmera).
export function criarApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.urlencoded({ extended: false }));

  app.get('/saude', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

  app.use(carregarUsuario);

  app.get('/', (req, res) => {
    res
      .type('html')
      .send(pagina({ titulo: 'Catraca', usuario: req.usuario, conteudo: '<h1>Catraca</h1>' }));
  });

  app.use(contas);

  // Toda a área de organizador fica sob /organizador, com a guarda montada uma única vez aqui.
  // As rotas das próximas features entram abaixo deste prefixo sem repetir a guarda.
  app.use('/organizador', exigirOrganizador);
  app.get('/organizador', (req, res) => {
    res.type('html').send(
      pagina({
        titulo: 'Área do organizador',
        usuario: req.usuario,
        conteudo: '<h1>Área do organizador</h1>',
      }),
    );
  });

  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, next) => {
    console.error(erro);
    res.status(500).type('text').send('Erro interno');
  });

  return app;
}

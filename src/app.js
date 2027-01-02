import express from 'express';
import { pool } from './db.js';
import { carregarUsuario, exigirOrganizador } from './acesso.js';
import { contas } from './contas.js';
import { organizador } from './organizador.js';
import { gestao } from './gestao.js';
import { checkin } from './checkin.js';
import { cancelamento } from './cancelamento.js';
import { vitrine } from './vitrine.js';
import { ingressos } from './ingressos.js';
import { parceiros } from './parceiros.js';
import './painel.js';

// Cria a app Express sem abrir porta (os testes sobem numa porta efêmera).
export function criarApp() {
  const app = express();
  app.disable('x-powered-by');
  // A API de parceiros não lê formulário nem sessão: entra antes dos dois.
  app.use('/api/partner', parceiros);
  app.use(express.urlencoded({ extended: false }));

  app.get('/saude', async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

  app.use(carregarUsuario);

  app.use(vitrine);
  app.use(ingressos);
  app.use(contas);

  // Toda a área de organizador fica sob /organizador, com a guarda montada uma única vez aqui.
  // As rotas das próximas features entram abaixo deste prefixo sem repetir a guarda.
  app.use('/organizador', exigirOrganizador);
  app.use(organizador);
  app.use(gestao);
  app.use(checkin);
  app.use(cancelamento);

  // eslint-disable-next-line no-unused-vars
  app.use((erro, req, res, next) => {
    console.error(erro);
    res.status(500).type('text').send('Erro interno');
  });

  return app;
}

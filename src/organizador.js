import express from 'express';
import { esc, pagina } from './html.js';
import { formatarData } from './datas.js';
import { criarEvento, listarDoOrganizador, validarEvento } from './eventos.js';
import { formularioEvento } from './evento-html.js';

// Rotas da área do organizador que não são de um evento específico: lista, formulário novo e criação.
// A guarda de /organizador (F02) é montada em app.js antes deste roteador.
export const organizador = express.Router();

function paginaNovo(req, res, { status = 200, erros = [], valores = {} } = {}) {
  res.status(status).type('html').send(
    pagina({
      titulo: 'Novo evento',
      usuario: req.usuario,
      conteudo: `<h1>Novo evento</h1>\n${formularioEvento({
        acao: '/organizador/eventos',
        rotuloBotao: 'Criar evento',
        valores,
        erros,
      })}`,
    }),
  );
}

organizador.get('/organizador', async (req, res) => {
  const eventos = await listarDoOrganizador(req.usuario.id);
  const lista =
    eventos.length === 0
      ? '<p>Você ainda não criou eventos.</p>'
      : `<table>
<thead><tr><th>Nome</th><th>Data</th><th>Status</th><th></th></tr></thead>
<tbody>
${eventos
  .map(
    (e) =>
      `<tr><td>${esc(e.nome)}</td><td>${esc(formatarData(e.inicio))}</td><td>${esc(e.status)}</td><td><a href="/organizador/eventos/${esc(e.id)}">Gerenciar</a></td></tr>`,
  )
  .join('\n')}
</tbody>
</table>`;
  res.type('html').send(
    pagina({
      titulo: 'Área do organizador',
      usuario: req.usuario,
      conteudo: `<h1>Área do organizador</h1>\n<p><a href="/organizador/eventos/novo">Novo evento</a></p>\n${lista}`,
    }),
  );
});

organizador.get('/organizador/eventos/novo', (req, res) => paginaNovo(req, res));

organizador.post('/organizador/eventos', async (req, res) => {
  const { erros, dados, valores } = validarEvento(req.body);
  if (erros.length > 0) return paginaNovo(req, res, { status: 422, erros, valores });
  const evento = await criarEvento(req.usuario.id, dados);
  res.redirect(303, `/organizador/eventos/${evento.id}`);
});

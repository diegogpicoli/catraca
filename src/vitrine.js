import express from 'express';
import { esc, pagina } from './html.js';
import { formatarData } from './datas.js';
import { formatarReais } from './dinheiro.js';
import { buscarPublicado, listarVitrine } from './eventos.js';
import { eventoNaoEncontrado } from './evento-html.js';

// Vitrine pública: igual para visitante e usuário logado.
export const vitrine = express.Router();

vitrine.get('/', async (req, res) => {
  const eventos = await listarVitrine();
  const lista =
    eventos.length === 0
      ? '<p>Nenhum evento à venda no momento.</p>'
      : `<ul class="vitrine">
${eventos
  .map(
    (e) => `<li>
<a href="/eventos/${esc(e.id)}">${esc(e.nome)}</a>
<span>${esc(formatarData(e.inicio))}</span>
<span>${esc(e.local)}</span>
<span>${esc(formatarReais(e.preco_cents))}</span>
</li>`,
  )
  .join('\n')}
</ul>`;
  res
    .type('html')
    .send(pagina({ titulo: 'Catraca', usuario: req.usuario, conteudo: `<h1>Catraca</h1>\n${lista}` }));
});

// Página pública do evento: só publicado. Rascunho, cancelado e inexistente dão o mesmo 404.
// F04 põe a compra nesta página.
vitrine.get('/eventos/:id', async (req, res) => {
  const evento = await buscarPublicado(req.params.id);
  if (!evento) return eventoNaoEncontrado(req, res);
  res.type('html').send(
    pagina({
      titulo: evento.nome,
      usuario: req.usuario,
      conteudo: `<h1>${esc(evento.nome)}</h1>
<ul>
<li>Data: ${esc(formatarData(evento.inicio))}</li>
<li>Local: ${esc(evento.local)}</li>
<li>Preço: ${esc(formatarReais(evento.preco_cents))}</li>
</ul>`,
    }),
  );
});

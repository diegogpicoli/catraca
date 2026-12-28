import express from 'express';
import { esc, pagina } from './html.js';
import { formatarData } from './datas.js';
import { formatarReais } from './dinheiro.js';
import { buscarPublicado, listarVitrine } from './eventos.js';
import { eventoNaoEncontrado, listaDeErros } from './evento-html.js';
import { MSG_COMPRA, comprar, validarCartao, vagasDisponiveis } from './compras.js';

const MSG_SO_PARTICIPANTES = 'Só participantes compram ingressos.';

// Vitrine pública: igual para visitante e usuário logado, a não ser pela área de compra.
export const vitrine = express.Router();

const textoDasVagas = (vagas) =>
  vagas > 0 ? `Vagas disponíveis: ${vagas}` : MSG_COMPRA.esgotado;

vitrine.get('/', async (req, res) => {
  const eventos = await listarVitrine();
  const vagas = await Promise.all(eventos.map((e) => vagasDisponiveis(e)));
  const lista =
    eventos.length === 0
      ? '<p>Nenhum evento à venda no momento.</p>'
      : `<ul class="vitrine">
${eventos
  .map(
    (e, i) => `<li>
<a href="/eventos/${esc(e.id)}">${esc(e.nome)}</a>
<span>${esc(formatarData(e.inicio))}</span>
<span>${esc(e.local)}</span>
<span>${esc(formatarReais(e.preco_cents))}</span>
<span>${esc(textoDasVagas(vagas[i]))}</span>
</li>`,
  )
  .join('\n')}
</ul>`;
  res
    .type('html')
    .send(pagina({ titulo: 'Catraca', usuario: req.usuario, conteudo: `<h1>Catraca</h1>\n${lista}` }));
});

// Área de compra da página do evento, conforme as vagas e quem está olhando (R07).
function areaDeCompra(evento, usuario, vagas) {
  if (vagas <= 0) return `<p>${MSG_COMPRA.esgotado}</p>`;
  if (!usuario) return `<p><a href="/entrar?volta=/eventos/${esc(evento.id)}">Entrar para comprar</a></p>`;
  if (usuario.papel !== 'participante') return `<p>${MSG_SO_PARTICIPANTES}</p>`;
  return `<form method="post" action="/eventos/${esc(evento.id)}/comprar">
<p><label>Cartão (16 dígitos) <input type="text" inputmode="numeric" name="cartao" autocomplete="cc-number"></label></p>
<p><button type="submit">Comprar</button></p>
</form>`;
}

// `vagas` pode vir da rota (ex.: 409 mostra esgotado, mesmo que uma vaga abra em seguida).
async function paginaDoEvento(req, res, evento, { status = 200, erros = [], vagas } = {}) {
  const disponiveis = vagas ?? (await vagasDisponiveis(evento));
  res.status(status).type('html').send(
    pagina({
      titulo: evento.nome,
      usuario: req.usuario,
      conteudo: `<h1>${esc(evento.nome)}</h1>
<ul>
<li>Data: ${esc(formatarData(evento.inicio))}</li>
<li>Local: ${esc(evento.local)}</li>
<li>Preço: ${esc(formatarReais(evento.preco_cents))}</li>
</ul>
<p>Vagas disponíveis: ${disponiveis}</p>
${listaDeErros(erros)}${areaDeCompra(evento, req.usuario, disponiveis)}`,
    }),
  );
}

// Página pública do evento: só publicado. Rascunho, cancelado e inexistente dão o mesmo 404.
vitrine.get('/eventos/:id', async (req, res) => {
  const evento = await buscarPublicado(req.params.id);
  if (!evento) return eventoNaoEncontrado(req, res);
  await paginaDoEvento(req, res, evento);
});

// Compra de um ingresso (R06). Ordem de validação, a mesma da API: cartão, evento, vaga.
vitrine.post('/eventos/:id/comprar', async (req, res) => {
  const { usuario } = req;
  const eventoId = req.params.id;
  if (!usuario) {
    return res.redirect(303, `/entrar?volta=/eventos/${encodeURIComponent(eventoId)}`);
  }
  if (usuario.papel !== 'participante') {
    return res.status(403).type('html').send(
      pagina({ titulo: 'Acesso negado', usuario, conteudo: `<h1>Acesso negado</h1>\n<p>${MSG_SO_PARTICIPANTES}</p>` }),
    );
  }

  const cartao = validarCartao(req.body?.cartao);
  if (!cartao) {
    const evento = await buscarPublicado(eventoId);
    if (evento) return paginaDoEvento(req, res, evento, { status: 422, erros: [MSG_COMPRA.cartao] });
    // Evento fora da vitrine: a mensagem do cartão, sem nenhum dado do evento.
    return res.status(422).type('html').send(
      pagina({ titulo: 'Compra', usuario, conteudo: listaDeErros([MSG_COMPRA.cartao]) }),
    );
  }

  const resultado = await comprar({
    eventoId,
    compradorId: usuario.id,
    compradorEmail: usuario.email,
    canal: 'vitrine',
    cartao,
  });
  if (resultado.erro === 'indisponivel') return eventoNaoEncontrado(req, res);
  if (resultado.erro === 'esgotado') {
    const evento = await buscarPublicado(eventoId);
    if (!evento) return eventoNaoEncontrado(req, res);
    return paginaDoEvento(req, res, evento, { status: 409, vagas: 0 });
  }
  res.redirect(303, '/meus-ingressos');
});

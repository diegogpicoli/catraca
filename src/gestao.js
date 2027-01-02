import express from 'express';
import { esc, pagina } from './html.js';
import { formatarData, paraEntradaLocal } from './datas.js';
import { formatarReais, centavosParaEntrada } from './dinheiro.js';
import {
  atualizarEvento,
  buscarDoDono,
  msgLotacaoAbaixoDasOcupadas,
  publicarEvento,
  validarEvento,
} from './eventos.js';
import { eventoNaoEncontrado, formularioEvento } from './evento-html.js';

// Página de gestão de um evento (R04): GET /organizador/eventos/:id, montada por seções.
// Cada feature registra a sua com registrarSecao(ordem, render) no próprio módulo.
// Ordens reservadas: 10 dados, 20 edição, 30 publicação (F03); 40 check-in (F06);
// 50 painel (F07); 60 cancelamento (F08).
const secoes = [];

// render(evento, req, contexto) devolve HTML (texto ou Promise de texto).
export function registrarSecao(ordem, render) {
  secoes.push({ ordem, render, indice: secoes.length });
}

// Middleware de toda rota de gestão: põe em req.evento o evento do organizador logado.
// Evento inexistente e evento de outro organizador dão o mesmo 404, sem dado nenhum (R13).
export async function eventoDoDono(req, res, next) {
  const evento = await buscarDoDono(req.params.id, req.usuario.id);
  if (!evento) return eventoNaoEncontrado(req, res);
  req.evento = evento;
  next();
}

// Monta a página de gestão de req.evento com as seções em ordem crescente.
// `contexto` leva dados entre a rota e as seções (ex.: errosEdicao e valoresEdicao).
export async function renderizarGestao(req, res, { status = 200, contexto = {} } = {}) {
  const ordenadas = [...secoes].sort((a, b) => a.ordem - b.ordem || a.indice - b.indice);
  const partes = [];
  for (const secao of ordenadas) partes.push(await secao.render(req.evento, req, contexto));
  res.status(status).type('html').send(
    pagina({
      titulo: req.evento.nome,
      usuario: req.usuario,
      conteudo: partes.join('\n'),
    }),
  );
}

// 10. Dados e status
registrarSecao(10, (evento) => `<section id="dados">
<h1>${esc(evento.nome)}</h1>
<p>Status: ${esc(evento.status)}</p>
<ul>
<li>Data: ${esc(formatarData(evento.inicio))}</li>
<li>Local: ${esc(evento.local)}</li>
<li>Lotação: ${esc(evento.lotacao)}</li>
<li>Preço: ${esc(formatarReais(evento.preco_cents))}</li>
</ul>
</section>`);

// 20. Edição: valores atuais, ou os digitados quando a edição foi rejeitada. Evento cancelado não
// se edita (R11), então não há formulário.
registrarSecao(20, (evento, req, contexto) => {
  if (evento.status === 'cancelado') {
    return `<section id="edicao">
<h2>Editar evento</h2>
<p>Este evento foi cancelado e não pode mais ser editado.</p>
</section>`;
  }
  const valores = contexto.valoresEdicao ?? {
    nome: evento.nome,
    inicio: paraEntradaLocal(evento.inicio),
    local: evento.local,
    lotacao: String(evento.lotacao),
    preco: centavosParaEntrada(evento.preco_cents),
  };
  return `<section id="edicao">
<h2>Editar evento</h2>
${formularioEvento({
    acao: `/organizador/eventos/${evento.id}/editar`,
    rotuloBotao: 'Salvar alterações',
    valores,
    erros: contexto.errosEdicao ?? [],
  })}
</section>`;
});

// 30. Publicação: não aparece em evento cancelado.
registrarSecao(30, (evento) => {
  if (evento.status === 'cancelado') return '';
  const corpo =
    evento.status === 'rascunho'
      ? `<form method="post" action="/organizador/eventos/${esc(evento.id)}/publicar">
<p><button type="submit">Publicar</button></p>
</form>`
      : '<p>Evento publicado na vitrine.</p>';
  return `<section id="publicacao">\n<h2>Publicação</h2>\n${corpo}\n</section>`;
});

export const gestao = express.Router();

gestao.get('/organizador/eventos/:id', eventoDoDono, (req, res) => renderizarGestao(req, res));

gestao.post('/organizador/eventos/:id/editar', eventoDoDono, async (req, res) => {
  // Antes de validar os campos: em evento cancelado a resposta é 409 qualquer que seja o corpo, como
  // no envio de uma página aberta antes do cancelamento.
  if (req.evento.status === 'cancelado') return renderizarGestao(req, res, { status: 409 });
  const { erros, dados, valores } = validarEvento(req.body);
  if (erros.length > 0) {
    return renderizarGestao(req, res, {
      status: 422,
      contexto: { errosEdicao: erros, valoresEdicao: valores },
    });
  }
  const atualizado = await atualizarEvento(req.evento.id, req.usuario.id, dados);
  if (!atualizado) return eventoNaoEncontrado(req, res);
  if (atualizado.erro === 'cancelado') {
    // Cancelado entre a leitura do evento e a trava: a página tem de mostrar o estado atual.
    req.evento = await buscarDoDono(req.evento.id, req.usuario.id);
    return renderizarGestao(req, res, { status: 409 });
  }
  if (atualizado.erro === 'lotacao_abaixo_ocupadas') {
    return renderizarGestao(req, res, {
      status: 422,
      contexto: {
        errosEdicao: [msgLotacaoAbaixoDasOcupadas(atualizado.ocupadas)],
        valoresEdicao: valores,
      },
    });
  }
  res.redirect(303, `/organizador/eventos/${req.evento.id}`);
});

gestao.post('/organizador/eventos/:id/publicar', eventoDoDono, async (req, res) => {
  await publicarEvento(req.evento.id, req.usuario.id);
  res.redirect(303, `/organizador/eventos/${req.evento.id}`);
});

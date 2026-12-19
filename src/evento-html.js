import { esc, pagina } from './html.js';

// Lista de mensagens de erro de formulário (vazio quando não há erro).
export function listaDeErros(erros = []) {
  if (erros.length === 0) return '';
  return `<ul class="erros">\n${erros.map((e) => `<li>${esc(e)}</li>`).join('\n')}\n</ul>\n`;
}

// Formulário de evento, igual para criar e editar. `valores` são textos (o que foi digitado
// ou os valores atuais já no formato do formulário).
export function formularioEvento({ acao, rotuloBotao, valores = {}, erros = [] }) {
  const v = (campo) => esc(valores[campo] ?? '');
  return `${listaDeErros(erros)}<form method="post" action="${esc(acao)}">
<p><label>Nome <input type="text" name="nome" value="${v('nome')}"></label></p>
<p><label>Início <input type="datetime-local" name="inicio" value="${v('inicio')}"></label></p>
<p><label>Local <input type="text" name="local" value="${v('local')}"></label></p>
<p><label>Lotação <input type="text" inputmode="numeric" name="lotacao" value="${v('lotacao')}"></label></p>
<p><label>Preço (R$) <input type="text" inputmode="decimal" name="preco" value="${v('preco')}"></label></p>
<p><button type="submit">${esc(rotuloBotao)}</button></p>
</form>`;
}

// Resposta 404 única para evento inexistente, de outro organizador, ou fora da vitrine:
// sem nenhum dado de evento, para os casos serem indistinguíveis (R13).
export function eventoNaoEncontrado(req, res) {
  res.status(404).type('html').send(
    pagina({
      titulo: 'Evento não encontrado',
      usuario: req.usuario,
      conteudo: '<h1>Evento não encontrado</h1>\n<p>Evento não encontrado.</p>',
    }),
  );
}

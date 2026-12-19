import { pagina } from './html.js';
import { lerCookie, usuarioDaSessao } from './sessao.js';

// Só vale um caminho interno: começa com "/" e não com "//" (nem "/\", que o navegador
// trata como "//"). Qualquer outro valor é ignorado (devolve null): sem redirecionamento aberto.
export function voltaValida(volta) {
  if (typeof volta !== 'string') return null;
  if (!volta.startsWith('/') || volta.startsWith('//') || volta.startsWith('/\\')) return null;
  if (/[\u0000-\u001f\u007f]/.test(volta)) return null;
  return volta;
}

// Global: põe em req.usuario o usuário da sessão, ou null (visitante).
export async function carregarUsuario(req, res, next) {
  req.usuario = await usuarioDaSessao(lerCookie(req));
  next();
}

function paraEntrada(req, res) {
  res.redirect(303, `/entrar?volta=${encodeURIComponent(req.originalUrl)}`);
}

// Visitante vai para a entrada, com o caminho pedido em ?volta=.
export function exigirLogin(req, res, next) {
  if (!req.usuario) return paraEntrada(req, res);
  next();
}

// Visitante vai para a entrada; logado sem papel de organizador recebe 403.
export function exigirOrganizador(req, res, next) {
  if (!req.usuario) return paraEntrada(req, res);
  if (req.usuario.papel !== 'organizador') {
    return res.status(403).type('html').send(
      pagina({
        titulo: 'Acesso negado',
        usuario: req.usuario,
        conteudo:
          '<h1>Acesso negado</h1>\n<p>Acesso negado: esta área é só para organizadores.</p>',
      }),
    );
  }
  next();
}

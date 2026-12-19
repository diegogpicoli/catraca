import express from 'express';
import { pool } from './db.js';
import { esc, pagina } from './html.js';
import { gerarId } from './ids.js';
import { conferirSenha, gerarHash } from './senha.js';
import { voltaValida } from './acesso.js';
import { NOME_COOKIE, DURACAO_MS, criarSessao, encerrarSessao, lerCookie } from './sessao.js';

const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MSG = {
  nome: 'Informe o nome.',
  email: 'Informe um e-mail válido.',
  duplicado: 'Este e-mail já está cadastrado.',
  senha: 'Informe a senha.',
  credenciais: 'E-mail ou senha incorretos.',
};

// Hash válido de uma senha qualquer: usado quando o e-mail não existe, para a resposta
// custar o mesmo tempo e não revelar quais e-mails têm conta.
const HASH_FALSO = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;

// Opções do cookie de sessão. Sem Secure: o produto roda em http://localhost.
export const OPCOES_COOKIE = { httpOnly: true, sameSite: 'lax', path: '/' };

// Abre a sessão no banco e põe o cookie na resposta.
export async function abrirSessao(res, usuarioId) {
  const token = await criarSessao(usuarioId);
  res.cookie(NOME_COOKIE, token, { ...OPCOES_COOKIE, maxAge: DURACAO_MS });
}

// Valor de campo de formulário: só texto (um campo repetido ou ausente vira vazio).
const texto = (valor) => (typeof valor === 'string' ? valor : '');

function listaDeErros(erros) {
  if (erros.length === 0) return '';
  return `<ul class="erros">\n${erros.map((e) => `<li>${esc(e)}</li>`).join('\n')}\n</ul>\n`;
}

function formularioCadastro({ erros = [], nome = '', email = '' } = {}) {
  return `<h1>Criar conta</h1>
${listaDeErros(erros)}<form method="post" action="/cadastro">
<p><label>Nome <input type="text" name="nome" value="${esc(nome)}"></label></p>
<p><label>E-mail <input type="text" name="email" value="${esc(email)}"></label></p>
<p><label>Senha <input type="password" name="senha"></label></p>
<p><button type="submit">Criar conta</button></p>
</form>`;
}

export const contas = express.Router();

contas.get('/cadastro', (req, res) => {
  if (req.usuario) return res.redirect(303, '/');
  res
    .type('html')
    .send(pagina({ titulo: 'Criar conta', usuario: null, conteudo: formularioCadastro() }));
});

contas.post('/cadastro', async (req, res) => {
  const corpo = req.body ?? {};
  const nome = texto(corpo.nome).trim();
  const email = texto(corpo.email).trim().toLowerCase();
  const senha = texto(corpo.senha); // sem trim: espaços contam como senha
  // O papel nunca vem do corpo: qualquer campo "papel" enviado é ignorado.

  const rejeitar = (erros) =>
    res.status(422).type('html').send(
      pagina({
        titulo: 'Criar conta',
        usuario: req.usuario,
        conteudo: formularioCadastro({ erros, nome, email }),
      }),
    );

  const erros = [];
  if (nome === '') erros.push(MSG.nome);
  if (!REGEX_EMAIL.test(email)) {
    erros.push(MSG.email);
  } else {
    const { rowCount } = await pool.query('SELECT 1 FROM usuarios WHERE email = $1', [email]);
    if (rowCount > 0) erros.push(MSG.duplicado);
  }
  if (senha === '') erros.push(MSG.senha);
  if (erros.length > 0) return rejeitar(erros);

  const id = gerarId('usr');
  try {
    await pool.query(
      `INSERT INTO usuarios (id, nome, email, senha_hash, papel)
       VALUES ($1, $2, $3, $4, 'participante')`,
      [id, nome, email, await gerarHash(senha)],
    );
  } catch (erro) {
    // Duas requisições simultâneas com o mesmo e-mail: a unicidade do banco decide.
    if (erro.code === '23505') return rejeitar([MSG.duplicado]);
    throw erro;
  }
  await abrirSessao(res, id);
  res.redirect(303, '/');
});

function formularioEntrada({ erros = [], email = '', volta = null } = {}) {
  return `<h1>Entrar</h1>
${listaDeErros(erros)}<form method="post" action="/entrar">
<input type="hidden" name="volta" value="${esc(volta ?? '')}">
<p><label>E-mail <input type="text" name="email" value="${esc(email)}"></label></p>
<p><label>Senha <input type="password" name="senha"></label></p>
<p><button type="submit">Entrar</button></p>
</form>
<p>Ainda não tem conta? <a href="/cadastro">Criar conta</a></p>`;
}

contas.get('/entrar', (req, res) => {
  const volta = voltaValida(req.query.volta);
  res.type('html').send(
    pagina({ titulo: 'Entrar', usuario: req.usuario, conteudo: formularioEntrada({ volta }) }),
  );
});

contas.post('/entrar', async (req, res) => {
  const corpo = req.body ?? {};
  const email = texto(corpo.email).trim().toLowerCase();
  const senha = texto(corpo.senha);
  const volta = voltaValida(corpo.volta);

  const { rows } = await pool.query(
    'SELECT id, papel, senha_hash FROM usuarios WHERE email = $1',
    [email],
  );
  const usuario = rows[0];
  const confere = await conferirSenha(senha, usuario?.senha_hash ?? HASH_FALSO);
  if (!usuario || !confere) {
    return res.status(401).type('html').send(
      pagina({
        titulo: 'Entrar',
        usuario: req.usuario,
        conteudo: formularioEntrada({ erros: [MSG.credenciais], email, volta }),
      }),
    );
  }

  // Quem entra de novo troca de sessão: a anterior, se houver, é encerrada.
  await encerrarSessao(lerCookie(req));
  await abrirSessao(res, usuario.id);
  res.redirect(303, volta ?? (usuario.papel === 'organizador' ? '/organizador' : '/'));
});

contas.post('/sair', async (req, res) => {
  await encerrarSessao(lerCookie(req));
  res.clearCookie(NOME_COOKIE, OPCOES_COOKIE);
  res.redirect(303, '/');
});

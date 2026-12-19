import express from 'express';
import { pool } from './db.js';
import { esc, pagina } from './html.js';
import { gerarId } from './ids.js';
import { gerarHash } from './senha.js';
import { NOME_COOKIE, DURACAO_MS, criarSessao } from './sessao.js';

const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const MSG = {
  nome: 'Informe o nome.',
  email: 'Informe um e-mail válido.',
  duplicado: 'Este e-mail já está cadastrado.',
  senha: 'Informe a senha.',
};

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

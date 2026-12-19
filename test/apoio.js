// Apoio dos testes de integração, para as próximas features reusarem.
// O Node roda tudo em test/ como arquivo de teste; este não declara nenhum teste.
import { criarApp } from '../src/app.js';
import { migrar } from '../src/migrar.js';
import { semear } from '../src/seed.js';

export const NOME_COOKIE = 'catraca_sessao';

// Aplica as migrações e a seed (idempotentes e seguras em paralelo) e sobe a app numa porta
// efêmera. Devolve { base, fechar }. `fechar` só fecha o servidor: quem abriu o pool de
// banco (o arquivo de teste) o encerra com pool.end().
export async function subirApp() {
  await migrar();
  await semear();
  const servidor = criarApp().listen(0);
  await new Promise((r) => servidor.once('listening', r));
  const base = `http://127.0.0.1:${servidor.address().port}`;
  const fechar = () => new Promise((r) => servidor.close(r));
  return { base, fechar };
}

// Valor do cookie de sessão de uma resposta, ou undefined se a resposta não abriu sessão.
export function cookieDaResposta(resposta) {
  const linha = resposta.headers.getSetCookie().find((c) => c.startsWith(`${NOME_COOKIE}=`));
  return linha?.split(';')[0].slice(NOME_COOKIE.length + 1);
}

// POST de formulário (application/x-www-form-urlencoded), sem seguir redirecionamento.
export function postarForm(base, caminho, campos, cookie) {
  return fetch(`${base}${caminho}`, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie ? { cookie: `${NOME_COOKIE}=${cookie}` } : {}),
    },
    body: new URLSearchParams(campos),
  });
}

// GET sem seguir redirecionamento; `cookie` é o valor devolvido por entrar().
export function pegar(base, caminho, cookie) {
  return fetch(`${base}${caminho}`, {
    redirect: 'manual',
    headers: cookie ? { cookie: `${NOME_COOKIE}=${cookie}` } : {},
  });
}

// E-mail que não repete entre testes nem entre arquivos de teste (rodam em paralelo).
export function emailUnico(prefixo = 'teste') {
  return `${prefixo}.${Date.now()}.${Math.random().toString(36).slice(2, 10)}@example.com`;
}

// Entra por POST /entrar e devolve o valor do cookie de sessão. Lança se a entrada falhar.
export async function entrar(base, email, senha) {
  const r = await postarForm(base, '/entrar', { email, senha });
  const cookie = cookieDaResposta(r);
  if (r.status !== 303 || !cookie) {
    throw new Error(`entrada de ${email} falhou: HTTP ${r.status}`);
  }
  return cookie;
}

// Cadastra um participante novo (e-mail único) e devolve { email, senha, cookie }.
export async function criarParticipante(base) {
  const email = emailUnico('participante');
  const senha = 'senha-de-teste';
  const r = await postarForm(base, '/cadastro', { nome: 'Participante de Teste', email, senha });
  const cookie = cookieDaResposta(r);
  if (r.status !== 303 || !cookie) {
    throw new Error(`cadastro de ${email} falhou: HTTP ${r.status}`);
  }
  return { email, senha, cookie };
}

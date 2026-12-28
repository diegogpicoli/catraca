// Apoio dos testes de integração, para as próximas features reusarem.
// O Node roda tudo em test/ como arquivo de teste; este não declara nenhum teste.
import { criarApp } from '../src/app.js';
import { migrar } from '../src/migrar.js';
import { semear, SENHA_SEED } from '../src/seed.js';
import { paraEntradaLocal } from '../src/datas.js';
import { pool } from '../src/db.js';
import { processarRespostas } from '../src/gateway.js';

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

// Entra como organizador da seed ('a' ou 'b') e devolve o valor do cookie de sessão.
export function entrarOrganizador(base, quem = 'a') {
  if (quem !== 'a' && quem !== 'b') throw new Error(`organizador desconhecido: ${quem}`);
  return entrar(base, `organizador.${quem}@example.com`, SENHA_SEED);
}

// Cria um evento por POST /organizador/eventos e devolve o id (evt_...). Os dados padrão são válidos:
// nome único, início daqui a 30 dias, lotação 10 e preço 50,00. `dados` troca campos do formulário
// (nome, inicio, local, lotacao, preco). Lança se a criação não responder 303.
export async function criarEvento(base, cookie, dados = {}) {
  const campos = {
    nome: `Evento de teste ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    inicio: paraEntradaLocal(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)),
    local: 'Local de teste',
    lotacao: '10',
    preco: '50,00',
    ...dados,
  };
  const r = await postarForm(base, '/organizador/eventos', campos, cookie);
  const destino = r.headers.get('location') ?? '';
  if (r.status !== 303 || !/^\/organizador\/eventos\/evt_/.test(destino)) {
    throw new Error(`criação de evento falhou: HTTP ${r.status}`);
  }
  return destino.split('/').pop();
}

// Publica o evento (POST /organizador/eventos/:id/publicar). Lança se não responder 303.
export async function publicarEvento(base, cookie, id) {
  const r = await postarForm(base, `/organizador/eventos/${id}/publicar`, {}, cookie);
  if (r.status !== 303) throw new Error(`publicação de ${id} falhou: HTTP ${r.status}`);
}

// Compra pela vitrine (POST /eventos/:id/comprar), sem seguir redirecionamento.
export function comprarNaVitrine(base, cookie, eventoId, cartao) {
  return postarForm(base, `/eventos/${eventoId}/comprar`, { cartao }, cookie);
}

// Aplica as respostas vencidas do gateway e consulta o banco até o ingresso chegar em `status` ou o
// tempo acabar. Devolve o último status lido (o teste compara).
export async function esperarStatus(ticketId, status, ms = 5_000) {
  const fim = Date.now() + ms;
  for (;;) {
    await processarRespostas();
    const { rows } = await pool.query('SELECT status FROM ingressos WHERE id = $1', [ticketId]);
    if (rows[0]?.status === status || Date.now() >= fim) return rows[0]?.status;
    await new Promise((r) => setTimeout(r, 50));
  }
}

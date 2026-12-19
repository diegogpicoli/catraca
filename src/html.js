// Escape de HTML: todo texto vindo de usuário ou do banco passa por aqui antes de ir para a página.
export function esc(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

// Layout comum. `conteudo` é HTML já pronto (quem monta deve usar esc() nos dados);
// `usuario` é { nome, papel } ou null/undefined para visitante.
export function pagina({ titulo, usuario, conteudo }) {
  const quem = usuario?.papel ? `${usuario.nome} (${usuario.papel})` : usuario?.nome;
  const entrada = usuario
    ? `<form method="post" action="/sair" class="sair"><span>${esc(quem)}</span> <button type="submit">Sair</button></form>`
    : '<a href="/entrar">Entrar</a>\n<a href="/cadastro">Criar conta</a>';
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(titulo)}</title>
</head>
<body>
<header>
<nav>
<a href="/">Vitrine</a>
${entrada}
<a href="/meus-ingressos">Meus ingressos</a>
<a href="/organizador">Área do organizador</a>
</nav>
</header>
<main>
${conteudo ?? ''}
</main>
</body>
</html>
`;
}

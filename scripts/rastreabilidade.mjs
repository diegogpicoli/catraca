#!/usr/bin/env node
// Checagem de rastreabilidade dos artefatos de processo (F01-C08).
// Lê docs/prd.md, features/*/contrato.md e estado.json. Só biblioteca padrão do Node.
// Uso: node scripts/rastreabilidade.mjs [pasta-raiz]   (código 1 e lista de problemas se algo falhar)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REGRAS_DO_BRIEF = Array.from({ length: 13 }, (_, i) => `R${String(i + 1).padStart(2, '0')}`);
const STATUS_VALIDOS = ['pendente', 'em_implementacao', 'em_avaliacao', 'em_correcao', 'concluida'];

const ler = (caminho) => readFileSync(caminho, 'utf8').replace(/\r\n/g, '\n');

// Divide o markdown em seções pelo título de nível 2 ("## ...").
function secoes(texto) {
  const resultado = [];
  let atual = null;
  for (const linha of texto.split('\n')) {
    const m = /^## (.+?)\s*$/.exec(linha);
    if (m) {
      atual = { titulo: m[1], linhas: [] };
      resultado.push(atual);
    } else if (atual) {
      atual.linhas.push(linha);
    }
  }
  return resultado;
}

// Critérios de uma lista markdown: "- **ID.** texto" ou "- **Xnn (Fa → Fb).** texto",
// com as linhas de continuação (até o próximo item, linha em branco ou título).
function extrairCriterios(linhas, padraoId) {
  const criterios = [];
  let atual = null;
  for (const linha of linhas) {
    const m = new RegExp(`^- \\*\\*(${padraoId})(?: \\((F\\d\\d) (?:→|->) (F\\d\\d)\\))?\\.\\*\\*(.*)$`).exec(linha);
    if (m) {
      atual = { id: m[1], de: m[2] ?? null, para: m[3] ?? null, texto: m[4] };
      criterios.push(atual);
    } else if (atual && linha.trim() !== '' && !linha.startsWith('- ') && !linha.startsWith('#')) {
      atual.texto += ` ${linha.trim()}`;
    } else {
      atual = null;
    }
  }
  return criterios;
}

export function lerPrd(texto) {
  const partes = secoes(texto);
  const achar = (prefixo) => partes.filter((s) => s.titulo.startsWith(prefixo));

  const featuresTabela = [];
  for (const s of achar('Features')) {
    for (const linha of s.linhas) {
      const m = /^\|\s*(F\d\d)\s*\|\s*([^|]+?)\s*\|\s*(W\d+)\s*\|/.exec(linha);
      if (m) featuresTabela.push({ id: m[1], nome: m[2], wave: m[3] });
    }
  }

  const arestas = [];
  for (const s of achar('Grafo de dependências')) {
    const bloco = /```mermaid\n([\s\S]*?)```/.exec(s.linhas.join('\n'));
    if (!bloco) continue;
    for (const m of bloco[1].matchAll(/^\s*(F\d\d)\s*-->\s*(F\d\d)\s*$/gm)) {
      arestas.push({ de: m[1], para: m[2] });
    }
  }

  const criteriosFeature = [];
  for (const s of achar('Critérios de aceite')) {
    criteriosFeature.push(...extrairCriterios(s.linhas, 'F\\d\\d-C\\d\\d'));
  }
  const criteriosCross = [];
  for (const s of achar('Critérios cross-feature')) {
    criteriosCross.push(...extrairCriterios(s.linhas, 'X\\d\\d'));
  }

  const regrasDefinidas = [];
  for (const s of achar('Regras do brief')) {
    for (const linha of s.linhas) {
      const m = /^- \*\*(R\d\d)\.\*\*/.exec(linha);
      if (m) regrasDefinidas.push(m[1]);
    }
  }

  return { features: featuresTabela, arestas, criteriosFeature, criteriosCross, regrasDefinidas };
}

export function lerContrato(texto) {
  const partes = secoes(texto);
  const itens = new Set();
  for (const s of partes.filter((p) => p.titulo.startsWith('Itens verificáveis'))) {
    for (const linha of s.linhas) {
      const m = /^- \*\*(F\d\d-I\d\d)\./.exec(linha);
      if (m) itens.add(m[1]);
    }
  }
  const mapeamento = new Map(); // critério -> [itens citados]
  for (const s of partes.filter((p) => p.titulo.startsWith('Mapeamento'))) {
    for (const linha of s.linhas) {
      if (!linha.trim().startsWith('|')) continue;
      const celulas = linha.split('|').slice(1, -1).map((c) => c.trim());
      if (celulas.length < 2 || !/^(F\d\d-C\d\d|X\d\d)$/.test(celulas[0])) continue;
      const citados = celulas[1].match(/F\d\d-I\d\d/g) ?? [];
      mapeamento.set(celulas[0], [...(mapeamento.get(celulas[0]) ?? []), ...citados]);
    }
  }
  return { itens, mapeamento };
}

// Devolve a lista de problemas encontrados (vazia se tudo conecta).
export function verificar(raiz) {
  const problemas = [];
  const caminhoPrd = join(raiz, 'docs', 'prd.md');
  if (!existsSync(caminhoPrd)) return [`PRD não encontrado: docs/prd.md`];
  const prd = lerPrd(ler(caminhoPrd));

  if (prd.features.length === 0) problemas.push('PRD: tabela de features não encontrada');

  // 1. Toda regra do brief aparece em algum critério.
  const regras = [...new Set([...REGRAS_DO_BRIEF, ...prd.regrasDefinidas])].sort();
  const citadas = new Set();
  for (const c of [...prd.criteriosFeature, ...prd.criteriosCross]) {
    for (const m of c.texto.matchAll(/\bR\d\d\b/g)) citadas.add(m[0]);
  }
  for (const regra of regras) {
    if (!citadas.has(regra)) problemas.push(`regra ${regra} não aparece em nenhum critério do PRD`);
  }

  // 2. Toda aresta do grafo tem critério cross-feature.
  for (const a of prd.arestas) {
    if (!prd.criteriosCross.some((c) => c.de === a.de && c.para === a.para)) {
      problemas.push(`aresta ${a.de} --> ${a.para} sem critério cross-feature (X..) no PRD`);
    }
  }

  // Contratos que já existem.
  const contratos = new Map(); // id da feature -> contrato lido
  const pastaFeatures = join(raiz, 'features');
  if (existsSync(pastaFeatures)) {
    for (const nome of readdirSync(pastaFeatures).sort()) {
      const arquivo = join(pastaFeatures, nome, 'contrato.md');
      if (!existsSync(arquivo)) continue;
      if (!prd.features.some((f) => f.id === nome)) {
        problemas.push(`features/${nome}/contrato.md: feature ${nome} não existe no PRD`);
        continue;
      }
      contratos.set(nome, lerContrato(ler(arquivo)));
    }
  }

  const idsCriterios = new Set([...prd.criteriosFeature, ...prd.criteriosCross].map((c) => c.id));

  // 3. Cada contrato mapeia todos os critérios da própria feature, só cita itens que existem
  //    e só cita critérios que existem no PRD.
  for (const [id, contrato] of contratos) {
    const arquivo = `features/${id}/contrato.md`;
    if (contrato.itens.size === 0) problemas.push(`${arquivo}: nenhum item verificável (${id}-I..)`);
    for (const c of prd.criteriosFeature.filter((x) => x.id.startsWith(`${id}-`))) {
      const citados = contrato.mapeamento.get(c.id);
      if (!citados || citados.length === 0) {
        problemas.push(`${arquivo}: critério ${c.id} não está no mapeamento`);
      }
    }
    for (const [criterio, citados] of contrato.mapeamento) {
      if (!idsCriterios.has(criterio)) {
        problemas.push(`${arquivo}: o mapeamento cita o critério ${criterio}, que não existe no PRD`);
      }
      for (const item of citados) {
        if (!contrato.itens.has(item)) {
          problemas.push(`${arquivo}: o mapeamento de ${criterio} cita o item ${item}, que não existe no contrato`);
        }
      }
    }
  }

  // 4. Critério cross-feature sem mapeamento em nenhum contrato, quando os contratos
  //    das duas features da aresta já existem.
  for (const c of prd.criteriosCross) {
    if (!contratos.has(c.de) || !contratos.has(c.para)) continue;
    const mapeado = [...contratos.values()].some((k) => (k.mapeamento.get(c.id) ?? []).length > 0);
    if (!mapeado) {
      problemas.push(`critério ${c.id} (${c.de} → ${c.para}) não está no mapeamento de nenhum contrato`);
    }
  }

  // 5. estado.json.
  const caminhoEstado = join(raiz, 'estado.json');
  if (!existsSync(caminhoEstado)) {
    problemas.push('estado.json não encontrado na raiz');
  } else {
    let estado;
    try {
      estado = JSON.parse(ler(caminhoEstado));
    } catch (e) {
      problemas.push(`estado.json inválido: ${e.message}`);
    }
    if (estado) {
      const lista = Array.isArray(estado.features) ? estado.features : null;
      if (!lista) {
        problemas.push('estado.json: faltou o array "features"');
      } else {
        const idsEstado = lista.map((f) => f?.id);
        const idsPrd = prd.features.map((f) => f.id);
        for (const id of idsPrd) {
          if (!idsEstado.includes(id)) problemas.push(`estado.json: falta a feature ${id}`);
        }
        for (const id of new Set(idsEstado)) {
          if (!idsPrd.includes(id)) problemas.push(`estado.json: feature ${id} não existe no PRD`);
        }
        const vistos = new Set();
        for (const id of idsEstado) {
          if (vistos.has(id)) problemas.push(`estado.json: feature ${id} repetida`);
          vistos.add(id);
        }
        for (const f of lista) {
          const rotulo = f?.id ?? '(sem id)';
          if (!STATUS_VALIDOS.includes(f?.status)) {
            problemas.push(`estado.json: ${rotulo} com status inválido "${f?.status}" (válidos: ${STATUS_VALIDOS.join(', ')})`);
          }
          if (!('relatorio' in (f ?? {})) || (f.relatorio !== null && typeof f.relatorio !== 'string')) {
            problemas.push(`estado.json: ${rotulo} precisa de "relatorio" (caminho ou null)`);
            continue;
          }
          if (f.status === 'concluida' && f.relatorio === null) {
            problemas.push(`estado.json: ${rotulo} está concluida sem relatório`);
          }
          if (typeof f.relatorio === 'string' && !existsSync(resolve(raiz, f.relatorio))) {
            problemas.push(`estado.json: o relatório de ${rotulo} não existe: ${f.relatorio}`);
          }
        }
      }
    }
  }

  return problemas;
}

function principal() {
  const raiz = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const problemas = verificar(raiz);
  if (problemas.length > 0) {
    console.error(`Rastreabilidade: ${problemas.length} problema(s)`);
    for (const p of problemas) console.error(`  - ${p}`);
    process.exit(1);
  }
  const prd = lerPrd(ler(join(raiz, 'docs', 'prd.md')));
  console.log(
    `Rastreabilidade OK: ${REGRAS_DO_BRIEF.length} regras, ${prd.arestas.length} arestas, ` +
      `${prd.criteriosFeature.length} critérios de feature, ${prd.criteriosCross.length} cross-feature.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) principal();

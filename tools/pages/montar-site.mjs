#!/usr/bin/env node
/**
 * O SITE DO GITHUB PAGES — `node tools/pages/montar-site.mjs [saida]`
 *
 * A URL do jogo (`SAIR-DO-EXE.md`, F2) é o GitHub Pages servindo uma CÓPIA de
 * parte do repositório, montada aqui e publicada pela Action
 * `.github/workflows/pages.yml` a cada push na `main`. Publicar "a branch
 * inteira" levaria os 27 MB de Lua do motor, o protótipo Unity e todo o resto —
 * e passaria pelo Jekyll, que some com toda pasta começando com `_`.
 *
 * O que vai é uma LISTA BRANCA (`PUBLICADO`), com o porquê de cada linha. Uma
 * lista negra deixaria entrar o próximo arquivo grande (ou de conta) que alguém
 * criasse; esta só deixa entrar o que alguém decidiu publicar.
 *
 * E a montagem se CONFERE antes de sair (`conferir`): todo caminho que o front
 * escreve SAINDO de `web/` tem de cair num arquivo do site, e a pasta que o
 * `YgoDB.load` recebe tem de ter os arquivos que ele busca — lidos do
 * `ygodb.js`, nunca copiados. Um arquivo esquecido aqui não dá erro em lugar
 * nenhum do `.exe`: só na URL, onde um import que dá 404 mata o
 * `<script type="module">` inteiro e a tela abre em branco. A Action roda a
 * mesma conferência e NÃO publica um site que falhe nela.
 *
 * O que fica DENTRO de `web/` não precisa disto: a pasta vai inteira, e
 * `caminhos.test.mjs` já prova que todo caminho de lá aponta para um arquivo
 * que existe.
 *
 * Zero dependência, como o resto do front: roda com o Node que o runner do
 * GitHub já tem.
 */
import {
  cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * O que o site leva. `pula` recebe o caminho relativo à raiz, com `/`.
 * FORA, de propósito: `ygo-data/data/cards.cdb` e `ygo-data/data/scripts/` (são
 * do MOTOR, que na URL é a arena), `store/`, `decks/` e `boards/` (na URL o
 * conteúdo vem do banco — `temDisco()` é falso), e tudo que não é front.
 */
export const PUBLICADO = [
  // o jogo; os `.test.mjs` leem o repositório pelo disco e não servem ao navegador
  { caminho: 'web', pula: (r) => r.endsWith('.test.mjs') },
  // `ygodb.js` e `decode.js`, importados por `web/js` (`../../ygo-data/src/…`)
  { caminho: 'ygo-data/src' },
  // o que o `YgoDB.load` busca (a conferência cobra a lista do `ygodb.js`)…
  { caminho: 'ygo-data/data/cards.index.json' },
  { caminho: 'ygo-data/data/archetypes.json' },
  { caminho: 'ygo-data/data/scripts.index.json' },
  { caminho: 'ygo-data/data/meta.json' },
  // …e o texto das cartas: o `{ full: true }` e a busca por texto
  { caminho: 'ygo-data/data/cards.json' },
  // o botão "cartas" da Área de Teste abre esta página
  { caminho: 'ygo-data/examples/web-demo.html' },
];

/** O que pode existir na RAIZ do site. Qualquer outra coisa é cópia a mais. */
const TOPO = new Set(['web', 'ygo-data', 'index.html', '.nojekyll']);

/** Nunca no site: motor, Lua, testes, deck, e os dois segredos que moram em `duel-server/`. */
const PROIBIDO = (nome) => /\.(lua|cdb|ydk)$/i.test(nome) || nome.endsWith('.test.mjs')
  || nome === 'token.txt' || nome === 'payload.zip';

// O Pages serve `/yugi-game-v2/` como a raiz do site; o jogo mora em `web/`.
const REDIRECIONA = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>Classic Duels</title>
<meta http-equiv="refresh" content="0; url=web/index.html">
<link rel="canonical" href="web/index.html">
</head>
<body><p><a href="web/index.html">Classic Duels</a></p></body>
</html>
`;

const barra = (p) => p.split(sep).join('/');

function* andar(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* andar(p);
    else yield p;
  }
}

/**
 * Monta o site em `saida`. Apaga a pasta antes — mas só uma que ELE montou (tem
 * o `.nojekyll`) ou vazia: um `node montar-site.mjs .` por engano não pode levar
 * o repositório junto.
 */
export function montar(saida, { raiz = RAIZ, lista = PUBLICADO } = {}) {
  const alvo = resolve(saida);
  const daRaiz = relative(alvo, raiz);
  if (daRaiz === '' || (!daRaiz.startsWith('..') && !isAbsolute(daRaiz))) {
    throw new Error(`recuso montar em ${alvo}: é o repositório (ou contém ele)`);
  }
  if (existsSync(alvo) && readdirSync(alvo).length > 0 && !existsSync(join(alvo, '.nojekyll'))) {
    throw new Error(`recuso apagar ${alvo}: não está vazia e não fui eu que a montei`);
  }
  rmSync(alvo, { recursive: true, force: true });
  mkdirSync(alvo, { recursive: true });

  for (const { caminho, pula } of lista) {
    const de = join(raiz, caminho);
    if (!existsSync(de)) throw new Error(`${caminho} está na lista do site e não existe`);
    const para = join(alvo, caminho);
    if (statSync(de).isDirectory()) {
      cpSync(de, para, {
        recursive: true,
        filter: (src) => !pula || statSync(src).isDirectory() || !pula(barra(relative(raiz, src))),
      });
    } else {
      mkdirSync(dirname(para), { recursive: true });
      copyFileSync(de, para);
    }
  }
  writeFileSync(join(alvo, 'index.html'), REDIRECIONA);
  // Belt and braces: a Action publica o artefato sem Jekyll, mas um "deploy from
  // branch" configurado por engano no painel passaria por ele.
  writeFileSync(join(alvo, '.nojekyll'), '');
  const { versao } = marcarVersao(alvo);

  let arquivos = 0, bytes = 0;
  for (const p of andar(alvo)) { arquivos++; bytes += statSync(p).size; }
  return { arquivos, bytes, versao };
}

// ------------------------------------------------------------------ a versão do site

/** O que o navegador guarda por 10 minutos e a versão do site acompanha. */
const COM_VERSAO = new Set(['.html', '.js', '.mjs', '.css']);

/**
 * A impressão de um arquivo: sha1, 12 letras. `web/js/versaosite.js` faz a MESMA
 * conta no navegador (`impressao`), sobre os bytes que o Pages entregou. Mudou uma,
 * mude a outra: `versaosite.test.mjs` compara as duas.
 */
export const impressaoDe = (bytes) => createHash('sha1').update(bytes).digest('hex').slice(0, 12);

/**
 * **A VERSÃO DO SITE** (21/12/2026; o dono: "n tem como forçarmos uma versão?").
 *
 * O Pages manda o navegador guardar cada arquivo por 10 minutos, e logo depois de
 * um push a tela abria com a página ou o código de antes, sem erro nenhum. Aqui o
 * deploy deixa o que o navegador precisa para perceber isso sozinho
 * (`web/js/versaosite.js`):
 *
 *   • `web/versao-site.json`: a impressão de cada .html/.js/.css do site, a versão
 *     (a impressão de todas juntas) e a HORA do deploy (`em`), que diz se ainda há
 *     arquivo velho possível no cache de alguém;
 *   • em cada página de `web/`, um `<meta name="versao-site">` com a impressão DELA,
 *     tirada ANTES de a meta entrar. É como a página sabe se ela mesma é velha: a
 *     mesma tela tem uma cópia por endereço (`deck.html?painel=1` é outra).
 */
export function marcarVersao(alvo, agora = Date.now()) {
  const arquivos = {};
  for (const p of [...andar(alvo)]) {
    if (!COM_VERSAO.has(extname(p))) continue;
    const rel = barra(relative(alvo, p));
    const bytes = readFileSync(p);
    const impressao = impressaoDe(bytes);
    arquivos[rel] = impressao;
    if (rel.startsWith('web/') && rel.endsWith('.html')) {
      const texto = bytes.toString('utf8');
      const marcado = texto.replace(/<head(\s[^>]*)?>/i, (m) => `${m}\n<meta name="versao-site" content="${impressao}">`);
      if (marcado !== texto) writeFileSync(p, marcado);
    }
  }
  const ordenados = Object.fromEntries(Object.keys(arquivos).sort().map((k) => [k, arquivos[k]]));
  const versao = impressaoDe(JSON.stringify(ordenados));
  writeFileSync(join(alvo, 'web', 'versao-site.json'), JSON.stringify({ versao, em: agora, arquivos: ordenados }));
  return { versao, arquivos: Object.keys(ordenados).length };
}

// ------------------------------------------------------------------ conferência

const PASTAS_DE_DADO = new Set(['vendor', 'pecas', 'modelos', 'assets', 'img']);
const ehComentario = (linha) => /^\s*(\/\/|\*|\/\*|<!--)/.test(linha);
const IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*(['"])([^'"\n]+)\1/g;
const URL_CSS = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
const SOBE = /(['"`])((?:\.\.\/)+[^'"`\s]*)\1/g;
const YGODB_LOAD = /YgoDB\.load\(\s*(['"])([^'"]+)\1/g;

/** Tira a busca/âncora e o pedaço montado em tempo de execução. */
const arquivoDe = (url) => url.split(/[?#]/)[0].split('${')[0];

/** Os arquivos que `YgoDB.load` busca, lidos do `ygodb.js` — nunca copiados. */
export function arquivosDoYgoDB(raiz = RAIZ) {
  const fonte = readFileSync(join(raiz, 'ygo-data', 'src', 'ygodb.js'), 'utf8');
  const ini = fonte.indexOf('static async load(');
  const fim = fonte.indexOf('static async loadFromDisk(');
  if (ini < 0 || fim < ini) return [];
  return [...fonte.slice(ini, fim).matchAll(/\bget\('([^']+)'\)/g)].map((m) => m[1]);
}

/**
 * Os caminhos que o front escreve e que SAEM de `web/`, cada um resolvido
 * contra a base que o navegador usa: o import contra o MÓDULO (ou `web/`, no
 * `<script>` de uma página), o `url()` contra a FOLHA, e o resto — `fetch`,
 * `YgoDB.load`, `src`/`href`, navegação — contra a PÁGINA, que mora sempre em
 * `web/` (`caminhos.test.mjs`, regra 2).
 */
export function caminhosQueSaem(raiz = RAIZ) {
  const web = join(raiz, 'web');
  const achados = [];
  const codigo = [...(function* andarCodigo(dir) {
    for (const n of readdirSync(dir)) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) { if (!PASTAS_DE_DADO.has(n)) yield* andarCodigo(p); }
      else if (['.html', '.js', '.css'].includes(extname(p)) && !p.endsWith('.test.mjs')) yield p;
    }
  })(web)];

  for (const arq of codigo) {
    const css = arq.endsWith('.css');
    const html = arq.endsWith('.html');
    const linhas = readFileSync(arq, 'utf8').split('\n');
    linhas.forEach((l, i) => {
      if (ehComentario(l)) return;
      const onde = `${barra(relative(raiz, arq))}:${i + 1}`;
      const anota = (url, base, ygodb = false) => {
        const a = arquivoDe(url);
        if (!a.startsWith('../')) return;
        const destino = resolve(base, a);
        if (destino === web || destino.startsWith(web + sep)) return;   // fica em web/: vai inteira
        achados.push({ onde, url, destino, ygodb });
      };
      if (css) { for (const m of l.matchAll(URL_CSS)) anota(m[2], dirname(arq)); return; }
      for (const m of l.matchAll(IMPORT)) anota(m[2], html ? web : dirname(arq));
      for (const m of l.matchAll(SOBE)) {
        // o import e o YgoDB.load têm passada própria, com a base certa de cada um
        if (/(?:\bfrom|\bimport|YgoDB\.load)\s*\(?\s*$/.test(l.slice(0, m.index))) continue;
        anota(m[2], web);
      }
      for (const m of l.matchAll(YGODB_LOAD)) anota(m[2], web, true);
    });
  }
  return achados;
}

/**
 * Confere um site montado. Devolve os PROBLEMAS (vazio = pode publicar) e
 * quantos caminhos foram conferidos — zero conferidos é a varredura cega, e
 * quem chama deve tratar como falha.
 */
export function conferir(saida, { raiz = RAIZ } = {}) {
  const site = resolve(saida);
  const problemas = [];
  const noSite = (destino) => join(site, relative(raiz, destino));

  const ygodb = arquivosDoYgoDB(raiz);
  if (ygodb.length === 0) problemas.push('não consegui ler do ygodb.js os arquivos que o YgoDB.load busca');

  const achados = caminhosQueSaem(raiz);
  for (const { onde, url, destino, ygodb: ehBase } of achados) {
    const r = relative(raiz, destino);
    if (r.startsWith('..')) { problemas.push(`${onde}: '${url}' sai do repositório`); continue; }
    const alvo = noSite(destino);
    if (!existsSync(alvo)) { problemas.push(`${onde}: '${url}' não está no site (${barra(r)})`); continue; }
    if (ehBase) {
      for (const f of ygodb) {
        if (!existsSync(join(alvo, f))) problemas.push(`${onde}: o YgoDB.load('${url}') busca ${f}, que não está no site`);
      }
    }
  }

  for (const n of existsSync(site) ? readdirSync(site) : []) {
    if (!TOPO.has(n)) problemas.push(`${n} na raiz do site: não está na lista do que se publica`);
  }
  for (const p of existsSync(site) ? andar(site) : []) {
    if (PROIBIDO(p.split(sep).pop())) problemas.push(`${barra(relative(site, p))} não pode ir para o site`);
  }
  const entrada = join(site, 'index.html');
  if (!existsSync(entrada) || !readFileSync(entrada, 'utf8').includes('url=web/index.html')
      || !existsSync(join(site, 'web', 'index.html'))) {
    problemas.push('a raiz do site não leva para web/index.html');
  }
  // Sem ela a tela que abrir velha depois do deploy não percebe (`versaosite.js`).
  const versao = join(site, 'web', 'versao-site.json');
  try {
    const v = JSON.parse(readFileSync(versao, 'utf8'));
    if (!v.versao || !Number.isFinite(v.em) || !v.arquivos?.['web/index.html']) throw new Error('incompleta');
  } catch (e) {
    problemas.push(`web/versao-site.json: ${existsSync(versao) ? e.message : 'não existe'}`);
  }
  return { problemas, conferidos: achados.length };
}

// ------------------------------------------------------------------ linha de comando

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const saida = resolve(process.argv[2] ?? join(RAIZ, '_site'));
  const { arquivos, bytes } = montar(saida);
  const { problemas, conferidos } = conferir(saida);
  console.log(`site montado em ${saida}: ${arquivos} arquivos, ${(bytes / 1048576).toFixed(1)} MB`);
  console.log(`${conferidos} caminhos que saem de web/ conferidos`);
  if (conferidos === 0) problemas.push('nenhum caminho conferido — a varredura cegou');
  if (problemas.length) {
    console.error(`\nNÃO PUBLIQUE — ${problemas.length} problema(s):\n  ` + problemas.join('\n  '));
    process.exit(1);
  }
}

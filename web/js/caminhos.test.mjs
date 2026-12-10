/**
 * TODO caminho do front é RELATIVO — `node web/js/caminhos.test.mjs`
 *
 * O jogo abre de dois lugares com o mesmo HTML (ver `SAIR-DO-EXE.md`): do
 * `.exe`/`npm run dev`, onde o site começa na raiz (`/web/index.html`), e do
 * GitHub Pages, onde ele mora DEBAIXO do nome do repositório
 * (`/yugi-game-v2/web/index.html`). Um caminho escrito a partir da raiz do site
 * (`/web/js/x.js`, `/ygo-data/data`) funciona no primeiro e sai do jogo no
 * segundo: o navegador pede `felisbertojpg.github.io/web/js/x.js`, que não
 * existe.
 *
 * E erra CALADO onde mais dói. Um `import` que dá 404 mata o
 * `<script type="module">` inteiro sem uma linha no console da tela — a página
 * abre em branco, ou abre e não responde. No `.exe` tudo continua funcionando,
 * então quem testa em casa não vê nada.
 *
 * As quatro regras, e cada uma tem o caso ruim que ela reconhece:
 *
 *   1. nenhum `/web/…` nem `/ygo-data/…` entre aspas, nem endereço montado a
 *      partir do `location.origin` (o link de recuperar senha era assim);
 *   2. toda página mora em `web/*.html`, nunca numa subpasta — é o que deixa um
 *      `fetch('../ygo-data/…')` ou um `location.href = 'deck.html'` escrito num
 *      MÓDULO valer igual em toda tela: eles resolvem contra a PÁGINA, não
 *      contra o arquivo onde estão escritos;
 *   3. todo especificador de módulo é `./` ou `../` e aponta para um arquivo que
 *      EXISTE, resolvido contra o arquivo que importa;
 *   4. todo `src`/`href` de página, `url()` de folha e `….html` de navegação
 *      aponta para um arquivo que existe — resolvidos contra a página (`web/`)
 *      ou contra a folha (`web/css/`), que são as bases que o navegador usa.
 *
 * "Existe" é com a GRAFIA exata: o Windows acha `js/Deck.js` quando o arquivo
 * é `deck.js`, o GitHub Pages e o Linux do Render não.
 *
 * As rotas do servidor local (`/__store`, `/__decks`, `/__vivo`, `/__update`…)
 * continuam absolutas de propósito: são API do `.exe`, não arquivos do site.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(WEB, '..');
const rel = (p) => relative(RAIZ, p).replaceAll('\\', '/');

// Pastas de DADO e de terceiros: não têm código nosso com caminho escrito.
const PULA = new Set(['vendor', 'pecas', 'modelos', 'assets', 'img']);

function* andar(dir, pula = PULA) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (!pula.has(n)) yield* andar(p, pula); }
    else yield p;
  }
}

const CODIGO = [...andar(WEB)].filter((p) =>
  ['.html', '.js', '.css'].includes(extname(p)) && !p.endsWith('.test.mjs'));

/**
 * O arquivo existe com ESTA grafia. `existsSync` no Windows não diferencia
 * maiúscula de minúscula; o GitHub Pages e o Linux do Render diferenciam — um
 * `js/Deck.js` passaria aqui e daria 404 lá. Então cada pedaço do caminho é
 * procurado pelo nome exato na pasta de cima.
 */
const pastas = new Map();
function existeExato(p) {
  const r = relative(RAIZ, p);
  if (r.startsWith('..')) return existsSync(p);       // fora do repositório: não é nosso
  let atual = RAIZ;
  for (const pedaco of r.split(/[\\/]/).filter(Boolean)) {
    if (!pastas.has(atual)) pastas.set(atual, existsSync(atual) ? readdirSync(atual) : []);
    if (!pastas.get(atual).includes(pedaco)) return false;
    atual = join(atual, pedaco);
  }
  return true;
}

/** Linha que é só comentário — caminho citado ali é texto, não endereço. */
const ehComentario = (linha) => /^\s*(\/\/|\*|\/\*|<!--)/.test(linha);

/** Linhas de código de um texto, com o número de cada uma. */
const linhasDeCodigo = (texto) => texto.split('\n')
  .map((l, i) => [i + 1, l]).filter(([, l]) => !ehComentario(l));

// ------------------------------------------------------------- 1. absolutos

const ABSOLUTO = /[`'"(]\/(web|ygo-data)\//;
const DO_ORIGIN = /\$\{\s*location\.origin\s*\}\s*\/|location\.origin\s*\+\s*['"`]\//;

/** As linhas que escrevem um caminho a partir da raiz do site. */
function absolutos(texto) {
  return texto.split('\n').map((l, i) => [i + 1, l])
    .filter(([, l]) => ABSOLUTO.test(l) || DO_ORIGIN.test(l))
    .map(([n, l]) => `${n}: ${l.trim().slice(0, 110)}`);
}

t('nenhum caminho a partir da raiz do site (nem em comentário)', () => {
  const culpados = CODIGO.flatMap((p) =>
    absolutos(readFileSync(p, 'utf8')).map((l) => `${rel(p)}:${l}`));
  assert.deepEqual(culpados, [],
    'estes caminhos saem do jogo no GitHub Pages:\n        ' + culpados.join('\n        '));
});

t('CONTROLE: a varredura reconhece o absoluto e o montado do origin', () => {
  assert.equal(absolutos(`import { a } from '/web/js/a.js';`).length, 1);
  assert.equal(absolutos(`<link href="/web/css/ui.css">`).length, 1);
  assert.equal(absolutos(`db = await YgoDB.load('/ygo-data/data');`).length, 1);
  assert.equal(absolutos("background: url('/web/assets/x.png');").length, 1);
  assert.equal(absolutos('location.href = `/web/duel.html?npc=${id}`;').length, 1);
  assert.equal(absolutos('f(`${location.origin}/web/recuperar.html`);').length, 1);
  assert.equal(absolutos("f(location.origin + '/web/recuperar.html');").length, 1);
  // e deixa passar o que é certo — rota do servidor local inclusive
  assert.equal(absolutos(`import { a } from './js/a.js';`).length, 0);
  assert.equal(absolutos("fetch(`/__store/${nome}.json`);").length, 0);
  assert.equal(absolutos("new URL('recuperar.html', location.href)").length, 0);
});

// ------------------------------------------------------- 2. onde moram as páginas

/** As páginas que NÃO estão direto em web/. */
const foraDoLugar = (paginas) => paginas.filter((p) => dirname(p) !== WEB).map(rel);

t('toda página mora em web/, nenhuma numa subpasta', () => {
  // aqui sem pular nada além do vendor: uma página nova em web/pecas/ também quebraria
  const paginas = [...andar(WEB, new Set(['vendor']))].filter((p) => p.endsWith('.html'));
  assert.ok(paginas.length >= 20, `so ${paginas.length} pagina(s) — a varredura cegou`);
  assert.deepEqual(foraDoLugar(paginas), [],
    'um módulo escreve `fetch(\'../ygo-data/…\')` e `location.href = \'deck.html\'` '
    + 'contando com a página em web/ — numa subpasta eles apontam para outro lugar');
});

t('CONTROLE: reconhece a página numa subpasta', () => {
  assert.deepEqual(foraDoLugar([join(WEB, 'telas', 'nova.html')]), ['web/telas/nova.html']);
  assert.deepEqual(foraDoLugar([join(WEB, 'nova.html')]), []);
});

// ---------------------------------------------------- 3. especificadores de módulo

const ESPECIFICADOR = /(?:\bfrom|\bimport)\s*\(?\s*(['"])([^'"\n]+)\1/g;

/**
 * Os especificadores de módulo de um texto que estão ERRADOS: não relativos, ou
 * apontando para arquivo que não existe. `base` é a pasta contra a qual o
 * navegador os resolve — a do módulo, ou `web/` para o `<script>` de uma página.
 */
function especificadoresRuins(texto, base) {
  const ruins = [];
  for (const [n, l] of linhasDeCodigo(texto)) {
    for (const m of l.matchAll(ESPECIFICADOR)) {
      const esp = m[2];
      if (!/^\.\.?\//.test(esp)) { ruins.push(`${n}: '${esp}' não é relativo`); continue; }
      if (!existeExato(resolve(base, esp))) ruins.push(`${n}: '${esp}' não existe`);
    }
  }
  return ruins;
}

t('todo import é relativo e aponta para um arquivo que existe', () => {
  const culpados = CODIGO.filter((p) => !p.endsWith('.css')).flatMap((p) => {
    const base = p.endsWith('.html') ? WEB : dirname(p);
    return especificadoresRuins(readFileSync(p, 'utf8'), base).map((r) => `${rel(p)}:${r}`);
  });
  assert.deepEqual(culpados, [],
    'um import quebrado mata o <script type="module"> inteiro, calado:\n        '
    + culpados.join('\n        '));
});

t('CONTROLE: reconhece o import torto (inexistente, absoluto, contado da página)', () => {
  const JS = join(WEB, 'js');
  assert.equal(especificadoresRuins(`import { a } from './nao-existe.js';`, JS).length, 1);
  assert.equal(especificadoresRuins(`import { a } from '/web/js/deck.js';`, JS).length, 1);
  // de dentro de web/js, `../ygo-data` é web/ygo-data — que não existe
  assert.equal(especificadoresRuins(`import { YgoDB } from '../ygo-data/src/ygodb.js';`, JS).length, 1);
  assert.equal(especificadoresRuins(`const m = await import('./sumiu.js');`, JS).length, 1);
  // a grafia: o Windows acha `Deck.js`, o Pages não
  assert.equal(especificadoresRuins(`import { a } from './Deck.js';`, JS).length, 1);
  // os mesmos, certos
  assert.equal(especificadoresRuins(`import { a } from './deck.js';`, JS).length, 0);
  assert.equal(especificadoresRuins(`import { YgoDB } from '../../ygo-data/src/ygodb.js';`, JS).length, 0);
  assert.equal(especificadoresRuins(`import { a } from './js/deck.js';`, WEB).length, 0);
});

// ------------------------------------------- 4. src, href, url() e navegação

const EXTERNO = /^([a-z][a-z0-9+.-]*:|\/\/|#|$)/i;   // http:, data:, mailto:, //cdn, #ancora, vazio
const ATRIBUTO = /\b(?:src|href)\s*=\s*"([^"]*)"/g;
const URL_CSS = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
// Começa por letra (ou `./`, `../`): `'/duel.html'` com a barra é o SUFIXO que
// `deveBloquear` compara com `endsWith` no pathname — e continua certo no Pages.
const NAVEGACAO = /(['"`])((?:\.{1,2}\/)?[\w-][\w./-]*\.html)(?:[?#][^'"`]*)?\1/g;

/** Tira a busca/âncora e o pedaço montado em tempo de execução. */
const arquivoDe = (url) => url.split(/[?#]/)[0].split('${')[0];

/** Os endereços de um texto que apontam para o vazio, resolvidos contra `base`. */
function enderecosRuins(texto, base, { css = false } = {}) {
  const ruins = [];
  const confere = (n, url) => {
    if (EXTERNO.test(url) || url.startsWith('/__')) return;
    const arq = arquivoDe(url);
    if (!arq || arq.endsWith('/')) return;           // montado inteiro em tempo de execução
    if (!existeExato(resolve(base, arq))) ruins.push(`${n}: '${url}' não existe`);
  };
  for (const [n, l] of linhasDeCodigo(texto)) {
    for (const m of l.matchAll(URL_CSS)) confere(n, m[2]);
    if (css) continue;
    for (const m of l.matchAll(ATRIBUTO)) if (!m[1].includes('${')) confere(n, m[1]);
    for (const m of l.matchAll(NAVEGACAO)) confere(n, m[2]);
  }
  return ruins;
}

t('todo src, href, url() e .html de navegação aponta para um arquivo que existe', () => {
  const culpados = CODIGO.flatMap((p) => {
    // A folha resolve contra ELA MESMA; o resto, contra a página — e toda
    // página mora em web/ (regra 2), inclusive para o que um módulo escreve.
    const css = p.endsWith('.css');
    return enderecosRuins(readFileSync(p, 'utf8'), css ? dirname(p) : WEB, { css })
      .map((r) => `${rel(p)}:${r}`);
  });
  assert.deepEqual(culpados, [], 'endereços que dão 404:\n        ' + culpados.join('\n        '));
});

t('CONTROLE: reconhece o endereço torto em cada forma', () => {
  const CSS = join(WEB, 'css');
  assert.equal(enderecosRuins(`<script type="module" src="js/sumiu.js"></script>`, WEB).length, 1);
  assert.equal(enderecosRuins(`<link rel="stylesheet" href="css/sumiu.css">`, WEB).length, 1);
  assert.equal(enderecosRuins(`location.href = 'sumiu.html';`, WEB).length, 1);
  assert.equal(enderecosRuins('location.href = `sumiu.html?npc=${id}`;', WEB).length, 1);
  assert.equal(enderecosRuins(`location.href = 'Index.html';`, WEB).length, 1);
  // a folha conta a partir de web/css/: `assets/…` dali seria web/css/assets
  assert.equal(enderecosRuins("a { background: url('assets/back_card.png'); }", CSS, { css: true }).length, 1);
  // os mesmos, certos
  assert.equal(enderecosRuins(`<script type="module" src="js/deck.js"></script>`, WEB).length, 0);
  assert.equal(enderecosRuins('location.href = `duel.html?npc=${id}`;', WEB).length, 0);
  assert.equal(enderecosRuins("a { background: url('../assets/back_card.png'); }", CSS, { css: true }).length, 0);
  assert.equal(enderecosRuins(`<a href="https://ygoprodeck.com/x.html">`, WEB).length, 0);
  assert.equal(enderecosRuins("fetch(`/__store/${nome}.json`);", WEB).length, 0);
});

// O que os módulos BUSCAM (fetch) e não importam: o banco de cartas. Escrito
// num módulo de web/js/ e resolvido contra a PÁGINA, é `../ygo-data/…` — e não
// o `../../ygo-data/…` do import ao lado, que conta a partir do módulo. Trocar
// um pelo outro é o erro mais provável desta conversão, e o mais calado.
t('o banco de cartas é buscado a partir da página (../ygo-data/data)', () => {
  const culpados = [];
  for (const p of CODIGO) {
    for (const [n, l] of linhasDeCodigo(readFileSync(p, 'utf8'))) {
      if (/\b(from|import)\b/.test(l)) continue;
      for (const m of l.matchAll(/(['"`])((?:\.\.\/)+ygo-data\/[^'"`]*)\1/g)) {
        if (!existeExato(resolve(WEB, arquivoDe(m[2])))) culpados.push(`${rel(p)}:${n}: '${m[2]}'`);
      }
    }
  }
  assert.deepEqual(culpados, [], 'contados a partir do lugar errado:\n        ' + culpados.join('\n        '));
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

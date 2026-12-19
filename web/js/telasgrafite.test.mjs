/**
 * AS TELAS EM GRAFITE NO CELULAR — `node web/js/telasgrafite.test.mjs`
 *
 * O pedido (13/12/2026), depois de ver a prévia: Meus Decks, o Deck Builder, a
 * Trilha de Duelos e a Loja na roupa da home e do duelo. É UMA folha
 * (`css/grafite-telas.css`) para as quatro, e o que se julga no olho continua
 * sendo o olho. O que se prova aqui é o que erra CALADO e não aparece numa
 * foto:
 *
 *   • a folha mudando o PC (regra fora da media query) ou o Deck Builder do
 *     admin (`?npc=`, marcado com `modo-npc`) — todo seletor passa pelo
 *     `.grafite:not(.modo-npc)`;
 *   • a folha linkada ANTES do <style> da página: ela sobrepõe regras dele, e
 *     perderia a cascata sem erro nenhum;
 *   • a classe `grafite` faltando no <body>: a folha carrega e não vale nada;
 *   • uma regra dando `display` a um elemento que a tela esconde com `hidden` —
 *     o `[hidden]` do navegador é a especificidade mais baixa que existe, e o
 *     elemento continuaria na tela (`esconder.test.mjs` não lê folhas
 *     linkadas, então esta confere a sua);
 *   • as variáveis que a página precisa escrever: a arte grande (`--arte`) e a
 *     barra da campanha (`--feito`). Sem elas a faixa do popup sai vazia e a
 *     barra parada, sem um erro no console.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const semComentario = (s) => s.replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');

const FOLHA = semComentario(ler('css/grafite-telas.css'));
const PAGINAS = ['decks.html', 'deck.html', 'trilha.html', 'loja.html', 'modos.html'];
const PREFIXO = '.grafite:not(.modo-npc)';

/** O miolo do `@media (max-width: 880px) { … }`, e o que sobra fora dele. */
function miolo(css) {
  const ini = css.indexOf('@media (max-width: 880px) {');
  if (ini < 0) return { dentro: '', fora: css };
  let prof = 0, i = css.indexOf('{', ini);
  const abre = i;
  for (; i < css.length; i++) {
    if (css[i] === '{') prof++;
    else if (css[i] === '}' && --prof === 0) break;
  }
  return { dentro: css.slice(abre + 1, i), fora: css.slice(0, ini) + css.slice(i + 1) };
}

/** As regras de primeiro nível de um bloco: `[{ sel, corpo }]`. */
function regras(css) {
  const out = [];
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) out.push({ sel: m[1].trim(), corpo: m[2] });
  return out;
}

const { dentro, fora } = miolo(FOLHA);

t('tudo dentro do @media do celular — o PC não muda', () => {
  assert.equal(fora.trim(), '', 'regra fora da media query: mudaria o PC');
  assert.ok(regras(dentro).length > 50, 'a folha parece vazia');
  // CONTROLE: a mesma conferência acusa uma regra solta
  assert.notEqual(miolo(`${FOLHA}\n.caixa { color: red; }`).fora.trim(), '');
});

t(`todo seletor começa por ${PREFIXO} (o builder do admin fica de fora)`, () => {
  const tortos = regras(dentro).flatMap((r) => r.sel.split(/,(?![^(]*\))/).map((s) => s.trim()))
    .filter((s) => !s.startsWith(PREFIXO));
  assert.deepEqual(tortos, []);
  // o builder do admin é marcado pelo `builder.js`, e é isso que o `:not` lê
  assert.match(ler('js/builder.js'), /document\.body\.classList\.add\('modo-npc'\)/);
});

t('as quatro telas: <body class="grafite">, as letras e a folha DEPOIS do <style>', () => {
  for (const p of PAGINAS) {
    const html = ler(p);
    assert.match(html, /<body class="grafite">/, `${p}: sem a classe a folha não vale`);
    const fimStyle = html.lastIndexOf('</style>');
    const link = html.indexOf('href="css/grafite-telas.css"');
    assert.ok(link > fimStyle, `${p}: a folha vem antes do <style> e perde a cascata`);
    assert.ok(html.indexOf('href="css/fontes.css"') > 0, `${p}: sem fontes.css a letra vira outra, calada`);
  }
});

/**
 * Os ids e as classes que cada tela esconde com `hidden` — no markup ou pelo
 * JS (`$('x').hidden =`). Uma regra daqui que dê `display` a um deles venceria
 * o `[hidden]` do navegador.
 */
function escondidos() {
  const fontes = [...PAGINAS.map(ler), ler('js/loja.js'), ler('js/trilha.js'), ler('js/builder.js'), ler('js/carddetail.js')].join('\n');
  const ids = new Set();
  for (const m of fontes.matchAll(/\$\('([\w-]+)'\)\.hidden\s*=/g)) ids.add(`#${m[1]}`);
  for (const m of fontes.matchAll(/<[^>]*\bid="([\w-]+)"[^>]*\bhidden\b[^>]*>/g)) ids.add(`#${m[1]}`);
  for (const m of fontes.matchAll(/<[^>]*\bclass="([\w -]+)"[^>]*\bhidden\b[^>]*>/g)) {
    for (const c of m[1].split(/\s+/)) ids.add(`.${c}`);
  }
  // `.acoes` do `carddetail.js` e `.pp-capa`/`.botoes`, escondidos pelo id do pai
  for (const c of ['.acoes', '.pp-capa', '.botoes', '.aba', '.confirmar', '.pp-uso', '.pp-aviso']) ids.add(c);
  return ids;
}

/** Os seletores que dão `display` (sem ser `none`) a um elemento escondível. */
function culpadosEm(css, alvo) {
  const culpados = [];
  for (const r of regras(css)) {
    if (!/(^|;)\s*display\s*:\s*(?!none)/.test(r.corpo)) continue;
    for (const s of r.sel.split(/,(?![^(]*\))/)) {
      const ultimo = s.trim().split(/\s+/).pop();
      if (/\[hidden\]/.test(ultimo)) continue;
      for (const a of alvo) {
        if (new RegExp(`${a.replace(/[.#-]/g, '\\$&')}(?![\\w-])`).test(ultimo)) culpados.push(s.trim());
      }
    }
  }
  // `.painel .acoes` da Trilha nunca é escondido; o `.acoes` da janela da carta é
  return culpados.filter((s) => !/\.painel \.acoes$/.test(s));
}

t('nenhuma regra dá `display` a um elemento que a tela esconde com `hidden`', () => {
  const alvo = escondidos();
  assert.ok(alvo.has('#pp-previa') && alvo.has('#reveal-pular'), 'a coleta não achou os escondidos de sempre');
  assert.deepEqual(culpadosEm(dentro, alvo), []);
  // CONTROLE: a conferência acusa o caso ruim, e respeita o guarda [hidden]
  assert.deepEqual(culpadosEm(`${PREFIXO} #pp-previa { display: block; }`, alvo), [`${PREFIXO} #pp-previa`]);
  assert.deepEqual(culpadosEm(`${PREFIXO} #pp-previa[hidden] { display: none; }`, alvo), []);
});

t('a arte grande: quem pinta a capa escreve `--arte`, que a folha lê', () => {
  assert.match(dentro, /var\(--arte\)/);
  assert.match(ler('decks.html'), /setProperty\('--arte'/, 'Meus Decks: a faixa do popup sairia vazia');
  assert.match(ler('js/loja.js'), /setProperty\('--arte'/, 'Loja: o pacote e a faixa sairiam vazios');
  // a do Card Builder não existe recortada: ela vem inteira, do banco
  assert.match(ler('js/loja.js'), /const ARTE_RECORTADA = \(id\) => customArt\.get\(Number\(id\)\)/);
  assert.match(ler('decks.html'), /const ART_GRANDE = \(id\) => customArt\.get\(Number\(id\)\)/);
});

t('a Trilha: a barra da campanha lê `--feito`, e o "Próximo" só existe no celular', () => {
  assert.match(dentro, /var\(--feito, 0%\)/);
  assert.match(ler('js/trilha.js'), /setProperty\('--feito'/);
  assert.match(ler('js/trilha.js'), /aberto && !venceu \? '<span class="prox">Próximo<\/span>'/);
  assert.match(ler('trilha.html'), /\.no \.prox \{ display: none; \}/, 'o selo apareceria no PC');
});

t('Meus Decks: a arte do deck em uso e a frase da caixa ficam fora do PC', () => {
  const html = ler('decks.html');
  // desde 16/12/2026 a regra mora em `css/caixas.css` (a Trilha também a usa)
  assert.match(ler('css/caixas.css'), /\.caixa \.arte-uso, \.caixa \.linha \{ display: none; \}/);
  // a frase vem do `resumoDoDeck` (testado em meusdecks.test.mjs), por textContent
  assert.match(html, /el\.querySelector\('\.linha'\)\.textContent = r\.elegivel \? `\$\{r\.total\} cartas` : r\.curto/);
});

t('no PC os títulos continuam em caixa alta', () => {
  assert.match(ler('css/vitrine.css'), /\.topo h1 \{[^}]*text-transform: uppercase;/);
  assert.match(ler('trilha.html'), /\.topbar h1 \{ text-transform: uppercase; \}/);
  assert.match(ler('loja.html'), /\.porta-nome \{[^}]*text-transform: uppercase;/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

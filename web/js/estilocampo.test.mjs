/**
 * O ESTILO DO CAMPO — `node web/js/estilocampo.test.mjs`
 *
 * O pedido (12/12/2026): *"os dois ficaram muito bons, tem como por a opção no
 * menu [mudar estilo do campo] pra podermos usar os 2?"*.
 *
 * O que erra CALADO:
 *   • duas roupas ao mesmo tempo: a cor de uma com a letra da outra;
 *   • um estilo na lista sem bloco no CSS: o botão acende e a mesa fica crua;
 *   • regra da roupa valendo no PC, que não foi redesenhado;
 *   • fonte que não viajou: o navegador troca por outra e ninguém avisa;
 *   • letra da mesma cor do fundo, que só aparece na roupa que se olhou menos;
 *   • o fundo do tabuleiro do adversário (a Floresta, o Yami) sumindo.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ESTILOS, ESTILO_PADRAO, normalizarEstilo, estiloGuardado, vestir } from './estilocampo.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = ler('css/estilo-campo.css').replace(/\/\*[\s\S]*?\*\//g, '');
const DUELO = ler('duel.html');
const ids = Object.keys(ESTILOS);

const corpo = (...iniciais) => {
  const c = new Set(iniciais);
  return { c, classList: { toggle: (k, v) => (v ? c.add(k) : c.delete(k)) } };
};
const guarda = (inicial = {}) => {
  const m = { ...inicial };
  return { m, getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } };
};

t('trocar de roupa tira a outra e guarda a escolha', () => {
  const b = corpo('retrato'), g = guarda();
  for (const id of [...ids, ...ids]) {
    assert.equal(vestir(b, id, g), id);
    assert.deepEqual([...b.c].filter((c) => c.startsWith('estilo-')), [`estilo-${id}`]);
    assert.equal(estiloGuardado(g), id);
  }
  assert.ok(b.c.has('retrato'), 'levou embora a classe do layout');
});

t('lixo guardado vira o padrão, e navegador sem armazenamento não derruba o duelo', () => {
  for (const torto of [null, undefined, '', 'neon', 'toString', '__proto__', 42]) assert.equal(normalizarEstilo(torto), ESTILO_PADRAO, String(torto));
  const quebrado = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceeded'); } };
  assert.equal(estiloGuardado(quebrado), ESTILO_PADRAO);
  assert.equal(vestir(corpo(), 'caixa', quebrado), 'caixa', 'sem guardar, vale ao menos agora');
  assert.ok(ids.includes(ESTILO_PADRAO));
});

t('todo estilo tem roupa para cada peça da mesa, e não há roupa sem estilo', () => {
  const pecas = ['.arena', '.moldura.cima::', '.moldura.baixo::', '.zone {', '.zone .atk', '.pilezone::after', '.fr-fase', '.fr-botoes button',
    '.hud-side', '.hud-num', '.menu-retrato', '.prompt', '.btn-primary'];
  for (const id of ids) for (const p of pecas) {
    const re = new RegExp(`body\\.retrato\\.estilo-${id}[^{}]*${p.replace(/[.*+?^$()|[\]\\{]/g, '\\$&')}`);
    assert.match(CSS, re, `${id} não veste ${p}`);
  }
  const usadas = new Set([...CSS.matchAll(/\.estilo-([a-z]+)/g)].map((m) => m[1]));
  assert.deepEqual([...usadas].sort(), [...ids].sort());
});

const soltos = (css) => [...css.replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/(?:^|\})\s*([^{}]+)\{/g)]
  .map((m) => m[1].trim()).filter((s) => !/^body\.retrato[.[]/.test(s));
t('a roupa só vale no celular em pé', () => {
  assert.deepEqual(soltos(CSS), []);
  assert.deepEqual(soltos('body.retrato.estilo-x .a{b:1}.zone{c:2}'), ['.zone'], 'CONTROLE');
  assert.ok(DUELO.indexOf('href="css/estilo-campo.css"') > DUELO.indexOf('</style>'), 'a roupa viria por baixo do layout');
});

t('as fontes viajam com o jogo, com a licença, e toda letra usada foi declarada', () => {
  const faces = [...CSS.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]);
  assert.ok(faces.length >= 4);
  for (const f of faces) {
    const url = f.match(/url\("([^"]+)"\)/)[1];
    assert.ok(!/^https?:/.test(url), `${url}: sem internet a letra some`);
    const arq = new URL(url, new URL('../css/', import.meta.url));
    assert.ok(existsSync(arq), url);
    assert.equal(readFileSync(arq).subarray(0, 4).toString(), 'wOF2', url);
  }
  const declaradas = new Set(faces.map((f) => f.match(/font-family:\s*"([^"]+)"/)[1]));
  const usadas = [...CSS.matchAll(/(?:--titulo|font-family|font):[^;]*?"([^"]+)"/g)].map((m) => m[1]);
  for (const u of usadas) assert.ok(declaradas.has(u) || u === 'Arial Narrow', `"${u}" não foi declarada`);
  for (const l of ['sairaextracondensed', 'barlow', 'changaone', 'archivonarrow']) {
    assert.match(ler(`fontes/OFL-${l}.txt`), /SIL Open Font License/i, l);
  }
});

// ---------------------------------------------------------------- dá para ler?
const variaveis = (id) => Object.fromEntries([...CSS.match(new RegExp(`body\\.retrato\\.estilo-${id} \\{([^}]*)\\}`))[1]
  .matchAll(/--([a-z0-9]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1], m[2]]));
const luz = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4))
  .reduce((s, c, i) => s + c * [.2126, .7152, .0722][i], 0);
const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
t('o texto das janelas se lê em toda roupa (contraste 4,5 ou mais)', () => {
  for (const id of ids) {
    const v = variaveis(id);
    for (const letra of ['ink', 'dim', 'gold']) for (const fundo of ['panel', 'panel2']) {
      const c = contraste(v[letra], v[fundo]);
      assert.ok(c >= 4.5, `${id}: --${letra} sobre --${fundo} dá ${c.toFixed(1)}`);
    }
  }
  assert.ok(contraste('#e8c46a', '#f6f2e9') < 4.5, 'CONTROLE: o dourado antigo no cartão claro tem de reprovar');
});

t('a carta virada tem a cor dela (nada de filtro no verso)', () => {
  // visto na maquete: *"ta aplicando uma diminuição de cor e brilho nos cards virados"*
  for (const m of CSS.matchAll(/([^{}]*(?:\.back|\.verso|\.card|\.zone img)[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(m[2], /\b(filter|opacity):/, m[1].trim());
  }
});

t('o fundo do tabuleiro do adversário continua entrando, por baixo da roupa', () => {
  for (const id of ids) assert.match(CSS, new RegExp(`estilo-${id} \\.arena \\{[^}]*var\\(--fundo, none\\) !important`), id);
  assert.match(DUELO, /setProperty\('--fundo', `url\(\$\{activeBoard\.background\}\)`\)/);
});

t('o menu do ≡ oferece todos, e a roupa entra antes do primeiro await', () => {
  assert.match(DUELO, /for \(const \[id, nome\] of Object\.entries\(ESTILOS\)\)/);
  const veste = DUELO.indexOf('vestir(document.body, estiloGuardado())');
  assert.ok(veste > 0 && veste < DUELO.indexOf('await requireLogin()'), 'a mesa piscaria sem roupa');
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

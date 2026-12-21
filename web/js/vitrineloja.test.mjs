/**
 * A LOJA COMO VITRINE — `node web/js/vitrineloja.test.mjs`
 *
 * O pedido (11/12/2026): *"a loja vamos refatorar… 2 botão que manda pra duas
 * telas diferentes, uma da loja de booster e outra da loja de deck estrutural…
 * aproveita o layout da tela de intersecção do deck builder, onde tem os cards
 * mais bonitinhos e clicamos e abre um popup"* — no booster [ver lista de
 * cards][abrir] (com o abrir 10), no estrutural [ver lista de cards][comprar].
 *
 * O que erra CALADO, e é o que se guarda aqui:
 *
 *   • a CONTA das garantidas, que antes morava dentro do laço do card e hoje
 *     tem duas pontas (o selo da caixa e as barras do popup): a volta atual é o
 *     RESTO do contador, o contador da UR passa do teto, e `width: NaN%` não
 *     desenha nada — cada uma com o par CONTROLE;
 *   • a porta com um link que a tela não reconhece: `secaoDaUrl` devolve a
 *     PORTA para tudo que não conhece, então um href torto não dá erro — ele só
 *     leva de volta ao começo, e o jogador acha que o botão não faz nada;
 *   • o popup que desliga os botões antes de comprar e não os devolve quando a
 *     compra é recusada (botões mortos com o saldo intacto);
 *   • a grade de caixas COPIADA de Meus Decks em vez de dividida — as duas
 *     divergiriam na primeira mudança.
 *
 * Layout se prova olhando: as três telas foram fotografadas a 412px.
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  SECOES, secaoDaUrl, estadoDoBooster, seloDoBooster, garantiasHtml,
  estadoDoEstrutural, faltaDeDp,
} from './vitrineloja.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const CADA = 10, TETO = 30;
const COMPLETO = { cards: { UR: [1], SR: [2], R: [3], N: [4] } };
const SO_COMUM = { cards: { R: [3], N: [4] } };
const estado = (b, o = {}) => estadoDoBooster(b, { dp: 0, preco: 100, cada: CADA, tetoUr: TETO, ...o });

// ------------------------------------------------------------- a URL
t('`?secao=` escolhe a tela; o resto é a PORTA', () => {
  assert.equal(secaoDaUrl('?secao=boosters'), 'boosters');
  assert.equal(secaoDaUrl('?secao=estruturais'), 'estruturais');
  assert.equal(secaoDaUrl(''), null);
  assert.equal(secaoDaUrl(undefined), null);
  assert.equal(secaoDaUrl('?secao=booster'), null, 'um link velho cai na porta, não numa tela vazia');
  assert.equal(secaoDaUrl('?secao=BOOSTERS'), null);
});

// ------------------------------------------------------------- as garantidas
t('a volta da SR é o RESTO do contador, que só cresce', () => {
  assert.equal(estado(COMPLETO, { abertos: 7 }).passos, 7);
  assert.equal(estado(COMPLETO, { abertos: 273 }).passos, 3);
  assert.equal(estado(COMPLETO, { abertos: 20 }).passos, 0, 'acabou de ganhar: a volta recomeça');
});

t('"SR no próximo" no último passo — e só com SR no booster', () => {
  assert.equal(estado(COMPLETO, { abertos: 9 }).proxSR, true);
  assert.equal(estado(COMPLETO, { abertos: 8 }).proxSR, false);
  // CONTROLE: o mesmo contador num booster sem SR não promete nada
  assert.equal(estado(SO_COMUM, { abertos: 9 }).proxSR, false);
});

t('o contador da UR passa do teto no banco; a vitrine não', () => {
  const e = estado(COMPLETO, { semUr: 44 });
  assert.equal(e.semUr, TETO, 'sem o teto a barra passaria de 100%');
  assert.equal(e.urPronta, true);
  assert.equal(estado(COMPLETO, { semUr: TETO - 1 }).urPronta, true);
  assert.equal(estado(COMPLETO, { semUr: TETO - 2 }).urPronta, false);
  // CONTROLE: booster sem UR nunca diz "UR no próximo"
  assert.equal(estado(SO_COMUM, { semUr: 44 }).urPronta, false);
});

t('o selo da caixa: a UR vence a SR, e sem garantida pronta não há selo', () => {
  assert.equal(seloDoBooster(estado(COMPLETO, { abertos: 9, semUr: 29 })).texto, '★★ UR');
  assert.equal(seloDoBooster(estado(COMPLETO, { abertos: 9 })).texto, '★ SR');
  assert.equal(seloDoBooster(estado(COMPLETO, { abertos: 3 })), null);
});

t('o NIVEL: acima do jogador a caixa tranca, com saldo ou sem, e o selo diz o nivel', () => {
  const rico = { dp: 99999, nivelExigido: 2, meuNivel: 1 };
  const e = estado(COMPLETO, { ...rico, abertos: 9, semUr: 29 });
  assert.equal(e.travado, true);
  assert.equal(e.podeUm, false);
  assert.equal(e.podeDez, false);
  // trancado vence a UR pronta: prometer a UR de um pacote que nao abre e' ruido
  assert.deepEqual(seloDoBooster(e), { texto: 'NÍVEL 2', classe: 'nivel' });
  // no nivel, ou acima dele, abre normal
  assert.equal(estado(COMPLETO, { ...rico, meuNivel: 2 }).podeUm, true);
  // sem dizer nivel nenhum (o booster antigo), ninguem tranca
  assert.equal(estado(COMPLETO, { dp: 100 }).travado, false);
});

t('as barras nunca saem NaN nem passam de 100%', () => {
  for (const [abertos, semUr] of [[0, 0], [9, 29], [273, 44], [NaN, NaN], [undefined, null], ['x', -5]]) {
    const h = garantiasHtml(estado(COMPLETO, { abertos, semUr }));
    const larguras = [...h.matchAll(/width:([^%]*)%/g)].map((m) => Number(m[1]));
    assert.equal(larguras.length, 2, `duas barras (SR e UR) para ${abertos}/${semUr}`);
    for (const w of larguras) assert.ok(Number.isFinite(w) && w >= 0 && w <= 100, `largura ${w} para ${abertos}/${semUr}`);
  }
});

t('booster sem SR/UR não mostra a barra delas', () => {
  assert.equal(garantiasHtml(estado(SO_COMUM)), '');
  assert.match(garantiasHtml(estado(COMPLETO, { abertos: 9 })), /class="pity pronta"/);
  assert.match(garantiasHtml(estado(COMPLETO, { semUr: 29 })), /class="pity ur pronta"/);
});

t('[abrir] e [abrir 10] pelo saldo, na borda exata', () => {
  assert.equal(estado(COMPLETO, { dp: 100 }).podeUm, true);
  assert.equal(estado(COMPLETO, { dp: 99 }).podeUm, false);
  assert.equal(estado(COMPLETO, { dp: 1000 }).podeDez, true);
  assert.equal(estado(COMPLETO, { dp: 999 }).podeDez, false);
  assert.equal(faltaDeDp(60, 100), 'faltam 40 DP — vença Adversários para ganhar mais');
  assert.equal(faltaDeDp(100, 100), '');
});

t('estrutural já comprado não se compra de novo, nem com saldo', () => {
  const d = { id: 'e1', preco: 300 };
  assert.equal(estadoDoEstrutural(d, { dp: 5000, comprados: new Set(['e1']) }).podeComprar, false);
  assert.equal(estadoDoEstrutural(d, { dp: 5000, comprados: new Set() }).podeComprar, true);
  assert.equal(estadoDoEstrutural(d, { dp: 299, comprados: new Set() }).podeComprar, false);
});

// ------------------------------------------------------------- a tela
const HTML = ler('loja.html');
const JS = ler('js/loja.js');
const fatia = (texto, inicio) => {
  const i = texto.indexOf(inicio);
  assert.ok(i >= 0, `não achei "${inicio}"`);
  return texto.slice(i, texto.indexOf('\n}', i));
};

t('a porta tem um botão por seção, e cada um cai na tela dele', () => {
  // `porta larga` (a das animações) também é porta: a classe pode vir acompanhada
  const portas = [...HTML.matchAll(/<a class="porta(?: [^"]*)?"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(portas.length, SECOES.length);
  // o href é lido pela MESMA função da tela: um link que ela não reconhece
  // levaria de volta à porta, calado
  assert.deepEqual(portas.map((h) => secaoDaUrl(h.slice(h.indexOf('?')))), [...SECOES]);
  for (const h of portas) assert.ok(h.startsWith('loja.html?'), h);
});

t('voltar: as telas voltam à porta, a porta volta à home', () => {
  assert.match(JS, /location\.href = SECAO \? 'loja\.html' : 'index\.html'/);
  assert.match(ler('index.html'), /\$\('btn-shop'\)\.onclick = \(\) => \(location\.href = 'loja\.html'\)/);
});

t('o popup: [ver lista de cards] nos dois, [abrir][abrir 10] no booster, [comprar] no estrutural', () => {
  assert.match(HTML, /<button id="pp-ver">ver lista de cards<\/button>/);
  const booster = HTML.slice(HTML.indexOf('id="pp-booster"'), HTML.indexOf('id="pp-estrutural"'));
  assert.match(booster, /id="pp-abrir"/);
  assert.match(booster, /id="pp-abrir10"/);
  assert.match(HTML.slice(HTML.indexOf('id="pp-estrutural"')), /id="pp-comprar"/);
  const pinta = fatia(JS, 'function pintarPopup()');
  assert.match(pinta, /\$\('pp-booster'\)\.hidden = !booster/);
  assert.match(pinta, /\$\('pp-estrutural'\)\.hidden = booster/);
});

t('comprar desliga o PAR antes, e a recusa os devolve', () => {
  const c = fatia(JS, 'async function comprarDoPopup(quantos)');
  const desliga = c.indexOf("$('pp-abrir10').disabled = true");
  assert.ok(desliga > 0 && desliga < c.indexOf('await buy('), 'um segundo clique cobraria outro lote');
  assert.match(c, /if \(!comprou\) pintarPopup\(\)/, 'a recusa deixaria os botões mortos');
  const e = fatia(JS, "$('pp-comprar').onclick");
  assert.ok(e.indexOf("$('pp-comprar').disabled = true") < e.indexOf('await comprarEstrutural('));
  assert.match(e, /if \(!r\.ok\) \{ toast\(r\.error\); pintarPopup\(\); return; \}/);
});

t('a compra de pacote fecha o popup ANTES da revelação', () => {
  const b = fatia(JS, 'async function buy(booster, quantos = 1, de = null)');
  assert.ok(b.indexOf('fecharPopup()') > 0 && b.indexOf('fecharPopup()') < b.indexOf('showReveal('));
});

t('a grade e o popup são UMA folha, dividida com Meus Decks', () => {
  for (const pagina of ['loja.html', 'decks.html']) {
    const h = ler(pagina);
    assert.match(h, /<link rel="stylesheet" href="css\/vitrine\.css">/, pagina);
    const estilo = h.slice(h.indexOf('<style>'), h.indexOf('</style>')).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const sel of ['.caixa {', '.grade {', '.fundo {', '.cartaz {'])
      assert.ok(!estilo.includes(sel), `${pagina} voltou a ter a sua cópia de ${sel}`);
  }
});

t('o `url()` da folha resolve contra a FOLHA, não contra a página', () => {
  // a grade e o popup moram em `caixas.css` desde 16/12/2026 (vitrine a importa)
  const css = ler('css/vitrine.css') + ler('css/caixas.css');
  const urls = [...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 2);
  for (const u of urls) {
    assert.ok(existsSync(fileURLToPath(new URL(`../css/${u}`, import.meta.url))), `${u} não existe a partir de web/css/`);
  }
  // CONTROLE: o caminho que valia DENTRO de decks.html não vale na folha
  assert.ok(!existsSync(fileURLToPath(new URL('../css/assets/back_card.png', import.meta.url))));
});

t('a bancada da Loja desenha com a MESMA função, sem cópia', () => {
  const bancada = readFileSync(new URL('../../tools/bancada-loja.mjs', import.meta.url), 'utf8');
  assert.match(bancada, /vitrineloja\.js/);
  assert.match(bancada, /garantiasHtml\(e\)/);
  assert.doesNotMatch(bancada, /class="pity-trilho"/, 'a bancada voltou a escrever o markup à mão');
});

// ------------------------------------------- não fechar com carta virada
// O pedido do dono (14/12/2026): *"não deixar fechar sem revelar os cards
// primeiro"*. São TRÊS portas — o [fechar], o clique fora da caixa e o Esc — e
// a que esquecer a pergunta deixa o pacote ir embora sem ninguém ver o que veio.
// As três são FATIADAS do `loja.js` e rodam com um DOM de mentira.
function portasDaRevelacao() {
  const fatiaJs = (de, ate) => {
    const i = JS.indexOf(de), j = JS.indexOf(ate, i);
    assert.ok(i >= 0 && j >= 0, `não achei "${de}" no loja.js`);
    return JS.slice(i, j + ate.length);
  };
  const fonte = [
    fatiaJs('let revelacaoAtual = null;', 'revelacaoAtual.todasAbertas();'),
    fatiaJs("$('reveal-close').onclick", "classList.remove('show');\n});"),
    fatiaJs("document.addEventListener('keydown'", 'fecharPopup();\n});'),
  ].join('\n');
  const els = new Map(), ouvintes = {};
  const $ = (id) => {
    if (!els.has(id)) {
      const cls = new Set();
      els.set(id, {
        id, onclick: null,
        classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) },
        addEventListener: (ev, fn) => { ouvintes[`${id}:${ev}`] = fn; },
      });
    }
    return els.get(id);
  };
  const documento = { addEventListener: (ev, fn) => { ouvintes[`document:${ev}`] = fn; } };
  const definir = new Function('$', 'document', 'fecharPopup',
    `${fonte}\nreturn (r) => { revelacaoAtual = r; };`)($, documento, () => {});
  const back = $('reveal-back'), lista = $('conteudo-back');
  return {
    back, lista, definir,
    fechar: () => $('reveal-close').onclick(),
    foraDaCaixa: () => ouvintes['reveal-back:click']({ target: back }),
    esc: () => ouvintes['document:keydown']({ key: 'Escape' }),
  };
}

t('com carta virada, NENHUMA das três portas fecha a revelação', () => {
  const p = portasDaRevelacao();
  let abertas = false;
  p.definir({ todasAbertas: () => abertas });
  for (const [nome, porta] of [['[fechar]', p.fechar], ['clique fora', p.foraDaCaixa], ['Esc', p.esc]]) {
    p.back.classList.add('show');
    porta();
    assert.ok(p.back.classList.contains('show'), `${nome} fechou a revelação com carta virada`);
  }
  // CONTROLE: tudo virado, as três fecham — senão "não fechou" não provaria nada.
  abertas = true;
  for (const [nome, porta] of [['[fechar]', p.fechar], ['clique fora', p.foraDaCaixa], ['Esc', p.esc]]) {
    p.back.classList.add('show');
    porta();
    assert.ok(!p.back.classList.contains('show'), `${nome} não fecha nem com tudo virado`);
  }
});

t('o Esc PARA na revelação presa: não fecha a lista que está embaixo dela', () => {
  // Sem o `return`, o laço seguia para a camada seguinte e o Esc fechava a lista
  // de cartas atrás da revelação — a tela de baixo mudava sem ninguém ver.
  const p = portasDaRevelacao();
  p.definir({ todasAbertas: () => false });
  p.back.classList.add('show');
  p.lista.classList.add('show');
  p.esc();
  assert.ok(p.back.classList.contains('show') && p.lista.classList.contains('show'));
});

t('o [fechar] nasce desligado e volta com a última carta (o mesmo `liberar`)', () => {
  // Desligado, ele SE MOSTRA preso (`button:disabled`), em vez de um botão que
  // não responde. Quem o religa é o `liberar`, o mesmo do [abrir outro].
  const liberar = JS.slice(JS.indexOf('const liberar = () => {'), JS.indexOf('};', JS.indexOf('const liberar = () => {')));
  assert.match(liberar, /\$\('reveal-close'\)\.disabled = false/);
  assert.match(JS, /revelacaoAtual = rev;[\s\S]{0,200}\$\('reveal-close'\)\.disabled = true;/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

/**
 * MEUS DECKS e o DECK BUILDER NO CELULAR — `node web/js/meusdecks.test.mjs`
 *
 * O pedido (11/12/2026): uma tela entre a home e o Deck Builder, como a do
 * Master Duel, com um popup [nome][quantidade][elegível][Usar][Editar][Excluir];
 * e o builder no celular como o do Duel Links — o deck em cima, os filtros num
 * dropdown e o pool embaixo, com só [nome][novo][excluir deck][salvar deck] no
 * topo. Só o deck do JOGADOR; o painel do admin fica de fora.
 *
 * O que erra CALADO, e é o que se guarda aqui:
 *
 *   • "elegível" com uma regra DIFERENTE da porta do duelo: a tela promete um
 *     duelo que a porta recusa, ou o contrário;
 *   • [Editar] que troca o deck em uso: abrir um deck para olhar já o mandava
 *     para o próximo duelo — o Deck Builder fazia isso ao abrir e ao salvar;
 *   • [Excluir] sem a confirmação, que apaga do BANCO com um toque;
 *   • o CSS do celular escrito antes da regra do PC (perde a cascata) ou
 *     vazando para o modo NPC.
 *
 * Layout se prova olhando: as duas telas foram fotografadas a 412px.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Deck } from './deck.js';
import { defaultBanlist, validateBanlist, textoDoProblema } from './banlist.js';
import { resumoDoDeck, linhaDaQuantidade } from './meusdecks.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

/** Um deck de 40 cartas distintas (ids 1001…1040), com 3 do id dado no começo. */
function deck40({ tres = null, path = 'player/x.ydk', name = 'Teste' } = {}) {
  const main = [];
  if (tres) main.push(tres, tres, tres);
  for (let id = 1001; main.length < 40; id++) main.push(id);
  const d = new Deck({ name, main, extra: [2001, 2002] });
  d.path = path;
  return d;
}

// ------------------------------------------------------------- o resumo
t('deck certo: elegível, com a quantidade e a capa', () => {
  const r = resumoDoDeck(deck40(), { banlist: defaultBanlist() });
  assert.equal(r.elegivel, true);
  assert.equal(r.motivo, null);
  assert.equal(r.total, 42);
  assert.equal(linhaDaQuantidade(r), '42 cartas · Main 40 · Extra 2');
  assert.equal(r.capa, 1001);   // sem moldura escolhida, a primeira do Main
  assert.equal(r.soNoNavegador, false);
});

t('deck pequeno: não elegível, com o motivo do `validate`', () => {
  const d = new Deck({ name: 'Pequeno', main: [1, 2, 3] });
  const r = resumoDoDeck(d, { banlist: defaultBanlist() });
  assert.equal(r.elegivel, false);
  assert.equal(r.motivo, d.validate().errors[0]);
});

// A MESMA pergunta da porta do duelo (`podeDuelar`, em duel.html): a banlist,
// com a frase de `textoDoProblema`.
t('banlist estourada: não elegível, com a MESMA frase da porta do duelo', () => {
  const b = { ...defaultBanlist(), cardLimits: { 777: 1 } };
  const d = deck40({ tres: 777 });
  const r = resumoDoDeck(d, { banlist: b, nomeDe: (id) => `carta ${id}` });
  assert.equal(r.elegivel, false);
  const esperado = textoDoProblema(validateBanlist(d, b).problems[0], (id) => `carta ${id}`);
  assert.equal(r.motivo, `banlist: ${esperado}`);
  // CONTROLE: o mesmo deck sem a regra é elegível
  assert.equal(resumoDoDeck(d, { banlist: defaultBanlist() }).elegivel, true);
});

// 16/12/2026: a porta passou a usar `problemasDoDeck` (deckinvalido.js), que
// chama o MESMO `validateBanlist`, e a conferir a LISTA permitida — e o Meus
// Decks também, senão dizia "elegível" a um deck que a arena recusa.
t('a regra é a da porta: banlist e lista permitida, como no duel.html', () => {
  const duel = ler('duel.html');
  const ini = duel.indexOf('function podeDuelar(');
  const porta = duel.slice(ini, duel.indexOf('\n}', ini));
  assert.match(porta, /problemasDoDeck\(deck, \{ banlist: getBanlist\(\)/);
  assert.match(porta, /foraDaLista\(/);
  assert.match(ler('js/deckinvalido.js'), /import \{ validateBanlist \} from '\.\/banlist\.js'/);
  const regra = ler('js/meusdecks.js');
  assert.match(regra, /import \{ validateBanlist, textoDoProblema \} from '\.\/banlist\.js'/);
  assert.match(ler('decks.html'), /fora: foraDe\(deck\)/);
});

t('carta fora da lista: não elegível, "fora da lista" na caixa', () => {
  const ids = Array.from({ length: 40 }, (_, i) => 1001 + i);
  const r = resumoDoDeck(new Deck({ name: 'X', main: ids }), { banlist: defaultBanlist(), fora: [1005], nomeDe: (id) => `carta ${id}` });
  assert.equal(r.elegivel, false);
  assert.equal(r.curto, 'fora da lista');
  assert.equal(r.motivo, 'fora da lista permitida: carta 1005');
  // CONTROLE: sem nada fora, elegível
  assert.equal(resumoDoDeck(new Deck({ name: 'X', main: ids }), { banlist: defaultBanlist() }).elegivel, true);
});

// A frase CURTA da caixa no celular (13/12/2026): ela aponta o problema, e o
// popup continua com a frase inteira. Segue a ordem da validação.
t('a frase curta da caixa: quantas faltam, quantas sobram, ou a banlist', () => {
  const curto = (main, extra = []) => resumoDoDeck(new Deck({ main, extra }), { banlist: defaultBanlist() }).curto;
  const ids = (n, de = 1001) => Array.from({ length: n }, (_, i) => de + i);
  assert.equal(curto(ids(36)), 'faltam 4 cartas');
  assert.equal(curto(ids(39)), 'falta 1 carta');
  assert.equal(curto(ids(61)), '1 carta a mais');
  assert.equal(curto(ids(40), ids(16, 3001)), 'Extra Deck cheio demais');
  assert.equal(curto([...ids(36), 777, 777, 777, 777]), 'cópias demais');
  const b = { ...defaultBanlist(), cardLimits: { 777: 1 } };
  assert.equal(resumoDoDeck(deck40({ tres: 777 }), { banlist: b }).curto, 'passa da banlist');
  // CONTROLE: o deck elegível não tem frase de problema
  assert.equal(resumoDoDeck(deck40(), { banlist: defaultBanlist() }).curto, null);
});

t('deck só neste navegador (sem `path`) é avisado', () => {
  assert.equal(resumoDoDeck(deck40({ path: null })).soNoNavegador, true);
});

// ------------------------------------------------------------- a tela
const TELA = ler('decks.html');
const JS_TELA = TELA.slice(TELA.indexOf('<script type="module">\nimport'));

t('a home leva a Meus Decks, e Meus Decks ao builder', () => {
  assert.match(ler('index.html'), /\$\('btn-deck'\)\.onclick = \(\) => \(location\.href = 'decks\.html'\)/);
  assert.match(JS_TELA, /location\.href = `deck\.html\?owned=1&deck=\$\{aberto\}`/, '[Editar]');
  assert.match(JS_TELA, /location\.href = 'deck\.html\?owned=1&novo=1'/, '[+ novo deck]');
});

t('[Usar] troca o deck em uso; [Editar] não', () => {
  const fatia = (id) => {
    const i = JS_TELA.indexOf(`$('${id}').onclick`);
    return JS_TELA.slice(i, JS_TELA.indexOf('\n};', i));
  };
  assert.match(fatia('pp-usar'), /setActiveIndex\(aberto\)/);
  assert.doesNotMatch(fatia('pp-editar'), /setActiveIndex/);
});

// Excluir apaga do BANCO. Um toque só, no celular, é fácil de dar sem querer.
t('[Excluir] só apaga depois da confirmação dentro do popup', () => {
  const i = JS_TELA.indexOf("$('pp-excluir').onclick");
  const excluir = JS_TELA.slice(i, JS_TELA.indexOf('\n};', i));
  assert.doesNotMatch(excluir, /deleteDeck/, 'o [Excluir] apaga sem perguntar');
  assert.match(excluir, /\$\('pp-confirmar'\)\.hidden = false/);
  const j = JS_TELA.indexOf("$('pp-sim').onclick");
  assert.match(JS_TELA.slice(j, JS_TELA.indexOf('\n};', j)), /deleteDeck\(aberto\)/);
  // e nunca pelo `confirm()` do navegador — no celular ele não mostra o deck
  assert.doesNotMatch(JS_TELA, /\bconfirm\(/);
});

t('a tela hidrata os decks do banco ANTES de desenhar', () => {
  const hidrata = JS_TELA.indexOf('await hydrateDecks()');
  const desenha = JS_TELA.lastIndexOf('render();');
  assert.ok(hidrata > 0 && desenha > hidrata, 'desenharia a cópia velha deste navegador');
});

// ------------------------------------------------------------- o builder
const BUILDER = ler('js/builder.js');

t('o Deck Builder não troca o deck em uso ao ABRIR nem ao SALVAR', () => {
  const ini = BUILDER.indexOf('function loadDeck(');
  const load = BUILDER.slice(ini, BUILDER.indexOf('\n}', ini));
  assert.doesNotMatch(load.replace(/\/\/.*$/gm, ''), /setActiveIndex/, 'abrir um deck o manda para o duelo');
  const s = BUILDER.indexOf("$('btn-save').onclick");
  const salvar = BUILDER.slice(s, BUILDER.indexOf('\n};', s));
  // só quando não há NENHUM em uso — o primeiro deck de quem começa
  assert.match(salvar, /if \(getActiveIndex\(\) === null\) setActiveIndex\(deckIndex\)/);
});

t('o builder abre vazio no `?novo=1` e volta para Meus Decks', () => {
  assert.match(BUILDER, /params\.get\('novo'\) === '1'/);
  assert.match(BUILDER, /location\.href = npcMode \? 'npcs\.html' : 'decks\.html'/);
});

// ------------------------------------------------------------- o CSS do celular
const PAGINA = ler('deck.html');
const CSS = PAGINA.slice(PAGINA.indexOf('<style>'), PAGINA.indexOf('</style>'));
const CELULAR = (() => {
  const i = CSS.indexOf('@media (max-width: 880px)');
  return { inicio: i, texto: CSS.slice(i) };
})();

t('o CSS do celular vem DEPOIS das regras do PC (cascata)', () => {
  assert.ok(CELULAR.inicio > 0, 'não achei a regra do celular');
  for (const base of ['body {', '.workspace {', '.deck-grid {', '.deck-scroll {', '.pool-scroll {', '.filtros-toggle {']) {
    const i = CSS.indexOf(base);
    assert.ok(i >= 0 && i < CELULAR.inicio, `${base} vem depois da regra do celular — ela perderia`);
  }
});

t('no celular: só [←][nome][≡] e [novo][excluir deck][salvar deck] em cima', () => {
  for (const sai of ['#deck-select', '.menu-deck:not(.aberto)', '.topbar h1']) {
    assert.ok(CELULAR.texto.includes(`body.grafite ${sai}`), `${sai} continua no topo do celular`);
  }
  // as quatro do menu: fora dele, uma voltaria a tomar uma fileira do deck
  const menu = /<div class="menu-deck" id="menu-deck">([\s\S]*?)<\/div>/.exec(PAGINA)?.[1] ?? '';
  for (const id of ['btn-animacoes', 'btn-auto', 'btn-import', 'btn-export']) {
    assert.ok(menu.includes(`id="${id}"`), `${id} saiu do menu`);
  }
  // sem o display do layout largo, as quatro sumiriam dele
  assert.match(CSS.slice(0, CELULAR.inicio), /\.menu-deck[^{]*\{ display: contents; \}/);
  assert.match(PAGINA, /id="btn-delete" class="btn-danger">excluir deck</);
  assert.match(BUILDER, /npcMode \? 'salvar NPC' : 'salvar deck'/);
});

t('no celular: a barra de filtros inteira é um dropdown', () => {
  assert.match(CSS, /\.filtros-toggle \{\s*display: none;/, 'o botão apareceria no PC');
  assert.match(CELULAR.texto, /\.col-pool:not\(\.filtros-abertos\) > \.fb-barra \{ display: none; \}/);
  assert.match(PAGINA, /<div class="col col-pool" id="col-pool">\s*<!--[\s\S]*?-->\s*<button type="button" class="filtros-toggle" id="btn-filtros"/);
  assert.match(BUILDER, /\$\('col-pool'\)\.classList\.toggle\('filtros-abertos'\)/);
});

t('o layout do celular vale para o jogador e para o deck do adversário', () => {
  // toda regra do bloco do celular passa pelo `body.grafite`, que vence a do PC
  const semComentario = CELULAR.texto.replace(/\/\*[\s\S]*?\*\//g, '');
  const regras = [...semComentario.matchAll(/^\s*([^{}@][^{}]*)\{/gm)].map((m) => m[1].trim());
  assert.ok(regras.length >= 10, `só ${regras.length} regra(s) — a leitura cegou`);
  for (const r of regras) {
    for (const sel of r.split(',')) assert.match(sel.trim(), /^body\.grafite/, `"${sel.trim()}" perderia para a regra do PC`);
  }
});

// ------------------------------------------------------------- o popup da carta
//
// O pedido: *"o player clica no card, abre um popup informativo do card com duas
// opções [+Adicionar][-Remover], e cada clique aumenta 1 ou diminui 1"*. No
// celular é o único jeito de TIRAR carta: no PC tira-se arrastando, e arrastar
// não funciona com o dedo. Olhado com o `carddetail.js` de verdade a 412px.

t('no celular, tocar numa carta do deck OU do pool abre o popup', () => {
  const deckClick = BUILDER.slice(BUILDER.indexOf('function renderDeck('), BUILDER.indexOf('function renderPool('));
  const poolClick = BUILDER.slice(BUILDER.indexOf('function renderPool('), BUILDER.indexOf('function addCard('));
  for (const [onde, trecho] of [['deck', deckClick], ['pool', poolClick]]) {
    assert.match(trecho, /if \(popupNoToque\(\)\) return void abrirCartaNoDeck\(/, `o toque no ${onde} não abre o popup`);
  }
  // vale também no deck do adversário: com o dedo, é o único jeito de tirar carta
  assert.match(BUILDER, /const popupNoToque = \(\) => NO_CELULAR\.matches;/);
});

t('a largura do "celular" é a MESMA no JS e no CSS', () => {
  const js = Number(/matchMedia\('\(max-width: (\d+)px\)'\)/.exec(BUILDER)?.[1]);
  const css = Number(/@media \(max-width: (\d+)px\)/.exec(CSS)?.[1]);
  assert.ok(js && css, `js=${js} css=${css}`);
  assert.equal(js, css, 'uma faixa de tela teria o layout do celular com o clique do PC');
});

t('[+ Adicionar] e [− Remover] põem e tiram UMA cópia, e apagam no limite', () => {
  const ini = BUILDER.indexOf('function abrirCartaNoDeck(');
  const popup = BUILDER.slice(ini, BUILDER.indexOf('\n}', ini));
  assert.match(popup, /rotulo: '\+ Adicionar'[\s\S]*?pode: \(\) => deck\.copies\(id\) < availableCopies\(id\), faz: \(\) => addCard\(c\)/);
  assert.match(popup, /rotulo: '− Remover'[\s\S]*?pode: \(\) => deck\.copies\(id\) > 0, faz: \(\) => removerUma\(id\)/);
  // tira de onde a carta ESTÁ — uma Fusão mora no Extra
  const r = BUILDER.slice(BUILDER.indexOf('function removerUma('));
  assert.match(r, /const zona = deck\.main\.includes\(id\) \? 'main' : 'extra';/);
  assert.match(r, /deck\.remove\(id, zona\)/);
});

t('a janela de detalhe de sempre não muda: sem ações, sem botões', () => {
  const cd = ler('js/carddetail.js');
  assert.match(cd, /caixa\.hidden = !acoes\.length;/);
  assert.match(cd, /export async function showCardDetail\(id, opcoes = \{\}\)/);
  // o `[hidden]` da caixa de ações precisa do guarda (display das regras)
  assert.match(cd, /#card-dlg \.acoes\[hidden\] \{ display: none; \}/);
  // e a recusa aparece NA janela: o toast da tela fica atrás do <dialog> modal
  assert.match(cd, /aviso\.textContent = typeof msg === 'string' \? msg : '';/);
  assert.match(BUILDER, /function addCard\(c\)[\s\S]*?return msg;/);
});

// As FICHAS do popup (11/12/2026): os números da carta em caixinhas lado a lado,
// e não em lista — a lista empurrava o texto para baixo. Elas erram CALADAS de
// um jeito só, e foi o que a prévia mostrou: um Tipo longo ("Winged Beast")
// quebrava a fileira e o DEF caía sozinho, esticado, na linha de baixo.
t('o popup mostra os números em fichas numa fileira só', () => {
  const cd = ler('js/carddetail.js');
  assert.match(cd, /#card-dlg \.fichas \{ display: grid; grid-template-columns: repeat\(6, minmax\(0, 1fr\)\);/);
  assert.match(cd, /#card-dlg \.ficha\.tipo \{ grid-column: span 2; \}/);
  // cinco fichas de um monstro (ATRIBUTO, TIPO em duas, NÍVEL, ATK, DEF) = seis colunas
  assert.match(cd, /\['TIPO', tipo, 'tipo'\]/);
  // o modo enxuto pinta as fichas e NÃO a lista — e a janela de sempre continua com a lista
  const ini = cd.indexOf('if (enxuto) {\n    if (c.cardType');
  assert.ok(ini > 0, 'o modo enxuto não pinta as fichas');
  assert.match(cd.slice(ini, ini + 500), /pintarFichas\(q\('\.fichas'\)/);
  assert.match(cd, /linhas\(q\('dl'\), rows\);/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

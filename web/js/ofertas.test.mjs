/**
 * Testes das OFERTAS de ativação.
 *   node web/js/ofertas.test.mjs
 *
 * O relato que originou isto: a Forgotten Temple of the Deep tem dois efeitos
 * ("banir 1 peixe" e "Invocar Especialmente o banido"); a tela mostrava uma
 * linha só, com o mesmo nome e a mesma arte, e quem queria o segundo clicava e
 * resolvia o primeiro.
 *
 * São duas metades, e as duas erram em SILÊNCIO:
 *   • o mapeamento — perder uma oferta não dá erro nenhum, só torna um dos
 *     efeitos impossível de ativar da mão;
 *   • o rótulo — duas linhas escritas igual não separam nada.
 */
import { ofertasPorMao, ofertasPorLugar, quantasOfertasEm, linhasDeAtivacao, textoDoEfeito,
         soDaMao, invocaveisEmCampo, especiaisPorLugar, extraComAsOfertas, LOCATION_MAO } from './ofertas.js';
import { LOCAL } from './alvos.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const TEMPLO = 43889633, UMI = 22702055, CAMPO = 0x04;
/** Uma oferta do motor. `location` 2 = mão. */
const oferta = (code, index, extra = {}) =>
  ({ code, index, controller: 0, location: LOCATION_MAO, sequence: index, ...extra });

console.log('\nofertas por posição da mão');

t('uma carta, um efeito: uma oferta, como sempre foi', () => {
  const m = ofertasPorMao([UMI], [oferta(UMI, 0)]);
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].map((a) => a.index), [0]);
});

t('uma carta, DOIS efeitos: as duas ofertas ficam na mesma posicao', () => {
  const m = ofertasPorMao([TEMPLO], [oferta(TEMPLO, 0), oferta(TEMPLO, 1)]);
  assert.deepEqual(m[0].map((a) => a.index), [0, 1],
    'o segundo efeito sumia: era ele que ninguem conseguia ativar');
});

t('duas copias, um efeito cada: uma oferta em cada posicao', () => {
  const m = ofertasPorMao([UMI, UMI], [oferta(UMI, 0), oferta(UMI, 1)]);
  assert.deepEqual(m[0].map((a) => a.index), [0]);
  assert.deepEqual(m[1].map((a) => a.index), [1]);
});

t('duas copias, dois efeitos cada: cada copia fica com a sua fatia', () => {
  const acts = [oferta(TEMPLO, 0), oferta(TEMPLO, 1), oferta(TEMPLO, 2), oferta(TEMPLO, 3)];
  const m = ofertasPorMao([TEMPLO, TEMPLO], acts);
  assert.deepEqual(m[0].map((a) => a.index), [0, 1]);
  assert.deepEqual(m[1].map((a) => a.index), [2, 3]);
});

t('nao divide: toda copia recebe a lista inteira (nenhum efeito escondido)', () => {
  const acts = [oferta(TEMPLO, 0), oferta(TEMPLO, 1), oferta(TEMPLO, 2)];
  const m = ofertasPorMao([TEMPLO, TEMPLO], acts);
  for (const pos of m) assert.deepEqual(pos.map((a) => a.index), [0, 1, 2]);
});

t('as outras cartas da mao nao se misturam', () => {
  const m = ofertasPorMao([UMI, TEMPLO], [oferta(UMI, 0), oferta(TEMPLO, 1), oferta(TEMPLO, 2)]);
  assert.deepEqual(m[0].map((a) => a.index), [0]);
  assert.deepEqual(m[1].map((a) => a.index), [1, 2]);
});

t('a mesma carta em CAMPO nao rouba a posicao da mao', () => {
  // O `activatable` traz campo e mao juntos. Sem o filtro, a oferta do campo
  // casava por codigo com a copia da mao e o clique na mao mandava o indice
  // errado — a carta que ativava era a outra.
  const m = ofertasPorMao([TEMPLO],
    [oferta(TEMPLO, 0, { location: CAMPO, sequence: 5 }), oferta(TEMPLO, 1)]);
  assert.deepEqual(m[0].map((a) => a.index), [1]);
});

t('carta oferecida que nao esta na mao nao inventa posicao', () => {
  const m = ofertasPorMao([UMI], [oferta(TEMPLO, 0)]);
  assert.deepEqual(m, [[]]);
});

t('sem pergunta nenhuma: uma lista vazia por posicao, nunca undefined', () => {
  assert.deepEqual(ofertasPorMao([UMI, TEMPLO], null), [[], []]);
});

// ----------------------------------------------- as ofertas de uma PILHA
//
// O relato (09/12/2026): *"o Stardust Synchron nao ativa o efeito estando no GY,
// apenas na mao"*. O motor oferecia — `37799519@0x10` no `activatable` do idle,
// medido em `--test-gatilhos` —, mas a tela so' procurava oferta na mao e nas
// zonas da mesa, e a pilha do Cemiterio abria uma janela so' de leitura. A
// oferta chegava e nao tinha onde ser desenhada: sem erro, com a carta parecendo
// nao ter efeito nenhum ali.

console.log('\nofertas de uma pilha (Cemiterio, banidas)');

const SYNCHRON = 37799519, HEDGEHOG = 23571046, TRAIL = 63184227;
const noCemiterio = (code, index, extra = {}) =>
  oferta(code, index, { location: LOCAL.CEMITERIO, ...extra });

t('o Stardust Synchron no CEMITERIO ganha a oferta na posicao dele', () => {
  // A janela desenha da mais NOVA para a mais velha; o motor nao sabe disso,
  // e por isso a reparticao e' por codigo, nunca pela `sequence`.
  const pilha = [TRAIL, SYNCHRON, HEDGEHOG];
  const m = ofertasPorLugar(pilha, [noCemiterio(SYNCHRON, 4, { sequence: 0 })], LOCAL.CEMITERIO);
  assert.deepEqual(m.map((l) => l.map((a) => a.index)), [[], [4], []]);
});

t('CONTROLE: a mesma oferta lida como MAO nao acha nada — era o buraco', () => {
  // `ofertasPorMao` era o unico leitor de oferta fora da mesa. Com a oferta do
  // Cemiterio ele devolve vazio, e e' por isso que ela sumia.
  const m = ofertasPorMao([SYNCHRON], [noCemiterio(SYNCHRON, 4)]);
  assert.deepEqual(m, [[]]);
});

t('a copia da MAO e a do CEMITERIO nao roubam a oferta uma da outra', () => {
  const lista = [oferta(SYNCHRON, 0), noCemiterio(SYNCHRON, 1)];
  assert.deepEqual(ofertasPorMao([SYNCHRON], lista)[0].map((a) => a.index), [0]);
  assert.deepEqual(ofertasPorLugar([SYNCHRON], lista, LOCAL.CEMITERIO)[0].map((a) => a.index), [1]);
});

t('as banidas usam a MESMA regra, e a carta virada (codigo 0) nunca casa', () => {
  const lista = [oferta(TRAIL, 2, { location: LOCAL.BANIDA })];
  const m = ofertasPorLugar([0, TRAIL], lista, LOCAL.BANIDA);
  assert.deepEqual(m.map((l) => l.map((a) => a.index)), [[], [2]]);
});

t('a pilha ACENDE pelo numero de ofertas DALI, e so' + ' das minhas', () => {
  const lista = [
    oferta(SYNCHRON, 0),                                   // mao
    noCemiterio(SYNCHRON, 1),                              // cemiterio, meu
    noCemiterio(HEDGEHOG, 2),                              // cemiterio, meu
    noCemiterio(TRAIL, 3, { controller: 1 }),              // cemiterio DELE
    oferta(TRAIL, 4, { location: LOCAL.BANIDA }),          // banida
  ];
  assert.equal(quantasOfertasEm(lista, LOCAL.CEMITERIO, 0), 2);
  assert.equal(quantasOfertasEm(lista, LOCAL.BANIDA, 0), 1);
  assert.equal(quantasOfertasEm(lista, LOCAL.MAO, 0), 1);
  assert.equal(quantasOfertasEm(null, LOCAL.CEMITERIO, 0), 0);
});

// ------------------------------------------- a VARREDURA do duel.html
//
// Toda localizacao de onde o motor oferece ativacao tem de ter um CAMINHO de
// clique na tela. Foi uma localizacao legitima sem caminho que abriu o buraco,
// e buraco nao acusa nada — a mesma licao do `movimento.test.mjs`.

const DUEL = readFileSync(new URL('../duel.html', import.meta.url), 'utf8');

/** Os lugares de onde a tela sabe ATIVAR, lidos do fonte. */
function lugaresComCaminho(src) {
  const ok = new Set();
  if (/ofertasPorMao\(/.test(src)) ok.add(LOCAL.MAO);
  if (/function acoesDeCampo\(/.test(src) && /acoesDeCampo\(player\)/.test(src)) {
    ok.add(LOCAL.MZONE); ok.add(LOCAL.SZONE);
  }
  // A janela da pilha so' conta se a FUNCAO QUE A ABRE passa pela grade com o
  // Ativar — a grade existir em algum lugar nao basta.
  const corpo = (nome) => {
    const i = src.indexOf(`function ${nome}(`);
    return i < 0 ? '' : src.slice(i, src.indexOf('\n}', i));
  };
  if (/gradeDaPilha\([^;]*LOCAL\.CEMITERIO/.test(corpo('openGrave'))) ok.add(LOCAL.CEMITERIO);
  if (/gradeDaPilha\([^;]*LOCAL\.BANIDA/s.test(corpo('openBanidos'))) ok.add(LOCAL.BANIDA);
  return ok;
}

t('VARREDURA: mao, mesa, Cemiterio e banidas tem caminho de clique no duel.html', () => {
  const ok = lugaresComCaminho(DUEL);
  for (const [nome, loc] of [['mao', LOCAL.MAO], ['monstro', LOCAL.MZONE], ['magia', LOCAL.SZONE],
                             ['Cemiterio', LOCAL.CEMITERIO], ['banidas', LOCAL.BANIDA]])
    assert.ok(ok.has(loc), `oferta no ${nome} (0x${loc.toString(16)}) sem caminho na tela`);
});

t('VARREDURA reconhece o caso RUIM: a janela do Cemiterio so de leitura, como era', () => {
  // O codigo que estava no jogo, linha por linha. Sem este par, uma varredura
  // que aprovasse tudo passaria igual.
  const antigo = DUEL.replace(
    /\$\('gv-grid'\)\.replaceChildren\(\.\.\.gradeDaPilha\(\[\.\.\.cards\]\.reverse\(\), player, LOCAL\.CEMITERIO\)\);/,
    "$('gv-grid').replaceChildren(...[...cards].reverse().map(thumbEl));");
  assert.notEqual(antigo, DUEL, 'a troca nao achou a linha — o teste nao estaria testando nada');
  assert.equal(lugaresComCaminho(antigo).has(LOCAL.CEMITERIO), false);
});

t('o duel.html importa ESTA regra (nada de copia propria da reparticao)', () => {
  assert.match(DUEL, /import\s*\{[^}]*ofertasPorLugar[^}]*\}\s*from '\.\/js\/ofertas\.js'/);
  assert.match(DUEL, /import\s*\{[^}]*quantasOfertasEm[^}]*\}\s*from '\.\/js\/ofertas\.js'/);
});

console.log('\nrotulo de cada linha');

t('uma oferta so: rotulo padrao (texto null)', () => {
  const [l] = linhasDeAtivacao([oferta(UMI, 0)]);
  assert.equal(l.texto, null);
  assert.equal(l.sub, '');
});

t('duas ofertas COM texto do motor: e o texto que separa', () => {
  const ls = linhasDeAtivacao([
    oferta(TEMPLO, 0, { descText: 'Banish 1 Fish, Sea Serpent, or Aqua you control' }),
    oferta(TEMPLO, 1, { descText: 'Special Summon the monster(s) banished by this card' }),
  ]);
  assert.equal(ls[0].texto, null, 'com texto proprio o rotulo continua "Ativar"');
  assert.equal(ls[0].sub, 'Banish 1 Fish, Sea Serpent, or Aqua you control');
  assert.equal(ls[1].sub, 'Special Summon the monster(s) banished by this card');
  assert.notEqual(ls[0].sub, ls[1].sub);
});

t('duas ofertas SEM texto: numera, que e o unico honesto', () => {
  const ls = linhasDeAtivacao([oferta(TEMPLO, 0), oferta(TEMPLO, 1)]);
  assert.equal(ls[0].texto, 'Ativar (efeito 1)');
  assert.equal(ls[1].texto, 'Ativar (efeito 2)');
});

t('o indice do motor viaja intacto — e ele que responde a pergunta', () => {
  const ls = linhasDeAtivacao([oferta(TEMPLO, 7), oferta(TEMPLO, 9)]);
  assert.deepEqual(ls.map((l) => l.index), [7, 9]);
});

t('posicao sem oferta nenhuma: nenhuma linha', () => {
  assert.deepEqual(linhasDeAtivacao([]), []);
  assert.deepEqual(linhasDeAtivacao(undefined), []);
});

console.log('\ntexto do efeito');

t('vem do motor quando ele mandou', () => {
  assert.equal(textoDoEfeito({ descText: '  Banish 1 Fish  ' }), 'Banish 1 Fish');
});

t('vazio quando nao da para saber — nunca uma frase inventada', () => {
  for (const o of [null, undefined, {}, { descText: null }, { descText: '   ' }, { descText: 7 }])
    assert.equal(textoDoEfeito(o), '');
});

console.log('\no Gemini em campo (a segunda Invocacao-Normal)');

const DARKSTORM = 57662975;
const noCampo = (index, sequence, extra = {}) =>
  oferta(DARKSTORM, index, { location: LOCAL.MZONE, sequence, ...extra });

t('a oferta do campo vira a acao DAQUELA zona', () => {
  const m = invocaveisEmCampo([oferta(UMI, 0), noCampo(1, 3)]);
  assert.deepEqual([...m], [['4:3', 1]]);
});

t('a copia da MAO nao herda a invocacao da que esta em campo', () => {
  assert.deepEqual(soDaMao([noCampo(0, 2), oferta(DARKSTORM, 1)]).map((a) => a.index), [1]);
  assert.deepEqual(soDaMao([noCampo(0, 2)]), []);
});

t('monstro do outro lado e lista vazia nao inventam oferta', () => {
  assert.equal(invocaveisEmCampo([noCampo(0, 2, { controller: 1 })]).size, 0);
  assert.equal(invocaveisEmCampo(undefined).size, 0);
  assert.deepEqual(soDaMao(undefined), []);
});

t('o duel.html usa as duas regras: a mao filtra, e a zona oferece', () => {
  const html = readFileSync(new URL('../duel.html', import.meta.url), 'utf8');
  assert.match(html, /of soDaMao\(list\)/);
  assert.match(html, /invocaveisEmCampo\(question\.summonable, player\)/);
  assert.match(html, /action: 'summon', arg: iInvoca/);
});

// ------------------------------ a Invocação-Especial, cada uma no seu lugar
//
// Os relatos (19/12/2026): *"brilha o Extra e geralmente é efeito da mão pra se
// invocar"* e *"clico no extra com o intuito de olhar, ele me obriga a fazer"*.
// Aqui roda o codigo do duel.html FATIADO, com um DOM de mentira.

console.log('\nInvocacao-Especial: da mao na mao, do Extra no Extra');

const CYBER = 70095154, STARDUST = 44508094, RED = 70902743;
const doExtra = (code, index) => oferta(code, index, { location: LOCAL.EXTRA });

t('cada oferta no lugar dela, e a sem lugar proprio fica no Extra', () => {
  const l = especiaisPorLugar([oferta(CYBER, 0), doExtra(STARDUST, 1), noCemiterio(TRAIL, 2),
                               oferta(UMI, 3, { location: LOCAL.SZONE })]);
  assert.deepEqual(l.map((a) => a.location), [LOCAL.MAO, LOCAL.EXTRA, LOCAL.CEMITERIO, LOCAL.EXTRA]);
  assert.deepEqual(l.map((a) => a.index), [0, 1, 2, 3], 'o indice do motor nao muda');
});

t('na janela do Extra a pronta vem na frente, e a desconhecida da tela entra', () => {
  assert.deepEqual(extraComAsOfertas([RED, STARDUST], [doExtra(STARDUST, 0)]), [STARDUST, RED]);
  assert.deepEqual(extraComAsOfertas([RED], [doExtra(STARDUST, 0)]), [STARDUST, RED]);
  assert.deepEqual(extraComAsOfertas([RED], []), [RED]);
});

/** As funcoes do duel.html que desenham e respondem, com o mundo em volta de mentira. */
function tela({ question, mao = [], extra = [] }) {
  const html = DUEL.replace(/\r\n/g, '\n');
  const fatia = (ini, fim = '\n}') => {
    const i = html.indexOf(ini); assert.ok(i >= 0, ini);
    return html.slice(i, html.indexOf(fim, i) + fim.length);
  };
  class El {
    constructor() { this.filhos = []; this.style = {}; this.dataset = {}; this.classes = new Set();
      this.classList = { add: (...c) => c.forEach((x) => this.classes.add(x)), remove: (c) => this.classes.delete(c) }; }
    append(...f) { this.filhos.push(...f); }
    replaceChildren(...f) { this.filhos = f; }
  }
  const ids = {}, feitas = [];
  const $ = (id) => (ids[id] ??= new El());
  const fonte = [
    fatia('function mapList('), fatia('function actionsFor('), fatia('let MAPS = {', ';'), fatia('function rebuildMaps('),
    fatia('function ofertasDaPilha('), fatia('const jogadasDaPilha', ', 0);'), fatia('function gradeDaPilha('),
    fatia('function extraEl('), fatia('function openExtra('),
  ].join('\n');
  const nomes = { question, hand: { 0: mao }, extraCards: { 0: extra, 1: [] }, extraCount: { 0: extra.length, 1: 0 }, $, LOCAL,
    document: { createElement: () => new El() }, thumbEl: (code) => Object.assign(new El(), { code }), nameOf: String, log() {},
    nomeDoLocal: String, applyZonePosition() {}, brilhar: (el, efeito) => el.classes.add(efeito ? 'dourado' : 'verde'),
    act: (...a) => feitas.push(a), ofertasPorMao, ofertasPorLugar, quantasOfertasEm, linhasDeAtivacao, soDaMao,
    especiaisPorLugar, extraComAsOfertas };
  const f = new Function(...Object.keys(nomes), `${fonte}\nrebuildMaps(); return { actionsFor, extraEl };`)(...Object.values(nomes));
  return { ...f, $, feitas };
}
const idle = (spSummonable) => ({ kind: 'idle', player: 0, spSummonable, summonable: [], settable: [], settableST: [], activatable: [] });

t('o Cyber Dragon da mao: a jogada sai DELE, e o Extra fica apagado', () => {
  const d = tela({ question: idle([oferta(CYBER, 0)]), mao: [UMI, CYBER], extra: [STARDUST] });
  assert.deepEqual(d.actionsFor(1).map((a) => [a.action, a.arg]), [['spsummon', 0]]);
  assert.deepEqual(d.actionsFor(0), []);
  assert.equal(d.extraEl(0, true).classes.has('verde'), false, 'o Extra acendeu por uma carta da mao');
});

t('o Extra com Sincro pronta: acende, e CLICAR so abre a janela', () => {
  const d = tela({ question: idle([oferta(CYBER, 0), doExtra(STARDUST, 1)]), mao: [CYBER], extra: [RED, STARDUST] });
  const pilha = d.extraEl(0, true);
  assert.ok(pilha.classes.has('verde'));
  pilha.onclick();
  assert.ok(d.$('gv-back').classes.has('show'), 'a janela que tem [fechar]');
  assert.deepEqual(d.feitas, [], 'abrir nao pode jogar nada');
  const [pronta, outra] = d.$('gv-grid').filhos;
  assert.equal(outra.code, RED, 'a que nao da para invocar so se le');
  const botao = pronta.filhos.find((f) => f.className === 'gv-ativar');
  assert.equal(botao.textContent, '★ Invocar');
  botao.onclick();
  assert.deepEqual(d.feitas.map((a) => a.slice(0, 2)), [['spsummon', 1]]);
  assert.equal(d.$('gv-back').classes.has('show'), false);
});

t('sem nada pronto o Extra continua abrindo, e o do oponente nao', () => {
  const d = tela({ question: idle([]), extra: [RED] });
  assert.equal(typeof d.extraEl(0, true).onclick, 'function');
  assert.equal(d.extraEl(1, false).onclick, undefined);
});

console.log(`\n${pass} ok, ${fail} falha(s)\n`);
process.exit(fail ? 1 : 0);

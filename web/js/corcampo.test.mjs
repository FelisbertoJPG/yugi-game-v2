/**
 * A COR DO CAMPO de cada duelista — `node web/js/corcampo.test.mjs`
 *
 * O pedido (12/12/2026): *"sabe o campo do wevil? ele tá todo estourado e feio
 * né, vamos implementar as cores, se for de água (azul) fogo (vermelho) e assim
 * vai... pode aplicar em todos os duelistas"*. Quem tem imagem de campo fica com a
 * imagem; a cor é dos outros.
 *
 * Erra CALADO: uma cor trocada não quebra nada, só mente sobre o duelista. Por
 * isso a regra roda aqui contra os DECKS DE VERDADE (`decks/npc/*.ydk`) e o
 * índice de cartas, e não contra decks inventados.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { corDoCampo, CORES } from './corcampo.js';
import { Deck } from './deck.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const RAIZ = new URL('../../', import.meta.url);
const bruto = JSON.parse(readFileSync(new URL('ygo-data/data/cards.index.json', RAIZ), 'utf8'));
const INDICE = new Map((Array.isArray(bruto) ? bruto : bruto.cards ?? Object.values(bruto)).map((c) => [c.id, c]));
const cartaDe = (id) => INDICE.get(Number(id)) ?? null;
const DECKS = readdirSync(new URL('decks/npc/', RAIZ)).flatMap((quem) =>
  readdirSync(new URL(`decks/npc/${quem}/`, RAIZ)).filter((f) => f.endsWith('.ydk')).map((f) => {
    const d = Deck.fromYdk(readFileSync(new URL(`decks/npc/${quem}/${f}`, RAIZ), 'utf8'));
    return { quem, f, cartas: [...d.main, ...d.extra], capa: Number(d.meta.cover || d.meta.signature) || null };
  }));
const FLORESTA = 87430998;
const coresDe = (quem, campo) => new Set(DECKS.filter((d) => d.quem === quem).map((d) => corDoCampo({ ...d, campo }, cartaDe)));

t('todo deck de duelista que existe ganha uma cor conhecida', () => {
  assert.ok(DECKS.length >= 20, 'a varredura não achou os decks');
  for (const d of DECKS) assert.ok(CORES.includes(corDoCampo(d, cartaDe)), `${d.quem}/${d.f}`);
});

t('água é azul, vento é vento: quem joga de um elemento tem a cor dele', () => {
  assert.deepEqual([...coresDe('mako')], ['agua']);
  assert.deepEqual([...coresDe('mai_valentine')], ['vento']);
  assert.deepEqual([...coresDe('rex_raptor')], ['terra']);
  assert.deepEqual([...coresDe('panik')], ['trevas']);
  assert.deepEqual([...coresDe('joey')], ['fogo'], 'deck misturado: vale a cara do duelista');
});

t('o Weevil é a Floresta, e não a Terra dos insetos', () => {
  assert.deepEqual([...coresDe('wevil', FLORESTA)], ['floresta']);
  assert.deepEqual([...coresDe('wevil')], ['terra'], 'CONTROLE: sem o campo dele seria terra');
});

const CARTAS = { 1: { at: 'FIRE' }, 2: { at: 'WATER' }, 3: { at: 'WIND' }, 4: { tl: 'Normal Spell' }, 5: { at: 'DIVINE' } };
const de = (id) => CARTAS[id] ?? null;
t('magia e armadilha não votam, e o deck misturado cai na capa', () => {
  assert.equal(corDoCampo({ cartas: [1, 4, 4, 4, 4, 4] }, de), 'fogo', 'cinco magias afogaram o atributo');
  assert.equal(corDoCampo({ cartas: [1, 2, 3], capa: 3 }, de), 'vento');
  assert.equal(corDoCampo({ cartas: [1, 1, 2, 3, 3], capa: 4 }, de), 'fogo', 'capa sem atributo: o mais presente');
  assert.equal(corDoCampo({ cartas: [5, 5] }, de), 'luz');
});

t('sem duelista, sem cartas ou com lixo, fica a cor do estilo', () => {
  for (const nada of [undefined, {}, { cartas: null }, { cartas: [] }, { cartas: [4, 999] }, { campo: 'x', cartas: [NaN] }]) {
    assert.equal(corDoCampo(nada, de), null);
  }
});

t('no duelo a cor só entra contra NPC, com o campo que é DELE', () => {
  const duelo = readFileSync(new URL('../duel.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const i = duelo.indexOf('const cor = corDoCampo({');
  assert.ok(i > duelo.indexOf('await loadActiveBoard();'), 'a regra leria o tabuleiro antes de ele chegar');
  assert.ok(i < duelo.lastIndexOf('start();'), 'a mesa nasceria de uma cor e trocaria');
  assert.match(duelo.slice(i - 60, i), /else if \(advNpc\) \{/);
  assert.match(duelo.slice(i, i + 220), /boardDoNpc \? activeBoard\?\.fieldSpell : null/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

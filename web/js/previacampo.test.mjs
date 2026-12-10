/**
 * A PRÉVIA DO EDITOR DE TABULEIRO SEM MOTOR — `node web/js/previacampo.test.mjs`
 *
 * A mão de amostra do `campo.html` vinha de um duelo de verdade (`/start`), e
 * isso errava calado dos dois lados: no `.exe` o `/start` sem sala DESCARTA o
 * duelo da sala padrão — abrir o editor encerrava a partida aberta em outra
 * janela —, e na URL ele iria para a arena, que recusa deck vindo do navegador.
 * Hoje ela é sorteada no navegador (`previacampo.js`). O que se prova aqui:
 *
 *   • a mão tem o tamanho que o MOTOR compra — lido do C#, nunca copiado: um 5
 *     escrito à mão aqui e um 6 lá desenhariam uma prévia que o duelo não faz;
 *   • a mão sai do deck, sem inventar carta nem repetir cópia que não existe;
 *   • o embaralhamento embaralha DE VERDADE, sem viés — com o par CONTROLE dos
 *     dois erros clássicos (não embaralhar e o Fisher–Yates com `i` no lugar de
 *     `i + 1`), senão "a distribuição está boa" não provaria que o teste mede;
 *   • as contagens das pilhas, dos DOIS lados (o adversário joga com o mesmo
 *     deck quando não há `npcDeck`);
 *   • e que o `campo.html` não chama mais o motor.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TAMANHO_MAO, embaralhar, previaDoDeck } from './previacampo.js';

const RAIZ = new URL('../../', import.meta.url);
const ler = (caminho) => readFileSync(new URL(caminho, RAIZ), 'utf8');

let pass = 0, fail = 0;
const t = async (nome, fn) => {
  try { await fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

/** Gerador com semente (mulberry32): o mesmo número, a mesma mão. */
function semente(s) {
  return () => {
    s |= 0; s = (s + 0x6D2B79F5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

const quarenta = Array.from({ length: 40 }, (_, i) => 1000 + i);

/** Quantas cópias de cada id. */
const contar = (lista) => lista.reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map());

// ------------------------------------------------------------ o tamanho

await t('a mão tem o tamanho que o MOTOR compra (lido do C#)', () => {
  const cs = ler('duel-server/src/DuelSession.cs');
  const m = cs.match(/const\s+int\s+TAMANHO_MAO_PADRAO\s*=\s*(\d+)\s*;/);
  assert.ok(m, 'não achei TAMANHO_MAO_PADRAO no DuelSession.cs — o nome mudou?');
  assert.equal(TAMANHO_MAO, Number(m[1]));
  assert.equal(previaDoDeck({ main: quarenta }).hand[0].length, Number(m[1]));
});

// ------------------------------------------------------------ a mão

await t('a mão sai do deck: nenhuma carta inventada, nenhuma cópia a mais', () => {
  // Três cópias de uma, duas de outra: o sorteio não pode tirar a quarta.
  const deck = { main: [7, 7, 7, 8, 8, ...quarenta.slice(0, 35)] };
  const noDeck = contar(deck.main);
  for (let s = 1; s <= 300; s++) {
    const mao = previaDoDeck(deck, { aleatorio: semente(s) }).hand[0];
    for (const [id, n] of contar(mao)) {
      assert.ok((noDeck.get(id) ?? 0) >= n, `semente ${s}: ${n}× ${id}, e o deck tem ${noDeck.get(id) ?? 0}`);
    }
  }
});

await t('embaralhar devolve uma PERMUTAÇÃO e não mexe na lista original', () => {
  const original = [...quarenta];
  const e = embaralhar(original, semente(42));
  assert.deepEqual(original, quarenta, 'mexeu no deck de quem chamou');
  assert.deepEqual([...e].sort((a, b) => a - b), quarenta);
});

await t('a mesma semente dá a mesma mão; sementes diferentes, mãos diferentes', () => {
  const a = previaDoDeck({ main: quarenta }, { aleatorio: semente(7) }).hand[0];
  const b = previaDoDeck({ main: quarenta }, { aleatorio: semente(7) }).hand[0];
  const c = previaDoDeck({ main: quarenta }, { aleatorio: semente(8) }).hand[0];
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c, '[sortear de novo] devolveria a mesma mão');
});

// ------------------------------------------------------------ o sorteio

/**
 * Quantas vezes cada carta aparece na mão em `n` sorteios. Com 40 cartas e 5
 * na mão, cada uma devia aparecer em 1/8 deles.
 */
function frequencias(fazerMao, n = 8000) {
  const vezes = new Map(quarenta.map((id) => [id, 0]));
  const r = semente(2026);
  for (let i = 0; i < n; i++) for (const id of fazerMao(r)) vezes.set(id, vezes.get(id) + 1);
  return [...vezes.values()];
}
/** Toda carta dentro de ±15% do esperado? */
const uniforme = (vezes, n = 8000) => {
  const esperado = (n * TAMANHO_MAO) / quarenta.length;
  return vezes.every((v) => Math.abs(v - esperado) <= esperado * 0.15);
};

await t('o sorteio é UNIFORME: toda carta do deck chega à mão na mesma proporção', () => {
  const vezes = frequencias((r) => previaDoDeck({ main: quarenta }, { aleatorio: r }).hand[0]);
  assert.ok(uniforme(vezes), `frequências fora da faixa: min ${Math.min(...vezes)}, max ${Math.max(...vezes)}`);
});

await t('CONTROLE: a medida reconhece um sorteio que não embaralha', () => {
  const vezes = frequencias(() => quarenta.slice(0, TAMANHO_MAO));
  assert.ok(!uniforme(vezes), 'a medida aceitou a mão sempre igual');
});

await t('CONTROLE: a medida reconhece o Fisher–Yates com `i` no lugar de `i + 1`', () => {
  // O erro clássico: a carta nunca fica no próprio lugar (algoritmo de
  // Sattolo), e as do topo do deck original quase não chegam à mão.
  const torto = (lista, r) => {
    const a = [...lista];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const vezes = frequencias((r) => torto(quarenta, r).slice(0, TAMANHO_MAO));
  assert.ok(!uniforme(vezes), 'a medida aceitou o embaralhamento enviesado');
});

await t('um gerador que devolva 1 (fora do contrato) não põe `undefined` na mão', () => {
  const mao = previaDoDeck({ main: quarenta }, { aleatorio: () => 1 }).hand[0];
  assert.ok(mao.every((id) => quarenta.includes(id)), 'mão: ' + JSON.stringify(mao));
});

// ------------------------------------------------------------ as pilhas

await t('as pilhas, dos DOIS lados: o adversário joga com o mesmo deck', () => {
  const p = previaDoDeck({ main: quarenta, extra: [1, 2, 3] }, { arte: (id) => `arte-${id}` });
  assert.equal(p.hand[1], TAMANHO_MAO, 'a mão dele é uma CONTAGEM');
  assert.deepEqual(p.deck, { 0: 35, 1: 35 });
  assert.deepEqual(p.extra, { 0: 3, 1: 3 });
  assert.deepEqual(p.gy, { 0: 0, 1: 0 });
  assert.ok(p.hand[0].every((a) => /^arte-\d+$/.test(a)), 'a mão não passou pela arte');
});

await t('deck menor que a mão: compra o que há, e o deck fica em zero', () => {
  const p = previaDoDeck({ main: [1, 2, 3] });
  assert.equal(p.hand[0].length, 3);
  assert.equal(p.hand[1], 3);
  assert.deepEqual(p.deck, { 0: 0, 1: 0 });
  assert.deepEqual(p.extra, { 0: 0, 1: 0 }, 'deck sem `extra` devia contar zero');
});

await t('sem deck, ou deck vazio: `null` (a prévia fica com os marcadores)', () => {
  assert.equal(previaDoDeck(null), null);
  assert.equal(previaDoDeck(undefined), null);
  assert.equal(previaDoDeck({ main: [] }), null);
  assert.equal(previaDoDeck({}), null);
});

// ------------------------------------------------------------ a tela

/**
 * Abrir um duelo: o `fetch` do `/start`, ou a CHAMADA que procura o motor antes
 * dele. É a forma de código, não a palavra — o comentário do `campo.html` cita
 * o `/start` justamente para dizer por que ele saiu.
 */
const CHAMA_O_MOTOR = /fetch\(\s*[`'"][^`'"]*\/start\b|acharServidor\(/;

await t('o campo.html não chama mais o motor, e usa ESTA regra', () => {
  const html = ler('web/campo.html');
  assert.ok(!CHAMA_O_MOTOR.test(html), 'o editor de tabuleiro ainda abre um duelo: ' + html.match(CHAMA_O_MOTOR)?.[0]);
  assert.match(html, /import\s*\{[^}]*\bpreviaDoDeck\b[^}]*\}\s*from\s*'\.\/js\/previacampo\.js'/);
  assert.match(html, /previaDoDeck\(/, 'importa e não usa');
});

await t('CONTROLE: a varredura reconhece a prévia antiga', () => {
  const antiga = "const SRV = await acharServidor();\n const r = await fetch(`${SRV}/start`, {";
  assert.ok(CHAMA_O_MOTOR.test(antiga));
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

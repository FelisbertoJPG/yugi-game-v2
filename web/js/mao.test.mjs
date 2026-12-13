/**
 * Testes da MÃO NA MESA — `node web/js/mao.test.mjs`.
 *
 * O pedido (13/12/2026): a carta que entra na mão sem ser compra chegava SECA,
 * voando 300 ms do deck. Agora ela se mostra no meio da mesa e a mão embaralha
 * (aprovado na bancada como "Adicionar à mão"), e o dono pediu que valha para
 * QUALQUER entrada — *"exemplo, se eu recuperar do GY pra mão"*.
 *
 * O que pode dar errado calado, e é o que se guarda aqui:
 * - um caminho para a mão ficar de fora (o Cemitério, as banidas, o campo) e a
 *   carta voltar a chegar seca, sem erro nenhum;
 * - a COMPRA entrar por engano: ela já tem a animação dela, e mostrar cada
 *   carta comprada no meio da mesa entregaria a mão inteira ao adversário;
 * - embaralhar perder ou duplicar uma carta da mão (a ordem nova é da TELA, e
 *   a tela não pode inventar carta);
 * - "embaralhar" deixar a carta mostrada no mesmo lugar, que é não embaralhar;
 * - e, no `duel.html`, a COLA: a mão embaralhar uma vez por carta numa fila de
 *   entradas (o Monster Reborn de três cartas viraria três embaralhadas), a
 *   minha mão reordenar duas vezes (`aoFim` e o `catch` chamando os dois) ou
 *   uma carta ficar escondida (`no-ar`) depois que tudo acabou — a mão com um
 *   buraco, sem erro. Essa parte roda o bloco de verdade, FATIADO do
 *   `duel.html` (como em `fimduelo.test.mjs`), com o desenho de mentira.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { entraNaMao, ordemNova, reordenar } from './mao.js';

let n = 0;
const teste = async (nome, fn) => { await fn(); n++; console.log(`  ok  ${nome}`); };
const DECK = 1, MAO = 2, MONSTRO = 4, MAGIA = 8, CEMITERIO = 0x10, BANIDAS = 0x20, EXTRA = 0x40;
const semente = (s) => () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };

console.log('mao.js');

await teste('toda origem que o motor manda para a mão entra: deck, Cemitério, banidas, campo, Extra', () => {
  for (const de of [DECK, CEMITERIO, BANIDAS, MONSTRO, MAGIA, EXTRA]) {
    assert.equal(entraNaMao({ type: 'move', fromLoc: de, loc: MAO, code: 24094653 }), true, `de 0x${de.toString(16)}`);
  }
});

await teste('a COMPRA não entra (ela tem a animação dela), nem o que só passa pela mão', () => {
  assert.equal(entraNaMao({ type: 'draw', player: 0, cards: [{ code: 24094653 }] }), false);
  assert.equal(entraNaMao({ type: 'move', fromLoc: MAO, loc: MAO }), false);
  assert.equal(entraNaMao({ type: 'move', fromLoc: MAO, loc: CEMITERIO }), false);
  assert.equal(entraNaMao({ type: 'move', fromLoc: CEMITERIO, loc: MONSTRO }), false);
  assert.equal(entraNaMao(null), false);
});

await teste('a ordem nova é uma permutação: nenhuma carta some nem se repete', () => {
  const r = semente(7);
  for (let k = 1; k <= 12; k++) for (let v = 0; v < 50; v++) {
    const o = ordemNova(k, r);
    assert.deepEqual([...o].sort((a, b) => a - b), [...Array(k).keys()], `n=${k}`);
  }
});

await teste('com duas ou mais, a carta que acabou de entrar (a última) nunca fica onde estava', () => {
  const r = semente(11);
  for (let k = 2; k <= 12; k++) for (let v = 0; v < 200; v++) assert.notEqual(ordemNova(k, r)[k - 1], k - 1, `n=${k}`);
  assert.deepEqual(ordemNova(1, r), [0]);
  assert.deepEqual(ordemNova(0, r), []);
});

await teste('reordenar põe a carta i na vaga ordem[i] e guarda as mesmas cartas (cópias iguais incluídas)', () => {
  assert.deepEqual(reordenar(['a', 'b', 'c', 'd'], [2, 0, 3, 1]), ['b', 'd', 'a', 'c']);
  const mao = [15025844, 24094653, 15025844, 44095762, 91152256], o = ordemNova(mao.length, semente(3));
  assert.deepEqual([...reordenar(mao, o)].sort(), [...mao].sort());
});

await teste('o duelo usa isto: o move para a mão passa por entraNaMao, e embaralhar reordena a mão pelo reordenar', () => {
  const duelo = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'duel.html'), 'utf8');
  assert.match(duelo, /import \{[^}]*entraNaMao[^}]*\} from '\.\/js\/mao\.js'/);
  assert.match(duelo, /if \(entraNaMao\(ev\)/);
  assert.match(duelo, /hand\[0\] = reordenar\(hand\[0\], ordem\)/);
  assert.match(duelo, /ligarSom\(\[[^\]]*'embaralhar'/);
  // as duas mãos respeitam o `noAr` ao redesenhar: a carta chegando não aparece antes da hora
  assert.equal(duelo.split("if (noAr.has(c.dataset.anchor)) c.classList.add('no-ar');").length - 1, 2);
  assert.match(duelo, /if \(entradaNaMao\) await mostrarEntradaNaMao\(eventos, i\)\.catch\(soltarAMao\)/);
});

// ------------------------------------------------------------ a cola no duel.html
const DUELO = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'duel.html'), 'utf8');
const BLOCO = (() => {
  const i = DUELO.indexOf('function palcoDaMesa() {'), j = DUELO.indexOf('/** O retângulo de uma carta da MÃO sem a inclinação do leque. */', i);
  assert.ok(i >= 0 && j > i, 'não achei o bloco da entrada na mão no duel.html');
  return DUELO.slice(i, j);
})();
const POLY = 24094653, MAO_MINHA = [15025844, 44095762, 91152256];

/** O bloco rodando com o desenho de mentira; `log` guarda o que ele pediu. */
function montar({ reduzido = false, semVaga = false, mao = [...MAO_MINHA, POLY], dele = 4, entrar, embaralhar } = {}) {
  const log = [], noAr = new Set();
  const caixa = (l, tp, w, h) => ({ getBoundingClientRect: () => ({ left: l, top: tp, width: w, height: h, right: l + w, bottom: tp + h }) });
  const dep = {
    prefersReduced: reduzido, hand: { 0: mao, 1: dele }, noAr,
    $: (id) => ({ 'opp-field': caixa(0, 100, 400, 200), 'you-field': caixa(0, 300, 400, 200) })[id] ?? {},
    elDaAncora: (a) => (semVaga ? null : { a }),
    vagaDaMao: () => ({ r: { left: 10, top: 600, width: 60, height: 88 }, angulo: 4 }),
    tocar: (nome, o) => log.push(['som', nome, o?.volume]),
    render: () => log.push(['render']),
    ART: (c) => `arte/${c}`,
    entraNaMao, ordemNova: (k) => ordemNova(k, semente(5)), reordenar,
    entrarNaMao: entrar ?? (async (_, o) => { log.push(['entrar', o]); o.aoTocar('comprar'); o.aoTocar('levantar'); o.aoFim(); }),
    embaralharMao: embaralhar ?? (async (_, o) => { log.push(['embaralhar', o]); o.aoTocar('embaralhar'); o.aoFim(); }),
  };
  const api = new Function('dep', `
    let { prefersReduced, hand } = dep, selectedHand = 2;
    const { $, elDaAncora, vagaDaMao, tocar, render, ART, entraNaMao, ordemNova, reordenar, entrarNaMao, embaralharMao, noAr } = dep;
    const erguer = (a) => noAr.add(a), pousar = (a) => noAr.delete(a);
    let entradaNaMao = null; const maosParaEmbaralhar = new Set(); let entradasNaFila = 0;
    ${BLOCO}
    return { guardar: (v) => { entradaNaMao = v; }, get hand() { return hand; }, get selecionada() { return selectedHand; },
      get fila() { return { entradas: entradasNaFila, maos: maosParaEmbaralhar.size, guardada: entradaNaMao }; }, mostrarEntradaNaMao, soltarAMao };`)(dep);
  return { api, log, noAr, de: (tipo) => log.filter((l) => l[0] === tipo) };
}
const busca = (p = 0, extra = {}) => ({ type: 'move', controller: p, fromCtrl: p, fromLoc: DECK, loc: MAO, code: POLY, ...extra });
/** O que `animateEvent` guarda, e a chamada que `apply` faz depois do `render`. */
async function entra(m, eventos, i, { virada = true, mostra = true } = {}) {
  m.api.guardar({ ev: eventos[i], de: { left: 300, top: 120, width: 40, height: 58 }, virada, mostra });
  await m.api.mostrarEntradaNaMao(eventos, i);
}

await teste('a busca na MINHA mão: mostra a carta aberta, desce, e a mão embaralha uma vez', async () => {
  const m = montar(), ev = busca(0);
  await entra(m, [ev], 0);
  const [[, e]] = m.de('entrar');
  assert.equal(e.arte, `arte/${POLY}`); assert.equal(e.virada, true); assert.equal(e.minha, true); assert.equal(e.segura, 650);
  assert.equal(e.para.width, 60); assert.equal(e.angulo, 4);
  assert.equal(m.de('embaralhar').length, 1);
  assert.equal(m.de('embaralhar')[0][1].cartas.length, 4);
  assert.deepEqual([...m.api.hand[0]].sort(), [...MAO_MINHA, POLY].sort());
  assert.notEqual(m.api.hand[0].at(-1), POLY, 'a carta mostrada ficou na ponta: não embaralhou');
  assert.equal(m.api.selecionada, null, 'a seleção apontaria para OUTRA carta depois de reordenar');
  assert.equal(m.noAr.size, 0, 'carta escondida depois do fim');
  assert.ok(m.de('som').every(([, , v]) => v === 1));
  assert.deepEqual(m.de('som').map((s) => s[1]), ['comprar', 'levantar', 'embaralhar']);
});

await teste('uma FILA de entradas (minha e dele) segura menos e embaralha cada mão UMA vez, no fim', async () => {
  const m = montar(), eventos = [busca(0), busca(1, { code: 0, hidden: true }), { type: 'draw', player: 0 }];
  await entra(m, eventos, 0);
  assert.equal(m.de('embaralhar').length, 0, 'embaralhou no meio da fila');
  assert.equal(m.de('entrar')[0][1].segura, 380);
  await entra(m, eventos, 1);
  assert.equal(m.de('entrar')[1][1].segura, 380);
  assert.deepEqual(m.de('embaralhar').map(([, o]) => o.minha).sort(), [false, true]);
  assert.deepEqual(m.api.fila, { entradas: 0, maos: 0, guardada: null });
  assert.equal(m.noAr.size, 0);
});

await teste('a carta dele que chega SEM código voa sem se mostrar, e o som dele é mais baixo', async () => {
  const m = montar(), ev = busca(1, { code: 0, hidden: true });
  await entra(m, [ev], 0);
  assert.equal(m.de('entrar')[0][1].arte, null);
  assert.equal(m.de('entrar')[0][1].minha, false);
  assert.ok(m.de('som').every(([, , v]) => v === 0.6));
  assert.equal(m.de('embaralhar')[0][1].cartas.every((c) => c.arte === null), true, 'a mão dele embaralharia mostrando a arte');
});

await teste('a SETADA devolvida do campo não se mostra (na regra ela não é revelada)', async () => {
  const m = montar(), ev = { ...busca(0), fromLoc: MONSTRO };
  await entra(m, [ev], 0, { virada: true, mostra: false });
  assert.equal(m.de('entrar')[0][1].arte, null);
});

await teste('movimento reduzido: sem desenho, mas a carta soa e a mão embaralha de verdade', async () => {
  const m = montar({ reduzido: true });
  await entra(m, [busca(0)], 0);
  assert.equal(m.de('entrar').length + m.de('embaralhar').length, 0);
  assert.deepEqual(m.de('som').map((s) => s[1]), ['comprar', 'embaralhar']);
  assert.notEqual(m.api.hand[0].at(-1), POLY);
});

await teste('sem a vaga na tela, nada trava: soa, embaralha o estado e redesenha', async () => {
  const m = montar({ semVaga: true });
  await entra(m, [busca(0)], 0);
  assert.equal(m.de('entrar').length, 0);
  assert.ok(m.de('render').length >= 1);
  assert.equal(m.noAr.size, 0);
});

await teste('mão de UMA carta não embaralha (a carta que entrou é a mão inteira)', async () => {
  const m = montar({ mao: [POLY] });
  await entra(m, [busca(0)], 0);
  assert.equal(m.de('embaralhar').length, 0);
  assert.deepEqual(m.api.hand[0], [POLY]);
});

await teste('o embaralhar que QUEBRA depois do aoFim reordena uma vez só, e a mão fica inteira à vista', async () => {
  const m = montar({ embaralhar: async (_, o) => { o.aoFim(); throw new Error('quebrou'); } });
  const antes = [...MAO_MINHA, POLY], ordem = ordemNova(4, semente(5));
  await entra(m, [busca(0)], 0);
  assert.deepEqual(m.api.hand[0], reordenar(antes, ordem), 'reordenou duas vezes');
  assert.equal(m.noAr.size, 0);
});

await teste('a entrada que QUEBRA no meio não deixa a carta escondida, e a mão ainda embaralha', async () => {
  const m = montar({ entrar: async () => { throw new Error('quebrou'); } });
  await entra(m, [busca(0)], 0);
  assert.equal(m.noAr.size, 0);
  assert.equal(m.de('embaralhar').length, 1);
});

await teste('soltarAMao zera a fila e devolve à vista só as cartas da MÃO', async () => {
  const m = montar({ embaralhar: async () => { throw new Error('nunca chega'); } });
  m.noAr.add('0:hand:2'); m.noAr.add('1:hand:0'); m.noAr.add('0:4:1');
  m.api.guardar({ ev: busca(0) });
  m.api.soltarAMao();
  assert.deepEqual([...m.noAr], ['0:4:1'], 'a zona da mesa que estava voando não é da mão');
  assert.deepEqual(m.api.fila, { entradas: 0, maos: 0, guardada: null });
  assert.equal(m.de('render').length, 1);
});

console.log(`\n${n} testes ok`);

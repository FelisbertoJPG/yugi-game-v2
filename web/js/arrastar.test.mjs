/**
 * ARRASTAR COM O DEDO e OS BRILHOS — `node web/js/arrastar.test.mjs`
 *
 * O pedido (12/12/2026): *"segurar o card e arrastar até a zona que quer por ele,
 * além de melhorar os brilhos de quando tem algo pra ativar [efeito: brilho dourado
 * ao redor do card do campo, mão, GY ou banimento] [ação, flipar: brilho verde]"*.
 *
 * O que erra CALADO:
 *   • a carta COLADA no dedo: o sistema toma o gesto (uma ligação, a barra de
 *     notificações) e ninguém avisa o jogo;
 *   • o mouse soltando a carta duas vezes, pelos dois arrastos ligados juntos;
 *   • a tremida de um toque virando arrasto, e o menu da carta parando de abrir;
 *   • o navegador tomando o gesto para rolar a página (`touch-action`);
 *   • efeito no Cemitério sem brilho: a jogada existe e ninguém a vê.
 *
 * O gesto inteiro (pegar, levar, soltar na zona, invocar ali, atacar) foi provado
 * no duel.html de verdade, num Chrome com toque emulado.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ligarArrasto, alvoSobACarta, FOLGA, ALCANCE } from './arrastar.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

/** Um alvo de eventos de mentira, que conta quem ficou escutando. */
const ouvinte = () => {
  const m = new Map();
  return {
    addEventListener: (ev, f) => m.set(ev, [...(m.get(ev) ?? []), f]),
    removeEventListener: (ev, f) => m.set(ev, (m.get(ev) ?? []).filter((x) => x !== f)),
    manda: (ev, o) => { for (const f of [...(m.get(ev) ?? [])]) f(o); },
    quantos: () => [...m.values()].flat().length,
  };
};
const cena = (aoPegar = () => true) => {
  const el = ouvinte(), janela = ouvinte(), diario = [];
  const arrastou = ligarArrasto(el, {
    caixa: { setPointerCapture: (id) => diario.push(`prende ${id}`) }, janela,
    aoPegar: () => { diario.push('pega'); return aoPegar(); },
    aoMover: (x, y) => diario.push(`move ${x},${y}`),
    aoSoltar: (x, y) => diario.push(`solta ${x},${y}`),
    aoFim: () => diario.push('fim'),
  });
  const p = (x, y, mais = {}) => ({ pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, ...mais });
  return { el, janela, diario, arrastou, p };
};

t('arrastar pega, leva e solta, e o clique que vem atrás sabe disso', () => {
  const c = cena();
  c.el.manda('pointerdown', c.p(100, 100));
  c.janela.manda('pointermove', c.p(100, 100 - FOLGA));
  c.janela.manda('pointermove', c.p(120, 40));
  c.janela.manda('pointerup', c.p(120, 40));
  assert.deepEqual(c.diario, ['pega', 'prende 1', `move 100,${100 - FOLGA}`, 'move 120,40', 'solta 120,40', 'fim']);
  assert.equal(c.arrastou(), true);
  assert.equal(c.arrastou(), false, 'a resposta vale só para o clique seguinte');
  assert.equal(c.janela.quantos(), 0, 'ficou escutando depois de soltar');
});

t('a tremida de um toque não é arrasto: o toque continua abrindo o menu', () => {
  const c = cena();
  c.el.manda('pointerdown', c.p(100, 100));
  c.janela.manda('pointermove', c.p(100 + FOLGA - 1, 100));
  c.janela.manda('pointerup', c.p(100 + FOLGA - 1, 100));
  assert.deepEqual(c.diario, []);
  assert.equal(c.arrastou(), false);
});

t('o sistema tomando o gesto devolve a carta, sem soltá-la em zona nenhuma', () => {
  const c = cena();
  c.el.manda('pointerdown', c.p(0, 0));
  c.janela.manda('pointermove', c.p(50, 0));
  c.janela.manda('pointercancel', c.p(50, 0));
  assert.deepEqual(c.diario.slice(-2), ['move 50,0', 'fim']);
  assert.equal(c.janela.quantos(), 0);
});

t('o mouse e o segundo dedo ficam de fora', () => {
  const c = cena();
  c.el.manda('pointerdown', c.p(0, 0, { pointerType: 'mouse' }));
  c.el.manda('pointerdown', c.p(0, 0, { isPrimary: false }));
  c.janela.manda('pointermove', c.p(90, 0));
  assert.deepEqual(c.diario, [], 'o mouse já tem o arrasto do navegador');
  c.el.manda('pointerdown', c.p(0, 0));
  c.janela.manda('pointermove', c.p(90, 0, { pointerId: 2 }));
  c.janela.manda('pointerup', c.p(90, 0, { pointerId: 2 }));
  assert.deepEqual(c.diario, [], 'outro dedo levou a carta');
});

t('carta que o motor não deixa mais jogar não sai da mão', () => {
  const c = cena(() => false);
  c.el.manda('pointerdown', c.p(0, 0));
  c.janela.manda('pointermove', c.p(90, 0));
  c.janela.manda('pointermove', c.p(95, 0));
  c.janela.manda('pointerup', c.p(95, 0));
  assert.deepEqual(c.diario, ['pega']);
  assert.equal(c.arrastou(), false);
});

t('erro ao soltar ainda tira a carta do dedo', () => {
  const el = ouvinte(), janela = ouvinte();
  let fim = 0;
  ligarArrasto(el, { caixa: { setPointerCapture() { throw new Error('sumiu'); } }, janela,
    aoPegar: () => true, aoMover() {}, aoSoltar() { throw new Error('quebrou'); }, aoFim: () => { fim++; } });
  const p = (x) => ({ pointerId: 1, pointerType: 'touch', clientX: x, clientY: 0 });
  el.manda('pointerdown', p(0));
  janela.manda('pointermove', p(90));
  assert.throws(() => janela.manda('pointerup', p(90)), /quebrou/);
  assert.equal(fim, 1);
});

t('a zona puxa a carta que chegou perto, e a mais perto ganha', () => {
  const z = (n, left, top) => ({ n, rect: { left, top, right: left + 60, bottom: top + 88 } });
  const zonas = [z('a', 0, 0), z('b', 66, 0), z('c', 132, 0)];
  assert.equal(alvoSobACarta(zonas, 30, 40).n, 'a');
  assert.equal(alvoSobACarta(zonas, 65, 40).n, 'b', 'no vão, a mais perto');
  assert.equal(alvoSobACarta(zonas, 30, 88 + ALCANCE - 1).n, 'a');
  assert.equal(alvoSobACarta(zonas, 30, 88 + ALCANCE + 1), null, 'longe demais: devolve');
  assert.equal(alvoSobACarta([], 0, 0), null);
});

// ---------------------------------------------------------------- o duelo
const DUELO = readFileSync(new URL('../duel.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fatia = (ini, fim = '\n}') => { const i = DUELO.indexOf(ini); assert.ok(i >= 0, ini); return DUELO.slice(i, DUELO.indexOf(fim, i)); };

t('no dedo só vale o NOSSO arrasto, e o navegador não rola a página', () => {
  assert.equal((DUELO.match(/\.draggable = !NO_DEDO\.matches/g) ?? []).length, 2, 'a mão e o atacante');
  assert.doesNotMatch(DUELO, /\.draggable = true/);
  assert.match(DUELO, /\.card\.draggable, \.zone\.attacker \{ touch-action: none; \}/);
});

t('toda zona que aceita no mouse aceita no dedo', () => {
  const z = fatia('function zoneEl(cell', '\nfunction acoesDeCampo');
  assert.equal((z.match(/addEventListener\('drop'/g) ?? []).length, (z.match(/z\.aoSoltar = /g) ?? []).length);
});

t('a carta no dedo é presa à caixa da mão, que o redesenho não refaz', () => {
  assert.match(fatia('function arrastoDoDedo('), /caixa: \$\('hand-you'\)/);
  assert.match(fatia('function startDrag('), /if \(retrato\) desenharMeio\(\)/, 'a magia de campo não teria onde cair em pé');
});

t('dourado é EFEITO e verde é AÇÃO, nos quatro lugares', () => {
  assert.match(DUELO, /acoes\.some\(\(a\) => a\.action === 'activate'\) \? 'brilho-efeito' : 'brilho-acao'/, 'mão');
  assert.match(DUELO, /ativaveis\.length \? 'brilho-efeito' : 'brilho-acao'/, 'campo: ativar é dourado, virar é verde');
  assert.match(fatia('function pilhaEl('), /ativaveis \? ' ativavel brilho-efeito' : ''/, 'Cemitério e banidas');
  assert.match(fatia('function gradeDaPilha('), /'ativavel', 'brilho-efeito'/, 'a carta certa dentro da pilha');
  const efeito = DUELO.match(/\.brilho-efeito \{ --brilho: (#[0-9a-f]{6})/)[1], acao = DUELO.match(/\.brilho-acao \{ --brilho: (#[0-9a-f]{6})/)[1];
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r, g, b] = rgb(efeito), [r2, g2, b2] = rgb(acao);
  assert.ok(r > 200 && g > 150 && b < 90, 'o do efeito não é dourado');
  assert.ok(g2 > 180 && r2 < 90 && b2 < 170, 'o da ação não é verde');
});

t('segurar abre os detalhes, e levantar o dedo não os fecha', () => {
  // visto no Chrome com toque emulado: abria aos 600ms e sumia ao soltar
  const fonte = readFileSync(new URL('./carddetail.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const i = fonte.indexOf('let comecouAqui = false;'), j = fonte.indexOf('  // clicar fora fecha');
  assert.ok(i > 0 && j > i, 'a guarda tem de vir antes do "clicar fora fecha"');
  const dlg = ouvinte();
  new Function('dlg', fonte.slice(i, j))(dlg);
  const clique = (detail) => { let barrou = false; dlg.manda('click', { detail, stopPropagation() { barrou = true; }, preventDefault() {} }); return barrou; };
  assert.equal(clique(1), true, 'o dedo que abriu a janela a fechou ao soltar');
  dlg.manda('pointerdown', {});
  assert.equal(clique(1), false, 'tocar fora de verdade tem de fechar');
  assert.equal(clique(1), true);
  assert.equal(clique(0), false, 'Enter no [fechar] não tem ponteiro');
});

t('o brilho pulsa só na opacidade, e para em quem pediu menos movimento', () => {
  assert.match(DUELO, /@keyframes brilho \{ from \{ opacity: [\d.]+; \} to \{ opacity: 1; \} \}/);
  assert.match(DUELO, /prefers-reduced-motion: reduce\) \{\s*\.brilho-efeito::before, \.brilho-acao::before \{ animation: none/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

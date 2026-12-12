/**
 * QUAL MÚSICA COMBINA COM O DUELO — `node web/js/musicaduelo.test.mjs`
 *
 * O pedido (12/12/2026): *"perdendo mesmo, oponente tem campo pra ganhar"*. Erra
 * CALADO: a música errada toca com a maior naturalidade. Os dois enganos fáceis
 * são somar os ataques (toca "perdendo" com a defesa segurando) e olhar só a vida
 * (toca "ganhando" para quem morre no turno seguinte). Por isso cada caso tem o
 * vizinho que muda a resposta.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEF_VIRADA, danoPossivel, monstroDaZona, temaDoTurno } from './musicaduelo.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const at = (atk) => ({ atk, def: 0 });
const df = (def) => ({ atk: 0, def, defesa: true });
const virada = { atk: 300, def: 200, defesa: true, virada: true };
const tema = (lp, meus, dele, vez) => temaDoTurno({ lp, campo: [meus, dele], vez }).tema;

t('campo aberto: todo mundo passa; campo vazio não tira nada', () => {
  assert.equal(danoPossivel([at(2500), at(1800)], []), 4300);
  assert.equal(danoPossivel([], [at(1000)]), 0);
});

t('cada monstro na frente segura um atacante, e o mais fraco que resolve é quem vai', () => {
  assert.equal(danoPossivel([at(2500), at(1800)], [df(1000)]), 2500, 'o de 1800 derruba, o de 2500 passa');
  assert.equal(danoPossivel([at(2500), at(1800)], [df(2000)]), 1800, 'só o de 2500 derruba');
  assert.equal(danoPossivel([at(2500), at(1800)], [df(1000), df(1000)]), 0, 'dois seguram os dois');
  assert.equal(danoPossivel([at(2500), at(1800)], [df(3000)]), 0, 'uma parede que ninguém passa');
});

t('contra quem está em ataque, a diferença também conta', () => {
  assert.equal(danoPossivel([at(2500)], [at(1400)]), 1100);
  assert.equal(danoPossivel([at(2500), at(1800)], [at(1400)]), 2900);   // 400 + 2500 ou 1100 + 1800
  assert.equal(danoPossivel([at(1800), at(1000)], [at(1800)]), 1000, 'troca igual abre o caminho');
  assert.equal(danoPossivel([at(1800)], [df(1800)]), 0, 'na defesa, igual não derruba');
});

t('a carta virada é uma parede do tamanho da aposta do NPC, e a música não a entrega', () => {
  assert.equal(danoPossivel([at(2500), at(1800)], [virada]), 1800, 'a DEF 200 dela vazou');
  assert.equal(danoPossivel([virada], []), 0, 'virada não ataca');
  const cerebro = readFileSync(new URL('../../duel-server/src/NpcBrain.cs', import.meta.url), 'utf8');
  assert.equal(Number(/const int APOSTA_DEF_ATE_NV4\s*=\s*(\d+)/.exec(cerebro)?.[1]), DEF_VIRADA, 'a aposta do NPC mudou e esta ficou');
});

t('PERDENDO é o campo dele fechar o duelo, e não só estar com menos vida', () => {
  assert.equal(tema([1300, 5600], [], [at(2500), at(1800)]), 'perdendo');
  assert.equal(tema([4300, 5600], [], [at(2500), at(1800)]), 'perdendo', 'no limite também morre');
  assert.equal(tema([4301, 5600], [], [at(2500), at(1800)]), 'normal');
  assert.equal(tema([100, 8000], [], []), 'normal', 'com 100 de vida e a mesa vazia ainda não é derrota');
  assert.equal(tema([1300, 5600], [df(1000), df(1000)], [at(2500), at(1800)]), 'normal', 'a defesa segura: somar os ataques erraria aqui');
});

t('GANHANDO é o meu campo fechar, ou a folga ser clara', () => {
  assert.equal(tema([1300, 2800], [at(2500), at(300)], []), 'ganhando', 'mesmo com pouca vida');
  assert.equal(tema([6000, 3000], [at(1800)], []), 'ganhando', 'o dobro da vida e o campo');
  assert.equal(tema([6000, 3000], [], []), 'normal', 'vida sozinha não é vitória');
  assert.equal(tema([5900, 3000], [at(1800)], []), 'normal');
  assert.equal(tema([6000, 3000], [at(1800)], [at(1800)]), 'normal', 'campo empatado');
});

t('quando os dois fecham, é de quem joga agora', () => {
  const mesa = [[2000, 2000], [at(2500)], []];
  // sem defesa dos dois lados não há como: cada um tem um atacante que passa pelo do outro
  const eu = [at(3000), at(2500)], dele = [at(3000), at(2500)];
  assert.ok(danoPossivel(eu, dele) >= 500);
  assert.equal(tema([500, 500], eu, dele, 0), 'ganhando');
  assert.equal(tema([500, 500], eu, dele, 1), 'perdendo');
  assert.equal(tema(...mesa, 1), 'ganhando', 'CONTROLE: só eu fecho, então a vez não muda nada');
});

t('a carta do motor vira a da conta: as quatro posições, e o ATK "?"', () => {
  assert.deepEqual(monstroDaZona({ atk: 1800, def: 1000, pos: 1 }), { atk: 1800, def: 1000, virada: false, defesa: false });
  assert.deepEqual(monstroDaZona({ atk: 1800, def: 1000, pos: 4 }), { atk: 1800, def: 1000, virada: false, defesa: true });
  assert.deepEqual(monstroDaZona({ pos: 8 }), { atk: 0, def: 0, virada: true, defesa: true });
  assert.deepEqual(monstroDaZona({ atk: -2, def: -2, pos: 1 }), { atk: 0, def: 0, virada: false, defesa: false });
});

t('a mesa cheia responde na hora, com zona vazia no meio', () => {
  const cheia = [at(1900), null, at(1800), at(1700), undefined, at(1600), at(1500), at(1400), at(1300)];
  const ini = Date.now();
  assert.ok(danoPossivel(cheia, cheia) >= 0);
  assert.ok(Date.now() - ini < 500, 'a conta trava o começo do turno');
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

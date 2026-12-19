/**
 * Testes das REGRAS DA LUTA da Mesa do Mestre: `node web/js/mesa/luta.test.mjs`.
 *
 * O que se prova aqui é a ordem do turno que morava na TELA do protótipo e foi para
 * `aplicar()` (MESA-ONLINE.md §0 e §13). Cada regra tem o seu PAR CONTROLE: a
 * situação vizinha em que ela NÃO pode agir. Sem o controle, um teste que passa
 * porque a regra nunca roda é indistinguível de um que passa porque ela acerta.
 *
 * O dado é FIXO (`fixo`): a lista acaba e ele devolve 1 (e a sorte, 0).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CFG_DO_PROTOTIPO as CFG, vida, serveRaridade, TIPOS, ATRIBUTOS } from './batalha.js';
import { novaLuta, aplicar, podeDe, tipoDoInimigo, plano, lutador } from './luta.js';

const aqui = dirname(fileURLToPath(import.meta.url));
let n = 0;
const teste = (nome, fn) => { fn(); n++; console.log(`  ok  ${nome}`); };

/** Dado fixo: devolve os números da lista, na ordem; acabou, 1 (a sorte, 0). */
const fixo = (d6 = [], sorte = []) => {
  const dd = [...d6], ss = [...sorte], usados = [];
  return { d6: () => { const v = dd.length ? dd.shift() : 1; usados.push(v); return v; }, sorte: () => (ss.length ? ss.shift() : 0), usados };
};
const HEROI = { id: 1, nome: 'Herói', attr: 'EARTH', raca: 'Warrior', nv: 4, atk: 1500, def: 1000 };
const INSETO = { id: 2, nome: 'Inseto', attr: 'EARTH', raca: 'Insect', nv: 3, atk: 1000, def: 500 };
/** A luta já aberta (a primeira vez do jogador), com o inimigo planejando atacar. */
const aberta = ({ heroi = {}, monstro = {}, pocoes = 2, fuga = true, cfg = CFG, sorte = [0] } = {}) => {
  const e = novaLuta({ heroi: { ...HEROI, hp: 10, max: 20, ...heroi }, monstro: { ...INSETO, ...monstro }, cfg, pocoes, fuga });
  const r = aplicar(e, [], fixo([], sorte));
  assert.ok(r.ok, r.motivo);
  return r.estado;
};
const jogadasDele = (r) => r.turnos.filter((t) => t.ev === 'jogada' && t.quem === 'ele');

console.log('mesa/luta.js');

teste('[] abre a luta nova: a vez é do jogador, com o plano dele à vista', () => {
  const e = novaLuta({ heroi: { ...HEROI, hp: 20, max: 20 }, monstro: INSETO, cfg: CFG, pocoes: 1 });
  assert.equal(e.ele.hp, vida(INSETO.nv, CFG));
  assert.equal(podeDe(e).atacar, false, 'antes de abrir, nada se toca');
  // controle: mandar jogada antes de ver o plano é recusado
  assert.equal(aplicar(e, ['atacar'], fixo()).motivo, 'abra_a_luta_primeiro');
  const r = aplicar(e, [], fixo([], [0]));
  assert.ok(r.ok);
  assert.equal(r.estado.fase, 'jogador');
  assert.equal(r.estado.vem, 'atacar');
  assert.equal(r.estado.eu.energia, 2, 'o começo da vez deu 1 de energia');
  assert.ok(r.pode.atacar && !r.pode.encerrar);
});

teste('defender + poção cabem na mesma vez; o controle (atacar + poção) é recusado', () => {
  const e = aberta();
  const r = aplicar(e, ['defender', 'pocao'], fixo([4, 3]));
  assert.ok(r.ok, r.motivo);
  assert.equal(r.consumo.pocao, 1);
  assert.equal(r.estado.pocoes, 1);
  assert.equal(r.turnos.find((t) => t.ev === 'pocao').cura, CFG.pocao_cura);
  const dele = jogadasDele(r);
  assert.equal(dele.length, 1, 'a poção depois de defender passou a vez');
  assert.equal(dele[0].passos[0].segurou, 3, 'o escudo de 4 segurou o golpe de 3');
  assert.equal(r.estado.eu.hp, 10 + CFG.pocao_cura);
  assert.ok(r.pode.atacar, 'a vez nova começou intacta');
  // a mesma dupla na outra ordem também passa
  assert.ok(aplicar(e, ['pocao', 'defender'], fixo([4, 3])).ok);
  // CONTROLE: atacar gasta a vez, então a poção depois dele é de outra vez
  const c = aplicar(e, ['atacar', 'pocao'], fixo());
  assert.equal(c.ok, false);
  assert.equal(c.motivo, 'a_vez_ja_passou');
  assert.equal(c.estado, e, 'recusa é tudo ou nada: o estado de entrada volta intacto');
  assert.equal(aplicar(e, ['pocao', 'atacar'], fixo()).motivo, 'nao_pode_atacar');
});

teste('defender sozinho espera a poção; sem poção a vez passa sozinha (controle)', () => {
  const r = aplicar(aberta({ pocoes: 1 }), ['defender'], fixo([4]));
  assert.ok(r.ok);
  assert.equal(jogadasDele(r).length, 0, 'ele ainda não jogou');
  assert.ok(r.pode.pocao && r.pode.encerrar && !r.pode.atacar && !r.pode.defender);
  const fim = aplicar(r.estado, ['encerrar'], fixo([3]));
  assert.equal(jogadasDele(fim).length, 1, 'encerrar passa a vez');
  // CONTROLE: sem poção, não há o que esperar
  const c = aplicar(aberta({ pocoes: 0 }), ['defender'], fixo([4, 3]));
  assert.equal(jogadasDele(c).length, 1);
});

teste('a Volta da cova levanta UMA vez; a segunda queda fica no chão e é derrota', () => {
  const zumbi = { raca: 'Zombie', attr: 'DARK', hp: 2 };
  let e = aberta({ heroi: zumbi });
  // a habilidade arma a cova; ele bate 6 (+2 do Inseto contra Zumbi) e derruba
  const r1 = aplicar(e, ['hab'], fixo([6, 3, 3]));
  assert.ok(r1.ok, r1.motivo);
  const lev = r1.turnos.filter((t) => t.ev === 'levanta');
  assert.equal(lev.length, 1);
  assert.equal(lev[0].quem, 'eu');
  assert.equal(r1.estado.eu.hp, 6, 'levantou com 2 dados (3 + 3)');
  assert.equal(r1.desfecho, null, 'levantar não é derrota');
  assert.equal(r1.pode.hab, false, 'a cova é uma vez por luta');
  assert.equal(r1.pode.por.hab, 'Uma vez por luta');
  // CONTROLE: a segunda queda não levanta e gera a derrota (é ela que cria o corpo)
  e = r1.estado;
  const r2 = aplicar(e, ['atacar'], fixo([1, 6]));
  assert.equal(r2.turnos.filter((t) => t.ev === 'levanta').length, 0);
  assert.equal(r2.desfecho, 'derrota');
  assert.equal(r2.estado.fase, 'fim');
  assert.deepEqual(r2.pode.atacar, false);
  // e sem a cova armada, a primeira queda já é derrota
  const r3 = aplicar(aberta({ heroi: zumbi }), ['atacar'], fixo([1, 6]));
  assert.equal(r3.desfecho, 'derrota');
});

teste('o atordoado perde a vez; o controle sem atordoar joga', () => {
  // o jogador atordoado (a Descarga dele): depois desta vez, ele joga DUAS seguidas
  const e = aberta({ pocoes: 0 });
  const r = aplicar(e, ['defender'], fixo([4, 3]));
  assert.equal(jogadasDele(r).length, 1, 'controle: uma jogada dele por vez');
  const tonto = structuredClone(e); tonto.eu.atordoado = true;
  const r1 = aplicar(tonto, ['defender'], fixo([4, 3, 3]));
  assert.ok(r1.turnos.some((t) => t.ev === 'atordoado' && t.quem === 'eu'));
  assert.equal(jogadasDele(r1).length, 2, 'atordoado: a vez do jogador passou direto para ele');
  assert.equal(r1.estado.eu.atordoado, false, 'perde UMA vez');
  // o inimigo atordoado não joga; o controle (sem atordoar) joga
  const a = structuredClone(e); a.ele.atordoado = true;
  const ra = aplicar(a, ['atacar'], fixo([1]));
  assert.ok(ra.turnos.some((t) => t.ev === 'atordoado' && t.quem === 'ele'));
  assert.equal(jogadasDele(ra).length, 0);
  assert.equal(jogadasDele(aplicar(e, ['atacar'], fixo([1, 1]))).length, 1);
});

teste('o Dreno tira a energia: ele troca a Magia por Atacar; com energia (controle), usa a Magia', () => {
  // sorte 0,5 escolhe a magia: atacar 5 + magia 2,5 + habilidade 3 (sem defender na primeira)
  const trevas = { attr: 'DARK' };
  const e = aberta({ heroi: trevas, sorte: [0.5] });
  assert.equal(e.vem, 'magia');
  const r = aplicar(e, ['magia'], fixo([2, 2]));
  assert.ok(r.ok, r.motivo);
  assert.equal(jogadasDele(r)[0].tipo, 'atacar', 'sem os 2 de energia, ataca no lugar');
  const c = aplicar(e, ['atacar'], fixo([2, 2]));
  assert.equal(jogadasDele(c)[0].tipo, 'magia', 'controle: sem o Dreno, a magia sai');
});

teste('o Redemoinho tira a defesa planejada: ataca no lugar (e o controle defende)', () => {
  const ele = lutador({ ...INSETO, hp: 15, max: 15 });
  ele.preso = 2;
  assert.equal(tipoDoInimigo(ele, 'defender'), 'atacar');
  ele.preso = 0;
  assert.equal(tipoDoInimigo(ele, 'defender'), 'defender');
  ele.energia = 1;
  assert.equal(tipoDoInimigo(ele, 'magia'), 'atacar');
  ele.energia = 2;
  assert.equal(tipoDoInimigo(ele, 'magia'), 'magia');
});

teste('a cura da poção vem do cfg retratado (conteudo/mesa), não de um 8 escrito no código', () => {
  const r = aplicar(aberta({ cfg: { ...CFG, pocao_cura: 5 } }), ['pocao'], fixo());
  assert.equal(r.estado.eu.hp, 15);
  assert.ok(r.pode.defender && r.pode.encerrar && !r.pode.atacar, 'depois da poção ainda dá para defender');
  const c = aplicar(aberta(), ['pocao'], fixo());
  assert.equal(c.estado.eu.hp, 18);
  // a vida cheia não bebe
  assert.equal(aplicar(aberta({ heroi: { hp: 20 } }), ['pocao'], fixo()).motivo, 'nao_pode_pocao');
});

teste('fugir: só com a vez intacta e com stamina para a fuga', () => {
  const r = aplicar(aberta(), ['fugir'], fixo());
  assert.equal(r.desfecho, 'fuga');
  assert.equal(aplicar(aberta({ fuga: false }), ['fugir'], fixo()).motivo, 'nao_pode_fugir');
  assert.equal(aplicar(aberta(), ['pocao', 'fugir'], fixo()).motivo, 'nao_pode_fugir');
  assert.equal(aplicar(r.estado, ['atacar'], fixo()).motivo, 'luta_acabou');
});

teste('o estado de entrada nunca muda, e o estado vira JSON (jsonb) e volta jogando igual', () => {
  const e = aberta();
  const antes = JSON.stringify(e);
  const a = aplicar(e, ['atacar'], fixo([5, 2], [0.3]));
  assert.equal(JSON.stringify(e), antes);
  const b = aplicar(JSON.parse(antes), ['atacar'], fixo([5, 2], [0.3]));
  assert.deepEqual(JSON.parse(JSON.stringify(b.estado)), JSON.parse(JSON.stringify(a.estado)));
});

teste('comando desconhecido ou demais é recusado', () => {
  const e = aberta();
  assert.equal(aplicar(e, ['atacar', 'defender', 'pocao'], fixo()).motivo, 'comandos_invalidos');
  assert.equal(aplicar(e, ['voar'], fixo()).motivo, 'comando_desconhecido');
  assert.equal(aplicar(e, 'atacar', fixo()).motivo, 'comandos_invalidos');
  assert.throws(() => aplicar(e, [], null), /rng/);
});

teste('nenhum Math.random nas regras, e o plano exige a sorte', () => {
  for (const arq of ['luta.js', 'batalha.js', 'chefes.js']) {
    const src = readFileSync(join(aqui, arq), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/Math\.random|Date\.now|new Date/.test(src), `${arq} usa aleatório ou relógio próprio`);
  }
  assert.throws(() => plano(lutador({ ...INSETO, hp: 1, max: 1 }), null));
});

teste('toda dupla de Tipo e Atributo luta até o fim, só pelo que a porta oferece', () => {
  // semente fixa (o mesmo misturador do gerador do protótipo): o teste é o mesmo toda vez
  let s = 12345;
  const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rng = { d6: () => 1 + Math.floor(rnd() * 6), sorte: rnd };
  const tipos = Object.keys(TIPOS), attrs = Object.keys(ATRIBUTOS), fins = { vitoria: 0, derrota: 0, fuga: 0 };
  for (const [k, raca] of tipos.entries()) for (const attr of attrs) {
    let e = novaLuta({ heroi: { ...HEROI, raca, attr, atk: 2000, hp: 20, max: 20 }, monstro: { ...INSETO, raca: tipos[(k + 7) % tipos.length], attr: attrs[(k + 2) % 6] }, cfg: CFG, pocoes: 2 });
    let r = aplicar(e, [], rng);
    for (let volta = 0; !r.desfecho; volta++) {
      assert.ok(volta < 200, `${raca}/${attr}: a luta não acaba`);
      const livres = ['atacar', 'magia', 'hab', 'defender', 'pocao', 'encerrar'].filter((c) => r.pode[c]);
      assert.ok(livres.length, `${raca}/${attr}: a porta fechou com a luta aberta`);
      r = aplicar(r.estado, [livres[Math.floor(rnd() * livres.length)]], rng);
      assert.ok(r.ok, r.motivo);
      assert.ok(r.estado.eu.hp <= r.estado.eu.max && r.estado.pocoes >= 0);
    }
    fins[r.desfecho]++;
  }
  assert.equal(fins.vitoria + fins.derrota, tipos.length * attrs.length);
});

// ---------- o chefe de dados (19/12/2026) ----------
const REI = { id: 52584282, nome: 'Hercules Beetle', raca: 'Insect', attr: 'EARTH', nv: 5, atk: 1500, def: 2000, chefe: 'hercules' };
const contraORei = (muda = {}, pocoes = 0) => {
  const e = aplicar(novaLuta({ heroi: { ...HEROI, raca: 'Warrior', attr: 'EARTH', nv: 4, atk: 1400, hp: 20, max: 20 }, monstro: REI, cfg: CFG, pocoes }), [], fixo([], [0])).estado;
  return { ...e, ...muda, eu: { ...e.eu, ...muda.eu }, ele: { ...e.ele, ...muda.ele } };
};
teste('o chefe: a couraça tira 1 por placa do ataque, e só a magia quebra placa', () => {
  const e = contraORei();
  assert.equal(e.ele.placas, 3);
  assert.equal(e.ele.max, 22 + 4 * 4, 'a vida cresce com quem chega, não com o nível dele');
  const atq = aplicar(e, ['atacar'], fixo([6, 1], [0])).turnos.find((x) => x.ev === 'jogada' && x.quem === 'eu');
  assert.equal(atq.passos[0].dano, 3); assert.equal(atq.depois.ele.placas, 3);
  const mag = aplicar({ ...e, eu: { ...e.eu, energia: 2 } }, ['magia'], fixo([5, 1], [0])).turnos.find((x) => x.ev === 'jogada' && x.quem === 'eu');
  assert.equal(mag.passos[0].dano, 5); assert.equal(mag.depois.ele.placas, 2);
});
teste('o chefe: depois de erguer o chifre vem o Golpe do Rei; com escudo, o chifre crava e ele perde a vez', () => {
  const rei = aplicar(contraORei({ vem: 'ergue' }), ['atacar'], fixo([1], [0])).estado;
  assert.equal(rei.vem, 'rei');
  const semEscudo = aplicar(rei, ['atacar'], fixo([1, 6, 6, 6, 6], [0]));
  assert.equal(semEscudo.desfecho, 'derrota');
  const comEscudo = aplicar(rei, ['defender'], fixo([6, 3, 3], [0]));
  assert.equal(comEscudo.estado.eu.hp, 20); assert.equal(comEscudo.estado.ele.atordoado, true); assert.equal(comEscudo.estado.ele.placas, 2);
});
teste('o chefe: na metade da vida vem a Fúria, uma vez só', () => {
  const r = aplicar(contraORei({ vem: 'ergue', ele: { hp: 20, placas: 0 } }), ['atacar'], fixo([6], [0]));
  assert.equal(r.turnos.filter((x) => x.ev === 'furia').length, 1);
  assert.equal(r.estado.ele.furia, true); assert.equal(r.estado.ele.placas, 2);
  assert.equal(aplicar({ ...r.estado, vem: 'ergue' }, ['atacar'], fixo([6], [0])).turnos.filter((x) => x.ev === 'furia').length, 0);
});
teste('quem não é chefe não ganha nada dele', () => {
  const e = aberta();
  for (const k of ['chefe', 'placas', 'furia', 'conta']) assert.ok(!(k in e.ele), k);
});

teste('as raridades do sorteio, na régua do protótipo', () => {
  const rar = (m) => CFG.raridades.find((r) => serveRaridade(r, m))?.cod;
  assert.equal(rar({ nv: 7, atk: 2000 }), 'UR');
  assert.equal(rar({ nv: 7, atk: 1900 }), undefined, 'UR sem ATK não sai');
  assert.equal(rar({ nv: 5, atk: 0 }), 'SR');
  assert.equal(rar({ nv: 4, atk: 0 }), 'R');
  assert.equal(rar({ nv: 3, atk: 0 }), 'N');
  assert.equal(rar({ nv: 2, atk: 0 }), undefined, 'nível 2 não sai');
  assert.equal(CFG.raridades.reduce((s, r) => s + r.chance, 0), 100);
});

console.log(`\n${n} testes passaram.`);

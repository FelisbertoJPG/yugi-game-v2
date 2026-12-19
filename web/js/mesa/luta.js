// AS REGRAS DA LUTA da Mesa do Mestre (MESA-ONLINE.md §2.3). Só conta e sorteio,
// sem tela: cada jogada muda os dois lutadores e devolve os PASSOS do que aconteceu
// (cada rolagem, cada dano, cada cura), e quem desenha é a tela, um passo por vez.
//
// O bloco "as regras" veio do protótipo SEM MUDAR comportamento (só saiu o
// `Math.random` padrão de `plano`: o dado é sempre injetado). A ORDEM DO TURNO, que
// no protótipo morava na tela (`minhaVez`, `vezDele`, `meuTurno`, `acabou`, o clique
// da poção), mora em `aplicar()`: defender + poção na mesma vez, o atordoado que perde
// a vez, o inimigo que planejou magia e perdeu a energia para o Dreno (ou a defesa
// para o Redemoinho) e ataca no lugar, a Volta da cova, a cura da poção. Se só as
// regras fossem para o servidor, essas ficariam no navegador (§0).
//
// Quem usa: a Edge Function `mesa-luta`, os testes (`luta.test.mjs`), o protótipo e
// o mapa da batalha (pelo script clássico gerado por `tools/mesa-classico.mjs`).
import {
  dadosDe, recargaDe, ATRIBUTOS, TIPOS, tipoDe, ENERGIA_MAX, CUSTO_DA_MAGIA, MAIS_DA_VANTAGEM, vida,
} from './batalha.js';
import { CHEFES, PLACAS_MAX, golpeDoChefe } from './chefes.js';

/** Só muda quando o FORMATO da chamada muda (a tela diz "atualize a página"). */
export const PROTOCOLO = 1;

// ---------- as regras ----------
export function lutador({ id, nome, attr, raca, nv, atk, def, hp, max, heroi = false, extra = 0, flat = 0, chefe = null, rival = 0 }) {
  const B = CHEFES[chefe];
  return { id, nome, attr, raca: tipoDe(raca), nv, atk, def, heroi, hp, max, ataque: dadosDe(atk) + extra, defesa: dadosDe(def), flat,
    energia: 1, recarga: 0, escudo: 0, queima: 0, veneno: 0, raizes: 0, preso: 0, blindado: 0,
    cego: false, impulso: false, bolha: false, espelho: false, atordoado: false, confuso: false, cova: false, covaUsada: false,
    ...(B ? { chefe, ataque: B.ataque, defesa: B.defesa, placas: B.placas, furia: false, bruto: rival >= 7, conta: 0 } : {}) };
}

// O começo do turno: a bolha cura com o escudo que sobrou, o escudo cai (menos o
// blindado), volta 1 de energia, e o que estiver queimando, envenenando ou enraizado cobra.
export function comecaTurno(l, d) {
  const ev = [];
  if (l.bolha && l.escudo > 0) { const c = Math.min(l.escudo, l.max - l.hp); l.hp += c; if (c) ev.push(['cura', c, 'Bolha']); }
  l.bolha = false; l.espelho = false;
  if (l.blindado > 0) l.blindado--; else l.escudo = 0;
  l.energia = Math.min(ENERGIA_MAX, l.energia + 1);
  l.recarga = Math.max(0, l.recarga - 1);
  l.preso = Math.max(0, l.preso - 1);
  if (l.queima) { ev.push(['dano', l.queima, 'Queimadura']); l.hp -= l.queima; l.queima = 0; }
  if (l.veneno) { const n = d(); l.veneno--; l.hp -= n; ev.push(['dano', n, 'Veneno']); }
  if (l.raizes) { const n = Math.min(d(), l.max - l.hp); l.raizes--; l.hp += n; ev.push(['cura', n, 'Raízes']); }
  return ev;
}
// Volta da cova: quem caiu com ela armada levanta com 2 dados de vida.
export function levanta(l, d) {
  if (l.hp > 0 || !l.cova) return 0;
  l.cova = false;
  l.hp = d() + d();
  return l.hp;
}

// Quantos dados a mais, e por quê. O Tipo pesa no ataque; o Atributo pesa na magia.
export function motivos(de, em, tipo) {
  const l = [], bate = tipo === 'atacar' || (tipo === 'hab' && TIPOS[de.raca].ataca);
  if (bate && de !== em) {
    const v = de.chefe ? 0 : (TIPOS[de.raca].vence.includes(em.raca) ? 1 : 0) - (TIPOS[em.raca].vence.includes(de.raca) ? 1 : 0);
    if (v) l.push([v, `${TIPOS[de.raca].nome} contra ${TIPOS[em.raca].nome}`]);
  } else if (tipo === 'magia') {
    // luz e trevas se vencem: os dois lados têm vantagem
    const v = de.chefe ? 0 : ATRIBUTOS[de.attr].vence.includes(em.attr) ? 1 : ATRIBUTOS[em.attr].vence.includes(de.attr) ? -1 : 0;
    if (v) l.push([v, `${ATRIBUTOS[de.attr].nome} contra ${ATRIBUTOS[em.attr].nome}`]);
  } else if (!bate) return l;
  if (de.impulso) l.push([1, 'impulso']);
  if (de.cego) l.push([-1, 'ofuscado']);
  return l;
}
export const pende = (l) => l.reduce((s, [n]) => s + n, 0);

export function rolagem(n, d) {
  const dados = Array.from({ length: n }, d);
  return { dados, fora: [], soma: dados.reduce((a, b) => a + b, 0) };
}
export const ficaram = (r) => r.dados.filter((_, k) => !r.fora.includes(k));

// As habilidades dos tipos, montadas com as mesmas peças das jogadas comuns.
export const HABILIDADE = {
  Warrior: (j) => { j.golpe(j.de.ataque); if (j.em.hp > 0) j.golpe(j.de.ataque); },
  Dragon: (j) => j.golpe(j.de.ataque + 1),
  Dinosaur: (j) => { if (j.em.escudo) j.nota(`quebrou ${j.em.escudo} de escudo`); j.em.escudo = 0; j.em.blindado = 0; if (j.em.placas > 0) { j.em.placas--; j.nota('uma placa quebrou'); } j.golpe(j.de.ataque, { lado: 1 }); },
  'Sea Serpent': (j) => { j.golpe(j.de.ataque); if (j.em.chefe) { const q = Math.min(2, j.em.placas); j.em.placas -= q; if (q) j.nota(q > 1 ? 'duas placas quebraram' : 'uma placa quebrou'); return; } j.em.preso = 3; j.nota('sem defesa por 2 turnos'); },
  Pyro: (j) => { j.golpe(j.de.ataque + 2); j.fere(1); },
  Plant: (j) => { j.cura(1); j.de.raizes = 1; j.nota('mais cura no próximo turno'); },
  Aqua: (j) => { j.escudo(2); j.de.bolha = true; j.nota('o escudo que sobrar vira vida'); },
  Machine: (j) => { j.escudo(j.de.defesa); j.escudo(j.de.defesa); j.de.blindado = 1; j.nota('o escudo dura 2 turnos'); },
  Fairy: (j) => j.cura(2),
  Zombie: (j) => { j.de.cova = true; j.de.covaUsada = true; j.nota('se cair, levanta'); },
  Psychic: (j) => { if (j.teste(3)) { j.em.confuso = true; j.nota('a próxima jogada dele acerta ele mesmo'); } else j.nota('ele resistiu'); },
  Thunder: (j) => { const p = j.golpe(j.de.ataque, { fura: true }); if (ficaram(p.r).some((v) => v >= 5)) { j.em.atordoado = true; j.nota('perde a próxima vez'); } },
  Fish: (j) => { for (let k = 0; k < 3 && j.em.hp > 0; k++) if (j.golpe(j.de.ataque).r.soma % 2) break; },
  Beast: (j) => j.golpe(j.de.ataque + (j.de.hp <= j.de.max / 2 ? 1 : 0), { lado: 1 }),
  'Winged Beast': (j) => { j.golpe(j.de.ataque, { fura: true }); j.em.cego = true; j.nota('ofuscado'); },
  Insect: (j) => j.golpe(3, { pares: true }),
  Reptile: (j) => { j.em.veneno = 2; j.nota('envenenado por 2 turnos'); },
  Spellcaster: (j) => { j.de.energia = ENERGIA_MAX; j.de.impulso = true; j.nota('energia cheia e vantagem na próxima'); },
  Rock: (j) => { j.escudo(j.de.defesa); j.de.espelho = true; j.nota('o escudo devolve o que segurar'); },
  Fiend: (j) => { j.golpe(j.de.ataque + 2); j.de.hp -= 3; j.passos.push({ perde: 3 }); },
  'Beast-Warrior': (j) => { j.golpe(j.de.ataque); j.escudo(j.de.defesa); },
};

export function jogada(de, em, tipo, d) {
  const j = { de, em, tipo, passos: [], notas: [] };
  j.nota = (t) => j.notas.push(t);
  j.golpe = (n, { lado = 0, fura = false, alvo = em, magia = false, pares = false } = {}) => {
    const r = rolagem(n, d), porque = motivos(de, alvo, magia ? 'magia' : tipo === 'hab' ? 'hab' : 'atacar');
    if (lado) porque.push([lado, TIPOS[de.raca].hab]);
    // o Enxame só conta os pares (e pode não acertar nada)
    if (pares) { r.fora = r.dados.flatMap((v, k) => (v % 2 ? [k] : [])); r.soma = ficaram(r).reduce((a, b) => a + b, 0); }
    const mod = pende(porque) * MAIS_DA_VANTAGEM, bn = de.flat;
    let total = Math.max(pares && !r.soma ? 0 : 1, r.soma + bn + mod);
    const p = { r, bn, mod, total, rotulo: 'de dano', alvo, magia, dano: 0, segurou: 0, volta: 0 };
    de.flat = 0;
    if (alvo.placas > 0 && alvo !== de && !fura && !magia) { p.couraca = Math.max(0, Math.min(alvo.placas, total - 1)); total -= p.couraca; }
    p.segurou = fura || magia ? 0 : Math.min(alvo.escudo, total);
    alvo.escudo -= p.segurou;
    p.dano = total - p.segurou; alvo.hp -= p.dano;
    if (magia && p.dano && alvo.placas > 0 && alvo !== de) { alvo.placas--; p.placa = 1; j.nota('uma placa quebrou'); }
    if (alvo.espelho && p.segurou && alvo !== de) { p.volta = p.segurou; de.hp -= p.volta; }
    de.impulso = de.cego = false;
    j.passos.push(p);
    return p;
  };
  j.escudo = (n) => { const r = rolagem(n, d); de.escudo += r.soma; j.passos.push({ r, total: r.soma, rotulo: 'de escudo', escudo: r.soma }); };
  j.cura = (n) => { const r = rolagem(n, d), c = Math.min(r.soma, de.max - de.hp); de.hp += c; j.passos.push({ r, total: r.soma, rotulo: 'de cura', cura: c }); };
  j.fere = (n) => { const r = rolagem(n, d); de.hp -= r.soma; j.passos.push({ r, total: r.soma, rotulo: 'de vida sua', perde: r.soma }); };
  j.teste = (min) => { const r = rolagem(1, d), ok = r.soma >= min; j.passos.push({ r, total: r.soma, rotulo: ok ? 'deu certo' : 'falhou' }); return ok; };

  // Dominado: a próxima jogada de ataque dele acerta ele mesmo.
  if (de.confuso && tipo !== 'defender') { de.confuso = false; j.nota('acertou a si mesmo'); j.golpe(de.ataque, { alvo: de }); return j; }
  const G = golpeDoChefe(de, tipo);
  if (G) {
    if (tipo === 'hab') de.recarga = CHEFES[de.chefe].recarga + 1;
    if (tipo === 'magia') de.energia -= CUSTO_DA_MAGIA;
    if (tipo === 'defender') de.energia = Math.min(ENERGIA_MAX, de.energia + 1);
    G.joga(j);
    return j;
  }
  if (tipo === 'atacar') j.golpe(de.ataque);
  else if (tipo === 'defender') { j.escudo(de.defesa); de.energia = Math.min(ENERGIA_MAX, de.energia + 1); }
  else if (tipo === 'hab') { de.recarga = recargaDe(de.nv); HABILIDADE[de.raca](j); }
  else if (tipo === 'magia') {
    de.energia -= CUSTO_DA_MAGIA;
    const p = j.golpe(de.ataque, { magia: true }), total = p.dano, metade = Math.ceil(total / 2);
    const cura = (q) => { p.cura = Math.min(q, de.max - de.hp); de.hp += p.cura; };
    if (de.attr === 'FIRE') { em.queima = metade; j.nota(`queima ${metade} no próximo turno`); }
    if (de.attr === 'WIND') { de.impulso = true; j.nota('vantagem na próxima'); }
    if (de.attr === 'EARTH') { de.escudo += total; j.nota(`escudo de ${total}`); }
    if (de.attr === 'WATER') { cura(metade); de.queima = 0; de.veneno = 0; de.cego = false; }
    if (de.attr === 'LIGHT') { em.cego = true; j.nota('ofuscado'); }
    if (de.attr === 'DARK') { cura(metade); em.energia = Math.max(0, em.energia - 1); }
  }
  return j;
}

// O que ele vai fazer no próximo turno. Fica à vista antes de você escolher.
// `sorte` (um número em [0, 1)) é OBRIGATÓRIO: um `Math.random` padrão aqui
// escaparia do rastro (`mesa_lances`) e o teste com dado fixo deixaria de ser fixo.
export function plano(l, antes, sorte) {
  if (l.chefe) return CHEFES[l.chefe].plano(l, antes, sorte);
  const pode = [['atacar', 5]];
  if (antes && antes !== 'defender' && !l.preso) pode.push(['defender', l.defesa > l.ataque ? 3 : 1.5]);
  if (l.energia + 1 >= CUSTO_DA_MAGIA && antes !== 'magia') pode.push(['magia', 2.5]);
  if (!l.recarga && !(l.raca === 'Zombie' && l.covaUsada) && antes !== 'hab') pode.push(['hab', 3]);
  let x = sorte() * pode.reduce((s, [, p]) => s + p, 0);
  return (pode.find(([, p]) => (x -= p) < 0) ?? pode[0])[0];
}

// O Dreno pode ter levado a energia que ele ia gastar; o Redemoinho, a defesa:
// então ele ataca no lugar do que tinha planejado.
export const tipoDoInimigo = (ele, vem) => (vem === 'magia' && ele.energia < CUSTO_DA_MAGIA ? 'atacar' : vem === 'defender' && ele.preso ? 'atacar' : vem);

// ---------- a ordem do turno (o que morava na tela) ----------
export const COMANDOS = ['atacar', 'magia', 'hab', 'defender', 'pocao', 'encerrar', 'fugir'];
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/**
 * A luta nova, retratada na largada (§10.8). `heroi` traz `hp`, `max`, `extra`
 * (dados de ataque a mais) e `flat` (a bênção); o monstro nasce com a vida cheia
 * pelo `cfg`. `pocoes` é quantas poções a campanha tem; `fuga`, se há stamina para
 * fugir. Nada rola aqui: a primeira chamada de `aplicar(estado, [])` abre a vez.
 */
export function novaLuta({ heroi, monstro, cfg, pocoes = 0, fuga = true }) {
  const max = CHEFES[monstro.chefe]?.vida(heroi) ?? vida(monstro.nv, cfg);
  return {
    v: 1, fase: 'nova', desfecho: null, turno: 0, vem: null, vez: { item: false, defesa: false },
    eu: lutador({ ...heroi, heroi: true }),
    ele: lutador({ ...monstro, rival: heroi.nv, heroi: false, extra: 0, flat: 0, hp: max, max }),
    pocoes, fuga: !!fuga, cfg: { pocao_cura: cfg.pocao_cura },
  };
}

/**
 * A porta, pronta (§1): o que o jogador pode tocar agora, e por que não (`por`,
 * o texto do botão apagado). A tela só desenha isto; `aplicar` recusa o resto.
 * Atacar, Magia e Habilidade só com a vez intacta. Defender e a poção cabem
 * juntos, em qualquer ordem. Encerrar só com a vez começada. Fugir só intacta.
 */
export function podeDe(e) {
  const nada = { atacar: false, magia: false, hab: false, defender: false, pocao: false, encerrar: false, fugir: false, por: {} };
  if (!e || e.desfecho || e.fase !== 'jogador') return nada;
  const eu = e.eu, meio = e.vez.item || e.vez.defesa, covaGasta = eu.raca === 'Zombie' && eu.covaUsada, por = {};
  const livre = (k, motivo) => { if (motivo) por[k] = motivo; return !motivo; };
  return {
    atacar: livre('atacar', meio && 'A vez já começou'),
    magia: livre('magia', meio ? 'A vez já começou' : eu.energia < CUSTO_DA_MAGIA && `Precisa de ${CUSTO_DA_MAGIA} de energia`),
    hab: livre('hab', meio ? 'A vez já começou' : covaGasta ? 'Uma vez por luta' : eu.recarga > 0 && `Volta em ${plural(eu.recarga, 'turno', 'turnos')}`),
    defender: livre('defender', eu.preso ? 'Preso no redemoinho' : e.vez.defesa && 'Você já se defendeu'),
    pocao: !e.vez.item && e.pocoes > 0 && eu.hp < eu.max,
    encerrar: meio,
    fugir: !meio && e.fuga,
    por,
  };
}

// Cada evento leva a foto dos dois lados DEPOIS dele: a tela copia e anima.
const foto = (e) => ({ depois: { eu: { ...e.eu }, ele: { ...e.ele } } });
const serial = (e, p) => ({ ...p, r: p.r && { ...p.r }, alvo: p.alvo ? (p.alvo === e.eu ? 'eu' : 'ele') : undefined });

function comeca(e, t, quem, rng) {
  const efeitos = comecaTurno(e[quem], rng.d6);
  if (efeitos.length) t.push({ ev: 'comeca', quem, efeitos, ...foto(e) });
}
// Quem cai com a Volta da cova armada levanta; quem cai sem ela, cai.
function acabou(e, t, rng) {
  for (const quem of ['ele', 'eu']) {
    const n = levanta(e[quem], rng.d6);
    if (n) t.push({ ev: 'levanta', quem, n, ...foto(e) });
  }
  const fim = e.ele.hp <= 0 ? 'vitoria' : e.eu.hp <= 0 ? 'derrota' : null;
  if (!fim) return false;
  e.desfecho = fim; e.fase = 'fim'; e.vem = null;
  t.push({ ev: 'fim', desfecho: fim, ...foto(e) });
  return true;
}
function joga(e, t, quem, tipo, rng) {
  const j = jogada(e[quem], quem === 'eu' ? e.ele : e.eu, tipo, rng.d6);
  t.push({ ev: 'jogada', quem, tipo, passos: j.passos.map((p) => serial(e, p)), notas: j.notas, ...foto(e) });
}
function minhaVez(e, t, rng) {
  e.turno++;
  comeca(e, t, 'eu', rng);
  if (acabou(e, t, rng)) return;
  if (e.ele.chefe && !e.ele.furia && e.ele.hp <= e.ele.max / 2) {
    Object.assign(e.ele, { furia: true, placas: Math.min(PLACAS_MAX, e.ele.placas + 2), queima: 0, veneno: 0, cego: false, confuso: false });
    t.push({ ev: 'furia', quem: 'ele', ...foto(e) });
  }
  e.vem = plano(e.ele, e.vem, rng.sorte);
  e.vez = { item: false, defesa: false };
  t.push({ ev: 'plano', vem: e.vem, ...foto(e) });
  if (e.eu.atordoado) { e.eu.atordoado = false; t.push({ ev: 'atordoado', quem: 'eu', ...foto(e) }); vezDele(e, t, rng); }
}
function vezDele(e, t, rng) {
  comeca(e, t, 'ele', rng);
  if (acabou(e, t, rng)) return;
  if (e.ele.atordoado) { e.ele.atordoado = false; t.push({ ev: 'atordoado', quem: 'ele', ...foto(e) }); minhaVez(e, t, rng); return; }
  joga(e, t, 'ele', tipoDoInimigo(e.ele, e.vem), rng);
  if (acabou(e, t, rng)) return;
  minhaVez(e, t, rng);
}

/**
 * Aplica os comandos do jogador e roda tudo até a luta esperar por ele de novo
 * (ou acabar). Devolve `{ok, estado, turnos, pode, desfecho, consumo}`; o estado
 * de entrada NUNCA é mudado. Recusa é tudo ou nada: `{ok: false, motivo}` com o
 * estado de entrada.
 *
 * - `[]` abre a luta nova (a primeira vez do jogador) ou só devolve a porta;
 * - os comandos de uma chamada são da MESMA vez: depois do que passa a vez,
 *   qualquer outro é recusado. Por isso `['defender', 'pocao']` passa e
 *   `['atacar', 'pocao']` não;
 * - `rng = { d6: () => 1..6, sorte: () => [0, 1) }`, sempre injetado.
 */
export function aplicar(estado, comandos, rng) {
  if (!rng || typeof rng.d6 !== 'function' || typeof rng.sorte !== 'function') throw new Error('aplicar: o rng é injetado ({ d6, sorte })');
  const recusa = (motivo) => ({ ok: false, motivo, estado, turnos: [], pode: podeDe(estado), desfecho: estado?.desfecho ?? null, consumo: { pocao: 0 } });
  if (!estado || estado.v !== 1) return recusa('estado_invalido');
  if (!Array.isArray(comandos) || comandos.length > 2) return recusa('comandos_invalidos');
  if (comandos.some((c) => !COMANDOS.includes(c))) return recusa('comando_desconhecido');
  if (estado.desfecho && comandos.length) return recusa('luta_acabou');
  if (estado.fase === 'nova' && comandos.length) return recusa('abra_a_luta_primeiro');

  const e = structuredClone(estado), t = [], consumo = { pocao: 0 };
  if (e.fase === 'nova') { e.fase = 'jogador'; minhaVez(e, t, rng); }
  let passou = false;
  for (const c of comandos) {
    if (passou || e.desfecho) return recusa('a_vez_ja_passou');
    if (!podeDe(e)[c]) return recusa(`nao_pode_${c}`);
    if (c === 'fugir') {
      e.desfecho = 'fuga'; e.fase = 'fim'; e.vem = null;
      t.push({ ev: 'fim', desfecho: 'fuga', ...foto(e) });
    } else if (c === 'pocao') {
      e.vez.item = true; e.pocoes--; consumo.pocao++;
      const cura = Math.min(e.eu.max, e.eu.hp + e.cfg.pocao_cura) - e.eu.hp;
      e.eu.hp += cura;
      passou = e.vez.defesa;
      t.push({ ev: 'pocao', n: e.cfg.pocao_cura, cura, passa: passou, ...foto(e) });
    } else if (c === 'encerrar') {
      passou = true;
    } else {
      joga(e, t, 'eu', c, rng);
      if (acabou(e, t, rng)) continue;
      if (c === 'defender') {
        e.vez.defesa = true;
        passou = !(!e.vez.item && e.pocoes > 0 && e.eu.hp < e.eu.max);
      } else passou = true;
    }
    if (passou && !e.desfecho) vezDele(e, t, rng);
  }
  return { ok: true, estado: e, turnos: t, pode: podeDe(e), desfecho: e.desfecho, consumo };
}

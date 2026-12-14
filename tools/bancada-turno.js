// As cenas da mesa do celular da bancada das animações (`animacoes.html`): o
// TURNO de exemplo, o adicionar à mão e as Espadas da Luz Reveladora (aprovados),
// a invocação com onda, o alvo e a carta contínua agindo (aprovados), o drop do NPC, a carta virando e as escolhas ao lado da carta (aprovados). Rodam
// dentro do celular, com o CSS, a marcação e as funções de animação do duelo. As
// cartas e a ordem das jogadas são de mentira; o resto é o jogo.
/* global anguloDoLeque, LEQUE_DELE, ordemDasPilhas, nomeDaFase, golpear, ativar, destruir, invocar, comprar, entrarNaMao, embaralharMao, vagaDaMao, ordemNova, reordenar, espadasDaLuz, invocarComOnda, mirar, reviverAlvo, numeroQueVira, voarNumeroLp, pulsarLp, montarRevelacao, chegarDrop, viradasComSom, marcarVersoRaro, virarCarta, escolhasNaCarta */
const $ = (s) => document.querySelector(s), ART = (id) => `https://images.ygoprodeck.com/images/cards/${id}.jpg`;
const CG = 91152256, MR = 83764718, MF = 44095762, EL = 15025844, SK = 70781052, SA = 56120475;
const MONSTRO = { vento: [76812113, 1300, 1400], agua: [3643300, 1850, 1600], fogo: [45231177, 1800, 1600], terra: [6368038, 2300, 2100], luz: [89631139, 3000, 2500], trevas: [46986414, 2500, 2100], divino: [10000000, 4000, 4000] };
const pausa = (ms) => parent.pausaDoTurno(ms), som = (volume = 1) => (n) => parent.tocar(n, volume), fx = () => $('#fx'), mesa = () => $('#mesa3d');
const anima0 = Element.prototype.animate;
Element.prototype.animate = function (q, o) { const a = anima0.call(this, q, o); if (parent.ehLento()) a.playbackRate = 0.35; return a; };
let S;
const comeco = () => { const [id] = MONSTRO[parent.turno.elemento]; return { lp: [5200, 4100], vez: 0, fase: 1, turno: 7, mao: [CG, MF, EL], dele: 4, deck: [24, 26], gy: [[id], []], m: [[null, null, null, null, null], [null, { virada: 1, defesa: 1 }, { id: SK, atk: 2500, def: 1200 }, null, null]], s: [[null, null, null, null, null], [null, null, { virada: 1 }, null, null]] }; };
const zona = (cls, c, z) => { let d = ''; if (c) { const giro = c.defesa ? 'transform:rotate(90deg) scale(.82)' : ''; d = c.virada ? `<div class="back" style="width:100%;height:100%;${giro}"></div>` : `<img src="${ART(c.id)}" alt="" style="${giro}">`; if (cls === 'mz' && !c.virada) d += `<span class="atk"><i>ATK </i>${c.atk}</span><span class="def"><i>DEF </i>${c.def}</span>`; } return `<div class="zone ${cls}" data-z="${z}">${d}</div>`; };
const pilha = (nome, n, id, z) => (id ? `<div class="pilezone has comarte" data-z="${z}" data-nome="${nome}" data-n="${n}"><img src="${ART(id)}" alt=""><span class="n">${n}</span></div>` : `<div class="pilezone${n ? ' verso' : ''}" data-z="${z}" data-nome="${nome}" data-n="${n}"${n ? ' style="border-style:solid;border-color:#6b4a1e"' : ''}><span class="n">${n}</span></div>`);
function desenha() {
  for (const p of [0, 1]) {
    const m = `<div class="zonerow">${S.m[p].map((c, i) => zona('mz', c, `m${p}${i}`)).join('')}</div>`, s = `<div class="zonerow">${S.s[p].map((c, i) => zona('sz', c, `s${p}${i}`)).join('')}</div>`, g = S.gy[p];
    const x = { extra: pilha('Extra', 0, 0, `x${p}`), banido: pilha('Ban.', 0, 0, `b${p}`), gy: pilha('Cemit.', g.length, g[g.length - 1], `g${p}`), deck: pilha('Deck', S.deck[p], 0, `d${p}`) };
    const r = `<div class="zonerow pilhas ${p ? 'dele' : 'meu'}">${ordemDasPilhas(!p).map((k) => x[k]).join('')}</div>`;
    $(p ? '#opp-field' : '#you-field').innerHTML = p ? r + s + m : m + s + r;
    $('#hud-lp' + p).textContent = S.lp[p]; $('#hud-p' + p).style.setProperty('--vida', S.lp[p] / 80 + '%'); $('#hud-p' + p).classList.toggle('on', S.vez === p);
  }
  $('#mid').innerHTML = `<div class="zone fz campo-meu" data-z="f0">${S.campo ? `<img src="${S.campoVirado ? 'assets/back_card.png' : ART(S.campo)}" alt="">` : ''}</div><div class="fases-retrato"><span class="fr-turno">Turno ${S.turno}</span><span class="fr-fase">${nomeDaFase(S.fase)}</span></div><div class="zone fz campo-dele"></div>`;
  $('#hand-you').innerHTML = S.mao.map((id, i) => `<div class="card" data-z="h${i}" style="--a:${anguloDoLeque(i, S.mao.length)}deg;--z:${i}"><img src="${ART(id)}" alt=""></div>`).join('');
  $('#hand-opp').innerHTML = Array.from({ length: S.dele }, (_, i) => `<div class="card" data-z="o${i}" style="--a:${-anguloDoLeque(i, S.dele, LEQUE_DELE)}deg"><div class="back"></div></div>`).join('');
}
const el = (z) => $(`[data-z="${z}"]`);
const ret = (z) => { const e = el(z), r = e.getBoundingClientRect(); if (!/^[ho]\d/.test(z)) return { left: r.left, top: r.top, width: r.width, height: r.height }; const w = e.offsetWidth, h = e.offsetHeight; return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h }; };
const some = (z) => el(z).classList.add('no-ar');
async function faixa(texto, turno) { const s = document.createElement('span'); if (turno) s.className = 'turno'; s.style.setProperty('--fase-ms', '900ms'); s.textContent = texto; $('#phase-toast').replaceChildren(s); som()('fase'); await pausa(950); $('#phase-toast').replaceChildren(); }
const tira = (id) => { const i = S.mao.indexOf(id); S.mao.splice(i, 1); return i; };

async function jogar() {
  const T = parent.turno, [meuId, atk, def] = MONSTRO[T.elemento], diz = parent.passo;
  S = comeco(); desenha(); await pausa(500);
  diz('fase'); await faixa('Seu turno', true);
  diz('comprar'); await pausa(250);
  await comprar(fx(), { de: ret('d0'), para: { ...ret('h2'), left: ret('h2').left + 20 }, arte: ART(MR), aoTocar: som() });
  S.deck[0]--; S.mao.push(MR); S.fase = 4; desenha(); await pausa(650);
  diz('levantar');
  for (const i of [3, 2, 0]) { el('h' + i).classList.add('selected'); som()('levantar'); await pausa(430); if (i) el('h' + i).classList.remove('selected'); }
  await pausa(350);
  diz('inv'); { const de = ret('h0'); some('h0'); await invocar(fx(), { de, para: ret('m01'), arte: ART(CG), estilo: T.invocacao, mesa: mesa(), aoTocar: som() }); } S.m[0][1] = { id: CG, atk: 1400, def: 1200 }; tira(CG); desenha(); await pausa(900);
  diz('ativar'); { const z = 'h' + S.mao.indexOf(MR), de = ret(z); some(z); await ativar(fx(), de, { arte: ART(MR), origem: 'mao', minha: true, para: ret('s02'), aoTocar: som() }); } S.s[0][2] = { id: MR }; tira(MR); desenha(); await pausa(450);
  diz('inv2'); await invocar(fx(), { de: ret('g0'), para: ret('m03'), arte: ART(meuId), estilo: T.invocacao, mesa: mesa(), aoTocar: som() }); S.gy[0].pop(); S.m[0][3] = { id: meuId, atk, def }; S.s[0][2] = null; S.gy[0].push(MR); desenha(); await pausa(900);
  diz('set'); { const z = 'h' + S.mao.indexOf(MF), de = ret(z); some(z); await invocar(fx(), { de, para: ret('s01'), arte: null, aoTocar: som(0.6) }); } S.s[0][1] = { virada: 1 }; tira(MF); desenha(); await pausa(800);
  diz('fase2'); S.fase = 8; desenha(); await faixa('Batalha');
  diz('golpe1'); for (const z of ['m01', 'm12']) el(z).classList.add('no-ataque'); document.body.classList.add('em-ataque'); await pausa(750);
  diz('ativar2'); some('s12'); await ativar(fx(), ret('s12'), { arte: ART(SA), virada: true, aoTocar: som() }); S.s[1][2] = { id: SA }; desenha(); document.body.classList.remove('em-ataque'); await pausa(250);
  diz('quebra'); { const r = ret('m01'); some('m01'); await destruir(fx(), r, { arte: ART(CG), estilo: 'rachada', gy: ret('g0'), mesa: mesa(), aoTocar: som() }); } S.m[0][1] = null; S.gy[0].push(CG); S.s[1][2] = null; S.gy[1].push(SA); desenha(); await pausa(800);
  diz('golpe'); { const de = ret('m03'), la = ret('m12'), cem = ret('g1'); some('m03'); let quebra;
    await golpear(fx(), { de, alvo: la, arte: ART(meuId), elemento: T.elemento, mesa: mesa(), aoTocar: som(), aoBater: () => { quebra = (async () => { await pausa(90); diz('quebra2'); some('m12'); await destruir(fx(), la, { arte: ART(SK), estilo: T.destruicao, gy: cem, mesa: mesa(), aoTocar: som() }); })(); } });
    el('m03').classList.remove('no-ar'); await quebra; }
  S.m[1][2] = null; S.gy[1].push(SK); S.lp[1] -= Math.max(0, atk - 2500); desenha(); await pausa(950);
  diz('fase3'); S.fase = 0x200; desenha(); await faixa('Fim do turno', true); await pausa(400);
}
window.jogar = jogar;

// ------------------------------------------------------------------ em andamento: as Espadas da Luz Reveladora
// A mesa de antes: dois monstros dele virados em defesa, um de cada lado do
// Summoned Skull, e as Espadas baixadas no meio da minha fileira de magias.
const SW = 72302403, DM = 46986414, MEB = 54652250, BSG = 65240384;
const antesDasEspadas = () => ({ lp: [8000, 8000], vez: 0, fase: 4, turno: 3, mao: [CG, MF, EL], dele: 5, deck: [32, 31], gy: [[], []],
  m: [[null, null, { id: DM, atk: 2500, def: 2100 }, null, null], [null, { virada: 1, defesa: 1, id: MEB, atk: 450, def: 600 }, { id: SK, atk: 2500, def: 1200 }, { virada: 1, defesa: 1, id: BSG, atk: 100, def: 2600 }, null]],
  s: [[null, null, { virada: 1 }, null, null], [null, { virada: 1 }, null, null, null]] });
let espadas = null, turnosDasEspadas = 0;
const uniao = (rs) => { const l = Math.min(...rs.map((r) => r.left)), t = Math.min(...rs.map((r) => r.top)); return { left: l, top: t, width: Math.max(...rs.map((r) => r.left + r.width)) - l, height: Math.max(...rs.map((r) => r.top + r.height)) - t }; };

/** A virada do jogo (`virarNaZona`, no duel.html): a mesma marcação `.virar`, que o CSS fatiado do duelo gira. */
async function virarNaMesa(z, id, deitada) {
  const r = ret(z), g = document.createElement('div'), D = 'rotate(90deg) scale(.82)';
  g.className = 'virar';
  g.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;--vira-ms:${parent.ehLento() ? 1600 : 560}ms`;
  g.innerHTML = `<div class="deita" style="transform:${deitada ? D : 'none'}"><div class="giro"><div class="face verso"><div class="back"></div></div><div class="face frente"><img src="${ART(id)}" alt=""></div></div></div>`;
  fx().append(g); some(z);
  await new Promise((pronto) => requestAnimationFrame(() => requestAnimationFrame(pronto)));
  g.classList.add('aberta');
  await pausa(600);
  return g;
}

window.prepararEspadas = () => { espadas?.apagar(); espadas = null; turnosDasEspadas = 0; fx().replaceChildren(); S = antesDasEspadas(); desenha(); };

/**
 * A ordem do dono (13/12/2026): a carta ativa, os virados dele abrem UM DE CADA
 * VEZ, da esquerda para a direita, cada um com o som de papel da entrada na mão
 * (`comprar`), e só então o arco de luz se abre e as espadas caem. A virada é a
 * do jogo; o arco e a queda avisam o passo por `aoPasso`.
 */
window.ativarEspadas = async () => {
  const diz = parent.passoEspadas;
  diz('ativar'); some('s02'); await ativar(fx(), ret('s02'), { arte: ART(SW), virada: true, aoTocar: som() });
  S.s[0][2] = { id: SW }; desenha(); await pausa(200);
  diz('virar');
  for (const i of S.m[1].map((c, j) => (c?.virada ? j : -1)).filter((j) => j >= 0)) {
    som()('comprar');
    const g = await virarNaMesa('m1' + i, S.m[1][i].id, true);
    const { id, atk, def } = S.m[1][i];
    S.m[1][i] = { id, atk, def, defesa: 1 }; desenha();
    setTimeout(() => g.remove(), 80);
    await pausa(90);
  }
  await pausa(260);
  espadas = await espadasDaLuz(fx(), { zonas: [0, 1, 2, 3, 4].map((i) => ret('m1' + i)), cartas: [0, 1, 2, 3, 4].map((i) => el('m1' + i)), mesa: mesa(), aoTocar: som(), aoPasso: diz });
  diz('ficar'); turnosDasEspadas = 3;
};

/** Um turno inteiro do adversário com as Espadas em campo. Devolve quantos faltam. */
window.turnoDoAdversario = async () => {
  if (!espadas) return 0;
  const diz = parent.passoEspadas;
  S.vez = 1; S.turno++; S.fase = 1; desenha(); diz('turno'); await faixa('Turno do adversário', true);
  S.fase = 8; desenha(); diz('batalha'); await faixa('Batalha'); await espadas.lembrar(); await pausa(350);
  S.fase = 0x200; desenha(); diz('fim'); await faixa('Fim do turno', true);
  turnosDasEspadas--;
  if (turnosDasEspadas > 0) { diz('racha'); await espadas.contar(turnosDasEspadas); }
  else {
    diz('quebrar'); await espadas.quebrar(); espadas = null;
    const r = ret('s02'); some('s02');
    await destruir(fx(), r, { arte: ART(SW), estilo: 'rachada', gy: ret('g0'), mesa: mesa(), aoTocar: som() });
    S.s[0][2] = null; S.gy[0].push(SW);
  }
  S.vez = 0; S.turno++; S.fase = 4; desenha();
  return turnosDasEspadas;
};

// ------------------------------------------------------------------ aprovado: adicionar à mão
// O Rei do Pântano é descartado e busca a Polimerização no deck, do meu lado ou
// do dele. As funções e a medida da vaga são as do jogo (`efeitostela.js`, `mao.js`).
const KS = 79109599, POLY = 24094653;
const antesDaBusca = () => ({ lp: [8000, 8000], vez: 0, fase: 4, turno: 3, mao: [EL, KS, CG, MF], dele: 4, deck: [30, 30], gy: [[], []],
  m: [[null, null, { id: DM, atk: 2500, def: 2100 }, null, null], [null, null, { id: SK, atk: 2500, def: 1200 }, null, null]], s: [[null, null, null, null, null], [null, null, null, null, null]] });
/** A vaga `i` da mão, pela mesma conta do duelo. */
const vaga = (minha, i) => vagaDaMao(el((minha ? 'h' : 'o') + i));
/** O descarte de hoje: o `flyGhost` do duelo, 300 ms até o Cemitério, encolhendo para caber nele. */
async function aoCemiterio(de, arte, gy) {
  const g = document.createElement('div');
  g.className = 'ghost';
  g.style.cssText = `position:absolute;left:${de.left}px;top:${de.top}px;width:${de.width}px;height:${de.height}px`;
  g.innerHTML = `<img src="${arte}" alt="">`;
  fx().append(g);
  const dx = gy.left + gy.width / 2 - (de.left + de.width / 2), dy = gy.top + gy.height / 2 - (de.top + de.height / 2);
  await g.animate([{ transform: 'none' }, { transform: `translate(${dx}px,${dy}px) scale(.55)` }], { duration: 300, easing: 'ease-in-out', fill: 'both' }).finished.catch(() => {});
  g.remove();
}

window.prepararBusca = () => { fx().replaceChildren(); S = antesDaBusca(); desenha(); };

// ------------------------------------------------------------------ em andamento: a invocação com onda
// Um monstro sai da mão para a zona do meio, com a invocação de hoje (`hoje`) ou
// com uma das ondas da proposta (`invocarComOnda`), com ou sem os feixes. O
// monstro é o de cada atributo (o mesmo do ataque), para ver a cor dos feixes.
// A mesa tem cartas em volta da zona do meio, dos dois lados: é nelas que o
// TREMOR aparece (`peso`: `tremor` e `pesado`).
const antesDaOnda = () => ({ lp: [8000, 8000], vez: 0, fase: 4, turno: 3, mao: [MF, CG], dele: 4, deck: [30, 30], gy: [[MR], [SA]],
  m: [[{ id: DM, atk: 2500, def: 2100 }, { id: EL, atk: 800, def: 2000, defesa: 1 }, null, { virada: 1, defesa: 1 }, null], [null, { virada: 1, defesa: 1 }, { id: SK, atk: 2500, def: 1200 }, null, { id: CG, atk: 1400, def: 1200 }]],
  s: [[null, { virada: 1 }, null, { virada: 1 }, null], [{ virada: 1 }, null, { virada: 1 }, null, null]] });
/** As cartas que se mexem: toda ZONA com carta, menos a de `destino`. A mão e as pilhas (Deck, Cemitério, banidas, Extra) ficam paradas — pedido do dono. */
const vizinhasDe = (destino) => [...document.querySelectorAll('.zone')].filter((z) => z.dataset.z !== destino && z.children.length > 0);
const OBELISCO = MONSTRO.divino[0];
window.prepararOnda = ({ elemento = 'terra', sequencia = false, deus = false } = {}) => { fx().replaceChildren(); S = antesDaOnda(); S.mao = deus ? [MF, OBELISCO, KS] : sequencia ? [MF, CG, DM] : [MF, MONSTRO[elemento][0]]; desenha(); };
/** Um monstro da mão para a zona do meio. */
async function invocaNaOnda(id, atk, def, o) {
  const z = 'h' + S.mao.indexOf(id), de = ret(z); some(z);
  const base = { de, para: ret('m02'), arte: ART(id), mesa: mesa(), aoTocar: som() };
  if (o.onda === 'hoje') await invocar(fx(), base); else await invocarComOnda(fx(), { ...base, ...o, vizinhas: vizinhasDe('m02') });
  S.m[0][2] = { id, atk, def }; tira(id); desenha();
}
window.invocarOnda = async ({ elemento = 'terra', ...o }) => { const [id, atk, def] = MONSTRO[elemento]; await invocaNaOnda(id, atk, def, o); await pausa(900); };
/** O nível 4 entra leve; depois ele é TRIBUTADO e o Mago Negro (nível 7) entra com o peso escolhido. */
window.sequenciaTributo = async ({ peso, ...o }) => {
  const diz = parent.passoOnda;
  diz('leve'); await invocaNaOnda(CG, 1400, 1200, { ...o, elemento: 'terra', peso: 'leve' }); await pausa(900);
  diz('tributo'); { const r = ret('m02'); S.m[0][2] = null; desenha(); await aoCemiterio(r, ART(CG), ret('g0')); S.gy[0].push(CG); desenha(); } await pausa(300);
  diz('forte'); await invocaNaOnda(DM, 2500, 2100, { ...o, elemento: 'trevas', peso }); await pausa(900);
  diz('');
};
/** Os três monstros da minha mesa são TRIBUTADOS e o Obelisco desce, com o peso escolhido e o aro dos Deuses. */
window.sequenciaDeus = async ({ peso, ...o }) => {
  const diz = parent.passoOnda;
  diz('tributos');
  for (const i of [0, 1, 3]) {
    const r = ret('m0' + i), c = S.m[0][i]; S.m[0][i] = null; desenha();
    await aoCemiterio(r, c.virada ? 'assets/back_card.png' : ART(c.id), ret('g0')); S.gy[0].push(c.id ?? CG); desenha(); await pausa(120);
  }
  await pausa(250);
  diz('deus'); await invocaNaOnda(OBELISCO, 4000, 4000, { ...o, elemento: 'divino', peso }); await pausa(1200);
  diz('');
};

// ------------------------------------------------------------------ em andamento: o alvo
// O Monster Reborn toma como alvo um monstro dentro de um Cemitério (o meu ou o
// dele), o alvo sai da pilha e se mostra aos dois, e renasce. O Dust Tornado toma
// como alvo uma carta baixada do outro lado e a destrói. O alvo do Cemitério NÃO
// é o do topo da pilha de propósito: a carta sai de dentro dela.
const REBORN = MR, TORNADO = 60082869, BE = 89631139;
const DO_CEMITERIO = { 0: [DM, 2500, 2100, 'trevas'], 1: [BE, 3000, 2500, 'luz'] };
const antesDoAlvo = () => ({ lp: [6100, 5400], vez: 0, fase: 4, turno: 5, mao: [EL, REBORN, TORNADO, MF], dele: 4, deck: [27, 26], gy: [[DM, CG], [BE, SA]],
  m: [[null, { id: CG, atk: 1400, def: 1200 }, null, null, null], [null, { virada: 1, defesa: 1 }, { id: SK, atk: 2500, def: 1200 }, null, null]],
  s: [[null, null, null, { virada: 1 }, null], [null, { virada: 1 }, null, null, null]] });
window.prepararAlvo = () => { fx().replaceChildren(); S = antesDoAlvo(); desenha(); };

/** A carta da MÃO de `quem` ativa e fica na zona de magia `zona`. */
async function ativaDaMao(minha, id, zona) {
  const z = minha ? 'h' + S.mao.indexOf(id) : 'o1';
  some(z);
  await ativar(fx(), ret(z), { arte: ART(id), origem: 'mao', minha, segura: minha ? 380 : 160, para: ret(zona), aoTocar: som() });
  if (minha) tira(id); else S.dele--;
  S.s[minha ? 0 : 1][2] = { id }; desenha();
}

/** `quem`: 'eu' ou 'ele'; `de`: o Cemitério do alvo (0 o meu, 1 o dele); `como`: 'renascer' ou 'deck'. */
window.alvoReborn = async ({ quem, de: gy, como, feixes, peso = 'tremor' }) => {
  const minha = quem === 'eu', p = minha ? 0 : 1, diz = parent.passoAlvo, [id, atk, def, elemento] = DO_CEMITERIO[gy], zona = `s${p}2`;
  diz('ativar');
  await ativaDaMao(minha, REBORN, zona); await pausa(200);
  diz('alvo');
  const mira = await mirar(fx(), { de: ret(zona), alvo: ret('g' + gy), aoTocar: som() });
  await pausa(380);
  const pilha = ret('g' + gy), palco = uniao([$('#opp-field').getBoundingClientRect(), $('#you-field').getBoundingClientRect()]);
  S.gy[gy].splice(S.gy[gy].indexOf(id), 1); desenha();
  await reviverAlvo(fx(), { de: pilha, para: ret(minha ? 'm02' : 'm13'), palco, arte: ART(id), mira, como, feixes, elemento, peso, vizinhas: vizinhasDe(minha ? 'm02' : 'm13'), mesa: mesa(), aoTocar: som(), aoPasso: diz });
  S.m[p][minha ? 2 : 3] = { id, atk, def }; desenha(); await pausa(350);
  diz('cemiterio');
  const r = ret(zona); S.s[p][2] = null; desenha();
  await aoCemiterio(r, ART(REBORN), ret('g' + p)); S.gy[p].push(REBORN); desenha();
  diz('');
};

/** O Dust Tornado de `quem` destrói a carta baixada do outro lado. */
window.alvoTornado = async ({ quem }) => {
  const minha = quem === 'eu', p = minha ? 0 : 1, o = 1 - p, diz = parent.passoAlvo, zona = `s${p}2`, alvo = minha ? 's11' : 's03';
  diz('ativar');
  await ativaDaMao(minha, TORNADO, zona); await pausa(200);
  diz('alvo');
  const mira = await mirar(fx(), { de: ret(zona), alvo: ret(alvo), aoTocar: som() });
  await pausa(700);
  diz('destruir');
  const r = ret(alvo); mira.soltar(); some(alvo);
  await destruir(fx(), r, { arte: null, estilo: 'rachada', gy: ret('g' + o), mesa: mesa(), aoTocar: som() });
  S.s[o][minha ? 1 : 3] = null; S.gy[o].push(MF); desenha(); await pausa(250);
  diz('cemiterio');
  const z = ret(zona); S.s[p][2] = null; desenha();
  await aoCemiterio(z, ART(TORNADO), ret('g' + p)); S.gy[p].push(TORNADO); desenha();
  diz('');
};

/** A cena inteira. `quem`: 'eu' ou 'ele'. */
window.buscar = async ({ quem }) => {
  const minha = quem === 'eu', p = minha ? 0 : 1, pre = minha ? 'h' : 'o', diz = parent.passoBusca, toca = som(minha ? 1 : 0.6);
  // 1. o Rei do Pântano ativa da mão e é descartado (os dois, como hoje)
  diz('ativar');
  const z = minha ? 'h' + S.mao.indexOf(KS) : 'o1', r = ret(z);
  some(z);
  await ativar(fx(), r, { arte: ART(KS), origem: 'mao', minha, segura: minha ? 380 : 160, aoTocar: som() });
  diz('descartar');
  if (minha) tira(KS); else S.dele--;
  desenha();
  await aoCemiterio(r, ART(KS), ret('g' + p));
  S.gy[p].push(KS); desenha(); await pausa(250);
  // 2. a busca: a vaga nova já existe na mão, escondida até a carta chegar
  diz('sair');
  if (minha) S.mao.push(POLY); else S.dele++;
  S.deck[p]--; desenha();
  const n = minha ? S.mao.length : S.dele, nova = pre + (n - 1), v = vaga(minha, n - 1);
  some(nova);
  const palco = uniao([$('#opp-field').getBoundingClientRect(), $('#you-field').getBoundingClientRect()]);
  await entrarNaMao(fx(), { de: ret('d' + p), para: v.r, angulo: v.angulo, palco, arte: ART(POLY), virada: true, minha,
    aoTocar: (s) => { if (s === 'levantar') diz('revelar'); toca(s); }, aoFim: () => el(nova).classList.remove('no-ar') });
  diz('entrar'); await pausa(280);
  // 3. a mão embaralha
  diz('embaralhar');
  const vagas = [...Array(n).keys()].map((i) => ({ ...vaga(minha, i), arte: minha ? ART(S.mao[i]) : null })), ordem = ordemNova(n);
  for (let i = 0; i < n; i++) some(pre + i);
  await embaralharMao(fx(), { cartas: vagas, ordem, minha, aoTocar: toca, aoFim: () => { if (minha) S.mao = reordenar(S.mao, ordem); desenha(); } });
  diz('');
};

// ------------------------------------------------------------------ aprovado: duas cartas de uma vez
// A Dark Factory of Mass Production traz DOIS Monstros Normais do Cemitério para
// a mão. É o que o duelo faz com uma FILA de entradas (`mostrarEntradaNaMao`):
// cada carta se mostra segurando menos (380 ms, contra 650 da carta sozinha), sem
// pausa entre elas, e a mão embaralha UMA vez, depois da última. Só então a magia
// vai para o Cemitério, que é o `move` seguinte e fecha a fila.
const FAB = 90928333;
const antesDaFabrica = () => ({ ...antesDaBusca(), mao: [EL, FAB, MF, KS], gy: [[CG, BSG], [SK, CG]] });

window.prepararFabrica = () => { fx().replaceChildren(); S = antesDaFabrica(); desenha(); };

/** A cena inteira. `quem`: 'eu' ou 'ele'. */
window.fabrica = async ({ quem }) => {
  const minha = quem === 'eu', p = minha ? 0 : 1, pre = minha ? 'h' : 'o', diz = parent.passoBusca, toca = som(minha ? 1 : 0.6);
  // 1. a Dark Factory ativa da mão e fica na zona de magia enquanto resolve
  diz('ativar');
  const z = minha ? 'h' + S.mao.indexOf(FAB) : 'o1', zona = `s${p}2`;
  some(z);
  await ativar(fx(), ret(z), { arte: ART(FAB), origem: 'mao', minha, para: ret(zona), aoTocar: som() });
  if (minha) tira(FAB); else S.dele--;
  S.s[p][2] = { id: FAB }; desenha(); await pausa(350);
  // 2. as duas saem do Cemitério, a de cima primeiro, uma atrás da outra
  const palco = uniao([$('#opp-field').getBoundingClientRect(), $('#you-field').getBoundingClientRect()]);
  for (let k = 1; k <= 2; k++) {
    diz('carta' + k);
    const de = ret('g' + p), id = S.gy[p].pop();
    if (minha) S.mao.push(id); else S.dele++;
    desenha();
    const n = minha ? S.mao.length : S.dele, nova = pre + (n - 1), v = vaga(minha, n - 1);
    some(nova);
    await entrarNaMao(fx(), { de, para: v.r, angulo: v.angulo, palco, arte: ART(id), minha, segura: 380, aoTocar: toca,
      aoFim: () => el(nova).classList.remove('no-ar') });
  }
  // 3. a mão embaralha, uma vez
  diz('embaralhar');
  const n = minha ? S.mao.length : S.dele, vagas = [...Array(n).keys()].map((i) => ({ ...vaga(minha, i), arte: minha ? ART(S.mao[i]) : null })), ordem = ordemNova(n);
  for (let i = 0; i < n; i++) some(pre + i);
  await embaralharMao(fx(), { cartas: vagas, ordem, minha, aoTocar: toca, aoFim: () => { if (minha) S.mao = reordenar(S.mao, ordem); desenha(); } });
  // 4. a magia resolvida vai para o Cemitério
  diz('cemiterio');
  const r = ret(zona);
  S.s[p][2] = null; desenha();
  await aoCemiterio(r, ART(FAB), ret('g' + p));
  S.gy[p].push(FAB); desenha();
  diz('');
};

addEventListener('load', () => { S = comeco(); desenha(); for (const id of [CG, MR, MF, EL, SK, SA, SW, DM, MEB, BSG, KS, POLY, FAB, ...Object.values(MONSTRO).map((m) => m[0])]) new Image().src = ART(id); });

// ------------------------------------------------------------------ a carta contínua agindo (em andamento)
// Eu ativo a Rain of Mercy (os dois ganham 1000) com a Bad Reaction to Simochi
// aberta. O ganho de quem está do outro lado da Simochi vira dano, e ela acende.
// A ordem é a do script da Rain of Mercy: `Recover(tp)` primeiro, depois
// `Recover(1-tp)` — o meu ganho, depois o dele.
const RAIN = 66719324, SIMOCHI = 40633297;
const antesDaSimochi = (dono) => ({ lp: [6100, 5400], vez: 0, fase: 4, turno: 5, mao: [EL, RAIN, MF], dele: 4, deck: [27, 26], gy: [[CG], [SA]],
  m: [[null, { id: CG, atk: 1400, def: 1200 }, null, null, null], [null, null, { id: SK, atk: 2500, def: 1200 }, null, null]],
  s: [[null, null, null, dono === 'eu' ? { id: SIMOCHI } : null, null], [null, dono === 'ele' ? { id: SIMOCHI } : null, null, null, null]] });
window.prepararSimochi = ({ dono = 'eu' } = {}) => { fx().replaceChildren(); S = antesDaSimochi(dono); desenha(); };
const caixaDosLp = (p) => $('#hud-p' + p).getBoundingClientRect();
const mudaLp = (p, d) => { S.lp[p] += d; desenha(); pulsarLp(p, d); };

/** `dono`: de quem é a Simochi ('eu' ou 'ele'); `numero`: 'vira' (a cura vira dano) ou 'direto' (o dano chega pronto). */
window.simochi = async ({ dono = 'eu', numero = 'vira' }) => {
  const diz = parent.passoSimochi, zs = dono === 'eu' ? 's03' : 's11', afetado = dono === 'eu' ? 1 : 0;
  diz('ativar');
  await ativaDaMao(true, RAIN, 's02'); await pausa(300);
  for (const p of [0, 1]) {
    if (p !== afetado) { diz('cura'); await voarNumeroLp(p, 1000); mudaLp(p, 1000); await pausa(300); continue; }
    diz('simochi');
    const r = ret(zs), acende = () => { some(zs); return ativar(fx(), r, { arte: ART(SIMOCHI), origem: 'campo', minha: dono === 'eu', aoTocar: som() }).finally(() => el(zs).classList.remove('no-ar')); };
    if (numero === 'vira') {
      const n = numeroQueVira(fx(), { valor: 1000, para: caixaDosLp(p) });
      await n.aparece; await pausa(150);
      const carta = acende();
      await pausa(300); await n.virar();
      await carta; await n.voar();
    } else {
      await acende();
      await voarNumeroLp(p, -1000);
    }
    mudaLp(p, -1000); await pausa(300);
  }
  diz('cemiterio');
  const z = ret('s02'); S.s[0][2] = null; desenha();
  await aoCemiterio(z, ART(RAIN), ret('g0')); S.gy[0].push(RAIN); desenha();
  diz('');
};

// ------------------------------------------------------------------ o drop do NPC (aprovado)
// Eu venço com um ataque direto do Mago Negro, a tela de vitória abre e as cartas
// do drop CHEGAM viradas (`chegarDrop`, de `web/js/efeitostela.js`) na grade de
// verdade do fim de duelo (`montarRevelacao` em `#end-drops`, com a
// `revelacao.css`). O texto da caixa imita o `mostrarFimDuelo`; a chegada e a
// virada com som imitam `renderDrops` e `chegadaDoDrop` (duel.html).
const MAGO = 46986414;
const DROPS = {
  ur: [[91152256, 'N'], [83764718, 'R'], [89631139, 'UR', true], [40640057, 'N', true]],
  comum: [[15025844, 'N'], [32274490, 'N', true], [55144522, 'R']],
};
const NOMES_DO_DROP = { 91152256: 'Celtic Guardian', 83764718: 'Monster Reborn', 89631139: 'Blue-Eyes White Dragon', 40640057: 'Kuriboh', 15025844: 'Mystical Elf', 32274490: 'Skull Servant', 55144522: 'Pot of Greed' };
const antesDoDrop = () => ({ lp: [3100, 900], vez: 0, fase: 8, turno: 9, mao: [MF, EL], dele: 3, deck: [21, 19], gy: [[CG], [SK]],
  m: [[null, null, { id: MAGO, atk: 2500, def: 2100 }, null, null], [null, null, null, null, null]],
  s: [[null, null, null, null, null], [null, null, null, null, null]] });
let camadaDoDrop = null, rodadaDoDrop = 0;
window.prepararDrop = () => {
  rodadaDoDrop++;
  if (!camadaDoDrop) {
    camadaDoDrop = document.createElement('div');
    camadaDoDrop.style.cssText = 'position:fixed;inset:0;z-index:95;pointer-events:none;overflow:hidden';
    document.body.append(camadaDoDrop);
  }
  camadaDoDrop.replaceChildren(); fx().replaceChildren();
  $('#end-overlay').hidden = true; $('#end-overlay').getAnimations().forEach((a) => a.cancel());
  $('#end-drops').replaceChildren(); $('#end-pular').hidden = true;
  S = antesDoDrop(); desenha();
};

/** `veio`: 'ur' (4 cartas, com uma UR) ou 'comum' (3, nada raro). */
window.drop = async ({ veio = 'ur' }) => {
  window.prepararDrop();
  const vez = rodadaDoDrop, diz = parent.passoDrop, vale = () => vez === rodadaDoDrop;
  await pausa(300); if (!vale()) return;
  diz('vence');
  { const de = ret('m02'), r = caixaDosLp(1); some('m02');
    await golpear(fx(), { de, alvo: { left: r.left, top: r.top, width: r.width, height: r.height }, arte: ART(MAGO), elemento: 'trevas', mesa: mesa(), aoTocar: som() });
    el('m02')?.classList.remove('no-ar'); }
  if (!vale()) return;
  await voarNumeroLp(1, -2500); S.lp[1] = 0; desenha(); pulsarLp(1, -2500);
  await pausa(800); if (!vale()) return;

  diz('fim');
  const itens = DROPS[veio].map(([id, raridade, nova]) => ({ id, raridade, nova: !!nova }));
  const novas = itens.filter((x) => x.nova).length;
  document.querySelector('#end-overlay .end-box').classList.remove('lose');
  $('#end-emoji').textContent = '🏆'; $('#end-title').textContent = 'Você venceu!';
  $('#end-sub').innerHTML = `LP — você ${S.lp[0]} · oponente 0<br><b style="color:var(--gold)">+100 DP</b> e <b style="color:var(--gold)">${itens.length} carta(s)</b> na Coleção`
    + (novas ? ` <b style="color:#ff8a7a">(${novas} nova(s))</b>` : '') + ' — vire para ver:';
  $('#end-icone').hidden = true; $('#end-again').hidden = false;
  const caixa = $('#end-drops'), pular = $('#end-pular'), saidas = (v) => { $('#end-home').disabled = $('#end-again').disabled = !v; };
  const raridades = itens.map((x) => x.raridade);
  const virada = viradasComSom(camadaDoDrop, { botoes: () => rev.botoes, raridades, aoTocar: som() });
  const rev = montarRevelacao(caixa, itens, {
    nomeDe: (id) => NOMES_DO_DROP[id] ?? String(id), arte: ART, colunas: 7,
    aoAbrir: (i) => virada.aoAbrir(i),
    aoTerminar: () => { pular.hidden = true; saidas(true); },
  });
  const botoes = rev.botoes, mostrar = (b, sim) => { b.style.opacity = sim ? '' : '0'; b.style.pointerEvents = sim ? '' : 'none'; };
  botoes.forEach((b, i) => { mostrar(b, false); marcarVersoRaro(b, raridades[i]); });
  pular.hidden = true; saidas(false);
  pular.onclick = () => virada.emLote(() => rev.revelarTudo());
  $('#end-overlay').hidden = false;
  $('#end-overlay').animate([{ opacity: 0 }, { opacity: 1 }], 320);
  await pausa(350); if (!vale()) return;

  diz('saem');
  await chegarDrop(camadaDoDrop, {
    de: $('#hud-p1').getBoundingClientRect(),
    vagas: botoes.map((b) => b.getBoundingClientRect()),
    raridades, aoTocar: som(),
    aoPousar: (i) => { if (vale()) mostrar(botoes[i], true); },
  });
  if (!vale()) return;
  if (!rev.todasAbertas()) pular.hidden = false;
  diz('vira');
};

// ------------------------------------------------------------------ aprovado: a carta virando e mudando de posição
// `virarCarta`, de `web/js/efeitostela.js`, na zona de verdade da mesa.
// Cada caso começa da mesma mesa: o meu Celtic Guardian em ataque, o meu Mystical
// Elf virado em defesa, e do lado dele o Kuriboh virado e o Summoned Skull.
const KURIBOH = 40640057;
const CASOS_VIRADA = {
  flip: { z: 'm02', p: 0, i: 2, depois: { id: EL, atk: 800, def: 2000 } },
  atacada: { z: 'm11', p: 1, i: 1, depois: { id: KURIBOH, atk: 300, def: 200, defesa: 1 } },
  defesa: { z: 'm00', p: 0, i: 0, depois: { id: CG, atk: 1400, def: 1200, defesa: 1 } },
  ataque: { z: 'm00', p: 0, i: 0, antes: { id: CG, atk: 1400, def: 1200, defesa: 1 }, depois: { id: CG, atk: 1400, def: 1200 } },
  baixo: { z: 'm00', p: 0, i: 0, depois: { id: CG, virada: 1, defesa: 1 } },
};
let rodadaDaVirada = 0;
window.prepararVirada = (caso = 'flip') => {
  rodadaDaVirada++;
  fx().replaceChildren();
  S = comeco();
  S.m = [[{ id: CG, atk: 1400, def: 1200 }, null, { id: EL, virada: 1, defesa: 1 }, null, null], [null, { id: KURIBOH, virada: 1, defesa: 1 }, { id: SK, atk: 2500, def: 1200 }, null, null]];
  const c = CASOS_VIRADA[caso];
  if (c?.antes) S.m[c.p][c.i] = c.antes;
  desenha();
};
window.virada = async ({ caso = 'flip', estilo = 'levanta' }) => {
  window.prepararVirada(caso);
  const vez = rodadaDaVirada, c = CASOS_VIRADA[caso], antes = S.m[c.p][c.i];
  await pausa(450); if (vez !== rodadaDaVirada) return;
  await virarCarta(el(c.z), {
    antes: { virada: !!antes.virada, deitada: !!antes.defesa },
    depois: { virada: !!c.depois.virada, deitada: !!c.depois.defesa },
    arte: ART(c.depois.id), estilo, aoTocar: som(),
  });
  if (vez !== rodadaDaVirada) return;
  S.m[c.p][c.i] = c.depois; desenha();
};

// ------------------------------------------------------------------ aprovado: jogar a carta com as escolhas ao lado dela
// Arrastar uma carta da mão até a zona (ou só tocar nela) e escolher ali mesmo,
// com `escolhasNaCarta` (`web/js/efeitostela.js`). As cartas e o que
// cada uma pode fazer são de mentira; quem diz isso no jogo é o motor.
const FOREST = 87430998;
const NA_MAO = {
  [CG]: { tipo: 'monstro', atk: 1400, def: 1200, nome: 'Celtic Guardian', linha: '★4 · Guerreiro · ATK 1400 / DEF 1200', texto: 'Um elfo que domina a espada e protege os seus.' },
  [EL]: { tipo: 'monstro', atk: 800, def: 2000, nome: 'Mystical Elf', linha: '★4 · Mago · ATK 800 / DEF 2000', texto: 'Uma elfa delicada que guarda o campo com orações.' },
  [MF]: { tipo: 'armadilha', nome: 'Mirror Force', linha: 'Armadilha Normal', texto: 'Quando um monstro do adversário declarar um ataque: destrua todos os monstros dele em Posição de Ataque.' },
  [FOREST]: { tipo: 'campo', nome: 'Forest', linha: 'Magia de Campo', texto: 'Todos os monstros Inseto, Besta, Planta e Besta-Guerreira ganham 200 de ATK/DEF.' },
};
const ACOES = { monstro: [['Invocar', '⚔', 'invocar'], ['Baixar', '▼', 'baixar']], armadilha: [['Baixar', '▼', 'baixar']], campo: [['Ativar', '✦', 'ativar'], ['Baixar', '▼', 'baixar']] };
const vagasDe = (tipo) => (tipo === 'campo' ? (S.campo ? [] : ['f0']) : [0, 1, 2, 3, 4].filter((i) => !(tipo === 'monstro' ? S.m : S.s)[0][i]).map((i) => `${tipo === 'monstro' ? 'm' : 's'}0${i}`));
let jogando = null, maoLigada = false;

window.prepararJogar = () => {
  jogando?.desfaz(); jogando = null;
  fx().replaceChildren();
  S = comeco(); S.mao = [CG, MF, EL, FOREST]; S.campo = 0;
  desenha();
  parent.passoJogar?.('');
  if (maoLigada) return;
  maoLigada = true;
  const mao = $('#hand-you');
  mao.style.touchAction = 'none';
  mao.addEventListener('contextmenu', (e) => e.preventDefault());
  mao.addEventListener('pointerdown', (e) => {
    const cartaEl = e.target.closest('.card'); if (!cartaEl || jogando) return;
    e.preventDefault();
    pegar(cartaEl, e);
  });
};

/** Uma carta pega da mão: o fantasma segue o dedo (um pouco ACIMA dele), as vagas acendem. */
function pegar(cartaEl, e0) {
  const i = Number(cartaEl.dataset.z.slice(1)), id = S.mao[i], info = NA_MAO[id], vagas = vagasDe(info.tipo);
  const rz = ret('m00'), w = rz.width * 1.15, h = rz.height * 1.15, rm = cartaEl.getBoundingClientRect();
  const fantasma = document.createElement('div');
  fantasma.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:75;pointer-events:none;border-radius:3px;box-shadow:0 10px 26px #000c;background:url('${ART(id)}') center/cover`;
  const poe = (cx, cy, esc = 1) => { fantasma.style.transform = `translate(${cx - w / 2}px,${cy - h / 2}px) scale(${esc})`; };
  poe(rm.left + rm.width / 2, rm.top + rm.height / 2);
  document.body.append(fantasma);
  const acende = (z, forte) => { const zEl = el(z); if (zEl) zEl.style.boxShadow = forte ? '0 0 0 3px #ffd36e, 0 0 18px #ffd36e' : 'inset 0 0 0 2px #5fd0c8'; };
  const apaga = () => vagas.forEach((z) => { const zEl = el(z); if (zEl) zEl.style.boxShadow = ''; });
  let alvo = null, andou = false;
  const desfaz = () => { apaga(); fantasma.remove(); cartaEl.style.visibility = ''; jogando = null; };
  jogando = { desfaz };
  const zonaSob = (x, y) => document.elementsFromPoint(x, y).map((n) => n.closest?.('[data-z]')?.dataset.z).find((z) => vagas.includes(z)) ?? null;
  const move = (e) => {
    if (!andou && Math.hypot(e.clientX - e0.clientX, e.clientY - e0.clientY) < 8) return;   // a tremida de um toque
    if (!andou) { andou = true; cartaEl.style.visibility = 'hidden'; vagas.forEach((z) => acende(z)); parent.passoJogar?.('arrasta'); }
    const cy = e.clientY - h * 0.55;   // a carta vai acima do dedo, e quem acende é a zona embaixo da CARTA
    poe(e.clientX, cy, 1);
    const z = zonaSob(e.clientX, cy);
    if (z !== alvo) { if (alvo) acende(alvo); alvo = z; if (z) acende(z, true); }
  };
  const solta = (e) => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', solta); removeEventListener('pointercancel', solta);
    const subiu = e0.clientY - e.clientY > 70;
    // Soltou em cima de uma vaga: a carta assenta nela. Subiu para o campo sem
    // vaga embaixo: fica flutuando ali (como no vídeo). Só tocou: ergue-se da mão.
    const z = andou ? alvo : null;
    let r;
    if (z) { const rv = ret(z); r = { left: rv.left + rv.width / 2 - w / 2, top: rv.top + rv.height / 2 - h / 2, width: w, height: h }; }
    else if (andou && subiu) { const rv = ret('m02'); r = { left: rv.left + rv.width / 2 - w / 2, top: rv.top + rv.height + 6, width: w, height: h }; }
    else if (!andou) { cartaEl.style.visibility = 'hidden'; r = { left: rm.left + rm.width / 2 - w * 0.65, top: rm.top - h * 1.3 - 10, width: w * 1.3, height: h * 1.3 }; }
    else { desfaz(); parent.passoJogar?.(''); return; }   // soltou de volta na mão
    const esc = r.width / w;
    poe(r.left + r.width / 2, r.top + r.height / 2, esc);
    fantasma.style.transition = 'transform .16s ease-out';
    if (alvo) { apaga(); acende(z || alvo, true); }
    parent.passoJogar?.('escolhe');
    escolhasNaCarta(fx(), {
      carta: r,
      detalhe: info,
      acoes: [...ACOES[info.tipo].map(([rotulo, icone, modo]) => ({ rotulo, icone, faz: () => jogar(i, id, info, modo, z ?? vagas[0], desfaz) })),
        { rotulo: 'Detalhes', icone: '🔍', fica: true, faz: () => verDetalhes(id, info) }],
      aoFechar: () => { desfaz(); parent.passoJogar?.(''); },
    });
  };
  addEventListener('pointermove', move); addEventListener('pointerup', solta); addEventListener('pointercancel', solta);
}

/** [Detalhes]: a carta grande e o texto por cima de tudo; tocar em qualquer lugar fecha e volta às escolhas. No jogo é a janela de detalhes de sempre (`carddetail.js`). */
function verDetalhes(id, info) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:90;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:18px;background:#000d';
  const img = document.createElement('img'); img.src = ART(id); img.alt = ''; img.style.cssText = 'width:min(70vw,300px);border-radius:6px;box-shadow:0 12px 34px #000';
  const txt = document.createElement('div'); txt.style.cssText = 'max-width:340px;color:#e6f0f0;font:15px/1.4 "Barlow",system-ui,sans-serif;text-align:center';
  for (const [t, css] of [[info.nome, 'font-weight:700;font-size:19px;color:#fff'], [info.linha, 'color:#8fe3da'], [info.texto, 'margin-top:4px']]) { const d = document.createElement('div'); d.style.cssText = css; d.textContent = t; txt.append(d); }
  ov.append(img, txt);
  ov.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); ov.remove(); });
  document.body.append(ov);
  ov.animate([{ opacity: 0 }, { opacity: 1 }], 160);
}

/** A escolha feita: a carta vai para a zona, e a mesa redesenha. */
async function jogar(i, id, info, modo, z, desfaz) {
  if (!z) { desfaz(); return; }
  const n = Number(z.slice(2));
  if (info.tipo === 'monstro') {
    S.m[0][n] = modo === 'invocar' ? { id, atk: info.atk, def: info.def } : { id, virada: 1, defesa: 1 };
    som()(modo === 'invocar' ? 'invocacao-pancada' : 'comprar');
  } else if (info.tipo === 'campo') { S.campo = id; S.campoVirado = modo === 'baixar'; som()(modo === 'baixar' ? 'comprar' : 'ativar'); }
  else { S.s[0][n] = { id, virada: 1 }; som()('comprar'); }
  S.mao.splice(i, 1);
  desfaz(); desenha();
  parent.passoJogar?.('joga');
}

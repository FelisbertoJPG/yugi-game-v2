// O turno de exemplo da bancada das animações: roda dentro do celular de
// `animacoes.html`, com o CSS, a marcação e as funções de animação do duelo. As
// cartas e a ordem das jogadas são de mentira; o resto é o jogo.
/* global anguloDoLeque, LEQUE_DELE, ordemDasPilhas, nomeDaFase, golpear, ativar, destruir, invocar, comprar */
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
  $('#mid').innerHTML = `<div class="zone fz campo-meu"></div><div class="fases-retrato"><span class="fr-turno">Turno ${S.turno}</span><span class="fr-fase">${nomeDaFase(S.fase)}</span></div><div class="zone fz campo-dele"></div>`;
  $('#hand-you').innerHTML = S.mao.map((id, i) => `<div class="card" data-z="h${i}" style="--a:${anguloDoLeque(i, S.mao.length)}deg;--z:${i}"><img src="${ART(id)}" alt=""></div>`).join('');
  $('#hand-opp').innerHTML = Array.from({ length: S.dele }, (_, i) => `<div class="card" style="--a:${-anguloDoLeque(i, S.dele, LEQUE_DELE)}deg"><div class="back"></div></div>`).join('');
}
const el = (z) => $(`[data-z="${z}"]`);
const ret = (z) => { const e = el(z), r = e.getBoundingClientRect(); if (!z.startsWith('h')) return { left: r.left, top: r.top, width: r.width, height: r.height }; const w = e.offsetWidth, h = e.offsetHeight; return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h }; };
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
addEventListener('load', () => { S = comeco(); desenha(); for (const id of [CG, MR, MF, EL, SK, SA, ...Object.values(MONSTRO).map((m) => m[0])]) new Image().src = ART(id); });

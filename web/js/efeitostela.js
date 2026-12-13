/**
 * AS ANIMAÇÕES DAS CARTAS — comprar, invocar, atacar, ativar e ser destruída
 * (12/12/2026, as que o dono escolheu em `sons.html`), entrar na mão e
 * embaralhar, e as Espadas da Luz Reveladora (13/12/2026, aprovadas na bancada
 * `animacoes.html`).
 *
 * Cada uma recebe a CAMADA onde desenhar (no duelo o `#fx`; na Loja e no Deck
 * Builder o palco da prévia), retângulos em pixels dessa camada e a arte. Nenhuma
 * sabe de duelo, de som ou de quem está jogando: o som sai por `aoTocar`, no
 * instante em que tem de soar. É o que faz a prévia da Loja ser a MESMA animação
 * que se compra.
 *
 * As medidas foram desenhadas para uma carta de 84px; `k` acerta o resto.
 * As peças saem do documento sozinhas no fim, inclusive se algo falhar no meio.
 */
import { acender, CORES } from './elementos.js';

const VERSO = 'assets/back_card.png';   // pela PÁGINA, que mora sempre em `web/`
const acaso = (a, b) => a + Math.random() * (b - a);
export const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const anda = (el, quadros, o) => el.animate(quadros, { fill: 'both', easing: 'ease-out', ...(typeof o === 'number' ? { duration: o } : o) }).finished.catch(() => {});
const centro = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

function caixa(pai, css, html = '') {
  const e = document.createElement('div');
  e.className = 'efx';
  e.style.cssText = css;
  e.innerHTML = html;
  pai.append(e);
  return e;
}
const noLugar = (r) => `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;

/** A carta de pé no lugar `r`, com frente e verso. `arte` vazia = só o verso. */
function carta(pai, r, arte, { virada = false, deitada = false } = {}) {
  const e = caixa(pai, noLugar(r), '<div class="efx-c"><div class="efx-f"></div><div class="efx-f efx-v"></div></div>');
  const [frente, verso] = e.firstChild.children;
  frente.style.backgroundImage = `url("${arte || VERSO}")`;
  verso.style.backgroundImage = `url("${VERSO}")`;
  e.firstChild.style.transform = `${deitada ? 'rotate(90deg) scale(.82) ' : ''}rotateY(${virada ? 180 : 0}deg)`;
  return e;
}

const treme = (mesa, n) => mesa?.animate([0, n, -n * .7, n * .5, -n * .3, 0].map((v) => ({ translate: `${v}px ${-v * .6}px` })), 230);

// ------------------------------------------------------------------ comprar

/** A carta sai do monte e chega na mão. Com `arte` ela vira no caminho (a minha). */
export async function comprar(camada, { de, para, arte = null, aoTocar = () => {} }) {
  const c = carta(camada, de, arte, { virada: true });
  const a = centro(de), b = centro(para), dx = b.x - a.x, dy = b.y - a.y, s = para.width / de.width;
  aoTocar('comprar');
  if (arte) c.firstChild.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], { duration: 280, fill: 'both' });
  await anda(c, [{ transform: 'none' }, { transform: `translate(${dx * .55}px,${dy * .45}px) scale(${(1 + s) / 2 * 1.14})`, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(${s})` }], { duration: 330, easing: 'cubic-bezier(.3,.7,.3,1)' });
  c.remove();
}

// ------------------------------------------------------------------ invocar

/**
 * A carta sobe e desce na mesa. `estilo`: `mesa` (seca, a padrão), `pancada` (cai
 * do alto, com poeira) ou `energia` (pancada com anéis de luz).
 */
export async function invocar(camada, { de, para, arte = null, estilo = 'mesa', deitada = false, mesa = null, aoTocar = () => {} }) {
  const k = para.width / 84, forte = estilo !== 'mesa', lixo = [];
  const guarda = (css) => { const e = caixa(camada, css); lixo.push(e); return e; };
  const c = carta(camada, para, arte, { deitada });
  const a = centro(de ?? para), b = centro(para), alto = forte ? `translateY(${-17 * k}px) scale(1.42)` : `translateY(${-7 * k}px) scale(1.12)`;
  try {
    await anda(c, [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${de ? de.width / para.width : 1})` }, { transform: alto }], { duration: 230, easing: 'cubic-bezier(.3,.6,.4,1)' });
    if (forte) await espera(60);
    aoTocar(`invocacao-${estilo}`);
    await anda(c, [{ transform: alto }, { transform: 'none' }], { duration: forte ? 75 : 90, easing: 'ease-in' });
    if (!forte) return;
    treme(mesa, 5);
    for (let i = 0; i < 14; i++) {
      const g = i / 14 * 6.28, e = guarda(`left:${b.x}px;top:${b.y + para.height * .42}px;width:${9 * k}px;height:${9 * k}px;border-radius:50%;background:${estilo === 'energia' ? '#ffd25e' : '#b9b2a3'}`);
      anda(e, [{ transform: 'scale(1)', opacity: .8 }, { transform: `translate(${Math.cos(g) * acaso(60, 100) * k}px,${(Math.sin(g) * 24 - 8) * k}px) scale(.2)`, opacity: 0 }], acaso(300, 480));
    }
    if (estilo === 'energia') for (const atraso of [0, 110]) {
      const e = guarda(`${noLugar(para)}border:${3 * k}px solid #ffc21f;border-radius:6px;box-shadow:0 0 ${14 * k}px #ffb700`);
      anda(e, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.7,1.45)', opacity: 0 }], { duration: 480, delay: atraso });
    }
  } finally {
    c.remove();
    setTimeout(() => lixo.forEach((e) => e.remove()), 700);
  }
}

// ------------------------------------------------------------------ atacar

/** Quanto tempo do som do golpe passa até o baque (medido no arquivo). */
const BAQUE = 270;

/**
 * O golpe: a carta LEVANTA, recua na diagonal enquanto o elemento se junta em
 * volta, voa até o alvo, bate e volta. `aoBater` é o instante do impacto; quem
 * chama faz a carta atingida quebrar ali. A promessa termina com ela de volta.
 *
 * Ela encosta no alvo e não para em cima dele: cobrindo a carta atacada, parecia
 * que era a ATACADA que saía voando (o relato "o card alvejado vai pra mão do
 * oponente").
 */
export async function golpear(camada, { de, alvo, arte, elemento = 'luz', mesa = null, aoTocar = () => {}, aoBater = () => {} }) {
  const k = de.width / 84, a = centro(de), b = centro(alvo), dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(dist > 1)) return;                         // sem direção não há golpe, e 0/0 sumiria com a carta
  const ux = (b.x - a.x) / dist, uy = (b.y - a.y) / dist, lado = ux >= 0 ? -1 : 1;
  // recua para trás E para o lado: a diagonal que arma o salto
  const rx = -ux * de.height * .46 + uy * lado * de.width * .42, ry = -uy * de.height * .46 - ux * lado * de.width * .42;
  const corrida = Math.max(dist * .35, dist - de.height * .62), fx = ux * corrida, fy = uy * corrida;
  const sombra = caixa(camada, `${noLugar(de)}z-index:2;border-radius:8px;background:#000;filter:blur(${9 * k}px)`);
  const c = carta(camada, de, arte); c.style.zIndex = 4;
  const [claro, cor] = CORES[elemento] ?? CORES.luz;
  c.firstChild.style.boxShadow = `0 0 ${5 * k}px ${1.5 * k}px ${claro}, 0 0 ${24 * k}px ${7 * k}px ${cor}`;
  const aura = acender(camada, elemento, {
    w: de.width, h: de.height,
    onde: () => { const r = c.getBoundingClientRect(), o = camada.getBoundingClientRect(); return r.width ? { x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height / 2 } : null; },
  });
  aura.forca(1);
  try {
    const armado = `translate(${rx}px,${ry}px) scale(1.3) rotate(${lado * 13}deg)`, armado2 = `translate(${rx * 1.18}px,${ry * 1.18}px) scale(1.34) rotate(${lado * 16}deg)`;
    const bate = `translate(${fx}px,${fy}px) scale(1.14) rotate(${-lado * 7}deg)`;
    anda(sombra, [{ opacity: .15, transform: 'none' }, { opacity: .5, transform: `translate(${rx * .5}px,${ry * .5 + 14 * k}px) scale(.94)` }], 320);
    await anda(c, [{ transform: 'none' }, { transform: armado }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' });
    const voo = 165, pausa = 130;
    setTimeout(() => aoTocar(`golpe-${elemento}`), Math.max(0, pausa + voo - BAQUE));
    await anda(c, [{ transform: armado }, { transform: armado2 }], { duration: pausa, easing: 'ease-in-out' });
    anda(sombra, [{ opacity: .5 }, { opacity: 0 }], voo);
    await anda(c, [{ transform: armado2 }, { transform: bate }], { duration: voo, easing: 'cubic-bezier(.6,0,1,.6)' });
    aura.explode(a.x + ux * (dist - de.height * .18), a.y + uy * (dist - de.height * .18));
    treme(mesa, 8); aoBater();
    aura.forca(.25);
    await anda(c, [{ transform: bate }, { transform: `translate(${fx - ux * 14 * k}px,${fy - uy * 14 * k}px) scale(1.16) rotate(${-lado * 2}deg)` }], 110);
    aura.forca(0);
    await anda(c, [{ transform: `translate(${fx - ux * 14 * k}px,${fy - uy * 14 * k}px) scale(1.16) rotate(${-lado * 2}deg)` }, { transform: 'none' }], { duration: 290, easing: 'cubic-bezier(.4,0,.3,1)' });
  } finally {
    aura.apaga(); c.remove(); sombra.remove();
  }
}

// ------------------------------------------------------------------ ativar

/**
 * A carta que ATIVA um efeito: levanta do lugar com o brilho dourado, chama e
 * volta. `origem` é `campo` (a mesa, e também o Cemitério e as banidas) ou `mao`.
 *
 * Da mão ela também se REVELA: a minha dá a volta completa, mostrando a frente
 * para quem está do outro lado; a dele sobe de costas e vira para mim. Uma carta
 * baixada (`virada`) abre enquanto sobe. Com `para`, ela desce noutro lugar em vez
 * de voltar: a magia que sai da mão direto para a mesa.
 */
export async function ativar(camada, r, { arte, origem = 'campo', minha = true, virada = false, deitada = false, segura = 480, para = null, aoTocar = () => {} }) {
  const k = r.width / 84, mao = origem === 'mao', sobe = (mao ? -r.height * .62 : -r.height * .2) * (mao && !minha ? -1 : 1);
  const sombra = caixa(camada, `${noLugar(r)}z-index:2;border-radius:8px;background:#000;filter:blur(${9 * k}px);opacity:0`);
  const c = carta(camada, r, arte, { deitada }); c.style.zIndex = 4;
  const miolo = c.firstChild, reto = deitada ? 'rotate(90deg) scale(.82) ' : '';
  const halo = document.createElement('div');
  halo.className = 'efx-halo';
  halo.innerHTML = '<i></i><i></i><i></i><b></b>';
  halo.style.setProperty('--k', k);
  miolo.append(halo);
  const alto = `translateY(${sobe}px) scale(${mao ? 1.42 : 1.3})`;
  try {
    aoTocar('ativar');
    if (!mao) anda(sombra, [{ opacity: 0 }, { opacity: .55, transform: `translateY(${10 * k}px) scale(.95)` }], 260);
    const abre = virada || (mao && !minha) ? [180, 0] : mao ? [-360, 0] : null;
    if (abre) miolo.animate(abre.map((g) => ({ transform: `${reto}rotateY(${g}deg)` })), { duration: mao && minha ? 460 : 330, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
    await anda(c, [{ transform: 'none' }, { transform: alto }], { duration: mao ? 400 : 270, easing: 'cubic-bezier(.2,.9,.3,1.15)' });
    await espera(segura);
    halo.classList.add('sai');
    anda(sombra, [{ opacity: .55 }, { opacity: 0 }], 200);
    const a = centro(r), b = centro(para ?? r), volta = `translate(${b.x - a.x}px,${b.y - a.y}px) scale(${(para ?? r).width / r.width})`;
    if (para) setTimeout(() => aoTocar('invocacao-mesa'), 190);
    await anda(c, [{ transform: alto }, { transform: volta }], { duration: para ? 250 : 210, easing: 'ease-in' });
  } finally {
    c.remove(); sombra.remove();
  }
}

// ------------------------------------------------------------------ destruir

/**
 * A carta destruída. `estilo` é um de `DESTRUICOES` (efeitosduelo.js); `gy` é o
 * lugar para onde ela vai, e só a `rachada` (a padrão) faz a viagem à vista: ela
 * racha e segue rachada para o Cemitério. Nas outras não sobra carta para viajar.
 */
export async function destruir(camada, r, { arte, estilo = 'rachada', deitada = false, gy = null, mesa = null, aoTocar = () => {} }) {
  const k = r.width / 84, W = r.width, H = r.height, lixo = [];
  const raiz = caixa(camada, `${noLugar(r)}z-index:5`);
  if (deitada) raiz.style.transform = 'rotate(90deg) scale(.82)';
  // um deslocamento da TELA, nas medidas da carta: deitada, o "para baixo" dela é outro
  const d = (x, y) => (deitada ? `${y / .82}px,${-x / .82}px` : `${x}px,${y}px`);
  const paraCima = deitada ? 'to left' : 'to top';
  const novo = (css, html) => caixa(raiz, css, html);
  const pedaco = (clip) => novo(`inset:0;background:url("${arte || VERSO}") center/100% 100%;clip-path:${clip}`);
  const inteira = () => pedaco('inset(0 round 4px)');
  const solto = (x, y, w, h, css) => novo(`left:${x}px;top:${y}px;width:${w}px;height:${h}px;${css}`);
  const clarao = (cor, ms, raio) => anda(solto(W / 2 - raio, H / 2 - raio, raio * 2, raio * 2, `border-radius:50%;background:radial-gradient(circle,${cor},#fff0 68%)`), [{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], ms);
  aoTocar(`destruicao-${estilo}`);
  try {
    await ({ rachada, estilhaco, queima, corte, explosao, dissolver }[estilo] ?? rachada)();
  } finally {
    raiz.remove(); lixo.forEach((e) => e.remove());
  }

  /** Racha a partir de um ponto, abre as frestas, e vai assim para o Cemitério. */
  async function rachada() {
    const P = [W * acaso(.38, .62), H * acaso(.34, .52)], n = 8, borda = [], meio = [];
    for (let i = 0; i < n; i++) {
      const g = i / n * 6.283 + acaso(-.2, .2), c = Math.cos(g), s = Math.sin(g);
      const t = Math.min(c > 0 ? (W - P[0]) / c : c < 0 ? -P[0] / c : 1e9, s > 0 ? (H - P[1]) / s : s < 0 ? -P[1] / s : 1e9);
      borda.push([P[0] + c * t, P[1] + s * t, g]);
      meio.push([.34, .68].map((q) => [P[0] + c * t * q - s * acaso(-7, 7) * k, P[1] + s * t * q + c * acaso(-7, 7) * k]));
    }
    const cantos = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => [x, y, (Math.atan2(y - P[1], x - P[0]) + 6.283) % 6.283]);
    const px = (l) => `polygon(${l.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
    const cunhas = borda.map((b, i) => {
      const j = (i + 1) % n, f = borda[j], a1 = (b[2] + 6.283) % 6.283, a2 = (f[2] + 6.283) % 6.283;
      const dentro = cantos.filter(([, , g]) => (a1 <= a2 ? g > a1 && g < a2 : g > a1 || g < a2)).sort((p, q) => ((p[2] - a1 + 6.283) % 6.283) - ((q[2] - a1 + 6.283) % 6.283));
      return { p: px([P, ...meio[i], b, ...dentro, f, ...[...meio[j]].reverse()]), g: (a1 + ((a2 - a1 + 6.283) % 6.283) / 2) };
    });
    const c = inteira();
    const tr = borda.map((b, i) => `M${P.map((v) => v.toFixed(1))}L${[...meio[i], b].map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`).join('');
    const riscos = novo('inset:0', `<svg width="${W}" height="${H}" style="display:block"><g fill="none" stroke-linejoin="round"><path d="${tr}" stroke="#05060a" stroke-width="${3.4 * k}" pathLength="100" stroke-dasharray="100"/><path d="${tr}" stroke="#fff" stroke-width="${1.1 * k}" pathLength="100" stroke-dasharray="100"/></g></svg>`);
    for (const p of riscos.querySelectorAll('path')) p.animate([{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 130, fill: 'both' });
    raiz.animate([0, 3, -3, 2, -2, 0].map((v) => ({ translate: `${v * k}px ${-v * .5 * k}px` })), 210);
    clarao('#ffffffaa', 240, 62 * k);
    await espera(190);
    c.remove(); riscos.remove();
    // as frestas: cada pedaço se afasta um pouco, e fica assim até o fim
    const maço = novo(`inset:0;transform-origin:50% 50%;filter:drop-shadow(0 ${3 * k}px ${4 * k}px #000a)`);
    cunhas.forEach(({ p, g }) => {
      const e = caixa(maço, `inset:0;background:linear-gradient(#0002,#0005),url("${arte || VERSO}") center/100% 100%;clip-path:${p};transform-origin:${P[0]}px ${P[1]}px`);
      anda(e, [{ transform: 'none' }, { transform: `translate(${Math.cos(g) * 3.6 * k}px,${Math.sin(g) * 3.6 * k}px) rotate(${acaso(-3.5, 3.5)}deg)` }], 150);
    });
    for (let i = 0; i < 9; i++) { const t = acaso(2, 5) * k, e = solto(P[0], P[1], t, t, 'background:#d9d2c3;clip-path:polygon(0 20%,80% 0,100% 100%)'); anda(e, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(acaso(-60, 60) * k, acaso(20, 85) * k)}) rotate(${acaso(-300, 300)}deg)`, opacity: 0 }], acaso(320, 560)); }
    await espera(190);
    if (!gy) { await anda(maço, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(0, 26 * k)}) scale(.8)`, opacity: 0 }], { duration: 280, easing: 'ease-in' }); return; }
    const a = centro(r), b = centro(gy), dx = b.x - a.x, dy = b.y - a.y, s = gy.width / r.width, volta = deitada ? ' rotate(-90deg)' : '', esc = deitada ? s / .82 : s;
    await anda(maço, [{ transform: 'none' }, { transform: `translate(${d(dx * .4, dy * .4 - 24 * k)}) scale(1.08) rotate(${dx > 0 ? 9 : -9}deg)`, offset: .4 }, { transform: `translate(${d(dx, dy)}) scale(${esc})${volta}` }], { duration: 400, easing: 'cubic-bezier(.4,0,.7,1)' });
  }

  async function estilhaco() {
    const cols = 4, lin = 6, P = [], tri = [];
    for (let j = 0; j <= lin; j++) for (let i = 0; i <= cols; i++) P.push([(i / cols + (i && i < cols ? acaso(-.08, .08) : 0)) * W, (j / lin + (j && j < lin ? acaso(-.055, .055) : 0)) * H]);
    for (let j = 0; j < lin; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i; tri.push(...(Math.random() < .5 ? [[a, a + 1, a + cols + 1], [a + 1, a + cols + 2, a + cols + 1]] : [[a, a + 1, a + cols + 2], [a, a + cols + 2, a + cols + 1]])); }
    const c = inteira();
    const t = novo('inset:0', `<svg width="${W}" height="${H}" style="display:block;overflow:visible"><g fill="none" stroke="#fff" stroke-width="${1.3 * k}">${tri.map((q) => `<path d="M${q.map((i) => P[i].map((v) => v.toFixed(1))).join('L')}z"/>`).join('')}</g></svg>`);
    await anda(t, [{ opacity: 0 }, { opacity: 1 }], { duration: 100, easing: 'steps(3)' });
    c.remove(); t.remove(); treme(mesa, 5); clarao('#ffffffcc', 260, 110 * k);
    await Promise.all(tri.map((q) => {
      const v = q.map((i) => P[i]), cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3;
      const e = pedaco(`polygon(${v.map(([a, b]) => `${a}px ${b}px`).join(',')})`); e.style.transformOrigin = `${cx}px ${cy}px`;
      const sx = deitada ? -(cy - H / 2) : cx - W / 2, sy = deitada ? cx - W / 2 : cy - H / 2;
      const vx = sx * acaso(1.1, 2.4), vy = sy * acaso(.5, 1.2) - acaso(8, 46) * k, g = acaso(-400, 400);
      return anda(e, [{ transform: 'none', filter: 'brightness(1.9)' }, { transform: `translate(${d(vx * .6, vy)}) rotate3d(${acaso(0, 1)},1,.4,${g * .45}deg)`, filter: 'brightness(1.2)', offset: .35, easing: 'ease-in' }, { transform: `translate(${d(vx * 1.25, vy + acaso(120, 190) * k)}) rotate3d(1,.6,.4,${g}deg) scale(.75)`, filter: 'brightness(.7)', opacity: 0 }], acaso(640, 900));
    }));
  }

  async function queima() {
    const ms = 900, c = inteira(), risco = 'efx-fogo';
    if (!document.getElementById(risco)) document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="${risco}" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="26" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
    const fogo = novo(`inset:${-6 * k}px;filter:url(#${risco}) drop-shadow(0 0 ${7 * k}px #ff7a1a)`), t0 = performance.now();
    await new Promise((pronto) => {
      const passo = (t) => {
        const q = Math.min(1, (t - t0) / ms), v = q * 125 - 8;
        c.style.webkitMaskImage = c.style.maskImage = `linear-gradient(${paraCima},#0000 ${v}%,#000 ${v + 5}%)`;
        c.style.filter = `brightness(${1 + q * .5}) sepia(${q * .7})`;
        fogo.style.background = `linear-gradient(${paraCima},#0000 ${v - 9}%,#3a0d02cc ${v - 5}%,#ff5a12 ${v - 1}%,#ffd66b ${v + 2}%,#fff3c4 ${v + 3}%,#0000 ${v + 8}%)`;
        if (q < .95 && Math.random() < .7) {
          const t2 = acaso(2, 5) * k, e = deitada ? solto(W * (v / 100), acaso(0, H), t2, t2, '') : solto(acaso(0, W), H * (1 - v / 100), t2, t2, '');
          e.style.cssText += `;border-radius:50%;background:#ffd76b;box-shadow:0 0 ${6 * k}px ${2 * k}px #ff6a14`;
          anda(e, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(acaso(-26, 26) * k, acaso(-95, -45) * k)}) scale(.2)`, opacity: 0 }], acaso(380, 650)).then(() => e.remove());
        }
        if (q < 1 && raiz.isConnected) requestAnimationFrame(passo); else pronto();
      };
      requestAnimationFrame(passo);
    });
    c.remove(); fogo.remove(); await espera(220);
  }

  async function corte() {
    const c = inteira(), L = 210 * k, l = solto(W / 2 - L / 2, H / 2 - 3 * k, L, 6 * k, `background:linear-gradient(90deg,#fff0,#fff 30% 70%,#fff0);box-shadow:0 0 ${16 * k}px ${4 * k}px #cfe6ff;border-radius:50%`);
    await anda(l, [{ transform: `rotate(-32deg) translateX(${-120 * k}px) scaleX(0)` }, { transform: 'rotate(-32deg) scaleX(1.15)' }], 110);
    c.remove();
    const a = pedaco('polygon(0 0,100% 0,100% 28.5%,0 71.5%)'), b = pedaco('polygon(0 71.5%,100% 28.5%,100% 100%,0 100%)');
    anda(l, [{ opacity: 1, transform: 'rotate(-32deg) scaleX(1.15)' }, { opacity: 0, transform: 'rotate(-32deg) scaleX(1.3) scaleY(.1)' }], 260);
    await espera(95);
    const cai = (e, x1, y1, g1, x2, y2, g2) => anda(e, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(x1 * k, y1 * k)}) rotate(${g1}deg)`, opacity: 1, offset: .5 }, { transform: `translate(${d(x2 * k, y2 * k)}) rotate(${g2}deg)`, opacity: 0 }], { duration: 700, easing: 'ease-in' });
    await Promise.all([cai(a, -26, 10, -7, -46, 52, -19), cai(b, 20, 16, 4, 34, 78, 11)]);
  }

  async function explosao() {
    const c = inteira();
    await anda(c, [{ filter: 'brightness(1)' }, { filter: 'brightness(3.2) saturate(0)', transform: 'scale(1.07)' }], 80);
    c.remove(); treme(mesa, 10); clarao('#fff', 330, 190 * k); clarao('#ff9a3cdd', 560, 150 * k);
    const o = solto(W / 2 - 70 * k, H / 2 - 70 * k, 140 * k, 140 * k, `border:${5 * k}px solid #ffe0b0;border-radius:50%`);
    anda(o, [{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(2.2)', opacity: 0 }], 480);
    for (let i = 0; i < 6; i++) { const s = solto(W / 2 - 40 * k + acaso(-26, 26) * k, H / 2 - 40 * k + acaso(-34, 34) * k, 80 * k, 80 * k, 'border-radius:50%;background:radial-gradient(circle,#57504aa8,#57504a00 70%)'); anda(s, [{ transform: 'scale(.4)', opacity: .9 }, { transform: `translate(${d(0, acaso(-60, -25) * k)}) scale(1.7)`, opacity: 0 }], acaso(600, 900)); }
    for (let i = 0; i < 20; i++) { const a = acaso(0, 6.28), s = solto(W / 2, H / 2, acaso(10, 22) * k, 2.5 * k, 'background:#ffd79a;transform-origin:0 50%'); anda(s, [{ transform: `rotate(${a}rad) translateX(${10 * k}px)`, opacity: 1 }, { transform: `rotate(${a}rad) translateX(${acaso(80, 190) * k}px) scaleX(.2)`, opacity: 0 }], acaso(260, 480)); }
    const E = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) {
      const e = pedaco(`polygon(${i / 3 * 100 + acaso(0, 6)}% ${j * 25 + acaso(0, 5)}%,${(i + 1) / 3 * 100}% ${j * 25}%,${(i + 1) / 3 * 100 - acaso(0, 7)}% ${(j + 1) * 25}%,${i / 3 * 100}% ${(j + 1) * 25 - acaso(0, 6)}%)`);
      const cx = (i + .5) / 3 - .5, cy = (j + .5) / 4 - .5; e.style.transformOrigin = `${(i + .5) / 3 * 100}% ${(j + .5) * 25}%`;
      E.push(anda(e, [{ transform: 'none', filter: 'brightness(2.4)', opacity: 1 }, { transform: `translate(${cx * acaso(340, 520) * k}px,${cy * acaso(260, 400) * k}px) rotate(${acaso(-460, 460)}deg) scale(.5)`, filter: 'brightness(.45)', opacity: 0 }], { duration: acaso(560, 760), easing: 'cubic-bezier(.12,.7,.4,1)' }));
    }
    await Promise.all(E);
  }

  async function dissolver() {
    const cols = 9, lin = 13;
    await Promise.all(Array.from({ length: cols * lin }, (_, n) => {
      const i = n % cols, j = (n / cols) | 0;
      const e = solto(i * W / cols, j * H / lin, W / cols + .6, H / lin + .6, `background:url("${arte || VERSO}") ${-i * W / cols}px ${-j * H / lin}px/${W}px ${H}px`);
      return anda(e, [{ transform: 'none', opacity: 1, filter: 'brightness(1)' }, { transform: 'scale(.9)', opacity: 1, filter: 'brightness(2.6) saturate(.4)', offset: .3 }, { transform: `translate(${d(acaso(-16, 16) * k, acaso(-85, -35) * k)}) scale(.15)`, opacity: 0, filter: 'brightness(3) saturate(.2)' }], { duration: acaso(420, 600), delay: (deitada ? i * 36 : (lin - j) * 25) + acaso(0, 80) });
    }));
  }
}

// ------------------------------------------------------------------ a mão: entrar e embaralhar

const vira = (c, de, para, ms) => c.firstChild.animate([{ transform: `rotateY(${de}deg)` }, { transform: `rotateY(${para}deg)` }], { duration: ms, fill: 'both', easing: 'cubic-bezier(.3,.7,.3,1)' }).finished.catch(() => {});

/**
 * A carta que ENTRA NA MÃO sem ser compra: buscada no deck, recuperada do
 * Cemitério ou das banidas, devolvida do campo (13/12/2026, aprovada na bancada
 * como "Adicionar à mão"; o pedido do dono foi que valha para QUALQUER entrada).
 * Ela vem para o meio da mesa, grande e aberta para os dois, com a mesa
 * escurecendo um pouco por trás; segura e desce para a vaga dela. A do
 * adversário volta a ficar de costas no caminho. Sem brilho nem faísca: o peso
 * está no movimento e na sombra.
 *
 * `de`: onde ela estava (`virada` se estava de costas, como no deck); `para`: a
 * vaga na mão, sem o giro do leque, e `angulo`, o giro (`vagaDaMao`, em
 * `mao.js`); `palco`: a mesa. Sem `arte` (a carta dele que entra sem código) não
 * há o que mostrar: ela só voa para a mão. `aoFim` roda um instante antes de a
 * carta da animação sair: é onde a de verdade aparece, sem um quadro vazio.
 */
export async function entrarNaMao(camada, { de, para, angulo = 0, palco, arte = null, virada = false, minha = true, segura = 650, aoTocar = () => {}, aoFim = () => {} }) {
  const w = para.width, h = para.height, a = centro(de), b = centro(para), s0 = de.width / w;
  const no = (p, s = 1, g = 0) => `translate(${p.x - a.x}px,${p.y - a.y}px) rotate(${g}deg) scale(${s})`;
  const naOrigem = { left: a.x - w / 2, top: a.y - h / 2, width: w, height: h };
  const c = carta(camada, naOrigem, arte, { virada: virada || !arte });
  c.style.zIndex = 6;
  const lixo = [c];
  try {
    aoTocar('comprar');
    if (!arte) {
      await anda(c, [{ transform: no(a, s0) }, { transform: no(b, 1, angulo) }], { duration: 330, easing: 'cubic-bezier(.3,.7,.3,1)' });
      return;
    }
    const m = centro(palco), s = Math.min(1.9, palco.height * .62 / h);
    const sombra = caixa(camada, `${noLugar(naOrigem)}z-index:5;border-radius:6px;background:#000;filter:blur(${w * .12}px);opacity:0`);
    const veu = caixa(camada, 'inset:0;z-index:4;background:#05070a;opacity:0');
    lixo.push(sombra, veu);
    anda(veu, [{ opacity: 0 }, { opacity: .42 }], 360);
    if (virada) vira(c, 180, 0, 380);
    anda(sombra, [{ transform: no(a, s0), opacity: 0 }, { transform: `${no(m, s * .96)} translate(0px,${h * .08}px)`, opacity: .5 }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
    await anda(c, [{ transform: no(a, s0) }, { transform: no(m, s) }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
    aoTocar('levantar');
    await espera(segura);
    if (!minha) vira(c, 0, 180, 260);
    anda(veu, [{ opacity: .42 }, { opacity: 0 }], 300);
    anda(sombra, [{ opacity: .5 }, { opacity: 0 }], 200);
    await anda(c, [{ transform: no(m, s) }, { transform: no(b, 1, angulo) }], { duration: 300, easing: 'cubic-bezier(.5,0,.75,.4)' });
  } finally {
    try { aoFim(); } finally { for (const e of lixo) e.remove(); }
  }
}

/**
 * A mão EMBARALHA: junta num monte, é cortada três vezes e abre de novo em outra
 * ordem. `cartas`: cada carta da mão agora, `{ r, angulo, arte }` (as vagas de
 * `vagaDaMao`; `arte` vazia = verso); `ordem[i]`: a vaga para onde vai a carta
 * `i` (`ordemNova`, em `mao.js`). `minha`: o monte sobe da minha mão e desce da
 * dele. O som toca no primeiro corte. `aoFim`: como em `entrarNaMao`, é onde a
 * mão na ordem nova aparece.
 */
export async function embaralharMao(camada, { cartas, ordem, minha = true, aoTocar = () => {}, aoFim = () => {} }) {
  const lado = minha ? -1 : 1, w = cartas[0].r.width, h = cartas[0].r.height;
  const gs = cartas.map((k, i) => { const g = carta(camada, k.r, k.arte); g.style.zIndex = 6 + i; g.style.boxShadow = '-2px 2px 8px #0009'; g.style.transform = `rotate(${k.angulo}deg)`; return g; });
  const base = (i) => centro(cartas[i].r);
  const em = (i, p, g) => { const o = base(i); return `translate(${p.x - o.x}px,${p.y - o.y}px) rotate(${g}deg)`; };
  const cs = cartas.map((_, i) => base(i)), monte = { x: cs.reduce((s, p) => s + p.x, 0) / cs.length, y: cs.reduce((s, p) => s + p.y, 0) / cs.length + lado * h * .42 };
  const torto = cartas.map(() => ({ dx: acaso(-2, 2), g: acaso(-3, 3) }));
  const noMonte = (i, dx = 0) => em(i, { x: monte.x + torto[i].dx + dx, y: monte.y - i * .6 }, torto[i].g);
  try {
    await Promise.all(gs.map((g, i) => anda(g, [{ transform: em(i, base(i), cartas[i].angulo) }, { transform: noMonte(i) }], { duration: 200, delay: i * 22, easing: 'cubic-bezier(.4,0,.2,1)' })));
    aoTocar('embaralhar');
    let pilha = gs.map((_, i) => i);
    for (let corte = 0; corte < 3; corte++) {
      const meio = Math.max(1, Math.floor(pilha.length / 2 + acaso(-1, 1))), cima = pilha.slice(meio), baixo = pilha.slice(0, meio);
      const sai = w * (.55 + acaso(0, .1)) * (corte % 2 ? -1 : 1);
      await Promise.all(cima.map((i) => anda(gs[i], [{ transform: noMonte(i) }, { transform: noMonte(i, sai) }], { duration: 80, easing: 'ease-out' })));
      pilha = [...cima, ...baixo];
      pilha.forEach((i, z) => { gs[i].style.zIndex = 6 + z; });
      await Promise.all(cima.map((i) => anda(gs[i], [{ transform: noMonte(i, sai) }, { transform: noMonte(i) }], { duration: 80, easing: 'ease-in' })));
    }
    ordem.forEach((d, i) => { gs[i].style.zIndex = 6 + d; });
    await Promise.all(gs.map((g, i) => anda(g, [{ transform: noMonte(i) }, { transform: em(i, centro(cartas[ordem[i]].r), cartas[ordem[i]].angulo) }], { duration: 240, delay: ordem[i] * 22, easing: 'cubic-bezier(.2,.8,.3,1)' })));
  } finally {
    try { aoFim(); } finally { for (const g of gs) g.remove(); }
  }
}

// ==================================================================
// ESPADAS DA LUZ REVELADORA (72302403) — aprovada na bancada em 13/12/2026
// ==================================================================
//
// Quatro versões até o dono dizer "agora sim ficou perfeito":
// 1. "cara de IA": brilho dourado em volta de tudo, clarão, anel e faísca a cada
//    impacto, uma faixa de luz varrendo o campo, contador de bolinha, tudo
//    pulsando parado.
// 2. peso e sombra no lugar do brilho, três espadas de aço em volta dos monstros.
// 3. "uma espada em cada zona de monstro, uma de cada vez, e que se SINTA o
//    impacto" — a parada seca na batida, a carta afundando, a poeira, a mesa
//    tremendo. Isso ficou.
// 4. "de luz", e a aura em volta delas ficou CÚBICA (o contorno desfocado de um
//    desenho em peças). A que ficou segue a ARTE da carta: cada espada é UMA forma
//    de luz, sem peças, com o miolo branco e a borda em CHAMA verde-clara que vive
//    como fogo sagrado; e o ARCO DE LUZ da arte (a estrela com os anéis) se abre
//    acima do campo dele e é de lá que as espadas saem.
//
// Quem decide QUANDO cada parte acontece no duelo é `web/js/espadas.js`; aqui
// mora só o desenho. A bancada (`animacoes.html`, parte "Aprovado") roda esta
// mesma função.

/** Uma peça das Espadas: as classes delas (`.esp`, `.esp-chao`, `.esp-arco`) moram em `css/efeitos.css`. */
function caixaEsp(pai, cls, css, html = '') {
  const e = document.createElement('div');
  e.className = cls;
  e.style.cssText = css;
  e.innerHTML = html;
  pai.append(e);
  return e;
}
const quieto = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

/** Onde a lâmina entra na mesa, em fração da altura da espada. Abaixo disso ela some (a máscara de `.esp svg`, em `css/efeitos.css`, corta no MESMO 90%). */
const PONTA = 0.9;

/** As cores da ARTE da carta: o miolo branco, a chama verde-clara das bordas e o lilás dos anéis. */
const COR = { miolo: '#ffffff', chama: '#e8ffd9', chama2: '#9be86f', arco: '#e2b6f2', fenda: '#3d5a2c', poeira: '#a9aeb4' };

/** A força parada da chama de fora; a cada turno dele ela cai junto com as rachaduras. */
const CHAMA = .72;

// ---------------------------------------------------------------- o desenho da espada

/**
 * A meia-largura da espada em cada altura, no desenho de 40×120 (o meio é x=20):
 * a ponta do pomo, o punho, a guarda em cruz e a lâmina que afina até a ponta.
 * Uma forma só, sem peças: as chamas seguem este contorno.
 */
function meiaLargura(y) {
  if (y < 4) return 0;
  if (y < 10) return (y - 4) / 6 * 2.6;
  if (y < 13) return 2.6 - (y - 10) / 3 * .9;
  if (y < 20) return 1.7;
  if (y < 22.5) return 1.7 + (y - 20) / 2.5 * 8.3;
  if (y < 25.5) return 10 - (y - 22.5) / 3 * 5.4;
  if (y < 100) return 4.6 - (y - 25.5) / 74.5 * 1.3;
  if (y < 116) return 3.3 * (116 - y) / 16;
  return 0;
}

/** Quantos desenhos a chama tem por volta; o navegador vai de um ao outro suavemente. */
const QUADROS = 8;

/**
 * Uma camada de CHAMA em volta da espada: `escala` afasta a borda do miolo e
 * `amp` é o tamanho das línguas. Cada língua cresce e encolhe fora de compasso
 * com a vizinha, e o compasso anda da ponta para o punho: a chama SOBE, como
 * fogo, mesmo com a espada de ponta para baixo. Na guarda ela sai de lado.
 * Devolve os QUADROS desenhos, todos com o mesmo número de pontos (é o que deixa
 * o navegador passar de um ao outro sem saltar).
 */
function chama(escala, amp, semente) {
  const passo = 3, ys = [];
  for (let y = 4; y <= 116; y += passo) ys.push(y);
  const sorte = (j, lado) => .5 + .5 * Math.abs(Math.sin((j + lado * 101) * 12.9898 + semente * 78.233));
  const quadros = [];
  for (let q = 0; q < QUADROS; q++) {
    const t = q / QUADROS * Math.PI * 2, esq = [], dir = [];
    ys.forEach((y, j) => {
      const hw = meiaLargura(y) * escala + .4, ym = y + passo / 2, hm = meiaLargura(ym) * escala + .4;
      const guarda = y > 18 && y < 27;
      esq.push([20 - hw, y]); dir.push([20 + hw, y]);
      for (const [lado, pontos, sinal] of [[0, esq, -1], [1, dir, 1]]) {
        const a = amp * sorte(j, lado) * (.5 + .5 * Math.sin(t + j * .9 + lado * 2.1 + semente));
        pontos.push([20 + sinal * (hm + a), ym - (guarda ? a * .15 : a * .95)]);
      }
    });
    quadros.push([...esq, ...dir.reverse()].map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' '));
  }
  return quadros;
}

/**
 * A espada de LUZ inteira: a chama verde de fora (desfocada de leve), a chama
 * clara de dentro, e o miolo branco liso por cima, com as duas rachaduras
 * desenhadas e apagadas (são a contagem dos turnos). `viva`: as chamas se mexem
 * (fora disso, para quem pede menos movimento, elas ficam paradas).
 */
function desenho(semente, viva) {
  const anima = (q, dur) => viva ? `<animate attributeName="points" values="${[...q, q[0]].join(';')}" dur="${dur}s" begin="-${(semente * .37 % 1 * dur).toFixed(2)}s" repeatCount="indefinite"/>` : '';
  const fora = chama(1.9, 3.4, semente), dentro = chama(1.35, 1.9, semente + 5), miolo = chama(1, 0, 0)[0];
  return `<svg class="esp-chama" viewBox="0 0 40 120" preserveAspectRatio="none" aria-hidden="true"><polygon points="${fora[0]}" fill="${COR.chama2}">${anima(fora, .9)}</polygon></svg>`
    + `<svg class="esp-corpo" viewBox="0 0 40 120" preserveAspectRatio="none" aria-hidden="true">`
    + `<polygon points="${dentro[0]}" fill="${COR.chama}">${anima(dentro, .68)}</polygon>`
    + `<polygon points="${miolo}" fill="${COR.miolo}"/>`
    + `<g class="racha1" fill="none" stroke="${COR.fenda}" stroke-width="1.1" stroke-linejoin="bevel"><path d="M20.4 31l-2.3 7 2.9 6-2.1 8 1.4 5"/></g>`
    + `<g class="racha2" fill="none" stroke="${COR.fenda}" stroke-width="1.1" stroke-linejoin="bevel"><path d="M20.3 57l2.8 7-2.2 6 2.6 9-2 7"/><path d="M18.1 38l-2.6 3.6"/><path d="M21 44l3.1 2.8"/><path d="M21.1 70l-3.4 4 1.2 6"/></g></svg>`;
}

/**
 * ONDE cada espada crava: no meio de cada zona de monstro dele, um pouco abaixo
 * do centro (a lâmina sobe pela carta e os números de ATK/DEF, embaixo, ficam à
 * vista). E de ONDE ela vem: do arco de luz, acima do campo dele, no meio. Ela
 * voa na direção do arco até a zona e crava ainda um pouco inclinada para fora,
 * como as espadas da arte. A ORDEM é a do meio primeiro e depois alternando os
 * lados, cada vez mais perto uma da outra.
 */
function plano(zonas) {
  const n = zonas.length, zw = zonas.reduce((s, z) => s + z.width, 0) / n, zh = zonas.reduce((s, z) => s + z.height, 0) / n;
  const k = zw / 84, h = zh * 1.2, w = h / 3, meio = (n - 1) / 2;
  const topo = Math.min(...zonas.map((z) => z.top));
  const cx = zonas.reduce((s, z) => s + z.left + z.width / 2, 0) / n, cy = topo - zh * 1.55, r = zh * .85;
  const ordem = [...zonas.keys()].sort((a, b) => Math.abs(a - meio) - Math.abs(b - meio) || a - b);
  const intervalos = [0, 340, 310, 285, 265];
  let quando = 0;
  return { k, w, h, zh, cx, cy, r, espadas: ordem.map((z, i) => {
    quando += intervalos[Math.min(i, intervalos.length - 1)];
    const q = zonas[z], x = q.left + q.width / 2, y = q.top + q.height * .62;
    const voo = -Math.atan2(x - cx, y - cy) * 180 / Math.PI;
    return { zona: z, x, y, voo, inclina: voo * .22, atraso: quando, semente: z * 3.7 + 1, lado: z < meio ? -1 : z > meio ? 1 : (Math.random() < .5 ? -1 : 1), ultima: i === n - 1 };
  }) };
}

/**
 * O ARCO DE LUZ da arte, que invoca as espadas: uma estrela branca de oito
 * raios, com o miolo aceso, girando devagar, e anéis lilás que se abrem dela. Ela
 * pulsa e solta um anel a cada espada que sai, e se apaga depois da última.
 */
function arcoDeLuz(camada, cx, cy, r, k) {
  const raios = `<svg viewBox="-50 -50 100 100" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible" aria-hidden="true">`
    + [0, 90].map((g) => `<path d="M0-50L2.4 0 0 50-2.4 0z" fill="#fff" transform="rotate(${g})"/>`).join('')
    + [45, 135].map((g) => `<path d="M0-31L1.7 0 0 31-1.7 0z" fill="#f6eaff" opacity=".85" transform="rotate(${g})"/>`).join('') + '</svg>';
  const corpo = caixaEsp(camada, 'esp-arco', `left:${cx - r}px;top:${cy - r}px;width:${2 * r}px;height:${2 * r}px`);
  const miolo = caixaEsp(corpo, '', `position:absolute;left:28%;top:28%;width:44%;height:44%;border-radius:50%;background:radial-gradient(closest-side,#fff,#fff 32%,${COR.arco}99 62%,${COR.arco}00)`);
  const estrela = caixaEsp(corpo, '', 'position:absolute;inset:0', raios);
  const anel = () => {
    const R = r * 1.8, a = caixaEsp(camada, 'esp-arco', `left:${cx - R}px;top:${cy - R}px;width:${2 * R}px;height:${2 * R}px;border-radius:50%;border:${1.3 * k}px solid ${COR.arco};filter:blur(${.5 * k}px);opacity:0`);
    anda(a, [{ transform: 'scale(.22)', opacity: 0 }, { transform: 'scale(.55)', opacity: .7, offset: .25 }, { transform: 'scale(1)', opacity: 0 }], { duration: 900, easing: 'ease-out' }).then(() => a.remove());
  };
  return {
    corpo,
    async abre() {
      estrela.animate([{ rotate: '0deg' }, { rotate: '40deg' }], { duration: 3200, fill: 'both' });
      anel();
      await anda(corpo, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: .7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)' });
    },
    pulsa() {
      anel();
      anda(miolo, [{ transform: 'scale(1)' }, { transform: 'scale(1.4)', offset: .3 }, { transform: 'scale(1)' }], 260);
    },
    async apaga() {
      await anda(corpo, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.5)', opacity: 0 }], { duration: 340, easing: 'ease-in' });
      corpo.remove();
    },
  };
}

// ---------------------------------------------------------------- a animação

/**
 * As ESPADAS DA LUZ REVELADORA: o arco de luz se abre acima do campo do
 * adversário e dele sai uma espada para cada zona de monstro dele, uma de cada
 * vez. Elas FICAM, queimando.
 *
 * `zonas`: as zonas de monstro dele, da esquerda para a direita. `cartas`: o
 * elemento de cada zona (ou `null`), que afunda quando a espada bate.
 * `mesa`: o que treme. `aoPasso`: avisa 'surgir' (o arco) e 'cair' (a primeira
 * espada sai), para quem mostra os passos.
 *
 * Termina com todas cravadas e devolve o que fica: `contar(n)` (os turnos dele
 * que faltam: com 2 elas racham e a chama cai, com 1 racham mais), `lembrar()`
 * (a Batalha dele: elas vibram e a chama sobe), `quebrar()` (o último turno:
 * todas se partem), `apagar()` (a carta saiu do campo por qualquer outro
 * caminho) e `recolocar(zonas)` (a mesa mudou de lugar).
 */
export async function espadasDaLuz(camada, { zonas, cartas = [], mesa = null, aoTocar = () => {}, aoPasso = () => {} }) {
  let p = plano(zonas), k = p.k, assentadas = false;
  const pedacos = [];                                    // tudo o que está na mesa, para o apagar()
  const espadas = p.espadas.map((s) => {
    const fim = `rotate(${s.inclina}deg)`;
    const el = caixaEsp(camada, 'esp', `left:${s.x - p.w / 2}px;top:${s.y - p.h * PONTA}px;width:${p.w}px;height:${p.h}px;transform-origin:50% ${PONTA * 100}%;transform:${fim};z-index:6;visibility:hidden`, desenho(s.semente, !quieto()));
    const fogo = el.querySelector('.esp-chama');
    fogo.style.filter = `blur(${.7 * k}px)`;
    pedacos.push(el);
    return { ...s, el, fogo, fim, forca: CHAMA, de_pe: true, chao: [], carta: cartas[s.zona] ?? null };
  });
  const naMesa = (s, css) => { const e = caixaEsp(camada, 'esp-chao', `${css};z-index:4`); s.chao.push(e); pedacos.push(e); return e; };

  aoPasso('surgir');
  if (quieto()) {
    for (const s of espadas) { s.el.style.visibility = ''; marca(s, false); }
    aoTocar('espada-crava');
    aoPasso('cair');
  } else {
    const arco = arcoDeLuz(camada, p.cx, p.cy, p.r, k);
    pedacos.push(arco.corpo);
    aoTocar('espadas-surgem');
    await arco.abre();
    await espera(160);
    aoPasso('cair');
    await Promise.all(espadas.map((s) => cai(s, arco)));
    await arco.apaga();
  }
  assentadas = true;

  return {
    /** Os turnos dele que faltam (3, 2, 1). Com 2 aparece a primeira rachadura e a chama cai; com 1, as outras, e ela cai mais. */
    async contar(n) {
      const vivas = espadas.filter((s) => s.de_pe), etapa = 3 - n;
      if (!vivas.length || etapa < 1) return;
      aoTocar('espadas-racham');
      await Promise.all(vivas.map((s, i) => espera(quieto() ? 0 : i * 70).then(() => {
        for (let e = 1; e <= Math.min(etapa, 2); e++) s.el.querySelector('.racha' + e).style.opacity = 1;
        s.forca = CHAMA * (1 - .22 * Math.min(etapa, 2));
        s.fogo.style.opacity = s.forca;
        return quieto() ? null : vibra(s, .9);
      })));
    },

    /** A Batalha dele: as espadas vibram presas na mesa e a chama sobe, que é o "ninguém ataca" sem palavra. */
    async lembrar() {
      const vivas = espadas.filter((s) => s.de_pe);
      if (!vivas.length) return;
      aoTocar('espadas-lembram');
      if (quieto()) return;
      await Promise.all(vivas.map((s, i) => espera(i * 50).then(() => Promise.all([vibra(s, 1.2), acende(s, .3, 460)]))));
    },

    /** O último turno: todas se partem, na ordem inversa da queda, e a mesa fica limpa. */
    async quebrar() {
      const vivas = espadas.filter((s) => s.de_pe).reverse();
      await Promise.all(vivas.map((s, i) => espera(i * 110).then(() => parte(s, i % 2 === 0))));
      this.apagar();
    },

    /** Some na hora, sem cerimônia: a carta saiu do campo por outro caminho. */
    apagar() {
      for (const s of espadas) s.de_pe = false;
      for (const e of pedacos) { e.getAnimations().forEach((a) => a.cancel()); e.remove(); }
    },

    /**
     * A mesa mudou de lugar (o celular girou, a janela mudou de tamanho, o
     * tabuleiro foi redesenhado): cada espada vai para a zona dela de novo, sem
     * animação, e a fresta na mesa é refeita no lugar novo. As zonas vêm na MESMA
     * ordem da queda (da esquerda para a direita). Nada muda quando nada andou.
     */
    recolocar(novas) {
      if (!assentadas || !novas || novas.length !== zonas.length) return;
      const q = plano(novas), de = (s) => q.espadas.find((x) => x.zona === s.zona);
      if (Math.abs(q.h - p.h) < .5 && espadas.every((s) => Math.abs(de(s).x - s.x) < .5 && Math.abs(de(s).y - s.y) < .5)) return;
      p = q; k = q.k;
      for (const s of espadas) {
        const n = de(s);
        Object.assign(s, { x: n.x, y: n.y, voo: n.voo, inclina: n.inclina, fim: `rotate(${n.inclina}deg)` });
        for (const e of s.chao) { e.remove(); const i = pedacos.indexOf(e); if (i >= 0) pedacos.splice(i, 1); }
        s.chao = [];
        if (!s.de_pe) continue;
        Object.assign(s.el.style, { left: `${s.x - p.w / 2}px`, top: `${s.y - p.h * PONTA}px`, width: `${p.w}px`, height: `${p.h}px`, transform: s.fim });
        s.fogo.style.filter = `blur(${.7 * k}px)`;
        marca(s, false);
      }
    },
  };

  // ---------------------------------------------------------------- os passos

  /**
   * Uma espada saindo do arco para a zona dela. A luz dela chega antes e marca o
   * alvo, apertando e clareando até o impacto; o arco pulsa e a solta; ela voa
   * apontada para a zona, crescendo, acelerando até o fim, e crava ainda um pouco
   * inclinada. Na batida ela PARA SECA por um instante e a chama sobe, e só então
   * vem o resto: a carta da zona afunda, a poeira espirra, fica a fresta de luz,
   * a mesa treme e a espada balança.
   */
  async function cai(s, arco) {
    const ms = 300;
    const chega = naMesa(s, `left:${s.x - p.w * .7}px;top:${s.y - p.w * .22}px;width:${p.w * 1.4}px;height:${p.w * .44}px;background:radial-gradient(closest-side,${COR.chama},${COR.chama2}88 50%,${COR.chama2}00);opacity:0`);
    await espera(s.atraso);
    anda(chega, [{ opacity: 0, transform: 'scale(2.6)' }, { opacity: .55, transform: 'scale(1)' }], { duration: ms + 90, easing: 'cubic-bezier(.5,0,1,.5)' });
    await espera(90);                                    // a luz chega primeiro
    arco.pulsa();
    s.el.style.visibility = '';
    await anda(s.el, [
      { transform: `translate(${p.cx - s.x}px,${p.cy - s.y}px) rotate(${s.voo}deg) scale(.3)` },
      { transform: `translate(0px,0px) ${s.fim} scale(1)` },
    ], { duration: ms, easing: 'cubic-bezier(.55,0,1,.5)', fill: 'none' });
    aoTocar('espada-crava');
    marca(s, true, chega);
    impacto(s);
    acende(s);
    await espera(45);                                    // parada seca na batida
    await vibra(s, 2.6);
  }

  /** O que a batida faz em volta: a carta da zona afunda e volta, a poeira espirra rente à mesa, e a mesa treme. */
  function impacto(s) {
    s.carta?.animate([{ translate: '0 0', scale: '1' }, { translate: `0 ${2.2 * k}px`, scale: '.965' }, { translate: '0 0', scale: '1' }], { duration: 210, easing: 'cubic-bezier(.2,.9,.3,1)' });
    treme(mesa, s.ultima ? 6 : 3);
    for (let i = 0; i < 8; i++) {
      const lado = i % 2 ? 1 : -1, t = acaso(1.6, 2.8) * k;
      const grao = caixaEsp(camada, 'esp-chao', `left:${s.x - t / 2}px;top:${s.y - t / 2}px;width:${t}px;height:${t}px;background:${COR.poeira};opacity:.8;z-index:5`);
      const dx = lado * acaso(6, 20) * k, sobe = acaso(3, 9) * k, desce = acaso(1, 4) * k, ms = acaso(300, 460);
      anda(grao, [
        { transform: 'translate(0px,0px)', opacity: .8 },
        { transform: `translate(${dx * .55}px,${-sobe}px)`, opacity: .7, offset: .4 },
        { transform: `translate(${dx}px,${desce}px) scale(.6)`, opacity: 0 },
      ], { duration: ms, easing: 'linear' }).then(() => grao.remove());
    }
  }

  /** O que fica na mesa onde a lâmina entrou: uma fresta clara, a luz da lâmina vazando pelo corte. */
  function marca(s, anima, luzDaQueda = null) {
    const fresta = naMesa(s, `left:${s.x - p.w * .3}px;top:${s.y - .7 * k}px;width:${p.w * .6}px;height:${1.4 * k}px;background:radial-gradient(closest-side,${COR.miolo},${COR.chama2}bb 55%,${COR.chama2}00);opacity:.8`);
    if (!anima) return;
    anda(fresta, [{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(1)', opacity: 1, offset: .3 }, { transform: 'scaleX(1)', opacity: .8 }], { duration: 300, easing: 'ease-out' });
    if (luzDaQueda) anda(luzDaQueda, [{ opacity: .55 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
  }

  /** A chama sobe um instante e volta (a batida, a Batalha dele): ela cresce e clareia, nada aparece em volta. */
  function acende(s, mais = .28, ms = 340) {
    return anda(s.fogo, [
      { opacity: s.forca, transform: 'scale(1)' },
      { opacity: Math.min(1, s.forca + mais), transform: 'scale(1.3,1.12)', offset: .18 },
      { opacity: s.forca, transform: 'scale(1)' },
    ], { duration: ms, fill: 'none' });
  }

  /** A espada presa na mesa balança e para: o giro é em volta do ponto onde ela entrou. */
  function vibra(s, graus, atraso = 0) {
    const g = [0, graus, -graus * .65, graus * .38, -graus * .16, 0];
    return anda(s.el, g.map((v) => ({ transform: `${s.fim} rotate(${v * s.lado}deg)` })), { duration: 440, delay: atraso, easing: 'ease-out', fill: 'none' });
  }

  /**
   * Uma espada se PARTE onde rachou: a parte de cima tomba para fora e a luz se
   * desfaz enquanto cai (perde o foco e apaga), três lascas de luz caem junto, e
   * o toco se apaga na mesa.
   */
  async function parte(s, comSom = true) {
    if (!s.de_pe) return;
    s.de_pe = false;
    if (comSom) aoTocar('espadas-quebram');
    if (quieto()) { s.el.remove(); s.chao.forEach((e) => e.remove()); return; }
    const corte = acaso(.42, .52);
    const pedaco = (clip) => { const c = s.el.cloneNode(true); c.style.clipPath = clip; c.style.visibility = 'visible'; camada.append(c); return c; };
    const cima = pedaco(`inset(0 -80% ${(1 - corte) * 100}% -80%)`), toco = pedaco(`inset(${corte * 100}% -80% 0 -80%)`);
    s.el.remove();
    const voos = [
      anda(cima, [
        { transform: s.fim, opacity: 1, filter: 'blur(0px)' },
        { transform: `${s.fim} rotate(${s.lado * 22}deg)`, opacity: 1, filter: 'blur(0px)', offset: .35 },
        { transform: `${s.fim} translate(${s.lado * p.w * 1.4}px,${p.h * .3}px) rotate(${s.lado * 80}deg)`, opacity: 0, filter: `blur(${3 * k}px)` },
      ], { duration: 680, easing: 'cubic-bezier(.5,0,.9,.6)' }),
      anda(toco, [{ transform: s.fim, opacity: 1, filter: 'blur(0px)' }, { transform: `${s.fim} rotate(${-s.lado * 3}deg)`, opacity: 1, filter: 'blur(0px)', offset: .2 }, { transform: s.fim, opacity: 0, filter: `blur(${2 * k}px)` }], 560),
    ];
    const y = s.y - p.h * PONTA + p.h * corte;
    for (let i = 0; i < 3; i++) {
      const t = acaso(2.2, 3.6) * k;
      const l = caixaEsp(camada, 'esp-chao', `left:${s.x}px;top:${y}px;width:${t}px;height:${t * 1.8}px;border-radius:0;clip-path:polygon(50% 0,100% 100%,0 70%);background:${i ? COR.chama2 : COR.miolo};z-index:7`);
      const dx = (s.lado * acaso(.4, 1.6) + acaso(-.6, .6)) * 10 * k, dy = acaso(14, 26) * k;
      voos.push(anda(l, [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px,${dy}px) rotate(${acaso(-200, 200)}deg)`, opacity: 0 }], { duration: acaso(420, 620), easing: 'cubic-bezier(.4,0,.9,.6)' }).then(() => l.remove()));
    }
    for (const e of s.chao) voos.push(anda(e, [{ opacity: getComputedStyle(e).opacity }, { opacity: 0 }], { duration: 520, delay: 160, fill: 'forwards' }));
    await Promise.all(voos);
    cima.remove(); toco.remove(); s.chao.forEach((e) => e.remove());
  }
}

/**
 * OS SETE ELEMENTOS — a aura que envolve o monstro que ataca (12/12/2026).
 *
 * O pedido: *"voar em direção ao card, porém envolto de uma aura/elemento, tipo
 * monstro de vento um poder verde com efeitos de vento, água um poder de água"*.
 *
 * São duas telas de desenho (`<canvas>`), uma atrás da carta e outra na frente:
 * é o que faz o vento e as pedras darem a VOLTA nela em vez de passarem por cima.
 * Duram só o golpe e somem sozinhas. Nada aqui sabe de duelo: recebe uma caixa, um
 * elemento e onde a carta está agora.
 */

/** O atributo da carta (como o índice o escreve) → o elemento. */
export const ELEMENTO_DO_ATRIBUTO = {
  WIND: 'vento', WATER: 'agua', FIRE: 'fogo', EARTH: 'terra', LIGHT: 'luz', DARK: 'trevas', DIVINE: 'divino',
};
export const elementoDe = (atributo) => ELEMENTO_DO_ATRIBUTO[atributo] ?? 'luz';

/** Do miolo claro para a borda escura. */
export const CORES = {
  vento: ['#eafff2', '#5ff0a0', '#12a35f'], agua: ['#eafaff', '#4fc3ff', '#1264d8'], fogo: ['#fff2b8', '#ff9a2e', '#e8330c'],
  terra: ['#ffe9c4', '#d79a4e', '#7a4a1e'], luz: ['#ffffff', '#ffe27a', '#ffb400'], trevas: ['#f0d8ff', '#a24bff', '#3b0a6e'],
  divino: ['#fffbe0', '#ffd24a', '#ff8a1f'],
};

const TAU = Math.PI * 2;
const acaso = (a, b) => a + Math.random() * (b - a);

const borroes = new Map();
/** Uma bola de luz borrada, desenhada uma vez por cor e carimbada depois. */
function borrao(cor) {
  if (borroes.has(cor)) return borroes.get(cor);
  const t = document.createElement('canvas');
  t.width = t.height = 64;
  const c = t.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, cor); g.addColorStop(.35, cor + 'aa'); g.addColorStop(1, cor + '00');
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  borroes.set(cor, t);
  return t;
}
const carimba = (c, cor, x, y, r, a) => { c.globalAlpha = a; c.drawImage(borrao(cor), x - r, y - r, r * 2, r * 2); };

function pedra(c, p) {
  c.save(); c.translate(p.x, p.y); c.rotate(p.giro); c.beginPath();
  p.forma.forEach(([x, y], i) => (i ? c.lineTo(x * p.r, y * p.r) : c.moveTo(x * p.r, y * p.r)));
  c.closePath(); c.fillStyle = p.cor; c.fill();
  c.clip(); c.fillStyle = '#ffe9c455'; c.fillRect(-p.r, -p.r * 1.2, p.r * 2, p.r * .9); c.restore();
}
const FORMA = () => Array.from({ length: 6 }, (_, i) => { const a = i / 6 * TAU + acaso(-.3, .3), r = acaso(.65, 1); return [Math.cos(a) * r, Math.sin(a) * r]; });

function raio(c, x1, y1, x2, y2, larg, cor) {
  const n = 7, dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) * .13;
  c.beginPath(); c.moveTo(x1, y1);
  for (let i = 1; i < n; i++) c.lineTo(x1 + dx * i / n + acaso(-d, d), y1 + dy * i / n + acaso(-d, d));
  c.lineTo(x2, y2); c.lineWidth = larg * 3; c.strokeStyle = cor + '55'; c.stroke(); c.lineWidth = larg; c.strokeStyle = '#fff'; c.stroke();
}
function estrela(c, x, y, r, cor, a) {
  c.globalAlpha = a; c.fillStyle = cor; c.beginPath();
  for (let i = 0; i < 8; i++) { const q = i / 8 * TAU, d = i % 2 ? r * .13 : r; c.lineTo(x + Math.cos(q) * d, y + Math.sin(q) * d); }
  c.closePath(); c.fill();
}

/**
 * Acende o elemento dentro de `camada` (uma caixa posicionada).
 *
 * `onde()` devolve o centro da carta agora, em pixels da camada: `{ x, y }`.
 * `w`/`h` é o tamanho dela, e `k` a escala de tudo (1 = uma carta de 84px).
 * Devolve `{ forca(0..1), explode(x, y), apaga() }`.
 */
export function acender(camada, elemento, { onde, w, h }) {
  const k = w / 84, [claro, cor, escuro] = CORES[elemento] ?? CORES.luz;
  const caixa = camada.getBoundingClientRect(), dpr = Math.min(1.75, globalThis.devicePixelRatio || 1);
  const telas = [0, 1].map((i) => {
    const t = document.createElement('canvas');
    t.width = Math.ceil(caixa.width * dpr); t.height = Math.ceil(caixa.height * dpr);
    t.style.cssText = `position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:${i ? 6 : 3}`;
    camada.append(t);
    return t;
  });
  const ctx = telas.map((t) => { const c = t.getContext('2d'); c.scale(dpr, dpr); c.lineCap = c.lineJoin = 'round'; return c; });

  const P = [], marcas = [];      // partículas soltas, e os desenhos do impacto
  let alvo = 0, f = 0, fim = false, antes = performance.now(), t = 0;
  const solta = (p) => { if (P.length < 260) P.push({ idade: 0, giro: acaso(0, TAU), vg: acaso(-6, 6), g: 0, z: 1, ...p }); };
  const naBorda = ({ x, y }) => {
    const q = Math.random() * (w + h) * 2, a = w / 2, b = h / 2;
    return q < w ? [x - a + q, y - b] : q < w * 2 ? [x - a + q - w, y + b] : q < w * 2 + h ? [x - a, y - b + q - w * 2] : [x + a, y - b + q - w * 2 - h];
  };

  /** O que nasce em volta da carta a cada quadro. */
  const NASCE = {
    fogo(o) {
      for (let i = 0; i < 5; i++) { const [x, y] = naBorda(o); solta({ tipo: 'chama', x, y, vx: acaso(-26, 26) * k, vy: acaso(-210, -90) * k, r: acaso(11, 21) * k, vida: acaso(.24, .5), z: Math.random() < .4 ? 0 : 1 }); }
      if (Math.random() < .6) { const [x, y] = naBorda(o); solta({ tipo: 'fagulha', x, y, vx: acaso(-50, 50) * k, vy: acaso(-210, -90) * k, r: acaso(1.2, 2.6) * k, vida: acaso(.4, .8) }); }
    },
    agua(o) {
      for (let i = 0; i < 3; i++) { const [x, y] = naBorda(o); solta({ tipo: 'gota', x, y, vx: acaso(-70, 70) * k, vy: acaso(-120, 20) * k, g: 520 * k, r: acaso(1.6, 4) * k, vida: acaso(.35, .7) }); }
      if (Math.random() < .5) { const [x, y] = naBorda(o); solta({ tipo: 'bruma', x, y, vx: acaso(-20, 20) * k, vy: acaso(-20, 20) * k, r: acaso(14, 24) * k, vida: .4 }); }
    },
    vento(o) {
      if (Math.random() < .5) { const [x, y] = naBorda(o); solta({ tipo: 'folha', x, y, vx: acaso(-120, 120) * k, vy: acaso(-120, 120) * k, r: acaso(3, 6) * k, vida: acaso(.4, .8), z: Math.random() < .5 ? 0 : 1 }); }
      if (Math.random() < .5) { const [x, y] = naBorda(o); solta({ tipo: 'bruma', x, y, vx: acaso(-40, 40) * k, vy: acaso(-40, 40) * k, r: acaso(10, 20) * k, vida: .32 }); }
    },
    terra(o) {
      const [x, y] = naBorda(o); solta({ tipo: 'poeira', x, y, vx: acaso(-40, 40) * k, vy: acaso(-50, 10) * k, r: acaso(10, 22) * k, vida: acaso(.4, .75), z: 0 });
      if (Math.random() < .3) solta({ tipo: 'pedra', forma: FORMA(), cor: Math.random() < .5 ? cor : escuro, x, y, vx: acaso(-60, 60) * k, vy: acaso(-90, 0) * k, g: 420 * k, r: acaso(2.5, 5) * k, vida: .6 });
    },
    luz(o) { for (let i = 0; i < 2; i++) { const [x, y] = naBorda(o); solta({ tipo: 'estrela', x, y, vx: acaso(-40, 40) * k, vy: acaso(-60, 20) * k, r: acaso(4, 11) * k, vida: acaso(.3, .7) }); } },
    trevas(o) { for (let i = 0; i < 2; i++) { const [x, y] = naBorda(o); solta({ tipo: 'fumaca', x, y, vx: acaso(-30, 30) * k, vy: acaso(-70, -10) * k, r: acaso(15, 28) * k, vida: acaso(.4, .8), z: Math.random() < .6 ? 0 : 1 }); } },
    divino(o) { NASCE.luz(o); for (let i = 0; i < 2; i++) { const [x, y] = naBorda(o); solta({ tipo: 'chama', x, y, vx: acaso(-16, 16) * k, vy: acaso(-130, -50) * k, r: acaso(10, 20) * k, vida: acaso(.25, .5) }); } },
  };
  const nasce = NASCE[elemento] ?? NASCE.luz;

  /** O que dá a VOLTA na carta: a metade de trás vai na tela de trás. */
  function orbita(o) {
    const R = w * .82, A = f;
    if (elemento === 'vento' || elemento === 'agua') {
      const n = elemento === 'vento' ? 5 : 3;
      for (let j = 0; j < n; j++) {
        const ini = t * (elemento === 'vento' ? 11 : 6) * (j % 2 ? 1 : .8) + j * TAU / n, alt = (j / (n - 1) - .5) * h * .9, rx = R * (1 + .12 * Math.sin(t * 5 + j)), ry = R * .3, cauda = elemento === 'vento' ? 2.5 : 3.6;
        for (let s = 0; s < 18; s++) {
          const a = ini - s / 18 * cauda, b = ini - (s + 1) / 18 * cauda, c = ctx[Math.sin(a) > 0 ? 1 : 0], q = 1 - s / 18, onda = elemento === 'agua' ? Math.sin(a * 3 + t * 9) * 5 * k : 0;
          const xy = (g) => [o.x + Math.cos(g) * rx, o.y + alt + Math.sin(g) * ry + onda];
          c.globalAlpha = A * q * .8; c.strokeStyle = cor; c.lineWidth = (elemento === 'vento' ? 5 : 9) * q * k;
          c.beginPath(); c.moveTo(...xy(a)); c.lineTo(...xy(b)); c.stroke();
          c.globalAlpha = A * q; c.strokeStyle = claro; c.lineWidth = (elemento === 'vento' ? 1.8 : 3) * q * k;
          c.beginPath(); c.moveTo(...xy(a)); c.lineTo(...xy(b)); c.stroke();
        }
      }
    }
    if (elemento === 'terra') {
      for (let j = 0; j < 9; j++) {
        const a = t * 4.2 + j * TAU / 9, c = ctx[Math.sin(a) > 0 ? 1 : 0];
        rochas[j] ??= { forma: FORMA(), r: acaso(5, 11) * k, cor: j % 2 ? cor : escuro, alt: acaso(-.42, .42) * h };
        c.globalAlpha = A; c.globalCompositeOperation = 'source-over';
        pedra(c, { ...rochas[j], x: o.x + Math.cos(a) * R, y: o.y + rochas[j].alt + Math.sin(a) * R * .3, giro: t * 3 + j });
        c.globalCompositeOperation = 'lighter';
      }
    }
    if (elemento === 'luz' || elemento === 'divino') {
      const c = ctx[0];
      for (let j = 0; j < 14; j++) {
        const a = t * .9 * (j % 2 ? 1 : -1) + j * TAU / 14, L = h * (j % 2 ? 1.05 : .82);
        const e = j % 2 ? .11 : .07;   // largo no meio, fino nas duas pontas
        c.globalAlpha = A * .42; c.fillStyle = j % 2 ? cor : claro; c.beginPath(); c.moveTo(o.x, o.y);
        c.lineTo(o.x + Math.cos(a - e) * L * .5, o.y + Math.sin(a - e) * L * .5); c.lineTo(o.x + Math.cos(a) * L * 1.35, o.y + Math.sin(a) * L * 1.35); c.lineTo(o.x + Math.cos(a + e) * L * .5, o.y + Math.sin(a + e) * L * .5); c.fill();
      }
      if (elemento === 'divino') for (const m of [.95, 1.12]) { c.globalAlpha = A * .8; c.strokeStyle = cor; c.lineWidth = 2.5 * k; c.beginPath(); c.ellipse(o.x, o.y, R * m, R * m * 1.15, 0, 0, TAU); c.stroke(); }
    }
    if (elemento === 'trevas' && Math.random() < .55) {
      const c = ctx[1], p = naBorda(o), q = naBorda(o);
      c.globalAlpha = A; raio(c, ...p, ...q, 1.3 * k, cor);
    }
  }
  const rochas = [];

  const pinta = {
    /* a labareda: alongada no sentido em que corre */
    chama(c, p, q) {
      const r = p.r * (1 - q * .65), v = Math.hypot(p.vx, p.vy);
      c.save(); c.translate(p.x, p.y); c.rotate(Math.atan2(p.vy, p.vx)); c.scale(1.5 + Math.min(1.6, v / (220 * k)), .62);
      carimba(c, escuro, 0, 0, r * 1.5, (1 - q) * .6); carimba(c, cor, r * -.1, 0, r * .95, (1 - q) * .75);
      if (q < .5) carimba(c, claro, r * -.25, 0, r * .5, (1 - q * 2) * .9);
      c.restore();
    },
    fagulha(c, p, q) { carimba(c, cor, p.x, p.y, p.r * 3, 1 - q); carimba(c, claro, p.x, p.y, p.r * 1.5, 1 - q); },
    /* a gota: cabeça redonda e cauda fina */
    gota(c, p, q) {
      const v = Math.hypot(p.vx, p.vy) || 1, a = p.vx / v, b = p.vy / v, l = p.r * 1.5 * (1 + Math.min(3, v / (160 * k))), nx = -b * p.r * .8, ny = a * p.r * .8;
      c.globalAlpha = 1 - q * q; c.fillStyle = cor; c.beginPath(); c.moveTo(p.x + nx, p.y + ny);
      c.quadraticCurveTo(p.x + a * p.r * 1.5, p.y + b * p.r * 1.5, p.x - nx, p.y - ny); c.lineTo(p.x - a * l, p.y - b * l); c.fill();
      carimba(c, claro, p.x, p.y, p.r * 1.1, (1 - q) * .9);
    },
    bruma(c, p, q) { carimba(c, cor, p.x, p.y, p.r * (1 + q), (1 - q) * .45); },
    folha(c, p, q) { c.save(); c.translate(p.x, p.y); c.rotate(p.giro); c.globalAlpha = 1 - q; c.fillStyle = q < .5 ? claro : cor; c.beginPath(); c.moveTo(-p.r, 0); c.quadraticCurveTo(0, -p.r * .7, p.r, 0); c.quadraticCurveTo(0, p.r * .7, -p.r, 0); c.fill(); c.restore(); },
    poeira(c, p, q) { c.globalCompositeOperation = 'source-over'; carimba(c, '#a9835a', p.x, p.y, p.r * (1 + q * 1.6), (1 - q) * .5); c.globalCompositeOperation = 'lighter'; },
    pedra(c, p, q) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = Math.min(1, (1 - q) * 3); pedra(c, p); c.globalCompositeOperation = 'lighter'; },
    estrela(c, p, q) { const a = Math.sin(Math.min(1, q * 1.1) * Math.PI); estrela(c, p.x, p.y, p.r * a, claro, a); carimba(c, cor, p.x, p.y, p.r * .8, a * .5); },
    fumaca(c, p, q) { c.globalCompositeOperation = 'source-over'; carimba(c, '#1c0436', p.x, p.y, p.r * (1 + q), (1 - q) * .85); c.globalCompositeOperation = 'lighter'; carimba(c, '#6a1fc4', p.x, p.y, p.r * (.7 + q), (1 - q) * .42); },
    lamina(c, p, q) { c.save(); c.translate(p.x, p.y); c.rotate(p.giro); c.globalAlpha = (1 - q) * .95; for (const [m, e] of [[cor, 7], [claro, 2.6]]) { c.strokeStyle = m; c.lineWidth = e * k * (1 - q); c.beginPath(); c.arc(0, 0, p.r * (1 + q * .5), -.85, .85); c.stroke(); } c.restore(); },
  };

  function marca(m, q) {
    const c = ctx[1], a = 1 - q, s = 1 - (1 - q) ** 3;
    if (m.tipo === 'clarao') { carimba(c, claro, m.x, m.y, m.r * (.5 + s * .6), a * a); carimba(c, cor, m.x, m.y, m.r * (.8 + s * .9), a * .8); }
    if (m.tipo === 'anel') { c.globalAlpha = a; c.strokeStyle = m.cor ?? cor; c.lineWidth = Math.max(.5, 9 * k * a); c.beginPath(); c.ellipse(m.x, m.y, m.r * s, m.r * s * (m.chato ?? 1), 0, 0, TAU); c.stroke(); }
    if (m.tipo === 'raios') for (const [g, l, e] of m.lista) { c.globalAlpha = a; c.fillStyle = claro; c.beginPath(); c.moveTo(m.x + Math.cos(g) * l * s * .2, m.y + Math.sin(g) * l * s * .2); c.lineTo(m.x + Math.cos(g - e) * l * s * .6, m.y + Math.sin(g - e) * l * s * .6); c.lineTo(m.x + Math.cos(g) * l * s, m.y + Math.sin(g) * l * s); c.lineTo(m.x + Math.cos(g + e) * l * s * .6, m.y + Math.sin(g + e) * l * s * .6); c.fill(); }
    if (m.tipo === 'trincas') { c.globalCompositeOperation = 'source-over'; for (const l of m.lista) { c.globalAlpha = Math.min(1, a * 1.6); c.strokeStyle = '#120a04'; c.lineWidth = 4 * k * a; c.beginPath(); l.slice(0, 1 + Math.ceil(s * (l.length - 1))).forEach(([x, y], i) => (i ? c.lineTo(m.x + x, m.y + y) : c.moveTo(m.x + x, m.y + y))); c.stroke(); } c.globalCompositeOperation = 'lighter'; }
    if (m.tipo === 'relampago' && Math.random() < .8) for (const g of m.lista) { c.globalAlpha = a; raio(c, m.x, m.y, m.x + Math.cos(g) * m.r, m.y + Math.sin(g) * m.r, 1.8 * k, cor); }
    if (m.tipo === 'vacuo') { c.globalCompositeOperation = 'source-over'; const r = m.r * Math.sin(Math.min(1, q * 1.1) * Math.PI); for (let i = 0; i < 3; i++) carimba(c, '#060010', m.x, m.y, r * 1.3, Math.min(1, a * 1.6)); c.globalCompositeOperation = 'lighter'; }
  }

  function explode(x, y) {
    const gira = (n, fn) => { for (let i = 0; i < n; i++) { const a = i / n * TAU + acaso(-.2, .2); fn(Math.cos(a), Math.sin(a), a); } };
    const põe = (tipo, vida, resto) => marcas.push({ tipo, x, y, vida, idade: 0, ...resto });
    põe('clarao', elemento === 'trevas' ? .16 : .32, { r: 95 * k });
    if (elemento === 'fogo') {
      gira(38, (a, b) => { const v = acaso(60, 400) * k; solta({ tipo: 'chama', x, y, vx: a * v, vy: b * v - 50 * k, r: acaso(16, 36) * k, vida: acaso(.3, .65) }); });
      gira(26, (a, b) => { const v = acaso(150, 560) * k; solta({ tipo: 'fagulha', x, y, vx: a * v, vy: b * v, g: 500 * k, r: acaso(1.5, 3) * k, vida: acaso(.4, .9) }); });
      põe('anel', .4, { r: 130 * k });
    }
    if (elemento === 'agua') {
      gira(54, (a) => solta({ tipo: 'gota', x: x + a * 22 * k, y: y + 14 * k, vx: a * acaso(60, 330) * k, vy: acaso(-470, -130) * k, g: 1050 * k, r: acaso(2, 5.5) * k, vida: acaso(.5, .95) }));
      for (const [r, v] of [[90, .45], [140, .65], [185, .85]]) põe('anel', v, { r: r * k, chato: .42 });
      gira(10, (a, b) => solta({ tipo: 'bruma', x, y, vx: a * 150 * k, vy: b * 90 * k, r: acaso(26, 44) * k, vida: .5 }));
    }
    if (elemento === 'vento') {
      gira(9, (a, b, g) => solta({ tipo: 'lamina', x: x + a * 20 * k, y: y + b * 20 * k, vx: a * 330 * k, vy: b * 330 * k, r: acaso(26, 46) * k, giro: g, vg: 5, vida: acaso(.35, .55) }));
      gira(26, (a, b) => { const v = acaso(90, 420) * k; solta({ tipo: 'folha', x, y, vx: a * v, vy: b * v, r: acaso(4, 8) * k, vida: acaso(.5, .9) }); });
      põe('anel', .35, { r: 150 * k });
    }
    if (elemento === 'terra') {
      gira(26, (a, b) => { const v = acaso(90, 430) * k; solta({ tipo: 'pedra', forma: FORMA(), cor: Math.random() < .5 ? cor : escuro, x, y, vx: a * v, vy: b * v - 130 * k, g: 1000 * k, r: acaso(4, 13) * k, vida: acaso(.55, .95), vg: acaso(-14, 14) }); });
      gira(16, (a, b) => solta({ tipo: 'poeira', x, y, vx: a * acaso(60, 190) * k, vy: b * acaso(30, 110) * k, r: acaso(24, 42) * k, vida: acaso(.5, .9) }));
      põe('trincas', .8, { lista: Array.from({ length: 9 }, (_, i) => { const g = i / 9 * TAU + acaso(-.2, .2), l = []; let X = 0, Y = 0; for (let s = 0; s < 6; s++) { l.push([X, Y]); X += (Math.cos(g) * 17 + acaso(-8, 8)) * k; Y += (Math.sin(g) * 17 + acaso(-8, 8)) * k; } return l; }) });
    }
    if (elemento === 'luz' || elemento === 'divino') {
      põe('raios', elemento === 'luz' ? .5 : .65, { lista: Array.from({ length: 18 }, (_, i) => [i / 18 * TAU + acaso(-.08, .08), (i % 2 ? 95 : 190) * acaso(.8, 1.15) * k, .035]) });
      gira(26, (a, b) => { const v = acaso(60, 330) * k; solta({ tipo: 'estrela', x, y, vx: a * v, vy: b * v, r: acaso(6, 18) * k, vida: acaso(.4, .8) }); });
      for (const r of elemento === 'divino' ? [110, 165, 215] : [125]) põe('anel', .35 + r / 600, { r: r * k });
      if (elemento === 'divino') gira(22, (a, b) => { const v = acaso(80, 330) * k; solta({ tipo: 'chama', x, y, vx: a * v, vy: b * v, r: acaso(14, 28) * k, vida: acaso(.3, .55) }); });
    }
    if (elemento === 'trevas') {
      gira(24, (a, b) => { const v = acaso(40, 230) * k; solta({ tipo: 'fumaca', x, y, vx: a * v, vy: b * v, r: acaso(24, 44) * k, vida: acaso(.45, .9) }); });
      põe('anel', .45, { r: 145 * k });
      põe('vacuo', .55, { r: 78 * k });
      põe('relampago', .45, { r: 140 * k, lista: Array.from({ length: 8 }, (_, i) => i / 8 * TAU + acaso(-.2, .2)) });
    }
  }

  function quadro(agora) {
    const dt = Math.min(.04, (agora - antes) / 1000); antes = agora; t += dt;
    f += (alvo - f) * Math.min(1, dt * 12);
    for (const c of ctx) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.clearRect(0, 0, caixa.width, caixa.height); c.globalCompositeOperation = 'lighter'; }
    if (f > .03 && !fim) {
      const o = onde();
      if (o) { carimba(ctx[0], cor, o.x, o.y, h * .95, f * .55); orbita(o); if (Math.random() < f * dt * 75) nasce(o); }
    }
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.idade += dt;
      if (p.idade >= p.vida) { P.splice(i, 1); continue; }
      p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.giro += p.vg * dt;
      pinta[p.tipo](ctx[p.z], p, p.idade / p.vida);
    }
    // na ordem em que nasceram: o vácuo das trevas é o último, e apaga o que está embaixo
    for (const m of marcas) { m.idade += dt; if (m.idade < m.vida) marca(m, m.idade / m.vida); }
    for (let i = marcas.length - 1; i >= 0; i--) if (marcas[i].idade >= marcas[i].vida) marcas.splice(i, 1);
    if (fim && !P.length && !marcas.length) { telas.forEach((x) => x.remove()); return; }
    requestAnimationFrame(quadro);
  }
  requestAnimationFrame(quadro);
  return { forca: (v) => { alvo = v; }, explode, apaga: () => { fim = true; } };
}

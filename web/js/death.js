/**
 * D E A T H — a palavra do Destiny Board se completando (94212438) — 19/12/2026.
 *
 * Duas partes, e só a primeira sabe de duelo:
 *
 * - `tabuleiroCompleto(campo)`: as cinco cartas abertas na mesa, na ordem da
 *   palavra, ou `null`. **Quem declara a vitória é o motor** (o Lua da carta, no
 *   ajuste que vem logo depois da quinta letra). A tela só chama isto quando o
 *   `end` já chegou, para saber POR QUE acabou: o motivo da vitória não viaja no
 *   evento, e não precisa, porque tabuleiro completo no fim do duelo é vitória
 *   por ele. A Spirit Message pode estar na zona de MONSTROS (o Dark Sanctuary a
 *   põe lá), e por isso a procura é nas duas fileiras.
 * - `escreverDeath(camada, …)`: o desenho, no contrato de `efeitostela.js` (a
 *   camada, retângulos em pixels dela e `aoTocar`).
 *
 * O desenho sai da ARTE das cinco cartas, que é a mesma nas cinco e só muda a
 * letra: a letra de azul e roxo riscada na horizontal, com brasa laranja numa
 * ponta, sobre o fogo branco e ciano do espectro, e a prancheta de prata da
 * tábua de Ouija. Tudo é UM canvas e cada quadro é função só do tempo: pular é
 * andar o relógio, e o navegador que engasga perde quadros, nunca o passo.
 */

export const DESTINY_BOARD = 94212438;
/** A ordem da palavra: o tabuleiro é o D, e o motor põe as outras nesta ordem (CARDS_SPIRIT_MESSAGE, no Lua). O banco as chama de "I", "N", "A" e "L"; a arte delas é E, A, T e H. */
export const LETRAS = [[DESTINY_BOARD, 'D'], [31893528, 'E'], [67287533, 'A'], [94772232, 'T'], [30170981, 'H']];
const MONSTROS = 4, MAGIAS = 8, ABERTA = 0x5;   // os lugares do motor e POS_FACEUP

/** As cinco cartas `{letra, code, loc, seq}` do `campo` de um jogador (`{m: [...], s: [...]}`), na ordem da palavra; `null` se falta alguma. */
export function tabuleiroCompleto(campo) {
  const naMesa = [...(campo?.s ?? []).map((c, seq) => ({ c, loc: MAGIAS, seq })), ...(campo?.m ?? []).map((c, seq) => ({ c, loc: MONSTROS, seq }))]
    .filter(({ c }) => c && (c.pos & ABERTA) !== 0);
  const cinco = LETRAS.map(([code, letra]) => {
    const z = naMesa.find(({ c }) => Number(c.code) === code);
    return z ? { letra, code, loc: z.loc, seq: z.seq } : null;
  });
  return cinco.every(Boolean) ? cinco : null;
}

// ---------------------------------------------------------------- o relógio da cena (ms)

const SOBEM = 260, VOO = 560;            // as cartas saem da mesa e se alinham
const PRIMEIRA = 1300, PASSO = 430;      // a prancheta escreve uma letra por vez
const ultima = PRIMEIRA + PASSO * 4;
export const BATE = ultima + 720;        // a palavra inteira
const SAI = BATE + 1250, FIM = SAI + 480;
const NAO_PULA_ANTES = 1500;             // o toque que respondia ao duelo não pula a cena sem querer

// ---------------------------------------------------------------- ajudantes

const prende = (v) => Math.max(0, Math.min(1, v));
const trecho = (t, de, dura) => prende((t - de) / dura);
const macio = (p) => p * p * (3 - 2 * p), chega = (p) => 1 - (1 - p) ** 3, parte = (p) => p ** 3;
const entre = (a, b, p) => a + (b - a) * p;
/** Sorte com semente: o mesmo número para a mesma conta, em todo quadro. */
const sorte = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// ---------------------------------------------------------------- as letras, em riscos

/** Os contornos num quadro de 100 por 150: serifa grossa, como a da arte. */
const FORMA = {
  D: 'M4 3H54C84 5 96 32 96 75S84 145 54 147H4V130H16V20H4ZM42 22V128H50C64 126 68 108 68 75S64 24 50 22Z',
  E: 'M4 3H94V46H78L70 22H42V62H56L60 50H72V98H60L56 82H42V128H70L80 102H96V147H4V130H16V20H4Z',
  A: 'M36 3H64L90 130H98V147H58V130H65L61 108H37L33 130H42V147H2V130H10ZM49 40L40 90H58Z',
  T: 'M4 3H96V50H82L75 22H64V130H78V147H22V130H36V22H25L18 50H4Z',
  H: 'M2 3H46V20H40V62H60V20H54V3H98V20H88V130H98V147H54V130H60V82H40V130H46V147H2V130H12V20H2Z',
};
const FRIAS = ['#26329a', '#3a2c9e', '#1d4fc4', '#4b2f86', '#2b1d6e', '#2f63d8'], BRASAS = ['#e2582a', '#f08a3c', '#c8371f'];
const TINTA = '#0d0a24', PALIDAS = ['#e9fcff', '#b9f3ff', '#ffffff', '#8fe6fb'];
const LINHA = 2;   // a altura de cada risco, no quadro de 150

/** Uma letra cortada em linhas: cada pedaço `{y, x0, x1, …}` com as pontas desencontradas e a cor dele. */
function riscos(letra, semente) {
  const c = document.createElement('canvas'); c.width = 100; c.height = 150;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fill(new Path2D(FORMA[letra]), 'evenodd');
  const px = g.getImageData(0, 0, 100, 150).data, saida = [];
  for (let y = 0; y < 150; y += LINHA) {
    let abre = -1;
    for (let x = 0; x <= 100; x++) {
      const cheio = x < 100 && px[(y * 100 + x) * 4 + 3] > 128;
      if (cheio && abre < 0) abre = x;
      if (cheio || abre < 0) continue;
      const n = semente * 997 + y * 13 + abre, longo = sorte(n) < .16 ? 13 : 3.5;
      const x0 = abre - sorte(n + 1) * longo, x1 = x + sorte(n + 2) * (sorte(n + 3) < .16 ? 13 : 3.5);
      const brasa = sorte(n + 4) < .16 + .26 * (y / 150) ? entre(.16, .5, sorte(n + 5)) : 0;
      saida.push({ y, x0, x1, n, cor: FRIAS[Math.floor(sorte(Math.floor(y / 6) + semente * 31 + sorte(n) * 2) * FRIAS.length)],
        brasa, corBrasa: BRASAS[Math.floor(sorte(n + 6) * BRASAS.length)], naEsquerda: sorte(n + 7) < .5,
        halo: entre(5, 17, sorte(n + 8)), palida: PALIDAS[Math.floor(sorte(n + 9) * PALIDAS.length)], atraso: sorte(n + 10) * .45, lado: sorte(n + 11) < .5 ? -1 : 1 });
      abre = -1;
    }
  }
  return saida;
}

// ---------------------------------------------------------------- o fogo do espectro

/** As cores da arte, do miolo para fora, e a partir de que calor cada uma aparece. */
const FOGO = [[.8, '#f4feff'], [.6, '#a6f0fd'], [.42, '#35c3ee'], [.27, '#1487bd'], [.15, '#0b4f86']];

/** Ruído liso de duas oitavas numa grade que se repete: é o que faz a labareda subir e se partir. */
const GRADE = Float32Array.from({ length: 64 * 64 }, (_, i) => sorte(i + .37));
function ruido(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), u = macio(x - xi), v = macio(y - yi), em = (a, b) => GRADE[((b & 63) << 6) | (a & 63)];
  return entre(entre(em(xi, yi), em(xi + 1, yi), u), entre(em(xi, yi + 1), em(xi + 1, yi + 1), u), v);
}

/**
 * O fogo, RISCADO como as letras: linha por linha, cada trecho do mesmo calor é
 * um risco de uma cor chapada, com as pontas desencontradas. `forca(x)` diz
 * quanto ele queima em cada ponto; zero, ele não existe ali. (Desenhado em
 * contorno liso ele virava espinho de gelo na frente do espectro.)
 */
function arder(g, { de, ate, base, lw, lh, forca, t }) {
  const px = Math.max(3, lw / 22), py = Math.max(2.4, lw / 28), colunas = Math.ceil((ate - de) / px), s = t / 1000;
  const forcas = Array.from({ length: colunas }, (_, i) => forca(de + (i + .5) * px)), maior = Math.max(...forcas);
  const linhas = Math.ceil(lh * 2.4 * maior / py);
  for (let j = 0; j < linhas; j++) {
    const alto = j * py / lh, y = base - (j + 1) * py;
    let cor = null, abre = 0;
    for (let i = 0; i <= colunas; i++) {
      let nova = null;
      if (i < colunas && forcas[i] > .02) {
        const x = i * px / lw, n = .66 * ruido(x * 3.1 + Math.sin(alto * 3 + s * 2) * .25, alto * 2.3 + s * 3.3) + .34 * ruido(x * 7.7 + 20, alto * 5.1 + s * 6.4);
        const calor = 1.22 - alto / (1.02 * forcas[i] + .04) + (n - .5) * (.75 + alto * .9);
        for (const [limite, c] of FOGO) if (calor > limite) { nova = c; break; }
      }
      if (nova === cor) continue;
      if (cor) { const a = de + abre * px - sorte(j * 7 + abre) * px, b = de + i * px + sorte(j * 11 + i) * px; g.fillStyle = cor; g.fillRect(a, y, b - a, py + .6); }
      cor = nova; abre = i;
    }
  }
}

// ---------------------------------------------------------------- a prancheta

const PRANCHETA = typeof Path2D === 'undefined' ? null : {
  corpo: 'M0-62C9-62 15-54 23-41C37-18 54 4 60 23C66 43 53 54 34 54H-34C-53 54-66 43-60 23C-54 4-37-18-23-41C-15-54-9-62 0-62Z',
  claro: 'M0-62C-9-62-15-54-23-41C-37-18-54 4-60 23C-63 34-60 43-53 48L-44 37C-47 33-47 28-45 22C-39 6-24-14-12-34C-8-41-4-45 0-45Z',
  escuro: 'M60 23C66 43 53 54 34 54H-34C-42 54-49 52-53 48L-44 37C-41 40-37 41-32 41H32C43 41 48 34 45 22C39 6 24-14 12-34L23-41C37-18 54 4 60 23Z',
  furo: 'M0-17A17 14 0 1 0 0 11A17 14 0 1 0 0-17Z', aro: 'M0-23A23 20 0 1 0 0 17A23 20 0 1 0 0-23Z',
  palma: 'M-54 82C-40 62 40 62 54 82L50 108H-50Z',
  // Os quatro dedos da manopla azul da arte, de fora para dentro, e as juntas.
  dedos: ['M-58 96C-64 70-58 44-44 24C-38 16-27 21-30 31C-38 50-36 74-30 98Z', 'M-32 100C-36 76-32 52-23 34C-18 26-8 29-9 38C-13 56-11 78-8 102Z',
    'M8 102C11 78 13 56 9 38C8 29 18 26 23 34C32 52 36 76 32 100Z', 'M30 98C36 74 38 50 30 31C27 21 38 16 44 24C58 44 64 70 58 96Z'],
  juntas: 'M-55 56L-37 60M-31 62L-13 65M13 65L31 62M37 60L55 56M-60 78L-33 82M-34 84L-10 86M10 86L34 84M33 82L60 78',
};
const formas = new Map();
const forma = (d) => { if (!formas.has(d)) formas.set(d, new Path2D(d)); return formas.get(d); };

/** A prancheta de prata da tábua, com a ponta na letra, levada pela manopla do espectro. A mão se desfaz em riscos no pulso. */
function prancheta(g, x, y, tam, gira, t) {
  const P = PRANCHETA;
  g.save(); g.translate(x, y); g.rotate(gira); g.scale(tam / 120, tam / 120);
  const casco = new Path2D(`${P.corpo}${P.furo}`);
  g.fillStyle = '#8290ad'; g.fill(casco, 'evenodd');
  g.fillStyle = '#dfe6f2'; g.fill(forma(P.claro)); g.fillStyle = '#4a5474'; g.fill(forma(P.escuro));
  g.fillStyle = '#f3f7fd'; g.fill(new Path2D(`${P.aro}${P.furo}`), 'evenodd');
  g.lineJoin = 'round'; g.strokeStyle = '#12162a'; g.lineWidth = 3; g.stroke(forma(P.corpo)); g.lineWidth = 2; g.stroke(forma(P.furo)); g.stroke(forma(P.aro));
  g.fillStyle = '#1f3585'; g.fill(forma(P.palma)); g.lineWidth = 2.6; g.stroke(forma(P.palma));
  P.dedos.forEach((d, i) => { g.fillStyle = i % 3 ? '#3557c4' : '#2743a3'; g.fill(forma(d)); g.lineWidth = 2.6; g.stroke(forma(d)); });
  g.strokeStyle = '#8fb4ff'; g.lineWidth = 3; g.stroke(forma(P.juntas)); g.strokeStyle = '#12162a'; g.lineWidth = 1.4; g.stroke(forma(P.juntas));
  for (let j = 0; j < 22; j++) {
    const n = j + Math.floor(t / 70) * .37, yy = 84 + j * 3, some = j / 22, w = 62 * (1 - some * .75);
    const a = -w + sorte(n) * 34 * (.4 + some), b = w - sorte(n + 9) * 34 * (.4 + some);
    if (b > a) { g.fillStyle = ['#3557c4', '#7fe6fb', '#2743a3', '#e9fcff'][Math.floor(sorte(n + 4) * 4)]; g.fillRect(a, yy, b - a, 3.2); }
  }
  g.restore();
}

// ---------------------------------------------------------------- a carta ao fundo

/** As medidas da carta de verdade (813 por 1185) e onde fica a janela da arte nela. */
const CARTA = { w: 813, h: 1185, arte: [98, 217, 617, 617] };

/** Uma imagem em tiras: uma ou outra escorrega (`solta`, de 0 a 1, diz quantas), e todas fogem pelos dois lados com `sai`. */
function tiras(g, fonte, x, y, w, h, { sai, solta, t, longe }) {
  if (sai <= 0 && solta <= 0) { g.drawImage(fonte, x, y, w, h); return; }
  const n = Math.ceil(h / 4), tique = Math.floor(t / 80), fw = fonte.naturalWidth, fh = fonte.naturalHeight;
  for (let j = 0; j < n; j++) {
    const foge = parte(prende(sai * 1.5 - sorte(j + .3) * .5)), escorrega = sorte(j * 3 + tique) < solta ? (sorte(j + tique) - .5) * (22 + 60 * solta) : 0;
    const dx = (sorte(j + .9) < .5 ? -1 : 1) * foge * longe + escorrega;
    if (Math.abs(dx) < longe) g.drawImage(fonte, 0, fh * j / n, fw, fh / n, x + dx, y + h * j / n, w, h / n + .6);
  }
}

// ---------------------------------------------------------------- a cena

/**
 * Escreve a palavra. `cartas`: os cinco retângulos na camada, na ordem de
 * `LETRAS` (`null` onde a zona não foi achada: aquela carta surge do meio), e
 * `artes`, as cinco imagens. A primeira, o
 * Destiny Board, cresce até encher a tela e fica de fundo, inteira; `grande` é a
 * imagem dela em tamanho cheio (enquanto não chega, vale a pequena). Termina com a camada limpa. Um toque na tela pula
 * para a saída. `quieto`: quem pede menos movimento vê a palavra parada.
 */
export function escreverDeath(camada, { cartas = [], artes = [], grande = null, aoTocar = () => {}, quieto = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches }) {
  const L = innerWidth, A = innerHeight, dpr = Math.min(2, devicePixelRatio || 1);
  const tela = document.createElement('canvas');
  tela.width = Math.round(L * dpr); tela.height = Math.round(A * dpr);
  // Ela recebe o toque (a camada não recebe): pular a cena não pode apertar o botão que está atrás.
  tela.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;z-index:60;pointer-events:auto';
  tela.setAttribute('role', 'img'); tela.setAttribute('aria-label', 'D E A T H: o Destiny Board se completou');
  const g = tela.getContext('2d');
  camada.append(tela);

  // O Destiny Board enche a tela do celular; a palavra atravessa a arte dele, em
  // cima de onde ela tem a letra, e passa um pouco para fora dos dois lados.
  const mw = Math.min(L * .96, A * .9 * CARTA.w / CARTA.h), mh = mw * CARTA.h / CARTA.w, my = Math.max(8, (A - mh) * .46);
  const jy = my + CARTA.arte[1] * mw / CARTA.w, jl = CARTA.arte[2] * mw / CARTA.w;
  const passo = mw * .925 / 5, lw = passo * .9, lh = jl * .47, cy = jy + jl * .57, base = cy + lh / 2;
  const mao = passo * 1.35;
  const coluna = (i) => L / 2 + (i - 2) * passo;
  const cw = passo * .9, ch = cw * 1.458;
  const letras = LETRAS.map(([, l], i) => riscos(l, i + 1));
  const imagens = artes.map((src) => { const im = new Image(); im.src = src; return im; });

  const cheia = grande ? Object.assign(new Image(), { src: grande }) : null;

  // O escuro entra riscado dos dois lados, na mesma língua das letras.
  const faixas = [];
  for (let y = 0, j = 0; y < A; j++) { const h = entre(3, 13, sorte(j + .2)); faixas.push({ y, h: h + 1, n: j, tom: ['#0a0716', '#0d0a1e', '#0a0716', '#130c26', '#0a0716', '#1a0d22'][Math.floor(sorte(j + .7) * 6)] }); y += h; }
  function escuro(t) {
    const brilho = t >= BATE ? .62 * (1 - trecho(t, BATE, 200)) : 0;
    for (const f of faixas) {
      const a = sorte(f.n + .4) * .5, entra = chega(prende(trecho(t, 0, 420) * 1.5 - a)), sai = parte(prende(trecho(t, SAI, FIM - SAI) * 1.5 - a));
      const meio = (L / 2 + 2) * entra * (1 - sai);
      if (meio < 1) continue;
      g.fillStyle = brilho > sorte(f.n + .9) ? PALIDAS[f.n % 4] : f.tom;
      if (sai > 0) g.fillRect(L / 2 - meio, f.y, meio * 2, f.h);
      else { g.fillRect(0, f.y, meio, f.h); g.fillRect(L - meio, f.y, meio, f.h); }
    }
  }

  /** O Destiny Board sai da zona dele, cresce até o fundo e fica; cada letra faz a carta falhar, e a batida mais ainda. */
  function oTabuleiro(t, choque) {
    const im = cheia?.complete && cheia.naturalWidth ? cheia : imagens[0];
    if (!im?.complete || !im.naturalWidth) return;
    const p = macio(trecho(t, SOBEM - 80, VOO + 160)), de = cartas[0] ?? { left: L / 2 - 2, top: cy - 3, width: 4, height: 6 };
    const w = entre(de.width, mw, p), h = entre(de.height, mh, p), x = entre(de.left + de.width / 2, L / 2, p), y = entre(de.top + de.height / 2, my + mh / 2, p);
    const letra = Math.max(...LETRAS.map((_, i) => { const q = trecho(t, PRIMEIRA + PASSO * i, 260); return q > 0 ? 1 - q : 0; }));
    g.save(); g.translate(x, y); g.rotate(Math.sin(p * Math.PI) * -.09);
    tiras(g, im, -w / 2, -h / 2, w, h, { sai: trecho(t, SAI, FIM - SAI), solta: p < 1 ? 0 : .02 + .12 * letra + .6 * choque, t, longe: L });
    g.restore();
  }

  /** O pé do fogo se desfaz em riscos, como a letra; e riscos acesos sobem dele. */
  function riscosDoFogo(t, forca) {
    const tique = Math.floor(t / 75);
    for (let i = 0; i < 5; i++) {
      const f = Math.min(1, forca(coluna(i)));
      if (f <= .05) continue;
      for (let y = -3, j = 0; y < lh * .13; y += 2.6, j++) {
        const n = i * 40 + j + tique * .61, some = Math.max(0, y) / (lh * .13), w = passo * (1.12 - some * .8) * (.55 + .5 * sorte(n)) * f;
        g.fillStyle = some < .3 ? PALIDAS[j % 4] : ['#35c3ee', '#1487bd', '#a6f0fd'][Math.floor(sorte(n + 5) * 3)];
        g.fillRect(coluna(i) + (sorte(n + 2) - .5) * passo * .5 - w / 2, base + y, w, 2.4);
      }
      for (let j = 0; j < 9; j++) {
        const n = i * 53 + j * 5, u = (t / entre(700, 1300, sorte(n)) + sorte(n + 1)) % 1, w = entre(3, 13, sorte(n + 2)) * (1 - u) * f;
        g.fillStyle = sorte(n + 3) < .3 ? BRASAS[j % 3] : PALIDAS[j % 4];
        g.fillRect(coluna(i) + (sorte(n + 4) - .5) * passo * 1.1 + Math.sin(u * 5 + n) * 7, base - lh * (.9 + u * 1.5 * f), w, 2.2);
      }
    }
  }

  function umaCarta(i, t) {
    const nasce = PRIMEIRA + PASSO * i, p = macio(trecho(t, SOBEM + i * 70, VOO)), queima = trecho(t, nasce - 40, 300);
    if (queima >= 1) return;
    const de = cartas[i] ?? { left: coluna(i) - cw / 2, top: cy - ch / 2, width: cw, height: ch };
    const w = entre(de.width, cw, p), h = entre(de.height, ch, p), x = entre(de.left + de.width / 2, coluna(i), p), y = entre(de.top + de.height / 2, cy, p) - Math.sin(p * Math.PI) * A * .035;
    g.save(); g.translate(x, y); g.rotate(Math.sin(p * Math.PI) * (i - 2) * .05);
    // O fogo come a carta de baixo para cima, com a borda riscada.
    if (queima > 0) {
      g.beginPath();
      for (let k = 0; k < 14; k++) { const alto = h * prende(1.1 - queima * 1.35 + (sorte(i * 9 + k) - .5) * .2); g.rect(-w / 2 + w * k / 14, -h / 2, w / 14 + 1, alto); }
      g.clip();
    }
    const im = imagens[i];
    if (im?.complete && im.naturalWidth) g.drawImage(im, -w / 2, -h / 2, w, h);
    else { g.fillStyle = '#2b1d4a'; g.fillRect(-w / 2, -h / 2, w, h); }
    g.restore();
  }

  function umaLetra(i, t) {
    const nasce = PRIMEIRA + PASSO * i, p = trecho(t, nasce, 340);
    if (p <= 0) return;
    const e = lw / 100, ey = lh / 150, sai = trecho(t, SAI, FIM - SAI), tranco = t >= BATE ? 1 - trecho(t, BATE, 260) : 0, tique = Math.floor(t / 80);
    const x = coluna(i) - lw / 2, y = cy - lh / 2, alto = LINHA * ey + .6;
    const linhas = letras[i].map((r) => {
      const entra = chega(prende(p * 1.45 - r.atraso)), foge = parte(prende(sai * 1.45 - r.atraso));
      const treme = sorte(r.y * 7 + tique * 3.7 + i) < .05 ? (sorte(r.n + tique) - .5) * 13 : 0;
      const dx = r.lado * ((1 - entra) * passo * 1.5 + foge * L * .8) + treme + tranco * (sorte(r.n + tique) - .5) * 46 * e;
      return { r, entra: entra * (1 - foge), x0: x + r.x0 * e + dx, x1: x + r.x1 * e + dx, y: y + r.y * ey };
    }).filter((l) => l.entra > .02);
    for (const l of linhas) { g.fillStyle = l.r.palida; g.fillRect(l.x0 - l.r.halo * e, l.y - 1, l.x1 - l.x0 + l.r.halo * 2 * e, alto + 2); }
    for (const l of linhas) { g.fillStyle = TINTA; g.fillRect(l.x0 - 1.6 * e, l.y, l.x1 - l.x0 + 3.2 * e, alto); }
    for (const l of linhas) {
      const w = l.x1 - l.x0;
      g.fillStyle = l.r.cor; g.fillRect(l.x0 + 1.4 * e, l.y, w - 2.8 * e, alto - .9);
      if (l.r.brasa) { g.fillStyle = l.r.corBrasa; const b = w * l.r.brasa; g.fillRect(l.r.naEsquerda ? l.x0 + 1.4 * e : l.x1 - b - 1.4 * e, l.y, b, alto - .9); }
    }
  }

  /** A prancheta chega pela esquerda, para em cada letra e cai fora quando a última acende. */
  function aPrancheta(t) {
    const entra = PRIMEIRA - 420;
    if (t < entra || t > ultima + 620) return;
    let x = entre(-passo, coluna(0), chega(trecho(t, entra, 360))), gira = (1 - trecho(t, entra, 360)) * -.35;
    for (let i = 1; i < 5; i++) { const p = macio(trecho(t, PRIMEIRA + PASSO * i - 270, 230)); if (p > 0) { x = entre(coluna(i - 1), coluna(i), p); gira = Math.sin(p * Math.PI) * .22; } }
    const cai = parte(trecho(t, ultima + 160, 460));
    const toca = Math.max(...LETRAS.map((_, i) => { const p = trecho(t, PRIMEIRA + PASSO * i - 40, 200); return p > 0 && p < 1 ? Math.sin(p * Math.PI) : 0; }));
    prancheta(g, x, base + lh * .16 + mao * .56 + Math.sin(t / 90) * 1.2 - toca * mao * .12 + cai * A * .7, mao, gira, t);
  }

  function quadro(t) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, L, A);
    escuro(t);
    const choque = t >= BATE ? 1 - trecho(t, BATE, 420) : 0, bate = t >= BATE ? 1 + .05 * chega(trecho(t, BATE, 900)) + .16 * choque ** 2 : 1 - .05 * macio(trecho(t, ultima + 420, 300));
    g.translate(Math.sin(t * .09) * 11 * choque, Math.cos(t * .11) * 9 * choque);
    g.save(); g.translate(L / 2, cy); g.scale(1 + .05 * choque ** 2, 1 + .05 * choque ** 2); g.translate(-L / 2, -cy); oTabuleiro(t, choque); g.restore();
    g.translate(L / 2, cy); g.scale(bate, bate); g.translate(-L / 2, -cy);
    const apaga = 1 - trecho(t, SAI, 360);
    const acesas = [0, 1, 2, 3, 4].map((i) => {
      const p = trecho(t, PRIMEIRA + PASSO * i - 60, 260), pico = Math.sin(trecho(t, PRIMEIRA + PASSO * i - 60, 520) * Math.PI) * .3;
      return p <= 0 ? 0 : (chega(p) * .86 + pico + (t >= BATE ? .75 * choque - .24 * trecho(t, BATE, 420) : 0)) * apaga;
    });
    const forca = (x) => {
      const c = (x - coluna(0)) / passo, i = Math.floor(c), p = c - i;
      const em = (k) => acesas[k] ?? 0;
      return i < 0 ? em(0) * macio(prende(1 + c / .62)) : i >= 4 ? em(4) * macio(prende(1 - (c - 4) / .62)) : entre(em(i), em(i + 1), macio(p));
    };
    for (let i = 1; i < 5; i++) if (t < PRIMEIRA + PASSO * i - 40) umaCarta(i, t);
    if (acesas[0] > .02) arder(g, { de: coluna(0) - passo * .64, ate: coluna(4) + passo * .64, base, lw, lh, forca, t });
    riscosDoFogo(t, forca);
    for (let i = 1; i < 5; i++) if (t >= PRIMEIRA + PASSO * i - 40) umaCarta(i, t);
    for (let i = 0; i < 5; i++) umaLetra(i, t);
    aPrancheta(t);
  }

  // Os sons saem quando o relógio passa por eles; pular não os toca em fila.
  const sons = quieto ? [[0, 'death-palavra', {}]] : [[0, 'death-sussurro', { vario: 0 }], ...LETRAS.map((_, i) => [PRIMEIRA + PASSO * i, 'death-letra', { vario: 0, altura: 1 - i * .075 }]), [BATE, 'death-palavra', { vario: 0 }]];

  return new Promise((acabou) => {
    let comeco = performance.now(), ultimo = 0, vivo = true;
    const fim = () => { if (!vivo) return; vivo = false; clearTimeout(guarda); removeEventListener('pointerdown', pula, true); tela.remove(); acabou(); };
    const pula = () => { const t = performance.now() - comeco; if (!quieto && t > NAO_PULA_ANTES && t < SAI) { comeco -= SAI - t; sons.length = 0; } };
    // Aba escondida não desenha quadro nenhum: o fim do duelo não espera por ela.
    const guarda = setTimeout(fim, FIM + 1500);
    addEventListener('pointerdown', pula, true);
    const anda = (agora) => {
      if (!vivo) return;
      const t = Math.max(0, agora - comeco);
      while (sons.length && sons[0][0] <= t) { const [, nome, o] = sons.shift(); aoTocar(nome, o); }
      if (quieto) { if (!ultimo) { ultimo = 1; quadro(BATE + 900); } if (t > 1700) return fim(); }
      else { if (t >= FIM) return fim(); quadro(t); }
      requestAnimationFrame(anda);
    };
    requestAnimationFrame(anda);
  });
}

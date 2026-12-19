/**
 * OS SONS FEITOS AQUI — sintetizados em número, sem gravação nenhuma.
 *
 * Hoje é um só: o ESTOURO, que é o `web/sons/destruicao-rachada.mp3` (o som da
 * destruição padrão) desde 13/12/2026. Nasceu de um pedido do dono: que quem
 * jogou o Tag Force clássico sinta "uma similaridade confortável" nos efeitos.
 * Os sons do clássico foram MEDIDOS (envelope, brilho, onde mora a energia,
 * para onde o som anda) e este foi feito do zero com o mesmo caráter: estoura no
 * instante zero, segura o ruído uns 250 ms, o grave morre primeiro e sobra um
 * chiado que vai ficando agudo, com faíscas. Nenhuma amostra do jogo entra aqui
 * nem no repositório (`web/sons/LEIA-ME.txt`).
 *
 * Na mesma rodada o dono RECUSOU a invocação (o "Holograma": um acorde agudo que
 * sobe, segura e desce) e a ativação (a "Subida": sopro e tons subindo juntos) —
 * ficaram os de antes. O código delas, e a seção da bancada que comparava cada
 * proposta com o som de hoje, estão no commit 9da76206, para quando voltar.
 *
 * Desde a mesma data, também os cinco das ESPADAS DA LUZ REVELADORA (cravar,
 * o arco surgindo, a Batalha, rachar e partir). Esses nasceram na bancada,
 * tocados pelo Web Audio da página, e foi ASSIM que o dono os ouviu e aprovou:
 * aqui é a mesma conta feita em número (`webAudio`, abaixo).
 *
 * Refazer os mp3 (o ruído tem semente, então sai igual toda vez; pede ffmpeg).
 * Com nomes, refaz só aqueles:
 *
 *     node tools/sons-sintetizados.mjs [espada-crava espadas-surgem …]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const SR = 44100;

// ------------------------------------------------------------------ as peças
function semente(n) { let s = n >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const vazio = (s) => new Float32Array(Math.ceil(s * SR));
const amp = (db) => (db <= -90 ? 0 : 10 ** (db / 20));
/** Uma curva por pontos `[tempo, dB]`, reta em dB: a subida e a queda saem exponenciais, como as de verdade. */
const curva = (p) => (t) => { if (t <= p[0][0]) return p[0][1]; for (let i = 1; i < p.length; i++) { const [t0, v0] = p[i - 1], [t1, v1] = p[i]; if (t <= t1) return v0 + (v1 - v0) * (t - t0) / (t1 - t0); } return p[p.length - 1][1]; };
const ruido = (s, r) => { const y = vazio(s); for (let i = 0; i < y.length; i++) y[i] = r() * 2 - 1; return y; };

/** Uma senoide que segue `freq(t)`. */
function tom(s, freq, fase = 0) {
  const y = vazio(s); let ph = fase;
  for (let i = 0; i < y.length; i++) { ph += 2 * Math.PI * (typeof freq === 'number' ? freq : freq(i / SR)) / SR; y[i] = Math.sin(ph); }
  return y;
}

/** O biquad de sempre (RBJ), com a frequência podendo andar no tempo. `bp` tem pico de 0 dB. */
function filtro(x, tipo, freq, Q = 0.707) {
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0, b1, b2, a1, a2;
  const coef = (f) => {
    const w = 2 * Math.PI * Math.min(Math.max(f, 10), SR * 0.45) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * Q), a0 = 1 + al;
    const [B0, B1, B2] = tipo === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : tipo === 'hp' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [al, 0, -al];
    b0 = B0 / a0; b1 = B1 / a0; b2 = B2 / a0; a1 = -2 * c / a0; a2 = (1 - al) / a0;
  };
  const fixa = typeof freq === 'number'; if (fixa) coef(freq);
  for (let i = 0; i < x.length; i++) {
    if (!fixa && i % 32 === 0) coef(freq(i / SR));
    const v = x[i], o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}

/** Multiplica pela curva (em dB) e por um ganho. */
function envelope(x, c, ganho = 0) { const f = curva(c); for (let i = 0; i < x.length; i++) x[i] *= amp(f(i / SR) + ganho); return x; }
/** Soma `x` em `alvo` a partir de `t` segundos. */
function soma(alvo, x, t = 0, g = 1) { const o = Math.round(t * SR); for (let i = 0; i < x.length && o + i < alvo.length; i++) if (o + i >= 0) alvo[o + i] += x[i] * g; return alvo; }

/** Uma sala pequena (Freeverb reduzido): é a cauda que deixa o som "de jogo" e não de laboratório. */
function sala(x, molhado = 0.15, tamanho = 0.78) {
  const pentes = [1116, 1188, 1277, 1356].map((n) => ({ b: new Float32Array(n), i: 0, f: 0 })), passa = [556, 441].map((n) => ({ b: new Float32Array(n), i: 0 }));
  const y = new Float32Array(x.length);
  for (let n = 0; n < x.length; n++) {
    let s = 0;
    for (const p of pentes) { const o = p.b[p.i]; p.f = o * 0.6 + p.f * 0.4; p.b[p.i] = x[n] * 0.5 + p.f * tamanho; p.i = (p.i + 1) % p.b.length; s += o; }
    for (const a of passa) { const o = a.b[a.i]; a.b[a.i] = s + o * 0.5; a.i = (a.i + 1) % a.b.length; s = o - s * 0.5; }
    y[n] = x[n] + s * molhado * 0.25;
  }
  return y;
}

/** O acabamento: tira o DC, corta o agudo onde o portátil cortava, normaliza o pico e apaga o fim. */
function acaba(x, { corte = 13000, pico = -6 } = {}) {
  let y = filtro(x, 'hp', 30);
  y = filtro(filtro(y, 'lp', corte), 'lp', corte);
  let m = 0; for (const v of y) m = Math.max(m, Math.abs(v));
  const g = amp(pico) / (m || 1), fim = Math.round(0.012 * SR);
  for (let i = 0; i < y.length; i++) y[i] *= g * Math.min(1, (y.length - i) / fim);
  return y;
}

// ------------------------------------------------------------------ o volume que o ouvido sente

/**
 * O volume PERCEBIDO de um som curto, em LUFS: o pior trecho de 400 ms depois do
 * filtro K da BS.1770 (o ouvido pesa o agudo ~4 dB a mais e quase ignora o grave
 * fundo). RMS não serve: em 13/12/2026 um acorde em 3 kHz igualado por RMS a um
 * baque de 100 Hz tocou ~11 dB mais alto que ele, no fone do dono. Som novo
 * nunca entra mais alto que o que ele troca.
 */
export function volumePercebido(x, sr) {
  const bq = (x, f0, Q, prat) => {
    const w = 2 * Math.PI * f0 / sr, c = Math.cos(w), al = Math.sin(w) / (2 * Q), y = new Float32Array(x.length);
    let b0, b1, b2, a0, a1, a2;
    if (prat) { const A = 10 ** (4 / 40), r = 2 * Math.sqrt(A) * al; b0 = A * ((A + 1) + (A - 1) * c + r); b1 = -2 * A * ((A - 1) + (A + 1) * c); b2 = A * ((A + 1) + (A - 1) * c - r); a0 = (A + 1) - (A - 1) * c + r; a1 = 2 * ((A - 1) - (A + 1) * c); a2 = (A + 1) - (A - 1) * c - r; }
    else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = x[i], o = (b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o; }
    return y;
  };
  const k = bq(bq(x, 1681.97, 0.7072, true), 38.13, 0.5003, false), j = Math.round(0.4 * sr), passo = Math.round(0.05 * sr);
  let pior = 0;
  for (let a = 0; a === 0 || a + j <= k.length; a += passo) { let s = 0; for (let i = a; i < Math.min(a + j, k.length); i++) s += k[i] * k[i]; pior = Math.max(pior, s / j); }
  return -0.691 + 10 * Math.log10(pior || 1e-12);
}

// ------------------------------------------------------------------ o estouro (a destruição)

/** Ruído de banda larga no instante zero, um grave que morre logo e um chiado que fica, com faíscas. 0,75 s. */
export function estouro({ dur = 0.75, corte = 6000, faiscas = 12, r = semente(9) } = {}) {
  const y = vazio(dur);
  // o corpo: SEGURA uns 250 ms, e o passa-alta só começa a abrir depois de 150 ms,
  // então o som fica mais agudo enquanto cai. E um passa-baixa que começa fechado
  // (depois de um estalo de 12 ms com tudo) e abre até o corte.
  const abre = (t) => (t < 0.012 ? corte : t < 0.15 ? 1600 : 1600 * (corte / 1600) ** Math.min(1, (t - 0.15) / 0.25));
  soma(y, envelope(filtro(filtro(ruido(dur, r), 'hp', (t) => (t < 0.15 ? 120 : 120 * 8 ** Math.min(1, (t - 0.15) / 0.45))), 'lp', abre), [[0, -2], [0.012, -2], [0.02, 2], [0.1, 2], [0.25, -1], [0.4, -9], [0.55, -18], [dur, -40]]));
  soma(y, envelope(filtro(ruido(0.62, r), 'bp', 420, 0.7), [[0, 1], [0.2, 1], [0.35, -8], [0.6, -40]]));
  // o grave: ruído abafado e três tons que descem um pouco
  soma(y, envelope(filtro(ruido(0.45, r), 'lp', 350), [[0, 0], [0.02, -1], [0.2, -20], [0.42, -55]], -2));
  for (const f of [170, 240, 310]) soma(y, envelope(tom(0.45, (t) => f * (1 - 0.15 * Math.min(1, t / 0.2))), [[0, -4], [0.18, -24], [0.42, -60]], -3));
  // as faíscas, mais para o fim
  for (let i = 0; i < faiscas; i++) {
    const t = 0.12 + (dur - 0.15) * Math.sqrt(r()), d = 0.004 + r() * 0.014, f = 3500 + r() * 5500;
    soma(y, envelope(tom(d, f, r() * 6), [[0, -28 - r() * 10], [d, -60]]), t);
  }
  return acaba(sala(y, 0.12), { pico: -6, corte });
}

// ------------------------------------------------------------------ as Espadas da Luz Reveladora

/**
 * O MESMO desenho que a página da bancada toca pelo Web Audio, feito em número.
 * As três peças de lá, com a semântica do navegador: o `tom` sobe em linha
 * reta até o pico e cai exponencial até 1e-4; o `ruido` passa pelo passa-alta
 * do `BiquadFilter` (Q de 1 dB, que o navegador lê em decibéis) e cai
 * exponencial; o `baque` desce de 150 a 42 Hz. Os ganhos são os de lá e NADA é
 * normalizado: lá os sons sintetizados e os arquivos saíam pelo mesmo volume
 * geral, então o número que ficou é o volume que o dono ouviu ao lado dos outros.
 */
function webAudio(dur) {
  const y = vazio(dur);
  const desce = (g, t0, t1, t) => g * (1e-4 / g) ** Math.min(1, (t - t0) / (t1 - t0));
  return {
    y,
    tom(t, f, d, g, ataque = 0.004, tipo = 'sine') {
      let ph = 0;
      for (let i = Math.round(t * SR); i < Math.min(y.length, Math.round((t + d + 0.05) * SR)); i++) {
        const u = i / SR, a = u < t + ataque ? g * (u - t) / ataque : desce(g, t + ataque, t + d, u);
        ph += f / SR;
        const fr = ph % 1, onda = tipo === 'triangle' ? 1 - 4 * Math.abs(fr - 0.5) : Math.sin(2 * Math.PI * ph);
        y[i] += onda * a;
      }
    },
    ruido(t, d, corte, g, r) {
      const x = filtro(ruido(d, r), 'hp', corte, 10 ** (1 / 20));
      for (let i = 0; i < x.length; i++) { const o = Math.round(t * SR) + i; if (o < y.length) y[o] += x[i] * desce(g, 0, d, i / SR); }
    },
    baque(t, g) {
      let ph = 0;
      for (let i = Math.round(t * SR); i < Math.min(y.length, Math.round((t + 0.3) * SR)); i++) {
        const u = i / SR - t;
        ph += 150 * (42 / 150) ** Math.min(1, u / 0.14) / SR;
        y[i] += Math.sin(2 * Math.PI * ph) * desce(g, 0, 0.24, u);
      }
    },
    // O tom que DESLIZA para cima (`sobe` da bancada): a frequência anda em
    // exponencial de f0 a f1, e o volume sobe reto até 60% da duração e cai.
    sobe(t, f0, f1, d, g) {
      let ph = 0;
      for (let i = Math.round(t * SR); i < Math.min(y.length, Math.round((t + d + 0.05) * SR)); i++) {
        const u = i / SR - t;
        ph += f0 * (f1 / f0) ** Math.min(1, u / d) / SR;
        const a = u < d * 0.6 ? 1e-4 + (g - 1e-4) * u / (d * 0.6) : desce(g, d * 0.6, d, u);
        y[i] += Math.sin(2 * Math.PI * ph) * a;
      }
    },
  };
}

/** Só apaga o fim (12 ms): o resto é o que soou na bancada. */
const ate = (s) => { const fim = Math.round(0.012 * SR); for (let i = 0; i < s.y.length; i++) s.y[i] *= Math.min(1, (s.y.length - i) / fim); return s.y; };

/** A lâmina entra na mesa: um acorde metálico que fica, um estalo e o baque. */
export function espadaCrava(r = semente(21)) {
  const s = webAudio(1);
  [2150, 3240, 4710, 6180].forEach((f, i) => s.tom(0, f, 0.9 - i * 0.15, 0.06 / (i + 1)));
  s.ruido(0, 0.06, 3500, 0.15, r); s.baque(0, 0.3);
  return ate(s);
}
/** O arco de luz se abre: cinco sinos subindo, um atrás do outro, sobre um sopro. */
export function espadasSurgem(r = semente(22)) {
  const s = webAudio(1.8);
  [880, 1320, 1760, 2640, 3520].forEach((f, i) => s.tom(i * 0.045, f, 1.5, 0.045, 0.14));
  s.ruido(0, 0.7, 5000, 0.04, r);
  return ate(s);
}
/** A rachadura: um estalo seco e dois tiques agudos. */
export function espadasRacham(r = semente(23)) {
  const s = webAudio(0.2);
  s.ruido(0, 0.05, 2800, 0.12, r);
  s.tom(0, 3100, 0.09, 0.03, 0.002, 'triangle'); s.tom(0.035, 4300, 0.07, 0.02, 0.002, 'triangle');
  return ate(s);
}
/** A Batalha dele: as espadas lembram que estão ali, num sino curto. */
export function espadasLembram() {
  const s = webAudio(0.9);
  s.tom(0, 1760, 0.8, 0.08); s.tom(0, 2637, 0.7, 0.045); s.tom(0.09, 1760, 0.6, 0.04);
  return ate(s);
}
/** Elas se partem: dezesseis cacos de vidro e um chiado. */
export function espadasQuebram(r = semente(24)) {
  const s = webAudio(0.8);
  for (let i = 0; i < 16; i++) s.tom(r() * 0.32, 2400 + r() * 5200, 0.18 + r() * 0.2, 0.05, 0.002, 'triangle');
  s.ruido(0, 0.45, 3800, 0.24, r);
  return ate(s);
}

/** A mira travando no alvo: dois estalos curtos e secos, o segundo mais agudo. */
export function alvo(r = semente(25)) {
  const s = webAudio(0.25);
  s.tom(0, 1180, 0.07, 0.25, 0.002, 'triangle'); s.tom(0.055, 1570, 0.09, 0.22, 0.002, 'triangle');
  s.ruido(0.05, 0.03, 4000, 0.2, r);
  return ate(s);
}
/** O monstro que volta do Cemitério renasce: uma quinta suave que cresce por baixo da batida. */
export function renascer() {
  const s = webAudio(0.95);
  s.tom(0, 330, 0.75, 0.07, 0.16); s.tom(0.06, 495, 0.7, 0.045, 0.18); s.tom(0.12, 660, 0.6, 0.025, 0.2);
  return ate(s);
}

// O pacote abrindo e o drop chegando (14/12/2026, aprovados ouvidos na bancada).

/** A luz escapando pelo lacre: dois tons que sobem e um chiado claro. */
export function pacoteLuz(r = semente(26)) {
  const s = webAudio(0.7);
  s.sobe(0, 520, 1040, 0.55, 0.06); s.sobe(0.05, 780, 1560, 0.5, 0.035); s.ruido(0.1, 0.45, 7000, 0.04, r);
  return ate(s);
}
/** O lacre rasgando: papel, em dezesseis grãos curtos que sobem de tom. */
export function pacoteRasga(r = semente(27)) {
  const s = webAudio(0.36);
  for (let i = 0; i < 16; i++) s.ruido(i * 0.016 + r() * 0.006, 0.03, 1800 + i * 140, 0.06 + 0.1 * Math.sin(i / 15 * Math.PI), r);
  return ate(s);
}
/** A carta do drop pousando: um tapa de papel e um baque leve. */
export function dropPousa(r = semente(28)) {
  const s = webAudio(0.32);
  s.baque(0, 0.14); s.ruido(0, 0.035, 2400, 0.1, r);
  return ate(s);
}
/** A SR virando: duas notas. */
export function raraSr() {
  const s = webAudio(0.76);
  s.tom(0, 988, 0.45, 0.08, 0.004, 'triangle'); s.tom(0.09, 1480, 0.6, 0.07, 0.004, 'triangle');
  return ate(s);
}
/** A UR virando: um arpejo que sobe, um grave por baixo e um brilho. */
export function raraUr(r = semente(29)) {
  const s = webAudio(1.12);
  [784, 988, 1175, 1568, 1976].forEach((f, i) => s.tom(i * 0.065, f, 0.75 - i * 0.06, 0.07, 0.004, 'triangle'));
  s.tom(0, 196, 1, 0.06, 0.05); s.ruido(0.1, 0.8, 6500, 0.035, r);
  return ate(s);
}

// D E A T H, a palavra do Destiny Board se completando (19/12/2026, `web/js/death.js`).

/** O espectro chegando: um vento grave que cresce, com duas vozes quase iguais batendo uma na outra. */
export function deathSussurro(r = semente(31)) {
  const dur = 1.5, vento = filtro(ruido(dur, r), 'bp', (t) => 260 + 520 * (t / dur) ** 2, 1.6), y = vazio(dur);
  envelope(vento, [[0, -60], [0.9, -15], [1.25, -14], [dur, -60]]); soma(y, vento);
  for (const f of [98, 103.5]) soma(y, envelope(tom(dur, (t) => f * (1 + 0.03 * Math.sin(t * 5))), [[0, -60], [0.8, -21], [1.2, -21], [dur, -60]]));
  return y;
}
/** Uma letra: a pancada na madeira da tábua, um sino rachado e o fogo que pega. */
export function deathLetra(r = semente(32)) {
  const s = webAudio(1.25);
  s.baque(0, 0.34); s.ruido(0, 0.03, 1500, 0.16, r);
  [[220, 1.1, 0.12], [311, 0.9, 0.075], [587, 0.6, 0.04], [932, 0.35, 0.02]].forEach(([f, d, g]) => s.tom(0.004, f, d, g, 0.003));
  const fogo = filtro(ruido(0.6, r), 'bp', (t) => 500 + 900 * t, 0.8);
  soma(s.y, envelope(fogo, [[0, -40], [0.08, -17], [0.25, -24], [0.6, -60]]), 0.02);
  return ate(s);
}
/** A palavra inteira: o baque mais fundo, o acorde de trítono que fica e o fogo subindo. */
export function deathPalavra(r = semente(33)) {
  const s = webAudio(2.4);
  s.baque(0, 0.5); s.baque(0.07, 0.22); s.ruido(0, 0.09, 900, 0.2, r);
  [[55, 2.2, 0.2], [110, 2, 0.13], [155.6, 1.9, 0.1], [220, 1.6, 0.06], [311, 1.3, 0.035]].forEach(([f, d, g]) => s.tom(0.002, f, d, g, 0.006));
  const fogo = filtro(ruido(2, r), 'bp', (t) => 1100 * Math.exp(-t * 0.9) + 180, 0.7);
  soma(s.y, envelope(fogo, [[0, -30], [0.1, -12], [0.7, -18], [2, -60]]), 0.01);
  return ate(s);
}

/** O que está no jogo: o arquivo de `web/sons/` e quem o faz. */
export const SONS_SINTETIZADOS = [
  { arquivo: 'destruicao-rachada', nome: 'Estouro', aprovado: '13/12/2026', gerar: () => estouro() },
  { arquivo: 'espada-crava', nome: 'Espadas: cravar', aprovado: '13/12/2026', gerar: () => espadaCrava() },
  { arquivo: 'espadas-surgem', nome: 'Espadas: o arco de luz', aprovado: '13/12/2026', gerar: () => espadasSurgem() },
  { arquivo: 'espadas-racham', nome: 'Espadas: rachar', aprovado: '13/12/2026', gerar: () => espadasRacham() },
  { arquivo: 'espadas-lembram', nome: 'Espadas: a Batalha dele', aprovado: '13/12/2026', gerar: () => espadasLembram() },
  { arquivo: 'espadas-quebram', nome: 'Espadas: partir', aprovado: '13/12/2026', gerar: () => espadasQuebram() },
  { arquivo: 'alvo', nome: 'O alvo: a mira travando', aprovado: '13/12/2026', gerar: () => alvo() },
  { arquivo: 'renascer', nome: 'O renascer', aprovado: '13/12/2026', gerar: () => renascer() },
  { arquivo: 'pacote-luz', nome: 'O pacote: a luz no lacre', aprovado: '14/12/2026', gerar: () => pacoteLuz() },
  { arquivo: 'pacote-rasga', nome: 'O pacote: o lacre rasgando', aprovado: '14/12/2026', gerar: () => pacoteRasga() },
  { arquivo: 'drop-pousa', nome: 'O drop: a carta pousando', aprovado: '14/12/2026', gerar: () => dropPousa() },
  { arquivo: 'rara-sr', nome: 'A SR virando', aprovado: '14/12/2026', gerar: () => raraSr() },
  { arquivo: 'rara-ur', nome: 'A UR virando', aprovado: '14/12/2026', gerar: () => raraUr() },
  { arquivo: 'death-sussurro', nome: 'D E A T H: o espectro chega', aprovado: '19/12/2026', gerar: () => deathSussurro() },
  { arquivo: 'death-letra', nome: 'D E A T H: uma letra', aprovado: '19/12/2026', gerar: () => deathLetra() },
  { arquivo: 'death-palavra', nome: 'D E A T H: a palavra', aprovado: '19/12/2026', gerar: () => deathPalavra() },
];

/** WAV mono de 16 bits. */
export function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}

// ------------------------------------------------------------------ refazer os mp3
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const pedidos = process.argv.slice(2);
  for (const s of SONS_SINTETIZADOS.filter((x) => !pedidos.length || pedidos.includes(x.arquivo))) {
    const x = s.gerar(), saida = path.join(raiz, 'web/sons', `${s.arquivo}.mp3`), tmp = `${saida}.wav`;
    fs.writeFileSync(tmp, wav(x));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-ac', '1', '-ar', String(SR), '-b:a', '128k', saida]);
    fs.unlinkSync(tmp);
    console.log(`web/sons/${s.arquivo}.mp3 (${s.nome}): ${(x.length / SR).toFixed(2)} s, ${volumePercebido(x, SR).toFixed(1)} LUFS`);
  }
}

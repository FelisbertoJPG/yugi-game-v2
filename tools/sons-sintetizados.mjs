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
 * Refazer o mp3 (o ruído tem semente, então sai igual toda vez; pede ffmpeg):
 *
 *     node tools/sons-sintetizados.mjs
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

/** O que está no jogo: o arquivo de `web/sons/` e quem o faz. */
export const SONS_SINTETIZADOS = [
  { arquivo: 'destruicao-rachada', nome: 'Estouro', aprovado: '13/12/2026', gerar: () => estouro() },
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
  for (const s of SONS_SINTETIZADOS) {
    const x = s.gerar(), saida = path.join(raiz, 'web/sons', `${s.arquivo}.mp3`), tmp = `${saida}.wav`;
    fs.writeFileSync(tmp, wav(x));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-ac', '1', '-ar', String(SR), '-b:a', '128k', saida]);
    fs.unlinkSync(tmp);
    console.log(`web/sons/${s.arquivo}.mp3 (${s.nome}): ${(x.length / SR).toFixed(2)} s, ${volumePercebido(x, SR).toFixed(1)} LUFS`);
  }
}

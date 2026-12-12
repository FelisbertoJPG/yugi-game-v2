/**
 * AS MÚSICAS DE QUEM JOGA — três arquivos, um por situação do duelo (12/12/2026).
 *
 * Eles ficam SÓ neste aparelho (IndexedDB): nada é enviado, e o repositório e o
 * site não carregam música nenhuma.
 *
 * Trilha de jogo costuma vir gravada assim: o trecho toca duas vezes e some no fim.
 * Repetir o arquivo inteiro daria um silêncio a cada volta, então ao escolher a
 * faixa procura-se a distância em que ela é igual a ela mesma, e o loop é esse.
 */
import { contexto } from './sons.js';

export const TEMAS = { normal: 'Genérica', perdendo: 'Perdendo', ganhando: 'Ganhando' };

// ------------------------------------------------------------------ o ponto de loop

function fft(re, im, cos, sen) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let L = 2; L <= n; L <<= 1) {
    const m = L >> 1, s = n / L;
    for (let i = 0; i < n; i += L) for (let k = 0; k < m; k++) {
      const c = cos[k * s], d = sen[k * s], p = i + k, q = p + m;
      const r = re[q] * c - im[q] * d, t = re[q] * d + im[q] * c;
      re[q] = re[p] - r; im[q] = im[p] - t; re[p] += r; im[p] += t;
    }
  }
}

/**
 * Onde repetir a faixa: `{ de, ate }` em segundos. `x` é o som em um canal só.
 * Sem repetição clara dentro dela, vai do começo ao fim, sem o silêncio da cauda.
 */
export function acharLoop(x, sr) {
  const dur = x.length / sr;
  let fim = x.length - 1;
  while (fim > 0 && Math.abs(x[fim]) < 0.01) fim--;
  const inteira = { de: 0, ate: Math.max(0.1, fim / sr) };
  if (dur < 24) return inteira;

  // 1. procura grossa, com a faixa reduzida a ~2,7 kHz
  const M = Math.max(1, Math.round(sr / 2756)), y = new Float32Array(Math.floor(x.length / M)), fr = sr / M;
  for (let i = 0; i < y.length; i++) { let s = 0; for (let k = 0; k < M; k++) s += x[i * M + k]; y[i] = s / M; }
  const acum = new Float64Array(y.length + 1);
  for (let i = 0; i < y.length; i++) acum[i + 1] = acum[i] + y[i] * y[i];
  let N = 1; while (N < y.length * 1.25) N <<= 1;
  const cos = new Float64Array(N / 2), sen = new Float64Array(N / 2);
  for (let k = 0; k < N / 2; k++) { const a = -2 * Math.PI * k / N; cos[k] = Math.cos(a); sen[k] = Math.sin(a); }
  const Yr = new Float64Array(N), Yi = new Float64Array(N);
  Yr.set(y); fft(Yr, Yi, cos, sen);
  let melhor = null;
  for (const onde of [0.11, 0.17, 0.24]) {
    const o = Math.round(onde * y.length), W = Math.round(4 * fr), e = acum[o + W] - acum[o];
    if (!(e > 1e-6)) continue;
    const r = new Float64Array(N), i0 = new Float64Array(N);
    for (let i = 0; i < W; i++) r[i] = y[o + i];
    fft(r, i0, cos, sen);
    for (let k = 0; k < N; k++) { const a = Yr[k] * r[k] + Yi[k] * i0[k], b = Yi[k] * r[k] - Yr[k] * i0[k]; r[k] = a; i0[k] = -b; }
    fft(r, i0, cos, sen);
    for (let p = o + Math.round(10 * fr); p + W < y.length; p++) {
      const c = r[p] / N / Math.sqrt(e * (acum[p + W] - acum[p]) + 1e-12);
      if (!melhor || c > melhor.c) melhor = { c, L: p - o, o };
    }
  }
  if (!melhor || melhor.c < 0.85) return inteira;

  // 2. acerta a distância amostra por amostra
  const a = melhor.o * M, n = Math.round(sr / 2);
  let L = melhor.L * M, top = -2;
  for (let d = -2 * M; d <= 2 * M; d++) {
    let s = 0, p = 0, q = 0;
    for (let i = a; i < a + n; i++) { const u = x[i], v = x[i + melhor.L * M + d]; s += u * v; p += u * u; q += v * v; }
    const c = s / Math.sqrt(p * q + 1e-12);
    if (c > top) { top = c; L = melhor.L * M + d; }
  }
  // 3. emenda onde a onda dos dois lados é a mais parecida
  let S = a, menor = Infinity;
  for (let i = a; i < a + sr && i + L + 24 < x.length; i++) {
    let e = Math.abs(x[i]) * 0.05;
    for (let k = -8; k <= 8; k++) e += Math.abs(x[i + k] - x[i + k + L]);
    if (e < menor) { menor = e; S = i; }
  }
  return { de: S / sr, ate: (S + L) / sr };
}

// ------------------------------------------------------------------ o guardado

const abrir = () => new Promise((ok, no) => {
  const r = indexedDB.open('classicduels', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('musicas', { keyPath: 'tema' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function banco(modo, faz) {
  const db = await abrir();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction('musicas', modo), r = faz(t.objectStore('musicas'));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
}

/** O nome do arquivo de cada tema (`null` onde não há). Nunca lança. */
export async function faixasGuardadas() {
  const r = Object.fromEntries(Object.keys(TEMAS).map((t) => [t, null]));
  try { for (const f of await banco('readonly', (s) => s.getAll())) if (f.tema in r) r[f.tema] = f.nome; } catch { /* sem IndexedDB */ }
  return r;
}
export async function tirarFaixa(tema) { prontas.delete(tema); await banco('readwrite', (s) => s.delete(tema)); }

/** Guarda um arquivo escolhido pela pessoa. Lança com uma frase que se pode mostrar. */
export async function guardarFaixa(tema, arquivo) {
  const ctx = contexto();
  if (!ctx) throw new Error('este navegador não toca música');
  const dados = await arquivo.arrayBuffer();
  let som;
  try { som = await ctx.decodeAudioData(dados.slice(0)); } catch { throw new Error('não consegui abrir este arquivo como música'); }
  const { de, ate } = acharLoop(umCanal(som), som.sampleRate);
  await banco('readwrite', (s) => s.put({ tema, nome: arquivo.name, dados, de, ate }));
  prontas.delete(tema);
}
function umCanal(som) {
  const a = som.getChannelData(0), b = som.numberOfChannels > 1 ? som.getChannelData(1) : a, x = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) x[i] = (a[i] + b[i]) / 2;
  return x;
}

const prontas = new Map();
/** A faixa de um tema, pronta para tocar. Tema sem faixa usa a genérica. */
export async function faixaPronta(tema) {
  const nomes = await faixasGuardadas(), qual = nomes[tema] ? tema : nomes.normal ? 'normal' : null;
  if (!qual) return null;
  if (!prontas.has(qual)) {
    const g = await banco('readonly', (s) => s.get(qual)), ctx = contexto(), som = await ctx.decodeAudioData(g.dados.slice(0));
    // Só o pedaço que toca fica na memória: uma faixa inteira são 40 MB, e o celular sente.
    const n = Math.min(som.length, Math.ceil((g.ate + 0.1) * som.sampleRate)), curto = ctx.createBuffer(som.numberOfChannels, n, som.sampleRate);
    for (let c = 0; c < som.numberOfChannels; c++) curto.copyToChannel(som.getChannelData(c).subarray(0, n), c);
    while (prontas.size > 1) prontas.delete(prontas.keys().next().value);
    prontas.set(qual, { chave: `${qual}:${g.nome}`, som: curto, de: g.de, ate: Math.min(g.ate, n / som.sampleRate) });
  }
  return prontas.get(qual);
}

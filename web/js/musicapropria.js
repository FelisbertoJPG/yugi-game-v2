/**
 * AS MÚSICAS DO JOGO — uma por situação do duelo, e a `main`, que é a das outras
 * telas (`musicadastelas.js`) (12/12/2026). Vêm de dois lugares:
 *
 *   as do JOGO      `web/musicas/<tema>.mp3`, iguais para todo mundo. O repositório
 *                   e o site são públicos: ali só entra música de uso livre.
 *   as de QUEM JOGA os arquivos que a pessoa escolhe. Ficam SÓ neste aparelho
 *                   (IndexedDB), nada é enviado, e vencem as do jogo.
 *
 * Trilha de jogo costuma vir gravada assim: o trecho toca duas vezes e some no fim.
 * Repetir o arquivo inteiro daria um silêncio a cada volta, então ao escolher a
 * faixa procura-se a distância em que ela é igual a ela mesma, e o loop é esse.
 */
import { contexto } from './sons.js';

export const TEMAS = { main: 'Telas', normal: 'Genérica', perdendo: 'Perdendo', ganhando: 'Ganhando' };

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
export async function tirarFaixa(tema) { prontas.delete(`minha:${tema}`); await banco('readwrite', (s) => s.delete(tema)); }

/** Guarda um arquivo escolhido pela pessoa. Lança com uma frase que se pode mostrar. */
export async function guardarFaixa(tema, arquivo) {
  const ctx = contexto();
  if (!ctx) throw new Error('este navegador não toca música');
  const dados = await arquivo.arrayBuffer();
  let som;
  try { som = await ctx.decodeAudioData(dados.slice(0)); } catch { throw new Error('não consegui abrir este arquivo como música'); }
  const { de, ate } = acharLoop(umCanal(som), som.sampleRate);
  await banco('readwrite', (s) => s.put({ tema, nome: arquivo.name, dados, de, ate }));
  prontas.delete(`minha:${tema}`);
}
function umCanal(som) {
  const a = som.getChannelData(0), b = som.numberOfChannels > 1 ? som.getChannelData(1) : a, x = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) x[i] = (a[i] + b[i]) / 2;
  return x;
}

// ------------------------------------------------------------------ a que toca

/**
 * Onde procurar a faixa de um tema, do preferido ao último. A situação vale mais
 * que o dono: quem só escolheu a genérica ouve a "perdendo" do jogo, e não a
 * genérica dele na hora do aperto. Música de duelo nunca toca nas telas.
 */
export function ordemDasFaixas(tema, minhas) {
  return (tema === 'normal' || tema === 'main' ? [tema] : [tema, 'normal'])
    .flatMap((t) => [...(minhas[t] ? [{ de: 'minha', tema: t }] : []), { de: 'jogo', tema: t }]);
}

const prontas = new Map();
/** A faixa de um tema, pronta para tocar; `null` se não há nenhuma. */
export async function faixaPronta(tema) {
  for (const { de, tema: t } of ordemDasFaixas(tema, await faixasGuardadas())) {
    const k = `${de}:${t}`;
    if (!prontas.has(k)) {
      const faixa = await (de === 'minha' ? abrirMinha(t) : abrirDoJogo(t));
      if (!faixa) continue;
      while (prontas.size > 1) prontas.delete(prontas.keys().next().value);
      prontas.set(k, faixa);
    }
    return prontas.get(k);
  }
  return null;
}

async function abrirMinha(tema) {
  const g = await banco('readonly', (s) => s.get(tema));
  return soOTrecho(`minha:${tema}:${g.nome}`, await contexto().decodeAudioData(g.dados.slice(0)), g);
}

const noJogo = new Map();   // tema → o arquivo existe? Não pergunta de novo a cada turno pelo que não existe
async function pedirDoJogo(tema, opcoes) {
  if (noJogo.get(tema) === false) return null;
  const r = await fetch(`musicas/${tema}.mp3`, opcoes).catch(() => null);   // pela PÁGINA, que mora sempre em `web/`
  if (r?.ok || r?.status === 404) noJogo.set(tema, r.ok);   // sem rede não é resposta: tenta de novo depois
  return r?.ok ? r : null;
}
/** O jogo traz uma faixa para este tema? Não a baixa. */
export async function temDoJogo(tema) {
  if (!noJogo.has(tema)) { const c = new AbortController(); await pedirDoJogo(tema, { signal: c.signal }); c.abort(); }
  return noJogo.get(tema) === true;
}
async function abrirDoJogo(tema) {
  const r = await pedirDoJogo(tema);
  if (!r) return null;
  const dados = await r.arrayBuffer(), id = `${r.headers.get('etag') ?? ''}:${dados.byteLength}`;
  let som;
  try { som = await contexto().decodeAudioData(dados); }
  catch { noJogo.set(tema, false); console.warn(`[som] musicas/${tema}.mp3 não abre como música`); return null; }
  return soOTrecho(`jogo:${tema}`, som, loopDoJogo(tema, id, som));
}

/** Achar o loop pesa no celular, e a faixa do jogo é sempre a mesma: a conta fica guardada. */
function loopDoJogo(tema, id, som) {
  const chave = `ygo:loop:${tema}`;
  try {
    const g = JSON.parse(localStorage.getItem(chave));
    if (g?.id === id && g.de >= 0 && g.ate > g.de && g.ate <= som.duration + 0.1) return g;
  } catch { /* nada guardado, ou torto */ }
  const { de, ate } = acharLoop(umCanal(som), som.sampleRate);
  try { localStorage.setItem(chave, JSON.stringify({ id, de, ate })); } catch { /* refaz na próxima */ }
  return { de, ate };
}

/** Só o pedaço que toca fica na memória: uma faixa inteira são 40 MB, e o celular sente. */
function soOTrecho(chave, som, { de, ate }) {
  const n = Math.min(som.length, Math.ceil((ate + 0.1) * som.sampleRate)), curto = contexto().createBuffer(som.numberOfChannels, n, som.sampleRate);
  for (let c = 0; c < som.numberOfChannels; c++) curto.copyToChannel(som.getChannelData(c).subarray(0, n), c);
  return { chave, som: curto, de, ate: Math.min(ate, n / som.sampleRate) };
}

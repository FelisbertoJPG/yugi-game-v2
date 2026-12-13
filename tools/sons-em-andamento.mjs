/**
 * OS SONS EM ANDAMENTO — propostas para invocar, destruir e ativar (13/12/2026).
 *
 * Pedido do dono: que quem jogou o Tag Force clássico sinta "uma similaridade
 * confortável" nos efeitos. Os sons do Tag Force foram MEDIDOS (envelope,
 * brilho, onde mora a energia, para onde o som anda) e estes foram SINTETIZADOS
 * do zero para ter o mesmo caráter. Nenhuma amostra do jogo entra aqui, nem
 * entra no repositório: `web/sons/LEIA-ME.txt` continua valendo, nada vem de
 * outro jogo.
 *
 * O que as medidas mostraram (os três são mono, 0,7 a 1 s, com o agudo cortado
 * em ~13,5 kHz, e nenhum é um toque seco: todos SEGURAM um corpo):
 * - invocação: sobe em 180 ms, segura um acorde agudo e brilhante (60% da
 *   energia entre 2,5 e 6 kHz) com um zumbido grave por baixo, e desce no fim;
 * - destruição: estoura no instante zero, ruído de banda larga que segura uns
 *   250 ms; o grave morre primeiro e sobra um chiado que vai ficando agudo;
 * - ativação: uma faixa média (400 a 700 Hz), com sopro, que sobe até ~2,2 kHz,
 *   sem nada acima de 6 kHz.
 *
 * O som é FEITO aqui, em número, e por isso sai igual toda vez (o ruído tem
 * semente). A bancada (`tools/bancada-animacoes.mjs`) embute cada proposta em
 * WAV; aprovada, ela vira o mp3 de `web/sons/`:
 *
 *     node tools/sons-em-andamento.mjs <id> web/sons/<nome>.mp3     (pede ffmpeg)
 *
 * Uma proposta com `mais` soma um som que já existe (`web/sons/<nome>.mp3`) por
 * cima: a bancada mistura na hora, e a exportação mistura com o ffmpeg. As duas
 * põem o resultado no VOLUME PERCEBIDO do som que ele troca, e nunca acima
 * (`volumePercebido`).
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

/** Um oscilador que segue `freq(t)`. `forma`: sin ou tri. */
function tom(s, freq, forma = 'sin', fase = 0) {
  const y = vazio(s); let ph = fase;
  for (let i = 0; i < y.length; i++) {
    ph += 2 * Math.PI * (typeof freq === 'number' ? freq : freq(i / SR)) / SR;
    y[i] = forma === 'tri' ? (2 / Math.PI) * Math.asin(Math.sin(ph)) : Math.sin(ph);
  }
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
function acaba(x, { corte = 13000, pico = -3 } = {}) {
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
 * baque de 100 Hz tocou ~11 dB mais alto que ele, no fone do dono.
 * Autocontida de propósito: a bancada recebe esta função pelo `toString()`.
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

// ------------------------------------------------------------------ invocação

const RE_MAIOR = [2349.3, 2960, 3520];   // Ré, Fá# e Lá, lá em cima (a 7ª oitava): onde mora o acorde do clássico

/**
 * O HOLOGRAMA: um acorde que sobe, segura brilhando e desce. Ele toca no COMEÇO
 * do `invocar`: em `T` a carta chega lá no alto (230 ms subindo) e o acorde
 * abre; em `chega` ela pousa na mesa (mais 90 ms) e vem o baque.
 */
function holograma({ T = 0.23, chega = 0.32, dur = 1, segura = 0.52, desce = 0.12, acorde = RE_MAIOR, r = semente(8) } = {}) {
  const y = vazio(dur), fimDesce = segura + desce;
  acorde.forEach((f, j) => {
    // nasce duas oitavas abaixo (o clássico começa grave), sobe até o acorde e no fim cai uma sexta menor
    const freq = (t) => (t < T ? f * 0.25 * 4 ** (t / T) : t < segura ? f * (1 + 0.003 * Math.sin(2 * Math.PI * 5.5 * t + j)) : f * 2 ** (-8 / 12 * Math.min(1, (t - segura) / desce)));
    // UMA senoide por nota, sem tremolo. Um par desafinado e um tremolo de 17 Hz (a 1ª
    // versão) batiam 14 a 21 vezes por segundo: é a faixa que o ouvido escuta como ÁSPERA.
    const p = tom(dur, freq, 'sin', j);
    // já audível desde o começo: o do clássico está quase no máximo em 50 ms
    // depois de descer ele ainda SEGURA um pouco antes de sumir, como o clássico
    soma(y, envelope(p, [[0, -20], [0.04, -8], [T, 0], [segura, -2], [fimDesce, -7], [dur * 0.8, -14], [dur, -62]], [0, -2, -3.5][j]));
  });
  // o corpo de ruído, largo e granulado, que sobe junto e SEGURA com o acorde
  soma(y, envelope(filtro(ruido(dur, r), 'bp', (t) => (t < T ? 700 * 3 ** (t / T) : t < segura ? 2100 : 2100 * 0.6 ** Math.min(1, (t - segura) / desce)), 1.4), [[0, -45], [T * 0.9, -24], [T, -22], [segura, -26], [fimDesce, -30], [dur * 0.8, -40], [dur, -70]]));
  // o zumbido grave por baixo (ré e lá): forte no começo, que é de onde o som nasce
  for (const f of [146.8, 220]) soma(y, envelope(tom(dur, f), [[0, -6], [T, -10], [segura + 0.05, -16], [dur, -60]]));
  // a chegada: um baque curto e grave
  soma(y, envelope(tom(0.16, (t) => 150 * (55 / 150) ** (t / 0.12)), [[0, -4], [0.15, -60]]), chega);
  return acaba(filtro(sala(y, 0.18), 'lp', 5000), { pico: -6 });
}

// ------------------------------------------------------------------ destruição

/** O ESTOURO: ruído de banda larga no instante zero, um grave que morre logo e um chiado que fica, com faíscas. */
function estouro({ dur = 0.75, grave = 0, corte = 6000, faiscas = 12, r = semente(9) } = {}) {
  const y = vazio(dur);
  // o corpo: SEGURA uns 250 ms, e o passa-alta só começa a abrir depois de 150 ms,
  // então o som fica mais agudo enquanto cai (no clássico o médio-grave manda nos primeiros 200 ms)
  // E um passa-baixa que começa fechado (depois de um estalo de 12 ms com tudo) e abre até o corte.
  const abre = (t) => (t < 0.012 ? corte : t < 0.15 ? 1600 : 1600 * (corte / 1600) ** Math.min(1, (t - 0.15) / 0.25));
  soma(y, envelope(filtro(filtro(ruido(dur, r), 'hp', (t) => (t < 0.15 ? 120 : 120 * 8 ** Math.min(1, (t - 0.15) / 0.45))), 'lp', abre), [[0, -2], [0.012, -2], [0.02, 2], [0.1, 2], [0.25, -1], [0.4, -9], [0.55, -18], [dur, -40]]));
  soma(y, envelope(filtro(ruido(0.62, r), 'bp', 420, 0.7), [[0, 1], [0.2, 1], [0.35, -8], [0.6, -40]]));
  // o grave: ruído abafado e três tons que descem um pouco
  soma(y, envelope(filtro(ruido(0.45, r), 'lp', 350), [[0, 0], [0.02, -1], [0.2, -20], [0.42, -55]], -2 + grave));
  for (const f of [170, 240, 310]) soma(y, envelope(tom(0.45, (t) => f * (1 - 0.15 * Math.min(1, t / 0.2))), [[0, -4], [0.18, -24], [0.42, -60]], -3 + grave));
  // as faíscas, mais para o fim
  for (let i = 0; i < faiscas; i++) {
    const t = 0.12 + (dur - 0.15) * Math.sqrt(r()), d = 0.004 + r() * 0.014, f = 3500 + r() * 5500;
    soma(y, envelope(tom(d, f, 'sin', r() * 6), [[0, -28 - r() * 10], [d, -60]]), t);
  }
  return acaba(sala(y, 0.12), { pico: -6, corte: Math.min(13000, corte) });
}

// ------------------------------------------------------------------ ativação

/** A SUBIDA: uma faixa média de sopro e um cacho de tons, subindo juntos. */
function subida({ dur = 0.7, sobe = 0.62, oitavas = 2, brilho = false, r = semente(12) } = {}) {
  const total = brilho ? dur + 0.25 : dur, y = vazio(total), anda = (t) => 2 ** (oitavas * Math.min(t, sobe) / sobe);
  // ataque rápido e um platô liso: no clássico ela está quase no máximo em 50 ms
  const corpo = [[0, -24], [0.06, -3], [0.1, -1], [dur * 0.5, 0], [dur * 0.72, -6], [dur * 0.86, -14], [dur, -40], [total, -70]];
  soma(y, envelope(filtro(ruido(total, r), 'bp', (t) => 620 * anda(t), 3), corpo, -8));
  // o pé que fica: no clássico a faixa ALARGA subindo, e o médio-grave não some
  soma(y, envelope(filtro(ruido(total, r), 'bp', 520, 1.5), [[0, -30], [0.06, -9], [dur * 0.36, -9], [dur * 0.64, -20], [dur, -50]]));
  // senoides, quase afinadas: 0,2% dá um coro lento; os 1–3% da 1ª versão batiam a ~16 Hz e soavam ásperos
  [[587.3, 0.998, 0.35], [587.3, 1.002, 0.35], [740, 0.998, 1], [740, 1.002, 1]].forEach(([f, d, q], j) => soma(y, envelope(tom(total, (t) => f * d * anda(t) ** q, 'sin', j), corpo, -9)));
  if (brilho) for (const [f, g] of [[2349.3, -10], [3136, -14]]) soma(y, envelope(tom(0.4, f), [[0, -60], [0.01, g], [0.38, g - 40]]), dur - 0.2);
  return acaba(sala(filtro(y, 'lp', 5000), 0.15), { pico: -6, corte: brilho ? 9000 : 6000 });
}

// ------------------------------------------------------------------ as propostas

/**
 * `gatilho`: `inicio` toca quando a animação começa (o som tem subida própria);
 * `impacto` toca onde o som de hoje já toca. `substitui`: o arquivo de
 * `web/sons/` que ela trocaria. `mais`: `[nome, segundos, ganho]` de um som que já
 * existe, somado por cima.
 */
export const PROPOSTAS_DE_SOM = [
  { id: 'inv-holograma', momento: 'invocacao', nome: 'Holograma', substitui: 'invocacao-mesa', gatilho: 'inicio', diz: 'Sobe enquanto a carta sobe, segura um acorde brilhante e desce. A mais perto do clássico.', gerar: () => holograma() },
  { id: 'inv-holograma-curto', momento: 'invocacao', nome: 'Holograma curto', substitui: 'invocacao-mesa', gatilho: 'impacto', diz: 'O mesmo acorde, uma quarta abaixo e quase sem subida: toca quando a carta desce, como o de hoje, e cansa menos num deck que invoca muito.', gerar: () => holograma({ T: 0.06, chega: 0.09, dur: 0.6, segura: 0.25, desce: 0.08, acorde: [1760, 2217.5, 2637] }) },
  { id: 'inv-holograma-mesa', momento: 'invocacao', nome: 'Holograma + carta', substitui: 'invocacao-mesa', gatilho: 'inicio', diz: 'O Holograma com a carta de verdade batendo na mesa na chegada: o clássico com o peso que já temos.', gerar: () => holograma(), mais: [['invocacao-mesa', 0.23, 0.9]] },
  { id: 'des-estouro', momento: 'destruicao', nome: 'Estouro', substitui: 'destruicao-rachada', gatilho: 'impacto', diz: 'Estoura na hora, segura o ruído e sobra um chiado com faíscas. A mais perto do clássico.', gerar: () => estouro() },
  { id: 'des-estouro-papel', momento: 'destruicao', nome: 'Estouro + rachada', substitui: 'destruicao-rachada', gatilho: 'impacto', diz: 'O Estouro mais baixo, com o papel rasgando de hoje por cima: a carta estoura e segue rachada.', gerar: () => { const y = estouro(); for (let i = 0; i < y.length; i++) y[i] *= 0.7; return y; }, mais: [['destruicao-rachada', 0, 1]] },
  { id: 'des-estouro-grave', momento: 'destruicao', nome: 'Estouro grave', substitui: 'destruicao-rachada', gatilho: 'impacto', diz: 'Mais baque, menos chiado e mais curto. O baque se perde no alto-falante do celular: vale para fone e PC.', gerar: () => estouro({ dur: 0.6, grave: 5, corte: 3500, faiscas: 4 }) },
  { id: 'atv-subida', momento: 'ativar', nome: 'Subida', substitui: 'ativar', gatilho: 'impacto', diz: 'Sopro e um cacho de tons subindo juntos, duas oitavas. A mais perto do clássico.', gerar: () => subida() },
  { id: 'atv-subida-brilho', momento: 'ativar', nome: 'Subida com sino', substitui: 'ativar', gatilho: 'impacto', diz: 'A Subida, fechando com duas notas de sino: "pronto, ativou".', gerar: () => subida({ brilho: true }) },
  { id: 'atv-subida-curta', momento: 'ativar', nome: 'Subida curta', substitui: 'ativar', gatilho: 'impacto', diz: 'A Subida em menos de meio segundo, para não atrasar a cadeia quando muita coisa ativa em seguida.', gerar: () => subida({ dur: 0.48, sobe: 0.42, oitavas: 1.5 }) },
];

/** WAV mono de 16 bits. */
export function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  for (let i = 0; i < x.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x[i])) * 32767), 44 + i * 2);
  return b;
}

// ------------------------------------------------------------------ exportar uma aprovada
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , id, saida] = process.argv;
  const p = PROPOSTAS_DE_SOM.find((x) => x.id === id);
  if (!p || !saida) { console.log(`uso: node tools/sons-em-andamento.mjs <id> <saida.mp3>\nids: ${PROPOSTAS_DE_SOM.map((x) => x.id).join(', ')}`); process.exit(1); }
  const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), tmp = path.join(path.dirname(path.resolve(saida)), `.${id}.wav`);
  fs.writeFileSync(tmp, wav(p.gerar()));
  const extra = (p.mais ?? []).flatMap(([n]) => ['-i', path.join(raiz, 'web/sons', `${n}.mp3`)]);
  const mix = p.mais?.length ? ['-filter_complex', `${p.mais.map(([, t, g], i) => `[${i + 1}:a]adelay=${Math.round(t * 1000)},volume=${g}[m${i}]`).join(';')};[0:a]${p.mais.map((_, i) => `[m${i}]`).join('')}amix=inputs=${p.mais.length + 1}:normalize=0:duration=longest`] : [];
  // a mistura sai em WAV, é medida, e só então vira mp3 no volume do som de hoje (nunca acima)
  const decodifica = (f) => { const b = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 }); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
  const mixado = tmp.replace(/\.wav$/, '.mix.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', tmp, ...extra, ...mix, '-ac', '1', '-ar', String(SR), mixado]);
  const db = Math.min(0, volumePercebido(decodifica(path.join(raiz, 'web/sons', `${p.substitui}.mp3`)), SR) - volumePercebido(decodifica(mixado), SR));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', mixado, '-af', `volume=${db.toFixed(2)}dB`, '-b:a', '128k', saida]);
  fs.unlinkSync(tmp); fs.unlinkSync(mixado);
  console.log(`${saida} gravado (${p.nome})`);
}

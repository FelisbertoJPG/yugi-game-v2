/**
 * O SOM DO DUELO — os efeitos das cartas e a música (12/12/2026).
 *
 * Os efeitos são arquivos de uso livre, em `web/sons/`, e as músicas do jogo, em
 * `web/musicas/` (ver o LEIA-ME de cada pasta). Quem joga pode pôr as faixas dele,
 * que ficam só no aparelho (`musicapropria.js`).
 *
 * O navegador só libera som depois de um toque. Até lá tudo aqui fica calado, sem
 * erro e sem fila: um efeito atrasado soaria numa jogada que já passou. Nada neste
 * arquivo lança: som nunca derruba um duelo.
 */
const CHAVE = 'ygo:som';
export const PADRAO_DO_SOM = { sons: true, musica: true, volSons: 0.8, volMusica: 0.5 };

/** As preferências guardadas, aceitando só o que tem a forma certa. */
export function lerPreferencias(texto) {
  let lido = {};
  try { lido = JSON.parse(texto) ?? {}; } catch { /* nada guardado, ou torto */ }
  const p = { ...PADRAO_DO_SOM };
  for (const k of ['sons', 'musica']) if (typeof lido[k] === 'boolean') p[k] = lido[k];
  for (const k of ['volSons', 'volMusica']) if (Number.isFinite(lido[k])) p[k] = Math.min(1, Math.max(0, lido[k]));
  return p;
}

let pref = null, ctx = null, saidaSons, saidaMusica;
export function preferencias() {
  if (!pref) { let t = null; try { t = localStorage.getItem(CHAVE); } catch { /* navegação privada */ } pref = lerPreferencias(t); }
  return pref;
}
export function mudarPreferencias(parte) {
  pref = { ...preferencias(), ...parte };
  try { localStorage.setItem(CHAVE, JSON.stringify(pref)); } catch { /* vale até fechar */ }
  volumes();
  if ('musica' in parte) { if (pref.musica) musica.retoma(); else musica.para(0.3); }
}
// A orelha não ouve em linha reta: sem a curva, metade do botão não faria nada.
const curva = (v) => v ** 1.6;
function volumes() {
  if (!ctx) return;
  const p = preferencias(), t = ctx.currentTime;
  saidaSons.gain.setTargetAtTime(p.sons ? curva(p.volSons) * 1.6 : 0, t, 0.02);
  saidaMusica.gain.setTargetAtTime(p.musica ? curva(p.volMusica) : 0, t, 0.06);
}

/** O contexto de som, criado na primeira vez que alguém precisa dele. */
export function contexto() {
  const Classe = globalThis.AudioContext ?? globalThis.webkitAudioContext;
  if (!ctx && Classe) {
    ctx = new Classe({ latencyHint: 'interactive' });
    saidaSons = ctx.createGain(); saidaMusica = ctx.createGain();
    saidaSons.connect(ctx.destination); saidaMusica.connect(ctx.destination);
    volumes();
  }
  return ctx;
}

let ligado = false;
const paraCarregar = new Set();
/**
 * Chame no boot da tela. `nomes` são os efeitos para já deixar prontos.
 *
 * Pode ser chamada MAIS de uma vez, e as listas se somam: numa página com dois
 * módulos (a Loja e a música das telas), quem chega primeiro é o que não espera
 * nada, e a lista do outro era jogada fora. Um som que não está pronto quando a
 * cena pede chega tarde e é calado (`tocar`, abaixo): o pacote abria mudo na
 * primeira vez. E quem já entra com o som liberado (a casca do jogo) também
 * carrega a lista — antes ela só carregava no `resume`, que ali não acontece.
 */
export function ligarSom(nomes = []) {
  nomes.forEach((n) => paraCarregar.add(n));
  if (ctx?.state === 'running') nomes.forEach(carregar);
  if (ligado) return;
  ligado = true;
  const acorda = () => {
    const c = contexto();
    if (!c) return;
    if (c.state === 'running') { paraCarregar.forEach(carregar); return; }
    c.resume().then(() => { paraCarregar.forEach(carregar); musica.retoma(); }).catch(() => {});
  };
  for (const ev of ['pointerup', 'touchend', 'keydown']) addEventListener(ev, acorda, { capture: true, passive: true });
  // Trocou de aplicativo ou travou o celular: a música não fica tocando no bolso.
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
  });
  acorda();   // quem já tocou na casca do jogo entra com o som liberado
}

const prontos = new Map();
function carregar(nome) {
  if (!prontos.has(nome)) prontos.set(nome, (async () => {
    const r = await fetch(`sons/${nome}.mp3`);   // pela PÁGINA, que mora sempre em `web/`
    if (!r.ok) throw new Error(`som ${nome}: ${r.status}`);
    const b = await ctx.decodeAudioData(await r.arrayBuffer());
    // O mp3 ganha um silêncio na frente: começa do primeiro som de verdade.
    const x = b.getChannelData(0);
    let i = 0;
    while (i < x.length && Math.abs(x[i]) < 0.004) i++;
    return { b, de: Math.max(0, i / b.sampleRate - 0.002) };
  })().catch((e) => { prontos.delete(nome); console.warn('[som]', e.message); return null; }));
  return prontos.get(nome);
}

/** Toca um efeito. `vario` muda um pouco a altura: carta de verdade nunca soa igual. `altura` a muda de propósito (menos que 1 é mais grave). */
export async function tocar(nome, { volume = 1, vario = 0.05, altura = 1 } = {}) {
  if (!preferencias().sons || contexto()?.state !== 'running') return;
  const pedido = performance.now(), s = await carregar(nome);
  if (!s || performance.now() - pedido > 400) return;   // chegou tarde: a jogada já passou
  const f = ctx.createBufferSource(), g = ctx.createGain();
  f.buffer = s.b; f.playbackRate.value = altura * (1 + (Math.random() * 2 - 1) * vario); g.gain.value = volume;
  f.connect(g).connect(saidaSons); f.start(0, s.de);
}

// ------------------------------------------------------------------ a música

/**
 * A música do duelo. `toca(tema)` com o mesmo tema não recomeça nada: ela segue em
 * loop até a situação mudar (a conta é de `musicaduelo.js`).
 */
const LUGAR = 'ygo:musica:onde';
/** Em que segundo da faixa se está depois de `s` segundos tocando, com as voltas do loop. */
export const lugarNaFaixa = ({ de, ate }, s) => (s < ate ? s : de + (s - de) % (ate - de));
function lugarGuardado(faixa) {
  try {
    const g = JSON.parse(sessionStorage.getItem(LUGAR));
    if (g?.chave === faixa.chave && g.s >= 0 && g.s < faixa.ate) return g.s;
  } catch { /* nada guardado */ }
  return 0;
}

export const musica = {
  faixaDe: async () => null,   // quem liga o duelo diz de onde vêm as faixas
  tema: null, no: null, tocando: null,
  async toca(tema) {
    this.tema = tema;
    if (!tema || !preferencias().musica || contexto()?.state !== 'running') return;
    const faixa = await this.faixaDe(tema).catch(() => null);
    if (this.tema !== tema || this.tocando === (faixa?.chave ?? null)) return;
    const havia = !!this.no;
    this.para(0.7);
    if (!faixa) return;
    this.tocando = faixa.chave;
    const f = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + (havia ? 0.35 : 0.02);
    const s = tema === 'main' ? lugarGuardado(faixa) : 0;
    f.buffer = faixa.som; f.loop = true; f.loopStart = faixa.de; f.loopEnd = faixa.ate;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + 0.12);
    f.connect(g).connect(saidaMusica); f.start(t, s);
    this.no = { f, g, t, s, faixa, tema };
  },
  /** A música das telas (`main`) atravessa as páginas: a próxima continua daqui. */
  guardaLugar() {
    if (this.no?.tema !== 'main') return;
    const { faixa, t, s } = this.no;
    try { sessionStorage.setItem(LUGAR, JSON.stringify({ chave: faixa.chave, s: lugarNaFaixa(faixa, s + Math.max(0, ctx.currentTime - t)) })); } catch { /* recomeça */ }
  },
  retoma() { if (this.tema && !this.tocando) this.toca(this.tema); },
  para(segundos = 1.2) {
    this.tocando = null;
    if (!this.no) return;
    this.guardaLugar();
    const { f, g } = this.no, t = ctx.currentTime;
    this.no = null;
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + segundos);
    f.stop(t + segundos + 0.05);
  },
  fim() { this.tema = null; this.para(); },
};

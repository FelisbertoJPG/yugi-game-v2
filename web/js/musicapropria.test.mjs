/**
 * DE ONDE VEM A MÚSICA, E A QUE ATRAVESSA AS TELAS — `node web/js/musicapropria.test.mjs`
 *
 * A que a pessoa escolheu vence a do jogo (`web/musicas/`), e a genérica cobre o
 * que faltar. Erra CALADO: sem música o duelo segue igual, só que mudo. A rede e o
 * som do navegador são de mentira; o módulo é o de verdade.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { musica, lugarNaFaixa } from './sons.js';

const SR = 8000, SEGUNDOS = 3;
const som = () => ({
  length: SR * SEGUNDOS, duration: SEGUNDOS, sampleRate: SR, numberOfChannels: 1,
  getChannelData: () => Float32Array.from({ length: SR * SEGUNDOS }, (_, i) => Math.sin(i / 5) * 0.5),
});
let agora = 0; const inicios = [];
globalThis.AudioContext = class {
  get currentTime() { return agora; } state = 'running'; destination = {};
  createBufferSource() { return { connect: (x) => x, start: (t, s) => inicios.push(s), stop() {} }; }
  createGain() { return { connect: (x) => x, gain: { value: 1, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} } }; }
  createBuffer(canais, length, sampleRate) { return { length, sampleRate, numberOfChannels: canais, copyToChannel() {} }; }
  async decodeAudioData(d) { if (new Uint8Array(d)[0] === 0) throw new Error('não é música'); return som(); }
};
const guardado = new Map(), daAba = new Map();
for (const [nome, m] of [['localStorage', guardado], ['sessionStorage', daAba]]) {
  Object.defineProperty(globalThis, nome, { configurable: true, value: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } });
}

let site = {}, pedidos = [];
globalThis.fetch = async (url) => {
  pedidos.push(url);
  if (site === null) throw new TypeError('sem rede');
  const b = site[url];
  return b ? new Response(Uint8Array.from(b)) : new Response('404', { status: 404 });
};
let vez = 0;
/** Um módulo novo, como numa página recém-aberta. */
const abrirPagina = async (arquivos) => { site = arquivos; pedidos = []; return import(`./musicapropria.js?${vez++}`); };

let pass = 0, fail = 0;
const t = async (nome, fn) => {
  try { await fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const TRES = { 'musicas/main.mp3': [2], 'musicas/normal.mp3': [1], 'musicas/perdendo.mp3': [1, 1], 'musicas/ganhando.mp3': [1, 1, 1] };

await t('a ordem: a da pessoa, a do jogo, e só então a genérica', async () => {
  const { ordemDasFaixas } = await abrirPagina({});
  const ordem = (tema, minhas) => ordemDasFaixas(tema, minhas).map((f) => `${f.de}:${f.tema}`).join(' ');
  assert.equal(ordem('perdendo', { perdendo: 'x.mp3', normal: 'y.mp3' }), 'minha:perdendo jogo:perdendo minha:normal jogo:normal');
  assert.equal(ordem('perdendo', { normal: 'y.mp3' }), 'jogo:perdendo minha:normal jogo:normal');
  assert.equal(ordem('normal', {}), 'jogo:normal');
  assert.equal(ordem('main', { normal: 'y.mp3' }), 'jogo:main', 'música de duelo tocando nas telas');
});

await t('quem não escolheu nada ouve a do jogo, e a segunda vez não baixa de novo', async () => {
  const { faixaPronta, TEMAS } = await abrirPagina(TRES);
  for (const tema of Object.keys(TEMAS)) {
    const f = await faixaPronta(tema);
    assert.equal(f.chave, `jogo:${tema}`);
    assert.ok(f.de >= 0 && f.ate > f.de && f.ate <= SEGUNDOS, 'loop torto');
  }
  const antes = pedidos.length;
  await faixaPronta('ganhando');
  assert.equal(pedidos.length, antes);
});

await t('faltando a da situação toca a genérica, e o 404 é perguntado uma vez só', async () => {
  const { faixaPronta } = await abrirPagina({ 'musicas/normal.mp3': [1] });
  for (let i = 0; i < 3; i++) assert.equal((await faixaPronta('perdendo')).chave, 'jogo:normal');
  assert.equal(pedidos.filter((u) => u.includes('perdendo')).length, 1);
});

await t('sem arquivo nenhum, ou com um que não é música, o duelo fica mudo sem erro', async () => {
  assert.equal(await (await abrirPagina({})).faixaPronta('ganhando'), null);
  assert.equal(await (await abrirPagina({ 'musicas/normal.mp3': [0] })).faixaPronta('normal'), null);
});

await t('sem rede não vira "não existe": no turno seguinte ela toca', async () => {
  const { faixaPronta } = await abrirPagina(null);
  assert.equal(await faixaPronta('normal'), null);
  site = TRES;
  assert.equal((await faixaPronta('normal')).chave, 'jogo:normal');
});

await t('o loop guardado vale para o mesmo arquivo, e é refeito quando ele troca', async () => {
  guardado.clear();
  await (await abrirPagina(TRES)).faixaPronta('normal');
  const g = JSON.parse(guardado.get('ygo:loop:normal'));
  guardado.set('ygo:loop:normal', JSON.stringify({ ...g, de: 0.5, ate: 1.5 }));
  assert.equal((await (await abrirPagina(TRES)).faixaPronta('normal')).ate, 1.5, 'refez a conta à toa');
  assert.notEqual((await (await abrirPagina({ 'musicas/normal.mp3': [1, 2, 3, 4] })).faixaPronta('normal')).ate, 1.5, 'usou o loop da música antiga');
});

await t('perguntar se o jogo tem a faixa responde a verdade, e sem rede não vira "não tem" para sempre', async () => {
  const { temDoJogo } = await abrirPagina(null);
  assert.equal(await temDoJogo('main'), false);
  site = TRES;
  assert.equal(await temDoJogo('main'), true);
  assert.equal(await (await abrirPagina({})).temDoJogo('main'), false);
});

await t('o lugar na faixa conta as voltas do loop', async () => {
  assert.equal(lugarNaFaixa({ de: 10, ate: 60 }, 59), 59);
  assert.equal(lugarNaFaixa({ de: 10, ate: 60 }, 61), 11);
  assert.equal(lugarNaFaixa({ de: 10, ate: 60 }, 165), 15);
});

await t('a main continua na tela seguinte, e depois do duelo; a do duelo começa do início', async () => {
  musica.faixaDe = async (tema) => ({ chave: `jogo:${tema}`, som: {}, de: 10, ate: 60 });
  const trocarDeTela = () => { musica.guardaLugar(); musica.no = null; musica.tocando = null; musica.tema = null; };
  agora = 0; await musica.toca('main'); assert.equal(inicios.at(-1), 0);
  agora = 25.02; trocarDeTela();
  await musica.toca('normal'); assert.equal(inicios.at(-1), 0, 'o duelo não herda o lugar da main');
  agora = 40; trocarDeTela();
  await musica.toca('main'); assert.ok(Math.abs(inicios.at(-1) - 25) < 1e-6, `voltou em ${inicios.at(-1)}`);
  daAba.set('ygo:musica:onde', JSON.stringify({ chave: 'minha:main:outra.mp3', s: 30 })); musica.no = null; musica.tocando = null;
  await musica.toca('main'); assert.equal(inicios.at(-1), 0, 'lugar de outra música');
});

await t('toda tela liga a música, menos o duelo, a casca e a de atualizar', async () => {
  const liga = (html) => /ligarMusicaDasTelas\(\);<\/script>/.test(html), dir = new URL('../', import.meta.url);
  const sem = readdirSync(dir).filter((f) => f.endsWith('.html') && !liga(readFileSync(new URL(f, dir), 'utf8'))).sort();
  assert.deepEqual(sem, ['atualizando.html', 'duel.html', 'jogar.html']);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

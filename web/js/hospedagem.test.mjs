/**
 * ONDE o jogo está rodando — `node web/js/hospedagem.test.mjs`
 *
 * O jogo passa a abrir de dois lugares com o MESMO HTML: do `.exe`/`npm run dev`
 * (há servidor nosso na máquina) e de uma URL pública (o GitHub Pages, onde o
 * motor é a ARENA). Ver `SAIR-DO-EXE.md`.
 *
 * As duas metades erram CALADAS:
 *
 *   • tomar a URL pública por local faz a página procurar o motor em
 *     `localhost:8770…8779` — no celular de quem joga, onde ele nunca existiu —
 *     e cair em "sem conexão com o duel-server" diante de uma arena no ar; e
 *     bate `/__vivo` num host estático a cada 5s, para sempre;
 *   • tomar o `.exe` por web aponta o jogo instalado para a arena: a batida
 *     para, e o `.exe` se FECHA sozinho 15s depois de abrir.
 *
 * Por isso cada lado tem o seu par CONTROLE: o mesmo módulo, o mesmo stub, o
 * outro endereço.
 */
import assert from 'node:assert/strict';
import { ondeEstou, ehWeb, temDisco, ARENA_PADRAO } from './hospedagem.js';

let pass = 0, fail = 0;
const t = async (nome, fn) => {
  try { await fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const em = (url) => {
  const u = new URL(url);
  return { protocol: u.protocol, hostname: u.hostname, origin: u.origin, pathname: u.pathname };
};

/** Troca `location`/`fetch`/`setInterval` do processo e conta o que a página pediu. */
function palco(url, { saude = true } = {}) {
  const pedidos = [];
  const relogios = [];
  globalThis.location = url ? em(url) : undefined;
  globalThis.fetch = async (alvo) => {
    pedidos.push(String(alvo));
    return { ok: saude, json: async () => ({ exe: '0.16.0', game: 'game-x' }) };
  };
  globalThis.setInterval = (fn, ms) => { relogios.push(ms); return relogios.length; };
  return { pedidos, relogios };
}

// Cada caso importa um módulo NOVO (a query string dá outra instância): os três
// guardam estado por página (`cache`, `relogio`, `minha`), e um caso herdaria a
// resposta do anterior.
let n = 0;
const fresco = (arq) => import(`./${arq}?caso=${++n}`);

await t('o .exe e o npm run dev são LOCAIS', () => {
  for (const url of [
    'http://localhost:8080/web/index.html',
    'http://localhost:8771/web/duel.html',
    'http://127.0.0.1:8080/web/index.html',
    'http://[::1]:8080/web/index.html',
  ]) assert.equal(ondeEstou(em(url)), 'local', url);
});

await t('a rede de casa (--app --lan) é LOCAL', () => {
  for (const url of [
    'http://192.168.0.12:8080/web/index.html',
    'http://10.0.0.5:8080/web/index.html',
    'http://172.16.4.2:8080/web/index.html',
    'http://172.31.255.1:8080/web/index.html',
  ]) assert.equal(ondeEstou(em(url)), 'local', url);
});

await t('o GitHub Pages e qualquer host público são WEB', () => {
  for (const url of [
    'https://felisbertojpg.github.io/yugi-game-v2/web/index.html',
    'https://classicduels.pages.dev/web/index.html',
    'https://8.8.8.8/web/index.html',
  ]) assert.equal(ondeEstou(em(url)), 'web', url);
});

// O par CONTROLE do reconhecimento: nome que COMEÇA como local e não é. Um
// `startsWith('localhost')` ou um `/^192\.168/` sem âncora no fim passariam
// todos os casos acima e mandariam estes para o motor da máquina de quem joga.
await t('nome que só PARECE local é web', () => {
  for (const url of [
    'https://localhost.exemplo.com/web/index.html',
    'https://192.168.0.1.nip.io/web/index.html',
    'https://10.0.0.1.sslip.io/web/index.html',
    'https://172.32.0.1/web/index.html',      // fora da faixa privada 172.16–31
  ]) assert.equal(ondeEstou(em(url)), 'web', url);
});

await t('file:// (as bancadas) e Node (sem location) seguem LOCAIS, como antes', () => {
  assert.equal(ondeEstou({ protocol: 'file:', hostname: '' }), 'local');
  assert.equal(ondeEstou(undefined), 'local');
  assert.equal(ehWeb(undefined), false);
});

// `temDisco` é o portão de TODA gravação em `/__store`, `/__decks` e
// `/__boards` — quem prova que cada módulo o respeita é `semdisco.test.mjs`.
await t('temDisco: só onde há servidor nosso atrás da página (o .exe, o dev, a rede de casa)', () => {
  for (const url of [
    'http://localhost:8770/web/deck.html',
    'http://192.168.0.12:8770/web/deck.html',
  ]) assert.equal(temDisco(em(url)), true, url);
  for (const url of [
    'https://felisbertojpg.github.io/yugi-game-v2/web/deck.html',
    'https://192.168.0.1.nip.io/web/deck.html',
  ]) assert.equal(temDisco(em(url)), false, url);
});

await t('a arena é https (página https não fala com servidor http)', () => {
  assert.match(ARENA_PADRAO, /^https:\/\/[^/]+$/, 'sem barra no fim: quem usa concatena `/start`');
});

await t('na URL pública o motor é a ARENA, sem procurar nada', async () => {
  const { pedidos } = palco('https://felisbertojpg.github.io/yugi-game-v2/web/duel.html');
  const { acharServidor } = await fresco('servidor.js');
  assert.equal(await acharServidor(), ARENA_PADRAO);
  assert.deepEqual(pedidos, [], `procurou mesmo assim: ${pedidos.join(', ')}`);
});

// CONTROLE: o mesmo módulo, servido pelo .exe, acha o motor no próprio origin.
// Sem ele, um `acharServidor` que devolvesse sempre a arena passaria acima.
await t('controle: servido pelo .exe, o motor é o próprio origin', async () => {
  const { pedidos } = palco('http://localhost:8080/web/duel.html');
  const { acharServidor } = await fresco('servidor.js');
  assert.equal(await acharServidor(), 'http://localhost:8080');
  assert.deepEqual(pedidos, ['http://localhost:8080/health']);
});

await t('na URL pública a batida não liga (nem fetch, nem relógio)', async () => {
  const { pedidos, relogios } = palco('https://felisbertojpg.github.io/yugi-game-v2/web/index.html');
  const { manterVivo } = await fresco('vivo.js');
  manterVivo();
  assert.deepEqual(pedidos, []);
  assert.deepEqual(relogios, []);
});

// CONTROLE: no .exe ela TEM de bater — é ela que mantém o jogo aberto.
await t('controle: no .exe a batida liga na hora', async () => {
  const { pedidos, relogios } = palco('http://localhost:8080/web/index.html');
  const { manterVivo, INTERVALO_MS } = await fresco('vivo.js');
  manterVivo();
  assert.deepEqual(pedidos, ['/__vivo']);
  assert.deepEqual(relogios, [INTERVALO_MS]);
});

await t('na URL pública a versão não pergunta ao /__versao', async () => {
  const { pedidos } = palco('https://felisbertojpg.github.io/yugi-game-v2/web/index.html');
  const { minhaVersao } = await fresco('versao.js');
  const eu = await minhaVersao();
  assert.deepEqual(pedidos, []);
  assert.equal(eu.web, true);
  // vazio, nunca uma versão inventada: quem decide é o servidor
  assert.equal(eu.exe, '');
  assert.equal(eu.game, '');
});

await t('controle: no .exe a versão vem do /__versao', async () => {
  const { pedidos } = palco('http://localhost:8080/web/index.html');
  const { minhaVersao } = await fresco('versao.js');
  const eu = await minhaVersao();
  assert.deepEqual(pedidos, ['/__versao']);
  assert.equal(eu.exe, '0.16.0');
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

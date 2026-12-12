/**
 * O JOGO SEM AS BORDAS DO NAVEGADOR — `node web/js/telacheia.test.mjs`
 *
 * O pedido (11/12/2026): *"adapta o mobile pra tela ficar sem as bordas do
 * navegador, que nem é com o MMO"*. O jogo roda dentro de uma casca
 * (`jogar.html`) que fica em tela cheia enquanto as telas trocam por dentro.
 *
 * O que erra CALADO:
 *   • a casca entrando onde não deve: no PC, no `.exe`, no aplicativo instalado
 *     (casca dentro de app), ou dentro dela mesma, sem fim;
 *   • o link de RECUPERAR SENHA, que chega na home com a chave no `#`: trocar de
 *     página ali o mata, e só quem perdeu a senha descobriria;
 *   • o `#` da casca virando endereço: é texto de fora, e `javascript:` ali
 *     rodaria com a conta de quem abriu o link;
 *   • o toque que falhou (o navegador recusou) virando erro solto, que cobre o
 *     jogo com a faixa do `bootguard`;
 *   • o iPhone, que não tem tela cheia para páginas. *"iphone n ta ficando tela
 *     cheia"* (12/12/2026): ele ficava fora da casca, com uma dica que sumia de
 *     vez. Hoje entra, e arrastar recolhe as barras.
 *
 * Que a tela cheia sobrevive à troca de tela foi provado num Chrome de verdade,
 * com toque emulado e o CONTROLE sem a casca (ela cai). Node não prova isso.
 */
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  CASCA, telaDoEndereco, telaDoCaminho, deveEntrarNaCasca, aparelho, pedirTelaCheia, precisaArrastar, aindaRola,
} from './telacheia.js';

let pass = 0, fail = 0;
const t = async (nome, fn) => {
  try { await fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

const CELULAR = { web: true, toque: true, temTelaCheia: true, instalado: false, dentro: false, hash: '' };

await t('no celular, na URL, a casca entra', () => {
  assert.equal(deveEntrarNaCasca(CELULAR), true);
  assert.equal(deveEntrarNaCasca({ ...CELULAR, hash: '#' }), true);
});

await t('e não entra no PC, no .exe, no aplicativo instalado nem dentro dela mesma', () => {
  for (const troca of [{ toque: false }, { web: false }, { instalado: true }, { dentro: true }]) {
    assert.equal(deveEntrarNaCasca({ ...CELULAR, ...troca }), false, JSON.stringify(troca));
  }
});

await t('o link de recuperar senha não é engolido', () => {
  assert.equal(deveEntrarNaCasca({ ...CELULAR, hash: '#access_token=abc&type=recovery' }), false);
});

await t('o endereço da casca só abre página nossa', () => {
  assert.equal(telaDoEndereco('#loja.html?secao=boosters'), 'loja.html?secao=boosters');
  assert.equal(telaDoEndereco('#duel.html?npc=weevil&deck=Insetos%20Implac%C3%A1veis'), 'duel.html?npc=weevil&deck=Insetos%20Implac%C3%A1veis');
  for (const torto of ['', '#', null, undefined, '#javascript:alert(1)', '#//outro.site/x.html', '#https://outro.site/x.html',
    '#../segredo.html', '#js/x.html', '#data:text/html,oi', '#loja.html#x', '#loja.html?a b', '#Loja', '#\\\\x.html']) {
    assert.equal(telaDoEndereco(torto), 'index.html', `passou: ${torto}`);
  }
});

await t('a casca nunca se abre dentro dela', () => {
  for (const h of [`#${CASCA}`, `#${CASCA.toUpperCase()}`, `#${CASCA}?x=1`]) assert.equal(telaDoEndereco(h), 'index.html');
});

await t('ida e volta: a tela em que se está é a que volta ao recarregar', () => {
  const tela = telaDoCaminho({ pathname: '/yugi-game-v2/web/deck.html', search: '?owned=1&deck=2' });
  assert.equal(tela, 'deck.html?owned=1&deck=2');
  assert.equal(telaDoEndereco('#' + tela), tela);
  assert.equal(telaDoCaminho({ pathname: '/yugi-game-v2/web/', search: '' }), 'index.html');
});

/** Uma janela de mentira: o que `aparelho` e `pedirTelaCheia` leem dela. */
const janela = ({ host = 'felisbertojpg.github.io', casa = [], cheia = true, standalone, pedir } = {}) => {
  const w = {
    location: { protocol: 'https:', hostname: host, hash: '' },
    matchMedia: (q) => ({ matches: casa.includes(q) }),
    navigator: { standalone },
    document: { fullscreenEnabled: cheia, fullscreenElement: null, documentElement: { requestFullscreen: pedir } },
  };
  w.top = w.self = w;
  return w;
};

await t('o aparelho é lido do navegador: celular, .exe, app instalado e iPhone', () => {
  const toque = ['(pointer: coarse)'];
  assert.equal(deveEntrarNaCasca(aparelho(janela({ casa: toque }))), true);
  assert.equal(deveEntrarNaCasca(aparelho(janela({ casa: toque, host: 'localhost' }))), false, 'o .exe mudou');
  assert.equal(deveEntrarNaCasca(aparelho(janela({ casa: [...toque, '(display-mode: fullscreen)'] }))), false);
  const iphone = aparelho(janela({ casa: toque, cheia: false }));
  assert.equal(deveEntrarNaCasca(iphone), true, 'sem a casca as barras voltam a cada troca de tela');
  assert.equal(precisaArrastar(iphone), true);
  const peloIcone = aparelho(janela({ casa: toque, cheia: false, standalone: true }));
  assert.equal(deveEntrarNaCasca(peloIcone) || precisaArrastar(peloIcone), false, 'pelo ícone já não há barra');
  assert.equal(precisaArrastar(aparelho(janela({ casa: toque }))), false, 'no Android o toque resolve');
  assert.equal(precisaArrastar(aparelho(janela({ casa: [], cheia: false, host: 'localhost' }))), false, 'o .exe ganharia o convite');
});

await t('iPhone: o dedo rola a lista, e quando ela acaba não puxa a casca (as barras voltariam)', () => {
  const caixa = (overflowY, scrollTop, scrollHeight, parentElement = null) => ({ overflowY, scrollTop, scrollHeight, clientHeight: 100, parentElement });
  const estilo = (n) => n;
  const raiz = caixa('hidden', 0, 100), lista = caixa('auto', 50, 300, raiz), item = caixa('visible', 0, 20, lista);
  assert.equal(aindaRola(item, -5, estilo, raiz), true);
  assert.equal(aindaRola(item, 5, estilo, raiz), true);
  lista.scrollTop = 200; assert.equal(aindaRola(item, -5, estilo, raiz), false, 'no fim da lista');
  lista.scrollTop = 0; assert.equal(aindaRola(item, 5, estilo, raiz), false, 'no começo dela');
  assert.equal(aindaRola(raiz, 5, estilo, raiz), false, 'o duelo, que não rola');
  // a página comum rola pela raiz, que é `visible`
  const pagina = caixa('visible', 30, 900);
  assert.equal(aindaRola(pagina, -5, estilo, pagina), true);
  assert.equal(aindaRola({ ...caixa('visible', 30, 900), parentElement: null }, -5, estilo, pagina), false, 'caixa comum que transborda não rola');
});

await t('iPhone: o convite tem saída, some de verdade, e a casca ganha altura para rolar', () => {
  const h = ler(CASCA);
  assert.match(h, /id="arraste" hidden>/, 'nasceria aberto no Android');
  assert.match(h, /#arraste\[hidden\] \{ display: none; \}/);
  assert.match(h, /id="arraste-nao"/);
  assert.match(h, /html\.rola body \{ min-height: 220vh; \}/);
  assert.match(h, /apple-mobile-web-app-capable" content="yes"/, 'o ícone criado de dentro da casca abriria com a barra');
});

await t('a recusa do navegador não vira erro, e o próximo toque tenta de novo', async () => {
  let pedidos = 0;
  const w = janela({ pedir: async () => { pedidos++; throw new TypeError('not granted'); } });
  assert.equal(await pedirTelaCheia(w), false);
  assert.equal(await pedirTelaCheia(w), false);
  assert.equal(pedidos, 2, 'uma recusa travou os toques seguintes');
  const deOutroSite = janela();
  Object.defineProperty(deOutroSite, 'top', { get: () => ({ get document() { throw new Error('SecurityError'); } }) });
  assert.equal(await pedirTelaCheia(deOutroSite), false);
});

await t('quem fica em tela cheia é a página de CIMA, e só se ainda não estiver', async () => {
  const pedidos = [];
  const cima = janela({ pedir: async function () { pedidos.push(this); } });
  const quadro = janela({ pedir: async () => { throw new Error('pediu para o quadro'); } });
  quadro.top = cima;
  assert.equal(await pedirTelaCheia(quadro), true);
  assert.deepEqual(pedidos, [cima.document.documentElement]);
  cima.document.fullscreenElement = cima.document.documentElement;
  assert.equal(await pedirTelaCheia(quadro), false);
  assert.equal(pedidos.length, 1);
});

await t('a home e o login entram na casca logo depois da rede de segurança, antes de qualquer outro módulo', () => {
  for (const p of ['index.html', 'login.html']) {
    const h = ler(p);
    const i = h.indexOf('entrarNaCasca();');
    assert.ok(i > 0, `${p} não entra`);
    const antes = h.slice(0, i).match(/<script type="module"[^>]*>/g);
    assert.deepEqual(antes, ['<script type="module" src="js/bootguard.js">', '<script type="module">'], `${p}: outro módulo roda antes`);
    assert.match(h, /apple-mobile-web-app-capable" content="yes"/, `${p}: o ícone do iPhone abriria com a barra`);
  }
});

await t('o aplicativo da tela inicial abre sem barra, e os ícones existem no tamanho que dizem', () => {
  const m = JSON.parse(ler('manifest.json'));
  assert.equal(m.display, 'fullscreen');
  assert.equal(m.start_url, './index.html');
  for (const p of ['index.html', 'login.html', CASCA]) assert.match(ler(p), /<link rel="manifest" href="manifest\.json">/, p);
  assert.ok(m.icons.length >= 2);
  for (const ic of m.icons) {
    const u = new URL(`../${ic.src}`, import.meta.url);
    assert.ok(existsSync(u), ic.src);
    const b = readFileSync(u);   // largura e altura moram no IHDR do PNG
    assert.equal(`${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`, ic.sizes, ic.src);
  }
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

/**
 * O JOGO SEM AS BORDAS DO NAVEGADOR — `node web/js/telacheia.test.mjs`
 *
 * O pedido (11/12/2026): *"adapta o mobile pra tela ficar sem as bordas do
 * navegador, que nem é com o MMO"*. O jogo roda dentro de uma casca
 * (`jogar.html`) que fica em tela cheia enquanto as telas trocam por dentro.
 *
 * O que erra CALADO:
 *   • a casca entrando onde não deve: no celular que abre o `.exe` pela rede, no
 *     aplicativo instalado (casca dentro de app), ou dentro dela mesma, sem fim;
 *   • o COMPUTADOR de volta ao layout antigo (19/12/2026: ele usa o de celular, num
 *     quadro de tablet, em TODAS as telas): uma ferramenta do admin sem a entrada na
 *     casca abre na janela toda, e uma de duas colunas sem a folha abre espremida;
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

await t('e não entra no celular pela rede, no aplicativo instalado nem dentro dela mesma', () => {
  for (const troca of [{ web: false }, { instalado: true }, { dentro: true }]) {
    assert.equal(deveEntrarNaCasca({ ...CELULAR, ...troca }), false, JSON.stringify(troca));
  }
});

const PC = { web: true, toque: false, pc: true, temTelaCheia: true, instalado: false, dentro: false, hash: '' };

await t('no computador ela entra sempre: na URL, no .exe e instalado — mas nunca dentro dela', () => {
  for (const troca of [{}, { web: false }, { instalado: true }, { web: false, instalado: true }]) {
    assert.equal(deveEntrarNaCasca({ ...PC, ...troca }), true, JSON.stringify(troca));
  }
  assert.equal(deveEntrarNaCasca({ ...PC, dentro: true }), false);
  assert.equal(deveEntrarNaCasca({ ...PC, hash: '#access_token=abc&type=recovery' }), false, 'a senha não se recupera');
});

const DO_ADMIN = ['teste.html', 'eventos.html', 'npcs.html', 'booster.html', 'estrutural.html', 'campo.html', 'banlist.html', 'listas.html',
  'icones.html', 'itens.html', 'presentes.html', 'cardbuilder.html', 'cardmaker.html',
  'campanhas.html', 'receitas.html', 'dropcampanha.html', 'recompensasnivel.html'];

// O painel do admin segue o layout padrão do jogo (20/12/2026: *"o booster builder
// ficou muito ruim pq ele só comprimiu o layout antigo, basicamente não consigo
// administrar o painel"*). A `ferramentas-celular.css`, que só empilhava as
// colunas do PC, saiu; toda tela do painel traz `admin-celular.css`.
// As que montam com CARTAS levam também o molde do Deck Builder: `<body
// class="grafite">` e `grafite-telas.css`. As outras levam `<body class="admin">`.
const NO_MOLDE_DO_DECK = ['booster.html', 'estrutural.html', 'banlist.html', 'listas.html'];

await t('toda tela do painel traz a folha do admin, DEPOIS do <style>', () => {
  for (const p of DO_ADMIN) {
    const h = ler(p);
    const fim = h.indexOf('</style>');
    assert.ok(h.indexOf('href="css/admin-celular.css"') > fim, `${p}: sem admin-celular.css depois do <style>`);
    assert.ok(h.indexOf('href="css/fontes.css"') > fim, `${p}: sem as letras do jogo`);
    assert.ok(!h.includes('ferramentas-celular.css'), `${p}: a folha antiga voltou`);
    if (NO_MOLDE_DO_DECK.includes(p)) {
      assert.match(h, /<body class="grafite">/, `${p}: sem a classe que liga o molde do deck`);
      // o molde primeiro, o painel depois: é a folha do painel que acerta o molde
      assert.ok(h.indexOf('href="css/grafite-telas.css"') > fim
        && h.indexOf('href="css/grafite-telas.css"') < h.indexOf('href="css/admin-celular.css"'), `${p}: a ordem das folhas`);
    } else {
      assert.match(h, /<body class="admin pg-[a-z]+">/, `${p}: sem a classe do painel`);
      // `.grade`, `.painel` e `.topo` são nomes que o grafite pinta para a Loja e a Trilha
      assert.ok(!h.includes('grafite-telas.css'), `${p}: o grafite repintaria as classes dela`);
    }
  }
  assert.ok(!existsSync(new URL('../css/ferramentas-celular.css', import.meta.url)), 'a folha antiga voltou');
});

await t('o cabeçalho do painel é o do jogo: a seta de voltar no ALTO, não no pé da página', () => {
  for (const p of DO_ADMIN) {
    const h = ler(p);
    const topo = h.indexOf('class="topbar');
    assert.ok(topo > 0, `${p}: sem o cabeçalho`);
    assert.ok(!/class="back"/.test(h), `${p}: a seta de voltar ainda está no pé`);
  }
});

await t('o quadro do computador cabe no layout de celular e fica em pé', () => {
  const regra = ler(CASCA).match(/#jogo \{[^}]*width: min\(100%, (\d+)px, max\((\d+)px, ([\d.]+)vh\)\)/);
  assert.ok(regra, 'não achei a largura do quadro');
  assert.ok(Number(regra[1]) < 880, 'a 880px as telas viram "PC"');
  assert.ok(Number(regra[3]) < 100, 'deitado, o duelo volta ao tabuleiro antigo');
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
  assert.equal(deveEntrarNaCasca(aparelho(janela({ casa: toque, host: 'localhost' }))), false, 'o .exe no celular mudou');
  assert.equal(deveEntrarNaCasca(aparelho(janela({ host: 'localhost' }))), true, 'o .exe no computador');
  const bancada = janela({ host: '' }); bancada.location.protocol = 'file:';
  assert.equal(deveEntrarNaCasca(aparelho(bancada)), false, 'a bancada iria para uma casca que não existe');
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

await t('as portas de entrada entram na casca logo depois da rede de segurança, antes de qualquer outro módulo', () => {
  for (const p of ['index.html', 'login.html', 'decks.html', 'deck.html', 'modos.html', 'trilha.html', 'loja.html', 'inventario.html', 'multiplayer.html', 'nivel.html', ...DO_ADMIN]) {
    const h = ler(p);
    const i = h.indexOf('entrarNaCasca();');
    assert.ok(i > 0, `${p} não entra`);
    const antes = h.slice(0, i).match(/<script type="module"[^>]*>/g);
    assert.deepEqual(antes, ['<script type="module" src="js/bootguard.js">', '<script type="module">'], `${p}: outro módulo roda antes`);
  }
  for (const p of ['index.html', 'login.html']) {
    assert.match(ler(p), /apple-mobile-web-app-capable" content="yes"/, `${p}: o ícone do iPhone abriria com a barra`);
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

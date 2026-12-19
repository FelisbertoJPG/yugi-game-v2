/**
 * O JOGO SEM AS BORDAS DO NAVEGADOR, no celular (11/12/2026).
 *
 * O pedido: *"adapta o mobile pra tela ficar sem as bordas do navegador, que nem
 * é com o MMO"*. Lá o primeiro toque pede tela cheia e qualquer toque pede de
 * novo se ela cair. Aqui isso sozinho não serve: o MMO é UMA página, e o nosso
 * jogo é uma página por tela — trocar de página DERRUBA a tela cheia, e a barra
 * do navegador voltaria a cada [Trilha], [Loja], [duelar].
 *
 * Por isso a CASCA (`jogar.html`): uma página que nunca troca, com o jogo
 * inteiro num `<iframe>` dentro dela. Quem fica em tela cheia é a casca; as
 * telas navegam por dentro e nada cai. É da mesma origem, então a sessão, o
 * `localStorage` e o `sessionStorage` são os mesmos.
 *
 *   1. no celular, na URL, a home e o login trocam a si mesmos pela casca
 *      (`entrarNaCasca`);
 *   2. qualquer toque, dentro do jogo, pede tela cheia para a CASCA
 *      (`pedirTelaCheia`) — o gesto num quadro da mesma origem vale para a
 *      página de cima;
 *   3. a tela em que se está fica no endereço (`jogar.html#loja.html?secao=…`),
 *      e recarregar volta para ela.
 *
 * **O iPhone não tem tela cheia para páginas** (a Apple só a dá para vídeo).
 * Lá são dois caminhos, e a casca mostra os dois ao abrir: ARRASTAR PARA CIMA,
 * que faz o Safari recolher as barras — e, como a casca nunca troca, elas
 * continuam recolhidas de uma tela para outra —, e o ícone na Tela de Início,
 * que abre sem barra nenhuma (as metas `apple-*`).
 * No Android o ícone também funciona (`manifest.json`), e aí a casca não entra:
 * o próprio aplicativo já é tela cheia.
 *
 * Isso, no celular, é só na URL: um celular que abra o `.exe` pela rede não muda.
 *
 * **NO COMPUTADOR** (19/12/2026) a casca serve para outra coisa. O pedido: *"quero
 * que o layout pra pc seja igual ao de celular, talvez um pouco maior, como se
 * fosse um tablet"*. O quadro fica em pé, no meio da janela, do tamanho de um
 * tablet — e como a largura que o CSS das telas enxerga é a do QUADRO, o layout de
 * celular vale nele inteiro, o duelo em pé também, sem uma linha a mais em tela
 * nenhuma. Vale na URL, no `.exe` e no `npm run dev`. As ferramentas do admin não
 * têm layout de celular: nelas o quadro toma a janela toda (`telaLarga`).
 */
import { ehWeb } from './hospedagem.js';

export const CASCA = 'jogar.html';
const HOME = 'index.html';

/**
 * A tela escrita no endereço da casca, ou a home.
 *
 * O `#` é TEXTO DE FORA — qualquer um pode mandar um link com o que quiser ali —
 * e vira o endereço do quadro. Só passa o nome de uma página nossa, ao lado
 * desta: `javascript:…`, `//outro.site` e `../` viram a home. E a própria casca
 * também, senão ela se abriria dentro dela, sem fim.
 */
export function telaDoEndereco(hash) {
  const alvo = String(hash ?? '').replace(/^#/, '');
  if (!/^[a-z0-9-]+\.html(\?[^#\s]*)?$/i.test(alvo)) return HOME;
  return alvo.split('?')[0].toLowerCase() === CASCA ? HOME : alvo;
}

/** O nome da tela (`loja.html?secao=boosters`) a partir do endereço completo dela. */
export function telaDoCaminho({ pathname = '', search = '' } = {}) {
  return telaDoEndereco(pathname.split('/').pop() + search);
}

/** As telas do JOGADOR: as que têm layout de celular. O resto é ferramenta do admin. */
const DO_JOGADOR = [
  'index.html', 'login.html', 'recuperar.html', 'decks.html', 'modos.html', 'trilha.html', 'loja.html',
  'inventario.html', 'duel.html', 'mesa.html', 'multiplayer.html',
];

/**
 * No computador, esta tela ocupa a janela inteira, em vez do quadro de tablet?
 *
 * O `deck.html` é dois: com `owned=1` é o Deck Builder de quem joga; sem ele (o
 * `?npc=` e o pool livre da Área de Teste) é ferramenta do admin. Tela nova cai
 * em "larga" até entrar na lista — espremida ela ficaria inutilizável.
 */
export function telaLarga(tela) {
  const [nome, busca = ''] = telaDoEndereco(tela).split('?');
  const pagina = nome.toLowerCase();
  if (pagina === 'deck.html') return new URLSearchParams(busca).get('owned') !== '1';
  return !DO_JOGADOR.includes(pagina);
}

/**
 * Esta página deve se trocar pela casca? No computador, sempre; com o dedo, só na
 * URL e fora do aplicativo instalado, que já abre sem barra. (`instalado` não vale
 * para o computador: a janela do `.exe` também se diz `standalone`.)
 *
 * O `hash` manda mais que tudo: o link de recuperar a senha chega como
 * `index.html#access_token=…&type=recovery`, e trocar de página o perderia.
 */
export function deveEntrarNaCasca({ web, toque, pc, instalado, dentro, hash }) {
  return !!((pc || (web && toque && !instalado)) && !dentro && !String(hash ?? '').replace('#', ''));
}

/** O que este aparelho é e sabe fazer. Tudo lido na hora, com a janela trocável no teste. */
export function aparelho(w = globalThis) {
  const casa = (q) => !!w.matchMedia?.(q)?.matches;
  const d = w.document;
  let dentro = true;
  try { dentro = w.top !== w.self; } catch { /* página de outro site em volta */ }
  const toque = casa('(pointer: coarse)');
  return {
    web: ehWeb(w.location),
    toque,
    // `file://` são as bancadas da raiz: lá não existe casca para onde ir
    pc: !toque && /^https?:$/.test(String(w.location?.protocol)),
    temTelaCheia: !!(d?.fullscreenEnabled || d?.webkitFullscreenEnabled),
    // aberto pelo ícone da tela inicial: já não tem barra
    instalado: casa('(display-mode: fullscreen)') || casa('(display-mode: standalone)')
      || w.navigator?.standalone === true,
    dentro,
    hash: w.location?.hash ?? '',
  };
}

// ------------------------------------------------------------ tela cheia

let pedindo = false;

/**
 * Pede tela cheia para a página de CIMA. Só funciona dentro de um toque, e
 * falhar é normal (o navegador recusou): o próximo toque tenta de novo.
 */
export async function pedirTelaCheia(w = globalThis) {
  let doc;
  try { doc = w.top.document; } catch { return false; }   // dentro de outro site
  if (pedindo || doc.fullscreenElement || doc.webkitFullscreenElement) return false;
  const el = doc.documentElement;
  const pedir = el.requestFullscreen ?? el.webkitRequestFullscreen;
  if (!pedir) return false;
  pedindo = true;
  try { await pedir.call(el, { navigationUI: 'hide' }); return true; }
  catch { return false; }
  finally { pedindo = false; }
}

/**
 * Cada toque numa janela pede a tela cheia. Com o dedo só o SOLTAR vale como
 * gesto para o navegador — o `pointerdown` falharia calado (visto no MMO). O
 * mouse não pede nada: num computador com tela de toque ele é outro uso.
 */
export function pedirACadaToque(w) {
  w.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') pedirTelaCheia(w); }, { capture: true });
}

// ------------------------------------------------------------ a casca

/**
 * Chamada no topo das telas em que se entra no jogo. Devolve `true` se trocou de
 * página. O `duel.html` fica de fora de propósito: até a troca acontecer o resto
 * da página roda, e o duelo seria aberto duas vezes no motor.
 */
export function entrarNaCasca(w = globalThis) {
  const a = aparelho(w);
  // Dentro da casca: a primeira tela já escuta o toque, sem esperar as imagens.
  if (a.web && a.toque && a.dentro) { pedirACadaToque(w); return false; }
  if (deveEntrarNaCasca(a)) {
    w.location.replace(`${CASCA}#${telaDoCaminho(w.location)}`);
    return true;
  }
  return false;
}

/** O lado da casca (`jogar.html`): abre a tela do endereço e acompanha as trocas. */
export function ligarCasca(quadro, w = globalThis) {
  const a = aparelho(w), semTelaCheia = precisaArrastar(a);
  if (semTelaCheia) convidarAArrastar(w);
  if (a.toque) pedirACadaToque(w);
  // Só as telas ao lado da casca vão para o endereço: a demonstração do banco
  // de cartas mora noutra pasta, e o nome dela aqui seria um 404 ao recarregar.
  const pasta = (l) => l.pathname.slice(0, l.pathname.lastIndexOf('/') + 1);
  const aoLado = (l) => pasta(l) === pasta(w.location);
  if (a.pc) quadroDeTablet(quadro, w, aoLado);
  quadro.addEventListener('load', () => {
    let dentro;
    // Uma tela que saiu para outro site não se deixa ler. Não é defeito.
    try { dentro = quadro.contentWindow; void dentro.location.href; } catch { return; }
    if (dentro.location.href === 'about:blank') return;
    if (a.toque) pedirACadaToque(dentro);
    else dentro.focus();   // os atalhos do teclado são da tela, não da casca
    if (semTelaCheia) segurarACasca(dentro);
    if (aoLado(dentro.location)) {
      w.history.replaceState(null, '', `#${telaDoCaminho(dentro.location)}`);
    }
    if (dentro.document.title) w.document.title = dentro.document.title;
  });
  // `replace`, e não `src`: o quadro vazio não pode virar um passo do [voltar].
  quadro.contentWindow.location.replace(telaDoEndereco(w.location.hash));
}

// ------------------------------------------------------------ o computador

/**
 * O quadro em pé no meio da janela, ou a janela toda nas ferramentas do admin
 * (`html.larga`, em jogar.html).
 *
 * Quem mede é um relógio, e não o `load` do quadro: o `load` espera todas as
 * imagens, e a ferramenta ficaria espremida até a última chegar.
 */
function quadroDeTablet(quadro, w, aoLado) {
  const raiz = w.document.documentElement;
  raiz.classList.toggle('larga', telaLarga(w.location.hash));
  w.setInterval(() => {
    let l;
    try { l = quadro.contentWindow.location; if (l.href === 'about:blank') return; } catch { return; }
    raiz.classList.toggle('larga', !aoLado(l) || telaLarga(telaDoCaminho(l)));
  }, 200);
  // Clicar nas margens tiraria o foco do jogo, e os atalhos do teclado morreriam.
  w.addEventListener('mousedown', (e) => e.preventDefault());
}

// ------------------------------------------------------------ o iPhone

/** Na URL, no celular, num navegador que não tem tela cheia, e sem o ícone instalado. */
export const precisaArrastar = (a) => !!(a.web && a.toque && !a.temTelaCheia && !a.instalado);

/**
 * O convite de arrastar, na casca. A página ganha altura (`html.rola`, em
 * jogar.html) e rolar faz o Safari recolher as barras dele; o jogo está preso na
 * tela e não sai do lugar. Some ao fim do primeiro arrasto, tenham as barras
 * recolhido ou não: nada aqui pode ficar entre a pessoa e o jogo.
 */
function convidarAArrastar(w) {
  const d = w.document, convite = d.getElementById('arraste');
  d.documentElement.classList.add('rola');
  convite.hidden = false;
  let parou;
  const fechar = () => { clearTimeout(parou); convite.hidden = true; w.removeEventListener('scroll', aoRolar); };
  const aoRolar = () => { clearTimeout(parou); if (w.scrollY > 40) parou = setTimeout(fechar, 250); };
  w.addEventListener('scroll', aoRolar, { passive: true });
  d.getElementById('arraste-nao').onclick = fechar;
}

/** Alguma caixa, do elemento para fora, ainda rola nesse sentido? (`dy` < 0: dedo subindo) */
export function aindaRola(el, dy, estilo, raiz) {
  for (let n = el; n; n = n.parentElement) {
    const o = estilo(n).overflowY;
    if (!(n === raiz ? o !== 'hidden' && o !== 'clip' : o === 'auto' || o === 'scroll')) continue;
    if (n.scrollHeight - n.clientHeight < 2) continue;
    if (dy < 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0) return true;
  }
  return false;
}

/**
 * O dedo que não tem o que rolar no jogo rolaria a CASCA, e descer o dedo traz
 * as barras de volta no meio do duelo. Aqui esse movimento morre. Tem de ser já
 * no primeiro `touchmove`: depois que o Safari começa a rolar, não se cancela.
 */
function segurarACasca(dentro) {
  const d = dentro.document;
  let x = 0, y = 0;
  d.addEventListener('touchstart', (e) => { ({ clientX: x, clientY: y } = e.touches[0]); }, { passive: true, capture: true });
  d.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1 || !e.cancelable) return;
    const { clientX, clientY } = e.touches[0], dx = clientX - x, dy = clientY - y;
    if (Math.abs(dy) <= Math.abs(dx)) return;
    const alvo = e.target.nodeType === 1 ? e.target : e.target.parentElement;
    if (!aindaRola(alvo, dy, (n) => dentro.getComputedStyle(n), d.scrollingElement)) e.preventDefault();
  }, { passive: false, capture: true });
}

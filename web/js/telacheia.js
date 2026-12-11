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
 * **O iPhone não tem tela cheia para páginas.** Lá o caminho é [Compartilhar] →
 * [Adicionar à Tela de Início]: aberto pelo ícone, o jogo não tem barra nenhuma
 * (as metas `apple-*` da home). A home dá a dica, uma vez, até ser dispensada.
 * No Android o ícone também funciona (`manifest.json`), e aí a casca não entra:
 * o próprio aplicativo já é tela cheia.
 *
 * Só na URL: o `.exe` abre numa janela dele e não muda.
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

/**
 * Esta página deve se trocar pela casca?
 *
 * O `hash` manda mais que tudo: o link de recuperar a senha chega como
 * `index.html#access_token=…&type=recovery`, e trocar de página o perderia.
 */
export function deveEntrarNaCasca({ web, toque, temTelaCheia, instalado, dentro, hash }) {
  return !!(web && toque && temTelaCheia && !instalado && !dentro && !String(hash ?? '').replace('#', ''));
}

/** O que este aparelho é e sabe fazer. Tudo lido na hora, com a janela trocável no teste. */
export function aparelho(w = globalThis) {
  const casa = (q) => !!w.matchMedia?.(q)?.matches;
  const d = w.document;
  let dentro = true;
  try { dentro = w.top !== w.self; } catch { /* página de outro site em volta */ }
  return {
    web: ehWeb(w.location),
    toque: casa('(pointer: coarse)'),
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

/** Chamada no topo da home e do login. Devolve `true` se trocou de página. */
export function entrarNaCasca(w = globalThis) {
  const a = aparelho(w);
  // Dentro da casca: a primeira tela já escuta o toque, sem esperar as imagens.
  if (a.web && a.toque && a.dentro) { pedirACadaToque(w); return false; }
  if (deveEntrarNaCasca(a)) {
    w.location.replace(`${CASCA}#${telaDoCaminho(w.location)}`);
    return true;
  }
  dicaDoIphone(w, a);
  return false;
}

/** O lado da casca (`jogar.html`): abre a tela do endereço e acompanha as trocas. */
export function ligarCasca(quadro, w = globalThis) {
  pedirACadaToque(w);
  quadro.addEventListener('load', () => {
    let dentro;
    // Uma tela que saiu para outro site não se deixa ler. Não é defeito.
    try { dentro = quadro.contentWindow; void dentro.location.href; } catch { return; }
    if (dentro.location.href === 'about:blank') return;
    pedirACadaToque(dentro);
    // Só as telas ao lado da casca vão para o endereço: a demonstração do banco
    // de cartas mora noutra pasta, e o nome dela aqui seria um 404 ao recarregar.
    const pasta = (l) => l.pathname.slice(0, l.pathname.lastIndexOf('/') + 1);
    if (pasta(dentro.location) === pasta(w.location)) {
      w.history.replaceState(null, '', `#${telaDoCaminho(dentro.location)}`);
    }
    if (dentro.document.title) w.document.title = dentro.document.title;
  });
  // `replace`, e não `src`: o quadro vazio não pode virar um passo do [voltar].
  quadro.contentWindow.location.replace(telaDoEndereco(w.location.hash));
}

// ------------------------------------------------------------ o iPhone

const CHAVE_DICA = 'ygo:dica-iphone';

/** Só para quem precisa: celular na URL, sem tela cheia e sem o ícone instalado. */
export const precisaDaDica = (a, dispensada) =>
  !!(a.web && a.toque && !a.temTelaCheia && !a.instalado && !a.dentro && !dispensada);

function dicaDoIphone(w, a) {
  let dispensada = false;
  try { dispensada = !!w.localStorage.getItem(CHAVE_DICA); } catch { /* navegação privada */ }
  if (!precisaDaDica(a, dispensada)) return;
  const d = w.document;
  const caixa = d.createElement('div');
  caixa.id = 'dica-iphone';
  caixa.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;z-index:45;display:flex;gap:10px;'
    + 'align-items:center;padding:10px 12px;background:#131a2b;border:1px solid var(--gold);border-radius:8px;'
    + 'font-size:12px;line-height:1.4';
  const txt = d.createElement('span');
  txt.style.flex = '1';
  txt.textContent = 'Para jogar sem as barras do navegador: toque em Compartilhar e depois em '
    + '“Adicionar à Tela de Início”. Abra o jogo pelo ícone.';
  const ok = d.createElement('button');
  ok.textContent = 'entendi';
  ok.onclick = () => {
    try { w.localStorage.setItem(CHAVE_DICA, '1'); } catch { /* volta na próxima */ }
    caixa.remove();
  };
  caixa.append(txt, ok);
  d.body.append(caixa);
}

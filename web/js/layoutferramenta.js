/**
 * AS PEÇAS DO LAYOUT DE CELULAR DO DECK BUILDER, para as ferramentas do admin
 * (20/12/2026). O pedido: *"preciso que o painel do admin siga o layout padrão
 * […] o booster builder ficou muito ruim pq ele só comprimiu o layout antigo,
 * basicamente não consigo administrar"*. O padrão é o do Deck Builder no celular
 * (`deck.html` + `builder.js` + `grafite-telas.css`): [←][nome][≡] em cima, o que
 * se monta no alto e as cartas embaixo, a alça [BUSCA E FILTROS] entre os dois,
 * o [−][+] de cartas por fileira, e tocar numa carta abre o popup com as ações.
 *
 * O `builder.js` ainda tem as cópias dele destas funções (o Deck Builder já estava
 * aprovado e não foi mexido); tela de admin nova usa daqui.
 */

/**
 * A largura do layout de celular — a MESMA das media queries das telas (880px).
 * Com números diferentes haveria uma faixa de tela com o layout do celular e o
 * clique do PC, ou o contrário.
 */
export const NO_CELULAR = window.matchMedia('(max-width: 880px)');

/**
 * O [≡]: o que não é do dia a dia mora num menu. Escolher uma ação fecha; tocar
 * fora ou o Esc também.
 */
export function menuDoMais(menu, botao) {
  const abrir = (sim) => { menu.classList.toggle('aberto', sim); botao.setAttribute('aria-expanded', String(sim)); };
  botao.onclick = () => abrir(!menu.classList.contains('aberto'));
  document.addEventListener('click', (e) => { if (!botao.contains(e.target)) abrir(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.classList.contains('aberto')) { abrir(false); botao.focus(); }
  });
}

/**
 * Quantas cartas por fileira: [−] diminui a carta (cabem mais), [+] aumenta, de 4
 * a 8. Vai em `--por-fileira`, que só o CSS do celular lê. É preferência, fica no
 * aparelho.
 */
export function tamanhoDasCartas(aba, menor, maior, CHAVE, PADRAO) {
  const MIN = 4, MAX = 8;
  let n = Math.trunc(Number(localStorage.getItem(CHAVE))) || PADRAO;
  const aplicar = (novo) => {
    n = Math.min(MAX, Math.max(MIN, novo));
    aba.style.setProperty('--por-fileira', n);
    aba.classList.toggle('cartas-miudas', n >= 7);
    menor.disabled = n === MAX;
    maior.disabled = n === MIN;
  };
  const mudar = (passo) => {
    aplicar(n + passo);
    try { localStorage.setItem(CHAVE, String(n)); } catch { /* preferência, não dado */ }
  };
  menor.onclick = () => mudar(+1);
  maior.onclick = () => mudar(-1);
  aplicar(n);
}

/**
 * O [BUSCA E FILTROS] é também a ALÇA entre o painel de cima e as cartas:
 * arrastar para cima mostra mais cartas, para baixo esconde as cartas e deixa o
 * de cima à vista. Um toque sem arrastar abre o dropdown — por isso o clique que
 * vem depois de um arrasto é engolido: quem cuida do clique pergunta antes ao
 * `arrastou()` que esta função devolve. A altura vai em `--altura-deck` com a
 * classe `deck-medido` (as regras de `grafite-telas.css`).
 *
 * @param {object} o
 * @param {HTMLElement} o.alca     o botão [BUSCA E FILTROS]
 * @param {HTMLElement} o.ws       o `.workspace`
 * @param {HTMLElement} o.cima     o que rola em cima (o `.deck-scroll`)
 * @param {HTMLElement} o.baixo    o que rola embaixo (o `.pool-scroll`)
 * @param {string}      o.chave    onde a altura fica guardada no aparelho
 * @returns {() => boolean} `arrastou()`: verdadeiro uma vez, logo depois de um arrasto
 */
export function alcaDoDivisor({ alca, ws, cima, baixo, chave }) {
  let arrastou = false;
  const aplicar = (px) => {
    ws.style.setProperty('--altura-deck', `${Math.round(px)}px`);
    ws.classList.add('deck-medido');
    ws.classList.toggle('deck-recolhido', px < 24);
  };
  const salvo = localStorage.getItem(chave);
  // Guardada noutra orientação, a altura podia empurrar as cartas para fora da tela.
  if (salvo !== null && NO_CELULAR.matches) aplicar(Math.min(Math.max(0, Number(salvo) || 0), innerHeight * 0.7));
  let ini = null;
  alca.addEventListener('pointerdown', (e) => {
    if (!NO_CELULAR.matches || e.button > 0) return;
    const alto = cima.getBoundingClientRect().height;
    ini = { y: e.clientY, alto, max: alto + baixo.getBoundingClientRect().height, movendo: false };
  });
  alca.addEventListener('pointermove', (e) => {
    if (!ini) return;
    const dy = e.clientY - ini.y;
    if (!ini.movendo) {
      if (Math.abs(dy) < 8) return;   // a tremida de um toque não é arrasto
      ini.movendo = true;
      alca.setPointerCapture?.(e.pointerId);
    }
    e.preventDefault();
    aplicar(Math.min(ini.max, Math.max(0, ini.alto + dy)));
  });
  const soltar = () => {
    if (!ini) return;
    if (ini.movendo) {
      arrastou = true;
      setTimeout(() => { arrastou = false; }, 400);   // o clique de soltar, se vier
      try { localStorage.setItem(chave, String(Math.round(cima.getBoundingClientRect().height))); } catch { /* preferência */ }
    }
    ini = null;
  };
  alca.addEventListener('pointerup', soltar);
  alca.addEventListener('pointercancel', soltar);
  return () => { if (!arrastou) return false; arrastou = false; return true; };
}

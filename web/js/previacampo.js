/**
 * A MÃO DE AMOSTRA da prévia do editor de tabuleiro (`campo.html`).
 *
 * A prévia é LAYOUT, não regra: ela existe para o admin ver como cinco cartas
 * cabem na zona da mão, e quantas sobram no deck, enquanto arrasta as zonas.
 * Nada nela depende de efeito de carta — então ela é sorteada aqui, no
 * navegador, sem motor nenhum.
 *
 * Ela ABRIA UM DUELO DE VERDADE (`/start` com o deck no corpo) só para ler as
 * compras iniciais, e isso custava três coisas, as três caladas:
 *
 *   • na URL, o `/start` vai para a ARENA, que recusa deck vindo do navegador
 *     (SAIR-DO-EXE.md §4) — a prévia sairia sempre em branco, e abrir o editor
 *     acordaria o servidor à toa (o editor é de admin, e admin não acorda nada);
 *   • no `.exe`, um `/start` sem sala cai na sala PADRÃO, e o servidor DESCARTA
 *     o duelo que estiver nela (`sala.Duel?.Dispose()`): abrir o editor, ou
 *     clicar em [sortear de novo], encerrava o duelo aberto em outra janela;
 *   • e o boot esperava a procura do motor (`acharServidor`) antes de desenhar.
 *
 * O que o motor faz na abertura, e que esta função repete: cada jogador compra
 * `TAMANHO_MAO` cartas do topo do PRÓPRIO deck embaralhado
 * (`startingDrawCount`, `DuelSession.TAMANHO_MAO_PADRAO`), e sem `npcDeck` o
 * adversário joga com o MESMO deck — por isso as contagens dos dois lados são
 * iguais. A mão do outro lado é uma contagem: ela nunca é vista.
 */

/** A mão inicial do motor. `previacampo.test.mjs` a confere contra o C#. */
export const TAMANHO_MAO = 5;

/**
 * Uma cópia embaralhada (Fisher–Yates). `aleatorio` é injetável para o teste
 * ser determinístico; o padrão é `Math.random`.
 */
export function embaralhar(lista, aleatorio = Math.random) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    // `Math.min`: um gerador que devolva 1 (fora do contrato) não pode sair
    // do vetor — o `undefined` viraria uma carta sem arte na mão.
    const j = Math.min(i, Math.floor(aleatorio() * (i + 1)));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * O que `editor.setPreview()` desenha para um deck: a mão de amostra (com a
 * arte que `arte(id)` devolve) e as contagens de cada pilha. `null` quando não
 * há deck com cartas — a prévia fica com os marcadores vazios.
 *
 * @param {{main: number[], extra?: number[]}|null} deck
 * @param {{aleatorio?: () => number, arte?: (id: number) => any}} [opcoes]
 */
export function previaDoDeck(deck, { aleatorio = Math.random, arte = (id) => id } = {}) {
  const main = Array.isArray(deck?.main) ? deck.main : [];
  if (!main.length) return null;

  const n = Math.min(TAMANHO_MAO, main.length);
  const mao = embaralhar(main, aleatorio).slice(0, n);
  const noDeck = main.length - n;
  const noExtra = Array.isArray(deck.extra) ? deck.extra.length : 0;

  return {
    hand: { 0: mao.map(arte), 1: n },
    deck: { 0: noDeck, 1: noDeck },
    extra: { 0: noExtra, 1: noExtra },
    gy: { 0: 0, 1: 0 },
  };
}

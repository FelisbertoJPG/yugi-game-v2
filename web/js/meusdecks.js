/**
 * **MEUS DECKS** — a tela entre a home e o Deck Builder (`web/decks.html`,
 * 11/12/2026). O pedido: *"uma tela antes do deck builder onde o player escolhe
 * o deck que quer editar, como a do Master Duel, com uns 3 decks por fileira no
 * celular; clicar abre um popup com [nome][quantidade][elegível][Usar][Editar]
 * [Excluir]"*.
 *
 * Isto é a parte SEM DOM — o que o popup diz de um deck —, para ser testada em
 * Node. O desenho mora na página.
 *
 * **"Usar" e "Editar" são coisas diferentes, e é por isso que a tela existe.**
 * Usar troca o deck ATIVO, o que vai para o duelo (`getActiveDeck`). Editar só
 * abre o deck no Deck Builder — e o builder deixou de torná-lo ativo ao abrir
 * (antes, abrir um deck para olhar já o mandava para o próximo duelo, calado).
 */
import { validateBanlist, textoDoProblema } from './banlist.js';

/**
 * O que a tela diz de um deck.
 *
 * "Elegível" é a MESMA pergunta da porta do duelo (`podeDuelar`, em
 * `duel.html`): o tamanho (`deck.validate`) e a banlist, com a frase de
 * `textoDoProblema`. Uma terceira regra aqui faria a tela prometer um duelo que
 * a porta recusa, ou o contrário. E a porta só sabe ACRESCENTAR motivo — quem
 * tranca é o servidor (`iniciar_duelo`) —, então "elegível" aqui é "a cópia
 * deste navegador não vê problema", nunca uma permissão.
 *
 * @param {import('./deck.js').Deck & {path?: string|null}} deck
 * @param {{banlist?: object|null, nomeDe?: (id:number)=>string, ativo?: boolean}} [o]
 */
export function resumoDoDeck(deck, { banlist = null, nomeDe = (id) => String(id), ativo = false } = {}) {
  const v = deck.validate();
  let motivo = v.valid ? null : v.errors[0];
  if (!motivo && banlist) {
    const bl = validateBanlist(deck, banlist);
    if (!bl.ok) motivo = 'banlist: ' + textoDoProblema(bl.problems[0], nomeDe);
  }
  return {
    nome: deck.name || 'Sem nome',
    main: deck.main.length,
    extra: deck.extra.length,
    total: deck.main.length + deck.extra.length,
    capa: deck.cover,
    elegivel: !motivo,
    motivo,
    ativo: !!ativo,
    // Só neste navegador: o banco recusou, ou ainda não subiu. Não barra o
    // duelo no `.exe`, mas na URL a arena lê o deck do BANCO e o recusa.
    soNoNavegador: !deck.path,
  };
}

/** "40 cartas · Main 40 · Extra 0" — a linha de quantidade do popup. */
export function linhaDaQuantidade(r) {
  return `${r.total} carta${r.total === 1 ? '' : 's'} · Main ${r.main} · Extra ${r.extra}`;
}

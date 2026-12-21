/**
 * **O FIM DO DUELO, como o banco o devolve** — uma leitura só para os dois
 * caminhos que gravam o desfecho (10/12/2026).
 *
 *   • no **Game Local** (o `.exe`) quem grava é a TELA: `encerrarDuelo`
 *     (`wallet.js`) chama `encerrar_duelo`;
 *   • na **URL** quem grava é a ARENA (`arena_encerrar_duelo`, migration 0063),
 *     e o resultado chega dentro da resposta da última jogada, no campo `arena`.
 *
 * As duas respostas têm o MESMO formato, porque a função da arena chama a mesma
 * `premiar_vitoria`: `{ok, resultado, premio: {premio, cartas, drops, icone,
 * carta, carteira}, premio_recusado?}`. Uma leitura escrita duas vezes
 * divergiria na primeira mudança — e foi o que aconteceu com o ÍCONE: a leitura
 * de `encerrarDuelo` remontava os campos um a um e deixou `icone` para trás, e a
 * tela de fim, que o procura, nunca mostrava o ícone ganho. Sem erro nenhum: o
 * banco gravava a posse, só a notícia não chegava.
 *
 * Sem DOM e sem rede: é o que `arena.test.mjs` prova.
 */

/**
 * `d` é o JSON do banco (de `encerrar_duelo` ou de `arena_encerrar_duelo`).
 *
 * Devolve `{ok, resultado, premio, cartas, drops, carta, icone, recusado,
 * pendente, error}`:
 *   • `cartas` é a lista sorteada no pool do NPC (migration 0027); `carta`, o
 *     campo antigo de uma carta só — quem lê decide qual usar;
 *   • `drops` traz a GAVETA de onde cada carta saiu e se ela é NOVA na Coleção
 *     (migration 0029), duas coisas que só o servidor sabe; `null` sem a 0029;
 *   • `recusado` é o motivo do prêmio negado (o duelo curto demais, por
 *     exemplo) — o RESULTADO fica gravado mesmo assim;
 *   • `pendente` só existe na arena: o banco não respondeu na hora e ela manda
 *     de novo em instantes (`WebServer.Arena`, a fila `_pendentes`). O prêmio
 *     chega à Coleção, mas esta tela não tem como mostrá-lo.
 */
export function lerDesfecho(d) {
  if (!d || typeof d !== 'object') {
    return { ok: false, error: 'o servidor nao mandou o resultado' };
  }
  if (d.ok === false) {
    return { ok: false, resultado: d.resultado ?? null, pendente: !!d.pendente,
             error: d.erro || d.error || 'o resultado nao foi gravado' };
  }
  const p = d.premio && typeof d.premio === 'object' ? d.premio : null;
  return {
    ok: true,
    resultado: d.resultado ?? null,
    premio: p?.premio ?? null,
    cartas: Array.isArray(p?.cartas) ? p.cartas : null,
    drops: Array.isArray(p?.drops) ? p.drops : null,
    carta: p?.carta ?? null,
    icone: p?.icone && typeof p.icone === 'object' ? p.icone : null,
    // O BÔNUS DE PRIMEIRA VITÓRIA (0050): as cartas vêm em `drops` com
    // `bonus: true`; os itens, aqui. A tela os mostra num popup antes do fim.
    bonusItens: Array.isArray(p?.bonusItens) ? p.bonusItens : [],
    // O XP da vitória (0091): `{ganho, antes, depois, niveis}` — `null` quando o
    // deck não dá XP ou o banco ainda não tem a 0091. A barra e o level up da
    // tela de fim saem daqui.
    xp: p?.xp && typeof p.xp === 'object' && p.xp.depois ? p.xp : null,
    recusado: d.premio_recusado ?? null,
    pendente: false,
  };
}

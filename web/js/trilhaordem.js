/**
 * **A ordem da trilha** — a regra, sozinha.
 *
 * Mora num módulo próprio porque TRÊS lugares precisam dela e nenhum pode
 * carregar os outros: a Trilha de Duelos (`trilha.js`, que no topo já pede
 * sessão e mexe no DOM da página dela), o editor de Campanhas (`editorcampanhas.js`) e o
 * teste em Node (`trilha.test.mjs`). Importar `trilha.js` de dentro da tela de
 * ordenação executaria o boot da trilha na página errada.
 *
 * Sem import nenhum de propósito: é função pura, e é isso que a torna testável.
 */

/**
 * Ordena os adversários de uma campanha pela lista publicada em
 * `conteudo/npc-trilha` (`{ campanha: [id, id, …] }`, migration 0032).
 *
 * Por ID, e não por índice: índice muda de significado quando um adversário
 * novo entra na campanha, e trocaria a trilha de todo mundo sem ninguém mexer
 * em nada — a mesma armadilha que o deck ativo teve (migration 0030).
 *
 * Quem não está na lista publicada continua aparecendo, NO FIM e na ordem em
 * que veio. Sumir da trilha por falta de configuração seria pior que ficar fora
 * de ordem: um adversário criado agora ficaria invisível até alguém abrir a
 * tela de ordenação.
 *
 * @param {Array<{id: string}>} daCampanha adversários da campanha
 * @param {string[]} [idsPublicados] a ordem publicada, se houver
 */
export function ordenarCampanha(daCampanha, idsPublicados) {
  const pos = new Map((idsPublicados ?? []).map((id, i) => [id, i]));
  return daCampanha
    .map((n, i) => ({ n, i }))
    .sort((a, b) => (pos.get(a.n.id) ?? Infinity) - (pos.get(b.n.id) ?? Infinity) || a.i - b.i)
    .map((x) => x.n);
}

/**
 * As trilhas do jogo: `[{ nome, lista }]`, as campanhas na ordem em que aparecem e
 * cada lista já na ordem publicada. Quem desenha são a Trilha (uma por vez) e a tela
 * Jogar (uma placa cada): com a conta em dois lugares, a placa abriria outra campanha.
 *
 * **NPC sem campanha fica de fora** (21/12/2026, pedido do dono): é o NPC em
 * STANDBY, criado e guardado no banco até ele decidir onde pôr. Antes ele virava
 * uma trilha "Sem campanha", jogável, que não dava para renomear nem apagar.
 *
 * @param {Array<{id: string, campaign?: string}>} npcs os adversários do jogo
 * @param {Record<string, string[]>} [ordem] `conteudo/npc-trilha`
 */
export function trilhas(npcs, ordem) {
  const por = new Map();
  for (const n of npcs) {
    if (!n.campaign) continue;
    if (!por.has(n.campaign)) por.set(n.campaign, []);
    por.get(n.campaign).push(n);
  }
  return [...por].map(([nome, lista]) => ({ nome, lista: ordenarCampanha(lista, ordem?.[nome]) }));
}

/** Quantos já caíram, e quem é o próximo LIBERADO (ou null, com a trilha completa). */
export function resumoDaTrilha(lista, vencidos) {
  const abertos = liberados(lista, vencidos);
  return {
    total: lista.length,
    feitos: lista.filter((n) => vencidos.has(n.id)).length,
    proximo: lista.find((n, i) => abertos[i] && !vencidos.has(n.id)) ?? null,
  };
}

/**
 * Quais adversários estão LIBERADOS: o primeiro sempre, e cada um que vier
 * depois de uma vitória. Vencer fora de ordem (por um link direto, ou porque a
 * ordem da campanha mudou depois) libera o próprio vencido e o seguinte — mas
 * não a trilha inteira em cascata.
 */
export function liberados(lista, vencidos) {
  const out = [];
  let podeOProximo = true;
  for (const npc of lista) {
    const aberto = podeOProximo || vencidos.has(npc.id);
    out.push(aberto);
    podeOProximo = aberto && vencidos.has(npc.id);
  }
  return out;
}

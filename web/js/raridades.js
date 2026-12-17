/**
 * **A raridade de cada carta, como o SERVIDOR a vê** (migration 0083,
 * `raridade_das_cartas`): booster, Deck Estrutural e drop de NPC, e a MAIOR
 * vence. Carta ausente do mapa não tem raridade em lugar nenhum — e para a
 * posse ela vale como UR: só entra no deck o que a conta possui.
 *
 * O índice dos boosters (`rarityIndex`, boosters.js) só conhece o booster, e era
 * por isso que carta de drop e de estrutural ficava sem selo. `completarIndice`
 * põe por cima dele a raridade do servidor, sem perder a lista de boosters de
 * cada carta. A regra de cópias da tela tem de ser a do `salvar_deck`, senão a
 * tela deixa montar o que o servidor recusa (ou o contrário), e nada acusa.
 */
import { req } from './supabase.js';

/** Map id → 'N' | 'R' | 'SR' | 'UR'. `null` sem a 0083 no banco ou sem rede. */
export async function carregarRaridades() {
  try {
    const r = await req('rpc/raridade_das_cartas', { method: 'POST', body: {} });
    if (!r?.ok || !r.dados || typeof r.dados !== 'object' || Array.isArray(r.dados)) return null;
    return new Map(Object.entries(r.dados).map(([id, rar]) => [Number(id), rar]));
  } catch { return null; }
}

/** Põe a raridade do servidor no índice `{rarity, boosters}`. Muda e devolve o mesmo Map. */
export function completarIndice(idx, mapa) {
  if (!mapa) return idx;
  for (const [id, rar] of mapa) {
    const cur = idx.get(id);
    idx.set(id, { rarity: rar, boosters: cur?.boosters ?? [] });
  }
  return idx;
}

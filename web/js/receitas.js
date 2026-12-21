/**
 * **RECEITAS DE DECK** (21/12/2026, pedido do dono): *"ao derrotar um NPC ele dá uma
 * receita de deck (eu construo no menu receitas, que simula o deck builder — podendo
 * também fazer uma definição rápida pra receita do deck que ele mesmo usa)"*.
 *
 * A receita é só a LISTA, como no Tag Force: o jogador ganha o modelo e monta o
 * deck quando juntar as cartas (decisão do dono, 21/12/2026). Por isso ela não é
 * deck de ninguém e mora no conteúdo publicado, `conteudo/receitas` (migration
 * 0089), de leitura aberta:
 *
 *     { "deck-do-wevil": { nome, main: [id…], extra: [id…], capa, origem, atualizado } }
 *
 * `origem` (`npc:<id>:<deck>`) só existe na receita feita pelo [receita deste deck]
 * do Deck Builder do NPC: é por ela que apertar de novo ATUALIZA a mesma receita,
 * em vez de criar uma cópia a cada clique.
 *
 * Quem a entrega é o bônus do NPC (`drops.js`, item `{tipo:'receita', id}`) e o
 * drop de campanha. A entrega ao jogador é a etapa seguinte.
 */
import { pullFileEx } from './projectstore.js';
import { publicarConteudo } from './gravarconteudo.js';

export const CHAVE_RECEITAS = 'receitas';

const ids = (lista) => (Array.isArray(lista) ? lista : []).map(Number).filter((n) => Number.isInteger(n) && n > 0);

/** Põe o documento em forma. Receita sem carta nenhuma não é receita: some. */
export function normalizarReceitas(bruto) {
  const out = {};
  if (typeof bruto !== 'object' || bruto == null) return out;
  for (const [id, r] of Object.entries(bruto)) {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id) || typeof r !== 'object' || r == null) continue;
    const main = ids(r.main), extra = ids(r.extra);
    if (!main.length && !extra.length) continue;
    const capa = Number(r.capa);
    out[id] = {
      nome: String(r.nome ?? id).trim().slice(0, 60) || id,
      main, extra,
      capa: Number.isInteger(capa) && capa > 0 ? capa : main[0] ?? extra[0],
      ...(typeof r.origem === 'string' && r.origem ? { origem: r.origem } : {}),
      atualizado: r.atualizado ?? null,
    };
  }
  return out;
}

/** A receita de um deck aberto no Deck Builder. */
export function receitaDoDeck(nome, deck, origem = null) {
  return {
    nome: String(nome ?? '').trim().slice(0, 60) || 'Receita',
    main: [...deck.main], extra: [...deck.extra],
    capa: deck.main[0] ?? deck.extra[0] ?? null,
    ...(origem ? { origem } : {}),
    atualizado: new Date().toISOString(),
  };
}

/** `{ alcancou, receitas }` — sem alcançar a fonte, a lista vem vazia e o editor avisa. */
export async function carregarReceitas() {
  const { alcancou, data } = await pullFileEx(CHAVE_RECEITAS);
  return { alcancou, receitas: normalizarReceitas(data) };
}

export const publicarReceitas = (doc) => publicarConteudo(CHAVE_RECEITAS, doc);

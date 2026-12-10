/**
 * DECLARAR ATRIBUTO — a pergunta `announceattrib` do motor
 * (MSG_ANNOUNCE_ATTRIB, 141). É o "declare 1 Atributo" do Genex Ally Changer e
 * de toda carta que chama `Duel.AnnounceAttribute`.
 *
 * Sem DOM, porque a resposta erra CALADA de um jeito diferente das vizinhas: a
 * do "declare um número" é o ÍNDICE do valor escolhido, e esta é a MÁSCARA dos
 * atributos (EARTH 0x1 … DIVINE 0x40). Mandar o índice do botão aqui declara
 * outro atributo: no Changer, clicar WATER (2º botão, índice 1) mandaria 0x1 —
 * EARTH, sem ninguém pedir —, e o 4º (WIND, índice 3) mandaria 0x3, que são
 * DOIS atributos e o motor recusa.
 *
 * O motor manda UM bit por opção (`options`) e a quantidade em `selMin`. Quem
 * confere por último é o servidor (`AtributoValido`), que recusa e devolve a
 * MESMA pergunta. O nome sai de `ygo-data/src/decode.js`, a tabela do dataset
 * — o mesmo rótulo que o detalhe da carta mostra. Duas tabelas de atributo se
 * desencontrariam na primeira atualização do banco.
 */
import { attributeLabel } from '../../ygo-data/src/decode.js';

/** Os atributos oferecidos, na ordem do motor: `[{ bit, nome }]`. */
export function atributosOferecidos(q) {
  const opcoes = Array.isArray(q?.options) ? q.options : [];
  return opcoes
    .map(Number)
    .filter((b) => Number.isInteger(b) && b > 0 && (b & (b - 1)) === 0)
    .map((bit) => ({ bit, nome: attributeLabel(bit) ?? `atributo 0x${bit.toString(16)}` }));
}

/** Quantos atributos a carta manda declarar (1, no Changer). */
export function quantosDeclarar(q) {
  const n = Number(q?.selMin);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

/**
 * Clicar num atributo: marca, ou desmarca se já estava. Com a conta cheia, o
 * clique num atributo novo não faz nada — desmarca-se um antes, como na mesa.
 * Devolve uma lista NOVA.
 */
export function alternarAtributo(marcados, bit, max) {
  const atual = Array.isArray(marcados) ? marcados : [];
  if (atual.includes(bit)) return atual.filter((b) => b !== bit);
  if (atual.length >= max) return [...atual];
  return [...atual, bit];
}

/**
 * A resposta do motor: a MÁSCARA dos marcados (o OR dos bits), ou `null` quando
 * ele a recusaria — quantidade diferente da pedida, atributo que ele não
 * ofereceu, ou o mesmo atributo duas vezes.
 */
export function respostaDoAtributo(marcados, q) {
  const lista = Array.isArray(marcados) ? marcados : [];
  const oferecidos = new Set(atributosOferecidos(q).map((a) => a.bit));
  if (lista.length !== quantosDeclarar(q)) return null;
  if (new Set(lista).size !== lista.length) return null;
  if (!lista.every((b) => oferecidos.has(b))) return null;
  return lista.reduce((m, b) => m | b, 0);
}

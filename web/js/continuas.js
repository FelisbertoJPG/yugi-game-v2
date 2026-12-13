/**
 * A CARTA CONTÍNUA QUE AGE SEM ATIVAR (13/12/2026, aprovada na bancada).
 *
 * O relato, com a Bad Reaction to Simochi: *"era pra tá transformando meu aumento
 * de vida em dano, e ficou só lá parada"*. A carta fazia o que diz, mas a tela não
 * mostrava: depois de aberta, a contínua não ativa mais nada. O efeito age sozinho
 * e o motor manda só a perda de vida (MSG_DAMAGE), sem dizer por quê.
 *
 * Quem diz é o `lp` do motor desde 13/12/2026: `como` (dano, cura ou custo) e
 * `por`, a carta cujo elo da corrente resolvia (`--test-alvo-tela`). Um DANO
 * durante a resolução de uma carta de CURA, com uma carta aberta que inverte a
 * cura de quem sofreu, foi ela.
 *
 * As cartas que invertem a cura ficam em campo com `EFFECT_REVERSE_RECOVER` num
 * efeito de campo. A lista é conferida contra os SCRIPTS do jogo por
 * `continuas.test.mjs`, nunca escrita de cabeça: carta nova com essa forma que
 * faltasse aqui seria a Simochi de novo, parada na mesa.
 */

/**
 * Quem a carta alcança, pelo `SetTargetRange(eu, ele)` do script:
 * `outro` = o adversário de quem a controla, `dono` = quem a controla, `ambos`.
 */
export const INVERTEM_A_CURA = {
  40633297: 'outro',   // Bad Reaction to Simochi (Armadilha Contínua)
  67316075: 'outro',   // Darklord Nurse Reficule (monstro)
};

/** O "Ganhar PV" e o "Dano de efeito" da coluna `category` (a tabela de `filtrocartas.js`). */
export const GANHA_PV = 0x80000, DANO_DE_EFEITO = 0x40000;

const alcanca = (lado, dono, quem) => lado === 'ambos' || (lado === 'outro' ? dono !== quem : dono === quem);

/**
 * Esta perda de vida foi uma cura INVERTIDA? Devolve a carta que a inverteu
 * (`{ code, controller, loc, seq }`, uma das de `abertas`) ou `null`.
 *
 * `abertas`: as cartas com a face para cima no campo. `categoriaDe(code)`: a
 * `category` da carta. A carta que resolvia tem de CURAR e não causar dano: uma
 * que faz as duas coisas (o veneno do velho, "ganhe ou cause") deixaria a dúvida,
 * e na dúvida a tela fica como era, sem acender carta nenhuma.
 */
export function quemInverteuACura(ev, { abertas = [], categoriaDe = () => 0 } = {}) {
  if (ev?.type !== 'lp' || !(ev.delta < 0) || ev.como !== 'dano' || !ev.por) return null;
  const cat = Number(categoriaDe(ev.por)) || 0;
  if (!(cat & GANHA_PV) || (cat & DANO_DE_EFEITO)) return null;
  return abertas.find((c) => INVERTEM_A_CURA[c.code] && alcanca(INVERTEM_A_CURA[c.code], c.controller, ev.player)) ?? null;
}

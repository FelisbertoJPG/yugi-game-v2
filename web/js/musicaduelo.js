/**
 * QUAL MÚSICA COMBINA COM O DUELO — a decisão, sem som nenhum (12/12/2026).
 *
 * O pedido: *"pra quando estivermos perdendo — mas perdendo mesmo, oponente tem
 * campo pra ganhar — e pra quando estivermos ganhando. As músicas têm que ficar
 * em loop até a End Phase; no começo do próximo turno calcula qual combina com a
 * situação e assume. O Tag Force fazia isso muito bem."*
 *
 * Então a conta é feita UMA vez, no começo de cada turno, dos dois jogadores. O
 * que acontece no meio do turno não troca a música.
 *
 * **"Ter campo para ganhar" não é somar os ataques.** Cada monstro do outro lado
 * segura um atacante: com 2500 + 1800 em campo, contra 1300 de vida, UM monstro
 * virado na defesa não salva ninguém (um o derruba e o outro passa), e dois
 * salvam. É por isso que aqui se procura a melhor sequência de ataques.
 *
 * Isto escolhe uma MÚSICA, e não é regra do jogo: efeitos, armadilhas e quem não
 * pode atacar ficam de fora de propósito. Só entra o que os dois jogadores veem
 * na mesa — a carta virada do adversário conta como uma parede de `DEF_VIRADA`,
 * senão a música entregaria o que ela é.
 */

/** A aposta para a DEF de uma carta virada: a mesma que o NPC faz (`NpcBrain`). */
export const DEF_VIRADA = 2000;

const numero = (v) => (Number.isFinite(v) && v > 0 ? v : 0);   // "?" chega como -2

/** Um monstro da mesa do duelo (`{ atk, def, pos }` do motor) no formato da conta. */
export const monstroDaZona = (c) => ({
  atk: numero(c.atk), def: numero(c.def), virada: !!(c.pos & 0xA), defesa: !!(c.pos & 0xC),
});

/**
 * O maior dano que `atacantes` tiram num turno só, com `defensores` na frente.
 * Monstro na defesa entra como atacante (ele pode levantar); virado não.
 */
export function danoPossivel(atacantes, defensores) {
  const A = atacantes.filter((m) => m && !m.virada && numero(m.atk) > 0).map((m) => numero(m.atk)).sort((a, b) => b - a);
  const D = defensores.filter(Boolean);
  const visto = new Map();
  const melhor = (a, d) => {          // `a` e `d`: quem ainda não atacou e quem está de pé, em bits
    if (!a) return 0;
    const chave = a * 4096 + d;
    if (visto.has(chave)) return visto.get(chave);
    let max = 0;
    for (let i = 0; i < A.length; i++) {
      if (!(a & (1 << i))) continue;
      const resto = a & ~(1 << i);
      if (!d) { max = Math.max(max, A[i] + melhor(resto, 0)); continue; }
      for (let j = 0; j < D.length; j++) {
        if (!(d & (1 << j))) continue;
        const m = D[j], deitado = m.defesa || m.virada;
        const parede = m.virada ? DEF_VIRADA : numero(deitado ? m.def : m.atk);
        if (deitado ? A[i] <= parede : A[i] < parede) continue;   // não derruba
        max = Math.max(max, (deitado ? 0 : A[i] - parede) + melhor(resto, d & ~(1 << j)));
      }
    }
    visto.set(chave, max);
    return max;
  };
  return melhor((1 << A.length) - 1, (1 << D.length) - 1);
}

/**
 * O tema deste turno: `normal`, `perdendo` ou `ganhando`.
 *
 *   lp     — [a minha vida, a dele]
 *   campo  — [os meus monstros, os dele]
 *   vez    — de quem é o turno que começa (0 = meu)
 *
 * PERDENDO é só uma coisa: o campo dele fecha o duelo. GANHANDO é o meu campo
 * fechar, ou a folga ser clara (o dobro da vida dele E o campo mais forte).
 * Quando os dois fecham, ganha quem joga agora.
 */
export function temaDoTurno({ lp, campo, vez = 0 }) {
  const meu = danoPossivel(campo[0], campo[1]), dele = danoPossivel(campo[1], campo[0]);
  const fecho = lp[1] > 0 && meu >= lp[1], morro = lp[0] > 0 && dele >= lp[0];
  const com = (tema, causa) => ({ tema, causa, meu, dele });
  if (morro && !(fecho && vez === 0)) return com('perdendo', 'campo');
  if (fecho) return com('ganhando', 'campo');
  if (lp[0] >= lp[1] * 2 && meu > dele) return com('ganhando', 'folga');
  return com('normal', 'igual');
}

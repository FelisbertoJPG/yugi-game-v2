/**
 * AS ESPADAS DA LUZ REVELADORA NO DUELO (72302403) — 13/12/2026.
 *
 * O DESENHO mora em `efeitostela.js` (`espadasDaLuz`, aprovada na bancada
 * `animacoes.html`). Aqui mora QUANDO cada parte acontece, lido dos eventos do
 * motor, sem DOM: é o que o `espadas.test.mjs` exercita.
 *
 * A REGRA continua sendo do motor e do Lua da carta: quem trava o ataque, quem
 * conta os turnos e quem a destrói no terceiro é o `ocgcore`. A tela só ACOMPANHA,
 * e duas coisas não chegam até ela:
 *
 * - **O fim da corrente.** O servidor traduz a ativação (`chaining`), mas não a
 *   resolução. Quem diz que a corrente das Espadas resolveu é a PERGUNTA seguinte
 *   (`correnteResolvida`): enquanto ela for uma janela de corrente, ainda há quem
 *   possa responder. As viradas dos monstros dele chegam como `pos` no meio, uma
 *   por mensagem, e o duelo já as anima uma de cada vez.
 * - **O contador de turnos** (`SetTurnCounter`, no Lua). O duelo conta sozinho
 *   o que o Lua conta: o fim de cada turno do ADVERSÁRIO de quem a ativou. O
 *   teste LÊ o script da carta e cobra os dois números (a fase e o três).
 *
 * Errar aqui é calado nos dois sentidos: a espada que cai antes da corrente
 * resolver aparece numa carta que pode ser negada em seguida, e a contagem que
 * começa no turno errado racha as espadas no turno de quem as pôs.
 */

export const ESPADAS = 72302403;
/** Os turnos dele que elas aguentam: no terceiro fim de turno, o Lua as destrói. */
export const TURNOS = 3;
/** As fases do motor que interessam (os PHASE_* do ocgcore). */
export const FASE_BATALHA = 0x8, FASE_FIM = 0x200;
const ZONA_DE_MAGIA = 0x8;
const MOTIVO_DESTRUIDA = 0x1;   // REASON_DESTROY (a destruição pelo Lua é DESTROY|RULE)

/**
 * A ativação das Espadas: de quem são e em que zona de magia estão. `null` para
 * qualquer outra corrente (e para a que o motor mandou sem dono ou fora da zona
 * de magia: sem saber de quem é, não há de que lado cair).
 */
export function ativacaoDasEspadas(ev) {
  if (ev?.type !== 'chaining' || ev.code !== ESPADAS || ev.loc !== ZONA_DE_MAGIA) return null;
  if (ev.controller !== 0 && ev.controller !== 1) return null;
  return { dono: ev.controller, seq: ev.seq, fins: 0 };
}

/**
 * A corrente delas já resolveu? O motor não avisa; a pergunta pendente diz.
 *
 * - Uma janela de corrente: não. Ainda há quem possa responder (e negar).
 * - Ativadas por MIM: só quando a decisão volta para mim. No multiplayer, a
 *   pergunta da corrente é do adversário e chega para mim como `null` — o mesmo
 *   `null` de "ninguém me pergunta nada", que ali NÃO quer dizer que acabou.
 *   Como as Espadas são Magia Normal, a ativação é sempre no MEU turno, e no meu
 *   turno, com a corrente resolvida, a próxima pergunta é minha.
 * - Ativadas por ELE: quando a pergunta não é uma corrente. Pela mesma regra,
 *   é o turno dele, e depois da corrente quem decide é ele (`null` para mim).
 */
export function correnteResolvida(question, dono) {
  if (question?.kind === 'chain') return false;
  if (dono === 0) return question?.player === 0;
  return true;
}

/**
 * O que este evento faz com as espadas que já estão na mesa (`e`), sendo `vez`
 * de quem é o turno:
 *
 * - `'fim'`: o fim de um turno do adversário — mais um na contagem;
 * - `'batalha'`: a Battle Phase dele — elas vibram;
 * - `'quebrar'`: a carta saiu da zona DESTRUÍDA (o terceiro fim de turno, ou
 *   destruída por outra carta) — elas se partem;
 * - `'apagar'`: saiu por outro caminho (devolvida, banida) — somem;
 * - `null`: nada a ver com elas.
 */
export function passoDasEspadas(ev, e, vez) {
  if (!ev || !e) return null;
  if (ev.type === 'phase' && vez !== e.dono) {
    if (ev.phase === FASE_FIM) return 'fim';
    if (ev.phase === FASE_BATALHA) return 'batalha';
    return null;
  }
  if (saiuDaZona(ev, e)) return (ev.motivo & MOTIVO_DESTRUIDA) ? 'quebrar' : 'apagar';
  return null;
}

/** A carta das Espadas (a que está em `e`) saindo da zona dela. */
export function saiuDaZona(ev, e) {
  return ev?.type === 'move' && !!e && ev.fromCtrl === e.dono && ev.fromLoc === ZONA_DE_MAGIA && ev.fromSeq === e.seq;
}

/**
 * Quantos turnos dele faltam depois de mais um fim de turno — o número que
 * `contar(n)` recebe (2: a primeira rachadura; 1: a segunda). Zero no terceiro:
 * ali quem age é o Lua, destruindo a carta, e elas se partem pela saída dela.
 */
export function faltamDepoisDoFim(e) {
  return Math.max(0, TURNOS - e.fins);
}

/** A virada que é das Espadas: um monstro DELE abrindo enquanto a corrente delas resolve. */
export function viradaDasEspadas(ev, pendente) {
  return !!pendente && ev?.type === 'pos' && ev.loc === 0x4 && ev.controller === 1 - pendente.dono;
}

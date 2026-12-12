/**
 * O DUELO EM PÉ — o campo no celular segurado na vertical (11/12/2026).
 *
 * O tabuleiro do jogo é um quadro DEITADO (1600×900, `boards.js`), desenhado no
 * editor de campo. Num celular em pé ele só pode encolher: a mesa inteira vira
 * uma faixa de cartas de 30px no meio da tela. Por isso o modo em pé não é uma
 * escala do tabuleiro, é OUTRA disposição, fixa no código — aprovada sobre uma
 * maquete pelo dono:
 *
 *   • o rosto e os LP de cada um no SEU canto, sobre uma moldura com degrau
 *     (desenho do dono): a dele em cima à esquerda, com a vida embaixo do
 *     rosto; a minha embaixo à direita, com a vida em cima;
 *   • a mão em LEQUE saindo da borda de baixo (a dele, de costas, pendurada no
 *     topo); tocar numa carta a ergue e abre o menu do que o motor oferece;
 *   • as 5 zonas de monstro e as 5 de magia na largura INTEIRA, a mesa
 *     inclinada (o lado dele recua), e Deck, Cemitério, Banidas e Extra numa
 *     fileira fina por FORA de cada lado;
 *   • na faixa do meio, o nome da fase, o botão de avançar — e as duas zonas de
 *     CAMPO, uma de cada lado (pedido: "aquele espaço entre os campos, põe as
 *     cartas de campo ali").
 *
 * A cor, a letra e o acabamento são do ESTILO escolhido (`estilocampo.js`).
 *
 * O tabuleiro continua valendo no modo em pé, mas só com o FUNDO: as posições
 * em pixel dele são de um quadro deitado e não têm o que dizer aqui.
 *
 * Este módulo é a parte que se testa em Node: a pergunta "estou em pé?" (UMA,
 * para o CSS e o JS não discordarem), a conta do leque e a ordem das pilhas.
 */

/** A mesma largura de "celular" do resto do jogo (o Deck Builder, a home). */
export const LARGURA_CELULAR = 880;

/**
 * Em pé E estreito. Os dois: um tablet deitado é estreito o bastante para
 * nada, e um monitor girado na vertical é alto mas largo — o layout de PC
 * continua servindo a ele. Quem lê é o `duel.html`, que liga `body.retrato`;
 * o CSS só olha a classe, e por isso não existe uma segunda consulta escrita
 * na folha para envelhecer diferente desta.
 */
export const CONSULTA_RETRATO = `(orientation: portrait) and (max-width: ${LARGURA_CELULAR}px)`;

/**
 * O ângulo da carta `i` num leque de `n`, em graus (negativo à esquerda).
 *
 * Duas travas, e é a SEGUNDA que faz a mão caber: o passo entre cartas nunca
 * passa de `passoMax` (com duas cartas, um leque escancarado parece erro), e a
 * abertura TOTAL nunca passa de `abertura` — com a mão cheia o leque aperta em
 * vez de crescer para fora da tela. Nove cartas ocupam o mesmo arco que seis.
 */
export function anguloDoLeque(i, n, { passoMax = 6, abertura = 23 } = {}) {
  const total = Math.floor(Number(n));
  const k = Math.floor(Number(i));
  if (!(total > 1) || !Number.isFinite(k)) return 0;
  const passo = Math.min(passoMax, abertura / (total - 1));
  return (k - (total - 1) / 2) * passo;
}

/** O leque da mão do ADVERSÁRIO: pendurado do topo, com o pivô acima das cartas. */
export const LEQUE_DELE = { passoMax: 4.6, abertura: 30 };

/**
 * As pilhas da fileira de fora, da ESQUERDA para a direita de quem olha.
 *
 * O lado dele é o meu girado 180° (como numa mesa de verdade, de frente um
 * para o outro): o meu Deck fica na minha direita, o dele na minha esquerda.
 * O Campo NÃO está aqui — mora na faixa do meio.
 */
export function ordemDasPilhas(souEu) {
  const minhas = ['extra', 'banido', 'gy', 'deck'];
  return souEu ? minhas : [...minhas].reverse();
}

/**
 * O nome GRANDE da fase, na faixa do meio, e os bits do motor que cada um cobre.
 * A Battle Phase é cinco bits: o motor reporta também o Battle Step e o Damage
 * Step (ver `PHASE_NOME` em duel.html), e todos são "Batalha" aqui.
 */
export const FASES_RETRATO = [
  { nome: 'Compra', bits: 0x1 },
  { nome: 'Apoio', bits: 0x2 },
  { nome: 'Principal', bits: 0x4 },
  { nome: 'Batalha', bits: 0x8 | 0x10 | 0x20 | 0x40 | 0x80 },
  { nome: 'Principal 2', bits: 0x100 },
  { nome: 'Fim', bits: 0x200 },
];

/** O nome da fase `phase` do motor. Antes do 1º turno não há fase nenhuma. */
export function nomeDaFase(phase) {
  const p = Number(phase);
  return (p > 0 && FASES_RETRATO.find((f) => (f.bits & p) !== 0)?.nome) || 'Duelo';
}

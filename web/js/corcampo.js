/**
 * A COR DO CAMPO de cada duelista, no duelo em pé (12/12/2026).
 *
 * O pedido: *"vamos implementar as cores, se for de água (azul) fogo (vermelho) e
 * assim vai"*, e logo depois: *"mantém o fundo de campo, ficou muito maneiro...
 * aplica só pros que não têm um campo definido de fundo"*. Então quem tem IMAGEM de
 * campo fica com ela, e os outros ganham a mesa na cor do elemento deles, dentro do
 * estilo que o jogador escolheu.
 *
 * É REGRA, e não uma tabela de nomes: duelista criado amanhã já nasce com a cor
 * dele. Nesta ordem:
 *
 *   1. a MAGIA DE CAMPO do tabuleiro dele — o Weevil joga insetos de Terra em
 *      cima da Floresta, e quem manda é a Floresta;
 *   2. o ATRIBUTO que domina o deck que ele está jogando;
 *   3. sem nenhum dominar, a cor que combina com o DUELISTA (o Joey é fogo: o
 *      Red-Eyes e a dinamite dele) e, sem isso, a da CARTA DE CAPA.
 *
 * Sem duelista (treino, multiplayer) não há cor: fica a do próprio estilo.
 *
 * As cores em si moram em `css/estilo-campo.css`, uma por estilo, sob
 * `[data-cor="<id>"]`.
 */
export const CORES = ['agua', 'fogo', 'terra', 'vento', 'luz', 'trevas', 'floresta'];

const DO_ATRIBUTO = {
  WATER: 'agua', FIRE: 'fogo', EARTH: 'terra', WIND: 'vento', LIGHT: 'luz', DARK: 'trevas', DIVINE: 'luz',
};

/** As magias de campo clássicas, pelo id. */
const DO_CAMPO = {
  87430998: 'floresta',   // Forest
  22702055: 'agua',       // Umi
  59197169: 'trevas',     // Yami
  23424603: 'terra',      // Wasteland
  50913601: 'vento',      // Mountain
  86318356: 'luz',        // Sogen
};

/** Só para deck misturado: quem tem cara de um elemento que o deck não diz. */
const DO_DUELISTA = { joey: 'fogo' };

/** Quanto do deck um atributo precisa ter para dar a cor: quase metade dos monstros. */
export const DOMINIO = 0.45;

/**
 * @param {{quem?: string, campo?: number, cartas?: number[], capa?: number}} duelista
 *   o id dele, a magia de campo do tabuleiro, as cartas do deck (Main + Extra) e a capa
 * @param {(id: number) => {at?: string}|null} cartaDe  a carta no índice
 * @returns {string|null} um de `CORES`, ou `null` (a cor do próprio estilo)
 */
export function corDoCampo({ quem, campo, cartas, capa } = {}, cartaDe = () => null) {
  if (DO_CAMPO[campo]) return DO_CAMPO[campo];
  const quantos = new Map();
  let monstros = 0;
  for (const id of cartas ?? []) {
    const cor = DO_ATRIBUTO[cartaDe(id)?.at];
    if (!cor) continue;
    monstros++;
    quantos.set(cor, (quantos.get(cor) ?? 0) + 1);
  }
  const [cor, n] = [...quantos].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  if (n && n / monstros >= DOMINIO) return cor;
  return DO_DUELISTA[quem] ?? DO_ATRIBUTO[cartaDe(capa)?.at] ?? cor;
}

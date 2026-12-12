/**
 * QUAIS ANIMAÇÕES EXISTEM, e qual toca em cada jogada (12/12/2026). Sem DOM: o
 * desenho mora em `efeitostela.js`.
 *
 * A escolha é do DECK (*"na hora de buildar o deck tem que ter a opção"*): como o
 * deck invoca, e como as cartas do adversário são destruídas. Ela viaja dentro do
 * `.ydk`, em `#invocacao` e `#destruicao`, e por isso chega sozinha ao outro lado
 * do multiplayer, que já recebe o deck inteiro.
 *
 * **O código diz o que existe, o banco diz o que se vende.** A primeira de cada
 * lista é a padrão, de graça para todos. As outras são itens da Loja com o id
 * `<tipo>-<animação>` (migration 0064), e quem tira do deck a que a conta não tem
 * é o banco, ao salvar.
 */
export const ANIMACOES = {
  invocacao: [
    { id: 'mesa', nome: 'Na mesa', diz: 'A carta bate na mesa, seca e sem efeito.' },
    { id: 'pancada', nome: 'Pancada', diz: 'Cai do alto com um baque e levanta poeira.' },
    { id: 'energia', nome: 'Energia', diz: 'A pancada, com anéis de luz se abrindo.' },
  ],
  destruicao: [
    { id: 'rachada', nome: 'Rachada', diz: 'A carta racha e segue rachada para o Cemitério.' },
    { id: 'estilhaco', nome: 'Estilhaço', diz: 'Quebra em cacos de vidro que caem.' },
    { id: 'queima', nome: 'Queima', diz: 'O fogo sobe comendo a carta.' },
    { id: 'corte', nome: 'Corte', diz: 'Uma lâmina a divide na diagonal.' },
    { id: 'explosao', nome: 'Explosão', diz: 'Clarão, pedaços voando e a mesa treme.' },
    { id: 'dissolver', nome: 'Dissolver', diz: 'Vira pontos de luz que sobem.' },
  ],
};
export const TIPOS_DE_ANIMACAO = Object.keys(ANIMACOES);
export const TITULO = { invocacao: 'Invocação', destruicao: 'Destruição' };

export const padrao = (tipo) => ANIMACOES[tipo][0].id;
export const existe = (tipo, id) => ANIMACOES[tipo].some((a) => a.id === id);
/** O id do item na Loja. A padrão não tem: ninguém compra o que já tem. */
export const itemDa = (tipo, id) => (id === padrao(tipo) ? null : `${tipo}-${id}`);
/** O caminho de volta: `destruicao-corte` → `{ tipo, id, nome, diz }`, ou `null`. */
export function animacaoDoItem(item) {
  const [, tipo, id] = /^([a-z]+)-(.+)$/.exec(String(item ?? '')) ?? [];
  const a = ANIMACOES[tipo]?.find((x) => x.id === id);
  return a && id !== padrao(tipo) ? { tipo, ...a } : null;
}

/** As duas animações de um deck (ou de nada). O que não existe vira a padrão. */
export const animacoesDe = (deck) => Object.fromEntries(
  TIPOS_DE_ANIMACAO.map((t) => [t, existe(t, deck?.[t]) ? deck[t] : padrao(t)]));

/** O mesmo, lido do texto do `.ydk`: é o que chega do adversário no multiplayer. */
export function animacoesDoYdk(ydk) {
  const lido = {};
  for (const t of TIPOS_DE_ANIMACAO) lido[t] = new RegExp(`^#${t}[ \\t]+([a-z-]+)[ \\t]*$`, 'm').exec(String(ydk ?? '').replace(/\r/g, ''))?.[1];
  return animacoesDe(lido);
}

// ------------------------------------------------------------------ no duelo

const DESTRUIDA = 0x1, MONSTROS = 0x4, MAGIAS = 0x8;   // REASON_DESTROY e os lugares do motor

/**
 * A carta foi DESTRUÍDA em campo? Só o motor sabe (`motivo`, o REASON_* que vem no
 * MSG_MOVE): a magia usada e o tributo fazem a mesma viagem ao Cemitério e não
 * quebram. Sem o campo (motor antigo), não quebra nada.
 */
export const foiDestruida = (ev) => ev?.type === 'move' && (ev.motivo & DESTRUIDA) !== 0
  && (ev.fromLoc === MONSTROS || ev.fromLoc === MAGIAS) && ev.loc !== ev.fromLoc;

/** Um monstro chegando ao campo com a face para cima, de qualquer lugar que não o campo. */
export const foiInvocado = (ev) => ev?.type === 'move' && ev.loc === MONSTROS
  && ev.fromLoc !== MONSTROS && (ev.pos & 0x5) !== 0;

/**
 * As que caem JUNTAS com a do índice `i` (a primeira é ela). Um Raigeki manda uma
 * por uma, e cinco animações em fila seriam cinco segundos olhando. Os `stats` que
 * o motor põe no meio não separam.
 */
export function caemJuntas(eventos, i) {
  const juntas = [];
  for (let k = i; k < eventos.length; k++) {
    if (foiDestruida(eventos[k])) juntas.push(eventos[k]);
    else if (eventos[k].type !== 'stats') break;
  }
  return juntas;
}

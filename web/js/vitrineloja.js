/**
 * A VITRINE DA LOJA (11/12/2026) — o que a caixa e o popup dizem de um booster
 * ou de um Deck Estrutural. Sem DOM e sem import: testável em Node
 * (`vitrineloja.test.mjs`).
 *
 * A Loja virou TRÊS telas no mesmo `loja.html`, escolhidas por `?secao=`: a
 * porta, com [Booster Packs] e [Decks Estruturais], e uma tela para cada um, na
 * grade de caixas de Meus Decks. O que era UM card grande (capa, preço, as duas
 * barras das garantidas e os botões) agora tem DUAS pontas — a caixa da grade e
 * o popup —, e as duas leem daqui. Conta repetida em cada ponta divergiria
 * calada: a caixa piscando "SR no próximo" e o popup dizendo 8/10.
 */

/** As telas da Loja além da porta. */
export const SECOES = Object.freeze(['boosters', 'estruturais', 'animacoes', 'mesa']);

/**
 * A tela pedida na URL. Qualquer outra coisa — nada, erro de digitação, um link
 * velho — é a PORTA: cair numa tela vazia seria pior que voltar ao começo.
 */
export function secaoDaUrl(search) {
  const s = new URLSearchParams(search ?? '').get('secao');
  return SECOES.includes(s) ? s : null;
}

const numero = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);

/**
 * O estado de um booster na vitrine.
 *
 * - `abertos` é o contador do banco (`carteira.pity`, por booster). Ele só
 *   CRESCE, então a volta atual é o RESTO — "273 abertos" é a volta 3/10.
 * - `semUr` são os pacotes desde a última UR, e PASSA do teto (ele só zera
 *   quando uma UR sai). Sem o `min`, a barra passaria de 100% de largura.
 * - `cada` e `tetoUr` chegam de fora (`PITY_EVERY`/`UR_PITY_PACKS`, de
 *   `boosters.js`, que não é importável no Node): escrevê-los aqui seria um
 *   segundo lugar para o número, e o servidor só concorda com um.
 */
export function estadoDoBooster(b, {
  dp = 0, preco, abertos = 0, semUr = 0, cada, tetoUr, nivelExigido = 1, meuNivel = 1,
}) {
  const temSR = (b?.cards?.SR?.length ?? 0) > 0;
  const temUR = (b?.cards?.UR?.length ?? 0) > 0;
  const passos = numero(abertos) % cada;
  const ur = Math.min(tetoUr, Math.max(0, numero(semUr)));
  // O NÍVEL (21/12/2026): o booster acima do nível do jogador aparece na vitrine,
  // mas TRANCADO. `nivelExigido` chega de fora (`nivelDoBooster`, de boosters.js),
  // como o `cada`; quem barra de verdade é `abrir_pacote` (migration 0090).
  const travado = numero(nivelExigido) > numero(meuNivel);
  return {
    travado,
    nivelExigido: numero(nivelExigido),
    preco,
    cada,
    tetoUr,
    temSR,
    passos,
    proxSR: temSR && cada - passos === 1,
    temUR,
    semUr: ur,
    urPronta: temUR && ur >= tetoUr - 1,
    podeUm: !travado && dp >= preco,
    podeDez: !travado && dp >= preco * 10,
  };
}

/**
 * O selo da CAIXA: só o que vale interromper quem passa os olhos pela grade — a
 * garantida que sai no PRÓXIMO pacote. A UR vence a SR (é a mais rara, e as
 * duas juntas não cabem num selo de caixa de 96px).
 */
export function seloDoBooster(e) {
  // Trancado vence tudo: prometer a UR de um pacote que não se pode abrir é ruído.
  if (e.travado) return { texto: `NÍVEL ${e.nivelExigido}`, classe: 'nivel' };
  if (e.urPronta) return { texto: '★★ UR', classe: 'ur' };
  if (e.proxSR) return { texto: '★ SR', classe: 'sr' };
  return null;
}

const pct = (n, d) => (d > 0 ? Math.min(100, Math.max(0, (numero(n) / d) * 100)) : 0);

function barra(classe, pronta, rotulo, rotuloPronta, n, teto) {
  return `<div class="pity${classe ? ` ${classe}` : ''}${pronta ? ' pronta' : ''}">`
    + '<div class="pity-topo">'
    +   `<span class="pity-rot">${pronta ? rotuloPronta : rotulo}</span>`
    +   `<span class="pity-n">${n}<i>/${teto}</i></span>`
    + '</div>'
    + `<div class="pity-trilho"><div class="pity-fill" style="width:${pct(n, teto)}%"></div></div>`
    + '</div>';
}

/**
 * As duas BARRAS das garantidas, para o popup. A barra existe porque o texto
 * sozinho parecia um bug: com 0, 20 ou 40 pacotes abertos a frase era a MESMA
 * ("faltam 20"), então abrir pacote não mudava nada visível e a sensação era a
 * de um contador que esquece. O dado sempre esteve certo no banco; faltava ele
 * APARECER progredindo.
 *
 * Booster sem SR (ou sem UR) não promete a garantida dela — não há o que
 * garantir. A largura nunca sai NaN nem passa de 100%: `width: NaN%` não
 * desenha nada e não dá erro.
 */
export function garantiasHtml(e) {
  return (e.temSR ? barra('', e.proxSR, 'SR garantida', '★ SR GARANTIDA NO PRÓXIMO!', e.passos, e.cada) : '')
    + (e.temUR ? barra('ur', e.urPronta, 'UR garantida', '★★ UR GARANTIDA NO PRÓXIMO!', e.semUr, e.tetoUr) : '');
}

/** O estado de um Deck Estrutural: comprado uma vez por conta, e só. */
export function estadoDoEstrutural(d, { dp = 0, comprados } = {}) {
  const tem = !!comprados?.has(d.id);
  return { tem, preco: d.preco, podeComprar: !tem && dp >= d.preco };
}

/**
 * As animações à venda, na ordem da Loja: do catálogo do banco (`meus_itens`) ficam
 * as que o jogo sabe desenhar. `animacaoDe` é `animacaoDoItem`, de `efeitosduelo.js`.
 * Vendida e sem desenho seria cobrar por nada; desenho sem venda simplesmente não
 * aparece.
 */
export function animacoesNaLoja(itens, animacaoDe) {
  return (Array.isArray(itens) ? itens : [])
    .map((i) => ({ item: i, animacao: animacaoDe(i?.id) }))
    .filter(({ item, animacao }) => animacao && (item.na_loja || item.tenho))
    .sort((a, b) => a.item.ordem - b.item.ordem);
}

/** "faltam 40 DP" — ou nada, quando dá. Quem está sem saldo precisa do número. */
export function faltaDeDp(dp, preco) {
  const falta = numero(preco) - numero(dp);
  return falta > 0 ? `faltam ${falta} DP — vença Adversários para ganhar mais` : '';
}

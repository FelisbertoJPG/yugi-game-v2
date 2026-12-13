/**
 * A MÃO NA MESA — o que o duelo precisa saber para a carta que ENTRA na mão sem
 * ser compra e para a mão que EMBARALHA depois (13/12/2026, aprovado na bancada
 * das animações como "Adicionar à mão"). O desenho é de `efeitostela.js`
 * (`entrarNaMao`, `embaralharMao`); aqui fica o que se testa em Node.
 *
 * Embaralhar a minha mão na tela é SEGURO: as ações do motor são ligadas às
 * cartas da mão pelo CÓDIGO (`mapList`, `ofertasPorMao`), nunca pela posição.
 * Mudar a ordem não troca o "Invocar" de carta.
 */

const MAO = 2;

/**
 * O `move` que põe uma carta na mão e NÃO é compra (a compra é o evento `draw`):
 * busca no deck, volta do Cemitério ou das banidas, devolução do campo. Da mão
 * para a mão não conta (troca de dono de carta da mão não é entrada).
 */
export const entraNaMao = (ev) => ev?.type === 'move' && ev.loc === MAO && ev.fromLoc !== MAO;

/**
 * Uma ordem nova para `n` cartas: `ordem[i]` é a vaga para onde vai a carta `i`.
 * Com duas ou mais, a ÚLTIMA (a que acabou de entrar) nunca fica onde estava:
 * embaralhar e deixar a carta mostrada no mesmo lugar é não embaralhar nada.
 */
export function ordemNova(n, aleatorio = Math.random) {
  const o = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(aleatorio() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
  if (n > 1 && o[n - 1] === n - 1) { const j = Math.floor(aleatorio() * (n - 1)); [o[n - 1], o[j]] = [o[j], o[n - 1]]; }
  return o;
}

/** A lista na ordem nova: a carta `i` vai para a vaga `ordem[i]`. */
export function reordenar(lista, ordem) {
  const nova = new Array(lista.length);
  ordem.forEach((d, i) => { nova[d] = lista[i]; });
  return nova;
}

/**
 * A VAGA de uma carta da mão, em pixels da tela: o retângulo da carta SEM o giro
 * do leque, com o centro onde ela aparece, e o giro. Uma carta da animação posta
 * ali e girada pelo `angulo` cai exatamente em cima dela (medido na bancada:
 * menos de meio pixel). Lê o giro da matriz que o navegador calculou, então vale
 * no leque do celular e na fileira reta do PC.
 */
export function vagaDaMao(el) {
  const b = el.getBoundingClientRect(), t = getComputedStyle(el).transform;
  const m = new DOMMatrixReadOnly(t && t !== 'none' ? t : undefined), s = Math.hypot(m.a, m.b) || 1;
  const w = el.offsetWidth * s, h = el.offsetHeight * s;
  return { r: { left: b.left + b.width / 2 - w / 2, top: b.top + b.height / 2 - h / 2, width: w, height: h }, angulo: Math.atan2(m.b, m.a) * 180 / Math.PI };
}

/**
 * O TEXTO das cartas (o efeito), carregado sob demanda e UMA vez por página.
 *
 * Mora no `cards.json` (~14 MB), que nenhuma tela carrega no boot — o índice de
 * 2 MB basta para listar e filtrar. Dois leitores pedem o texto: a busca da
 * barra de filtros ("buscar por nome ou texto do efeito", a partir da 3ª letra)
 * e o botão Auto do Deck Builder (que precisa saber qual magia invoca qual
 * Ritual). Os dois passam por aqui: duas cópias do carregador fariam a página
 * baixar e parsear os mesmos 14 MB duas vezes.
 *
 * Falhou? A promessa é esquecida, para a próxima tentativa buscar de novo — uma
 * rede que caiu uma vez não pode deixar a busca por texto morta até o F5.
 */

const URL_TEXTOS = '../ygo-data/data/cards.json';

let promessa = null;
let originais = null;   // id → texto como está no banco
let minusculos = null;  // id → texto em minúsculas, para a busca

/** Carrega (uma vez) e devolve o `Map` id → texto do efeito. */
export function carregarTextos() {
  if (originais) return Promise.resolve(originais);
  if (!promessa) {
    promessa = fetch(URL_TEXTOS)
      .then((r) => {
        if (!r.ok) throw new Error('não achei o texto das cartas');
        return r.json();
      })
      .then((cartas) => {
        originais = new Map(cartas.map((c) => [Number(c.id), c.desc ?? '']));
        minusculos = new Map([...originais].map(([id, t]) => [id, t.toLowerCase()]));
        return originais;
      })
      .catch((e) => { promessa = null; throw e; });
  }
  return promessa;
}

/** O texto já chegou? Sem isso a busca fica só no nome. */
export const textosProntos = () => originais != null;

/** O texto em minúsculas, ou `undefined` (ainda não chegou / carta sem texto). */
export const textoMinusculo = (id) => minusculos?.get(Number(id));

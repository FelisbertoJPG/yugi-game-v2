/**
 * O ESTILO DO CAMPO — a roupa do duelo em pé, escolhida por quem joga (12/12/2026).
 *
 * O pedido, sobre as duas maquetes: *"os dois ficaram muito bons, tem como por a
 * opção no menu [mudar estilo do campo] pra podermos usar os 2?"*.
 *
 * O LAYOUT é um só (o bloco `body.retrato` do duel.html). O estilo troca cor,
 * letra e acabamento, e mora inteiro em `web/css/estilo-campo.css`, sob
 * `body.retrato.estilo-<id>`. Estilo novo é uma linha aqui e um bloco lá.
 *
 * É PREFERÊNCIA, como o modo das correntes: fica no navegador de quem joga e não
 * vai para o banco.
 */
export const ESTILOS = {
  grafite: 'grafite',
  caixa: 'caixa de cartas',
};

export const ESTILO_PADRAO = 'grafite';
const CHAVE = 'ygo:estilo-campo';

/** O que vier torto (estilo que saiu do jogo, lixo no navegador) vira o padrão. */
export const normalizarEstilo = (id) => (Object.hasOwn(ESTILOS, id ?? '') ? id : ESTILO_PADRAO);

/** O estilo guardado neste navegador. Sem `localStorage`, o padrão. */
export function estiloGuardado(guarda = globalThis.localStorage) {
  try { return normalizarEstilo(guarda.getItem(CHAVE)); } catch { return ESTILO_PADRAO; }
}

/**
 * Veste `body` com o estilo e o guarda. Tira a classe de TODOS os outros: com
 * duas ao mesmo tempo a mesa sairia com a cor de uma e a letra da outra.
 */
export function vestir(body, id, guarda = globalThis.localStorage) {
  const estilo = normalizarEstilo(id);
  for (const e of Object.keys(ESTILOS)) body.classList.toggle(`estilo-${e}`, e === estilo);
  try { guarda.setItem(CHAVE, estilo); } catch { /* navegação privada: vale só agora */ }
  return estilo;
}

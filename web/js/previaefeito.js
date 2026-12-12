/**
 * A PRÉVIA de uma animação: um palco pequeno em que ela toca de verdade, com as
 * MESMAS funções do duelo. A Loja e o Deck Builder usam esta.
 */
import { invocar, destruir, espera } from './efeitostela.js';
import { tocar } from './sons.js';

const ARTE = (id) => `https://images.ygoprodeck.com/images/cards/${id}.jpg`;
export const CARTA_DA_PREVIA = { invocacao: 89631139, destruicao: 74677422 };

/**
 * Monta o palco em `el` e devolve `toca({ som })`. Tocar com outra ainda no ar não
 * faz nada; a carta volta ao lugar no fim.
 */
export function montarPrevia(el, tipo, id, { carta = CARTA_DA_PREVIA[tipo], arte = ARTE } = {}) {
  el.classList.add('previa');
  el.innerHTML = `<span class="previa-mesa"><span class="previa-zona"></span>${tipo === 'destruicao' ? '<span class="previa-gy"></span>' : ''}</span>`;
  const zona = el.querySelector('.previa-zona'), gy = el.querySelector('.previa-gy'), mesa = el.querySelector('.previa-mesa');
  const poe = (onde, ha) => { onde.style.backgroundImage = ha ? `url("${arte(carta)}")` : ''; };
  const lugar = (x) => { const a = el.getBoundingClientRect(), b = x.getBoundingClientRect(); return { left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height }; };
  poe(zona, true);
  let tocando = false;
  return async ({ som = true } = {}) => {
    if (tocando || !el.isConnected || !el.clientWidth) return;
    tocando = true;
    const aoTocar = som ? (n) => tocar(n) : () => {}, r = lugar(zona);
    try {
      poe(zona, false);
      if (tipo === 'invocacao') {
        await espera(220);
        await invocar(el, { de: { ...r, top: el.clientHeight - r.height * 0.35 }, para: r, arte: arte(carta), estilo: id, mesa, aoTocar });
      } else {
        await destruir(el, r, { arte: arte(carta), estilo: id, gy: lugar(gy), mesa, aoTocar });
        poe(gy, true);
        await espera(650);
      }
    } finally {
      if (gy) poe(gy, false);
      poe(zona, true);
      tocando = false;
    }
  };
}

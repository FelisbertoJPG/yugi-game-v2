/**
 * **O DECK INICIAL chegando** (16/12/2026, migration 0079): todo jogador recebe
 * os Decks Estruturais marcados `inicial` (hoje, o "Starter Deck"), e a home
 * avisa num popup UMA vez — [Receber] grava `avisado_em` e ele não volta.
 *
 * A entrega é do servidor (`decks_iniciais_pendentes`): quando o popup abre, as
 * cartas já estão na Coleção e o deck já está nos decks. O popup é aviso, não
 * formulário. Usa o molde do "Deck inválido"/bônus (`css/deckinvalido.css`,
 * com o verde do prêmio).
 */
import { req } from './supabase.js';

const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};

/** O popup de um deck. Resolve quando a pessoa toca em [Receber]. */
export function abrirDeckInicial({ deck, arte }) {
  return new Promise((resolve) => {
    document.getElementById('dk-camada')?.remove();
    const camada = el('div', 'di-camada');
    camada.id = 'dk-camada';
    camada.setAttribute('role', 'dialog');
    camada.setAttribute('aria-modal', 'true');
    camada.setAttribute('aria-labelledby', 'dk-tit');
    const caixa = el('div', 'di-caixa bonus');
    const topo = el('div', 'di-topo');
    const t = el('span', 'di-t');
    const h2 = el('h2', null, deck.nome);
    h2.id = 'dk-tit';
    // `presente` (0081): um deck dado a ESTA conta, não o inicial de todo mundo.
    t.append(el('span', 'di-chamada', deck.presente ? 'Você ganhou um presente' : 'Presente de boas-vindas'), h2);
    topo.append(el('span', 'di-sinal'), t);

    const corpo = el('div', 'di-corpo');
    const n = Number(deck.cartas) || 0;
    corpo.append(el('p', null, deck.presente
      ? `Este deck é seu, de presente. Ele já está nos seus decks, e as ${n} cartas, na sua Coleção.`
      : `Todo duelista começa com este deck. Ele já está nos seus decks, e as ${n} cartas, na sua Coleção.`));
    const ul = el('ul', 'di-lista');
    const li = el('li', 'di-culpada');
    if (deck.capa) {
      const img = el('img');
      img.src = arte(deck.capa);
      img.alt = '';
      li.append(img);
    } else li.append(el('span', 'di-pts', 'DECK'));
    const q = el('span', 'di-q');
    q.append(el('b', null, deck.deck || deck.nome), el('small', null, `${n} cartas · pronto para duelar`));
    li.append(q, el('span', 'di-chip', 'deck'));
    ul.append(li);
    corpo.append(ul);
    const botoes = el('div', 'di-botoes');
    const receber = el('button', 'di-btn prim', 'Receber');
    botoes.append(receber);
    corpo.append(botoes);
    caixa.append(topo, corpo);
    camada.append(caixa);
    document.body.append(camada);
    receber.onclick = () => { camada.remove(); resolve(); };
    receber.focus({ preventScroll: true });
  });
}

/**
 * Pede ao servidor os decks iniciais (ele entrega o que faltar) e devolve os
 * que ainda não foram avisados. Sem a 0079 no banco, ou sem rede: lista vazia.
 */
export async function decksIniciaisPendentes() {
  try {
    const r = await req('rpc/decks_iniciais_pendentes', { method: 'POST', body: {} });
    return r?.ok && Array.isArray(r.dados) ? r.dados : [];
  } catch { return []; }
}

/** [Receber]: grava que o aviso foi visto. Falhou, o popup volta no próximo boot. */
export async function marcarDeckInicialVisto(id) {
  try { await req('rpc/deck_inicial_visto', { method: 'POST', body: { p_id: id } }); } catch { /* volta depois */ }
}

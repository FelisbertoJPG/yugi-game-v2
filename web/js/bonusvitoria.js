/**
 * **O BÔNUS DE PRIMEIRA VITÓRIA na tela de fim** (16/12/2026, demo aprovada em
 * `tools/demo-bonus-vitoria.mjs`).
 *
 * O servidor sempre o mandou separado (`premiar_vitoria`, migration 0050): cada
 * cópia de carta do bônus vem em `drops` com `bonus: true`, e os itens
 * (ícone, Deck Estrutural, sleeve…) em `bonusItens`. A tela não lia nenhum dos
 * dois: as cartas do bônus viravam junto do sorteio, como se tivessem saído
 * dele, e os itens nem apareciam.
 *
 * Agora o bônus abre ANTES da tela de fim, num popup no molde do "Deck
 * inválido" (`css/deckinvalido.css`, com o verde do prêmio); [Receber] fecha e
 * aí vem o drop sorteado, como sempre. Tudo já está creditado quando o popup
 * aparece — ele é aviso, não formulário.
 *
 * `separarBonus` é puro e roda em Node.
 */

/**
 * Tira o bônus de dentro dos drops: devolve o drop do SORTEIO e o bônus com
 * as cartas agrupadas (uma linha por carta, com a quantidade e se é nova) e os
 * itens. `bonus` é `null` quando não houve bônus nenhum.
 */
export function separarBonus(drops, itens) {
  const sorteio = [];
  const porCarta = new Map();
  for (const d of drops ?? []) {
    if (!d?.bonus) { sorteio.push(d); continue; }
    const id = Number(d.id);
    const c = porCarta.get(id) ?? { id, qtd: 0, nova: false };
    c.qtd += 1;
    c.nova ||= !!d.nova;
    porCarta.set(id, c);
  }
  const lista = (Array.isArray(itens) ? itens : []).filter((it) => it && typeof it === 'object' && it.tipo);
  const cartas = [...porCarta.values()];
  return { sorteio, bonus: cartas.length || lista.length ? { cartas, itens: lista } : null };
}

/** O que dizer de cada tipo de item, embaixo do nome. */
const SOBRE_O_ITEM = {
  icone: 'ícone de perfil: escolha-o no seu perfil, na home',
  estrutural: 'Deck Estrutural: já está nos seus decks',
  sleeve: 'sleeve', playmat: 'playmat', deckbox: 'deck box', generico: 'item',
};
const CHIP_DO_ITEM = { icone: 'ícone', estrutural: 'deck' };

const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};

/**
 * O popup. `arte(id)` é a da carta; `imagemDoItem(it)` resolve a do item (o
 * ícone vem como data URL do banco; o estrutural não tem imagem própria).
 */
export function abrirBonusVitoria({ adversario, deck, bonus, nomeDe, arte, imagemDoItem = () => null, aoReceber }) {
  document.getElementById('bn-camada')?.remove();
  const camada = el('div', 'di-camada');
  camada.id = 'bn-camada';
  camada.setAttribute('role', 'dialog');
  camada.setAttribute('aria-modal', 'true');
  camada.setAttribute('aria-labelledby', 'bn-tit');
  const caixa = el('div', 'di-caixa bonus');
  const topo = el('div', 'di-topo');
  const t = el('span', 'di-t');
  const h2 = el('h2', null, 'Bônus');
  h2.id = 'bn-tit';
  t.append(el('span', 'di-chamada', adversario ? `Primeira vitória contra ${adversario}` : 'Primeira vitória'), h2);
  topo.append(el('span', 'di-sinal'), t);

  const corpo = el('div', 'di-corpo');
  const lead = el('p');
  if (deck) lead.append('Vencer o deck ', el('b', null, deck), ' pela primeira vez rende estes prêmios, uma vez só.');
  else lead.append('A primeira vitória rende estes prêmios, uma vez só.');
  lead.append(' Eles já estão na sua Coleção.');
  corpo.append(lead);

  const ul = el('ul', 'di-lista');
  for (const c of bonus.cartas) {
    const li = el('li', 'di-culpada');
    const img = el('img');
    img.src = arte(c.id);
    img.alt = '';
    const q = el('span', 'di-q');
    q.append(el('b', null, nomeDe(c.id)), el('small', null, c.nova ? 'carta nova na Coleção' : 'mais cópias na Coleção'));
    li.append(img, q);
    if (c.nova) li.append(el('span', 'di-chip nova', 'nova'));
    li.append(el('span', 'di-chip', `×${c.qtd}`));
    ul.append(li);
  }
  for (const it of bonus.itens) {
    const li = el('li', 'di-culpada');
    const src = imagemDoItem(it);
    if (src) {
      const img = el('img', 'icone');
      img.src = src;
      img.alt = '';
      li.append(img);
    } else {
      li.append(el('span', 'di-pts', (CHIP_DO_ITEM[it.tipo] ?? 'item').toUpperCase()));
    }
    const q = el('span', 'di-q');
    q.append(el('b', null, it.deck || it.nome || it.id || 'item'), el('small', null, SOBRE_O_ITEM[it.tipo] ?? 'item'));
    li.append(q, el('span', 'di-chip', CHIP_DO_ITEM[it.tipo] ?? it.tipo));
    ul.append(li);
  }
  corpo.append(ul);
  const botoes = el('div', 'di-botoes');
  const receber = el('button', 'di-btn prim', 'Receber');
  botoes.append(receber);
  corpo.append(botoes);
  caixa.append(topo, corpo);
  camada.append(caixa);
  document.body.append(camada);

  receber.onclick = () => { camada.remove(); aoReceber?.(); };
  receber.focus({ preventScroll: true });
}

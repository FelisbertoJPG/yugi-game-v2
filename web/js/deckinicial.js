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
import { arteDoItemDaMesa } from './itensdamesa.js';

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

/** "a, b e c", pulando o que não veio. */
const emLista = (partes) => new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(partes.filter(Boolean));

/**
 * O popup de um PRESENTE do admin (0082, 0086): as cartas (já na Coleção), o
 * deck (já nos decks), os DP (já no saldo), os itens e o recado, no mesmo molde
 * do deck inicial. Resolve no [Receber]. `presente` = {id, cartas: [{id, qtd,
 * nome}], deck, dp, itens: [{tipo, id, nome, qtd, imagem}], mensagem}.
 */
export function abrirPresente({ presente, arte }) {
  return new Promise((resolve) => {
    document.getElementById('dk-camada')?.remove();
    const cartas = Array.isArray(presente.cartas) ? presente.cartas : [];
    const deck = presente.deck ?? null;
    const total = cartas.reduce((s, c) => s + (Number(c.qtd) || 1), 0);
    const dp = Number(presente.dp) || 0;
    const itens = Array.isArray(presente.itens) ? presente.itens : [];
    const nItens = itens.reduce((s, i) => s + (Number(i.qtd) || 1), 0);
    const daMesa = itens.some((i) => i.tipo === 'mesa'), daConta = itens.some((i) => i.tipo !== 'mesa');

    const camada = el('div', 'di-camada');
    camada.id = 'dk-camada';
    camada.setAttribute('role', 'dialog');
    camada.setAttribute('aria-modal', 'true');
    camada.setAttribute('aria-labelledby', 'dk-tit');
    const caixa = el('div', 'di-caixa bonus');
    const topo = el('div', 'di-topo');
    const t = el('span', 'di-t');
    const unico = cartas.length + itens.length + (deck ? 1 : 0) + (dp ? 1 : 0) === 1;
    const titulo = unico
      ? (deck ? deck.nome : dp ? `${dp} DP` : itens.length ? itens[0].nome : (cartas[0].nome || `Carta ${cartas[0].id}`))
      : emLista([total ? `${total} ${total === 1 ? 'carta' : 'cartas'}` : null, deck ? '1 deck' : null,
        dp ? `${dp} DP` : null, nItens ? `${nItens} ${nItens === 1 ? 'item' : 'itens'}` : null]);
    const h2 = el('h2', null, titulo);
    h2.id = 'dk-tit';
    t.append(el('span', 'di-chamada', 'Você ganhou um presente'), h2);
    topo.append(el('span', 'di-sinal'), t);

    const corpo = el('div', 'di-corpo');
    // O recado é texto de outra pessoa: entra por textContent (o `el` já faz).
    if (presente.mensagem) corpo.append(el('p', null, `“${presente.mensagem}”`));
    const onde = emLista([total ? 'as cartas já estão na sua Coleção' : null, deck ? 'o deck já está nos seus decks' : null,
      dp ? 'os DP já estão no seu saldo' : null, daConta ? 'os itens já estão na sua conta' : null,
      daMesa ? 'os itens da Mesa do Mestre já estão na sua mochila' : null]);
    corpo.append(el('p', null, `É seu, de presente: ${onde}.`));

    const ul = el('ul', 'di-lista');
    const linha = ({ img, nome, detalhe, chip, icone }) => {
      const li = el('li', 'di-culpada');
      if (img) {
        const i = el('img');
        i.src = img;
        i.alt = '';
        if (icone) i.className = 'icone';
        li.append(i);
      } else li.append(el('span', 'di-pts', chip.toUpperCase()));
      const q = el('span', 'di-q');
      q.append(el('b', null, nome), el('small', null, detalhe));
      li.append(q, el('span', 'di-chip', chip));
      ul.append(li);
    };
    if (deck) {
      const n = Number(deck.cartas) || 0;
      linha({ img: deck.capa ? arte(deck.capa) : null, nome: deck.nome, detalhe: `${n} cartas · pronto para duelar`, chip: 'deck' });
    }
    if (dp) linha({ nome: `${dp} DP`, detalhe: 'já no seu saldo', chip: 'DP' });
    for (const i of itens) {
      const q = Number(i.qtd) || 1, mesa = i.tipo === 'mesa';
      linha({
        img: mesa ? arteDoItemDaMesa(i.id) : i.imagem, icone: true, nome: i.nome, chip: 'item',
        detalhe: mesa ? `${q} ${q === 1 ? 'unidade' : 'unidades'} · Mesa do Mestre`
          : i.tipo === 'icone' ? 'ícone de perfil' : 'já na sua conta',
      });
    }
    for (const c of cartas) {
      const q = Number(c.qtd) || 1;
      linha({ img: arte(c.id), nome: c.nome || `Carta ${c.id}`, detalhe: `${q} ${q === 1 ? 'cópia' : 'cópias'} · na Coleção`, chip: 'carta' });
    }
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

/** Os presentes do admin ainda não avisados (0082). Sem a migration ou sem rede: lista vazia. */
export async function presentesPendentes() {
  try {
    const r = await req('rpc/presentes_pendentes', { method: 'POST', body: {} });
    return r?.ok && Array.isArray(r.dados) ? r.dados : [];
  } catch { return []; }
}

/** [Receber] do presente. Falhou, o popup volta no próximo boot. */
export async function marcarPresenteVisto(id) {
  try { await req('rpc/presente_visto', { method: 'POST', body: { p_id: id } }); } catch { /* volta depois */ }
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

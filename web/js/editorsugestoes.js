/**
 * **O EDITOR DE DICAS** — os "Cards sugeridos" da Trilha, editados no NPC Builder
 * (21/12/2026, pedido do dono: *"eu alterei o deck do rex e isso me trouxe uma
 * questão, as dicas. Precisamos de uma área no painel do admin dentro do npc
 * builder pra criar um balão de dica, ou editar o atual"*).
 *
 * As dicas moram NO REGISTRO DO NPC (`conteudo/npcs`, campo `sugestoes`, por nome
 * de deck), e não numa chave própria do `conteudo`: chave nova exigiria migration
 * (a trava `conteudo_chave_check`), e o motivo que mandou o drop para chave própria
 * (0027: os NPCs fixos fora do array) deixou de existir em 17/12/2026. Dentro do
 * NPC, apagar o adversário leva as dicas junto.
 *
 * Quem ainda não foi editado usa a curadoria do código (`SUGESTOES`), que é o
 * ponto de partida daqui: publicar grava TODAS as dicas daquele NPC, e dali em
 * diante o publicado é a verdade dele (`sugestoesDoNpc`).
 *
 * A chave é o NOME do deck (`chaveDoDeck`), como sempre foi: renomear o deck
 * deixa as dicas sem dono. Elas aparecem aqui como "deck que não existe mais",
 * com o [mover] para o deck certo, em vez de sumirem caladas.
 */
import { getNpc, getNpcDecks, getNpcActiveDeck, definirSugestoes, npcsLidos } from './npcs.js';
import {
  sugestoesDoNpc, normalizarSugestoes, chaveDoDeck, temPublicadas, LIMITES,
} from './sugestoes.js';
import { aoGravar } from './projectstore.js';

const $ = (id) => document.getElementById(id);
const ART = (id) => `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;

let ctx = { db: () => null, toast: () => {}, aoPublicar: () => {} };
let npcId = null;
let rascunho = {};   // { 'nome do deck': [dica, …] }: a cópia de trabalho do modal
let deckSel = '';    // o deck mostrado agora

function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
}
function botao(txt, titulo, acao) {
  const b = el('button', null, txt);
  b.type = 'button';
  if (titulo) b.title = titulo;
  b.onclick = acao;
  return b;
}
function opcao(valor, txt) {
  const o = el('option', null, txt);
  o.value = valor;
  return o;
}
function miniatura(id) {
  const img = el('img');
  img.alt = '';
  img.loading = 'lazy';
  if (id) img.src = ART(id);
  img.onerror = () => { img.style.visibility = 'hidden'; };
  return img;
}
const nomeDe = (id) => ctx.db()?.brief(id)?.name ?? `carta ${id}`;
const decksDoNpc = () => getNpcDecks(npcId).map((d) => d.name);
const mesmoDeck = (a, b) => chaveDoDeck(a) === chaveDoDeck(b);
const chaveNoRascunho = (nome) => Object.keys(rascunho).find((k) => mesmoDeck(k, nome));
const dicasDe = (nome) => rascunho[chaveNoRascunho(nome)] ?? [];

/** As dicas do deck mostrado, criando a entrada dele quando ainda não há. */
function dicasDoDeckSel() {
  const k = chaveNoRascunho(deckSel);
  if (k) return rascunho[k];
  rascunho[deckSel] = [];
  return rascunho[deckSel];
}

/** Liga o modal (uma vez, no boot da página). */
export function ligarEditorDeDicas({ db, toast, aoPublicar } = {}) {
  ctx = { db: db ?? ctx.db, toast: toast ?? ctx.toast, aoPublicar: aoPublicar ?? ctx.aoPublicar };
  $('dica-cancel').onclick = fechar;
  $('dica-back').addEventListener('click', (e) => { if (e.target === $('dica-back')) fechar(); });
  $('dica-deck').onchange = () => { deckSel = $('dica-deck').value; pintar(); };
  $('dica-nova').onclick = () => {
    const lista = dicasDoDeckSel();
    if (lista.length >= LIMITES.dicas) return;
    lista.push({ id: null, copias: 3, porque: '', parecidas: [] });
    pintar();
    $('dica-lista').lastElementChild?.querySelector('input')?.focus();
  };
  $('dica-mover').onclick = moverOrfas;
  $('dica-save').onclick = publicar;
}

/** Abre o editor nas dicas do deck ATIVO do adversário. */
export function abrirDicas(id) {
  const npc = getNpc(id);
  if (!npc) return;
  npcId = id;
  rascunho = JSON.parse(JSON.stringify(sugestoesDoNpc(id, npc.sugestoes)));
  deckSel = getNpcActiveDeck(id)?.name ?? decksDoNpc()[0] ?? Object.keys(rascunho)[0] ?? '';
  $('dica-title').textContent = `Dicas · ${npc.name}`;
  $('dica-origem').textContent = temPublicadas(npc.sugestoes)
    ? 'Publicadas neste adversário.'
    : 'Ainda não editadas: estas vieram do código. Ao publicar, passa a valer só o que estiver aqui.';
  $('dica-err').textContent = '';
  $('dica-save').disabled = false;
  pintar();
  $('dica-back').classList.add('show');
  $('dica-back').firstElementChild.scrollTop = 0;
}

function fechar() { $('dica-back').classList.remove('show'); }

// ------------------------------------------------------------------ desenho

function pintar() {
  pintarDecks();
  pintarReferencia();
  const orfao = !decksDoNpc().some((n) => mesmoDeck(n, deckSel));
  $('dica-orfao').hidden = !orfao || !deckSel;
  if (orfao) {
    $('dica-mover-para').replaceChildren(...decksDoNpc().map((n) => opcao(n, n)));
    $('dica-mover').disabled = !decksDoNpc().length;
  }
  const lista = dicasDe(deckSel);
  $('dica-lista').replaceChildren(...(lista.length
    ? lista.map((s, i) => itemDeDica(s, i, lista))
    : [el('div', 'vazio', deckSel
      ? 'Nenhuma dica neste deck: a Trilha não mostra a faixa "Cards sugeridos".'
      : 'Este adversário ainda não tem deck: monte o primeiro e volte aqui.')]));
  $('dica-nova').disabled = !deckSel || orfao || lista.length >= LIMITES.dicas;
  $('dica-nova').textContent = lista.length >= LIMITES.dicas
    ? `máximo de ${LIMITES.dicas} dicas por deck` : '＋ nova dica';
}

/** Os decks do NPC e, depois deles, os nomes que só existem nas dicas (deck renomeado). */
function pintarDecks() {
  const decks = decksDoNpc();
  const orfaos = Object.keys(rascunho).filter((k) => dicasDe(k).length && !decks.some((n) => mesmoDeck(n, k)));
  const conta = (n) => { const q = dicasDe(n).length; return q ? ` · ${q} dica${q > 1 ? 's' : ''}` : ' · sem dica'; };
  const sel = $('dica-deck');
  sel.replaceChildren(
    ...decks.map((n) => opcao(n, n + conta(n))),
    ...orfaos.map((n) => opcao(n, `${n} (deck que não existe mais)${conta(n)}`)));
  if (deckSel && ![...sel.options].some((o) => o.value === deckSel)) sel.append(opcao(deckSel, deckSel));
  sel.value = deckSel;
}

/** O que o deck dele tem HOJE: é por aqui que se vê se a dica ainda fala a verdade. */
function pintarReferencia() {
  const d = getNpcDecks(npcId).find((x) => mesmoDeck(x.name, deckSel));
  $('dica-ref-box').hidden = !d;
  if (!d) return;
  const conta = new Map();
  for (const id of [...d.deck.main, ...d.deck.extra]) conta.set(Number(id), (conta.get(Number(id)) ?? 0) + 1);
  $('dica-ref').textContent = [...conta]
    .sort((a, b) => b[1] - a[1] || nomeDe(a[0]).localeCompare(nomeDe(b[0])))
    .map(([id, n]) => `${n}× ${nomeDe(id)}`).join(' · ') || 'deck vazio';
}

/** O que a faixa da Trilha mostra para esta dica. */
const rotuloDa = (s) => (s.id ? `x${s.copias} ${nomeDe(s.id)}` : 'escolha a carta');

function itemDeDica(s, i, lista) {
  const box = el('section', 'sug-item');

  const cab = el('div', 'sug-cab');
  const nm = el('span', 'nm', rotuloDa(s));
  const sobe = botao('▲', 'subir', () => { [lista[i - 1], lista[i]] = [lista[i], lista[i - 1]]; pintar(); });
  const desce = botao('▼', 'descer', () => { [lista[i + 1], lista[i]] = [lista[i], lista[i + 1]]; pintar(); });
  sobe.disabled = i === 0;
  desce.disabled = i === lista.length - 1;
  const rm = botao('remover', 'remover esta dica', () => { lista.splice(i, 1); pintar(); });
  rm.classList.add('btn-danger');
  cab.append(miniatura(s.id), nm, el('span', 'spacer'), sobe, desce, rm);

  const copias = el('select');
  for (const n of [1, 2, 3]) copias.append(opcao(String(n), `x${n}`));
  copias.value = String(s.copias);
  copias.onchange = () => { s.copias = Number(copias.value); nm.textContent = rotuloDa(s); };

  const porque = el('textarea');
  porque.rows = 3;
  porque.maxLength = LIMITES.porque;
  porque.value = s.porque ?? '';
  porque.placeholder = 'Por que esta carta vence o deck dele (confira o efeito no texto da carta).';
  porque.oninput = () => { s.porque = porque.value; };

  const linha = el('div', 'sug-linha');
  const lc = el('div');
  lc.append(el('label', null, 'Carta'), buscaDeCarta((id) => { s.id = id; pintar(); },
    s.id ? 'trocar: nome da carta ou id' : 'nome da carta ou id'));
  const lq = el('div', 'sug-copias');
  lq.append(el('label', null, 'Cópias'), copias);
  linha.append(lc, lq);

  const parecidas = el('div', 'sug-par');
  for (const p of s.parecidas) {
    const item = el('div', 'par-item');
    const nota = el('input');
    nota.type = 'text';
    nota.maxLength = LIMITES.nota;
    nota.value = p.porque ?? '';
    nota.placeholder = 'por que também serve';
    nota.oninput = () => { p.porque = nota.value; };
    const nome = el('span', 'nm', nomeDe(p.id));
    const tira = botao('×', 'tirar', () => { s.parecidas.splice(s.parecidas.indexOf(p), 1); pintar(); });
    const topo = el('div', 'par-topo');
    topo.append(miniatura(p.id), nome, tira);
    item.append(topo, nota);
    parecidas.append(item);
  }

  box.append(cab, linha, el('label', null, 'Por quê'), porque,
    el('label', null, `Também servem (até ${LIMITES.parecidas})`), parecidas);
  if (s.parecidas.length < LIMITES.parecidas) {
    box.append(buscaDeCarta((id) => {
      if (id !== s.id && !s.parecidas.some((p) => p.id === id)) s.parecidas.push({ id, porque: '' });
      pintar();
    }, 'adicionar uma parecida: nome ou id'));
  }
  return box;
}

/**
 * A busca de carta pelo nome (ou pelo id, que é como entra a carta do Card
 * Builder, fora do índice). Poucos resultados de propósito, como no pool.
 */
function buscaDeCarta(escolher, placeholder) {
  const box = el('div', 'busca');
  const inp = el('input');
  inp.type = 'text';
  inp.placeholder = placeholder;
  const achados = el('div', 'achados');
  inp.oninput = () => {
    const q = inp.value.trim();
    const db = ctx.db();
    if (/^\d{3,10}$/.test(q)) {
      achados.replaceChildren(botao(db?.brief(Number(q))?.name ?? `carta ${q}`, null, () => escolher(Number(q))));
    } else if (q.length < 2) {
      achados.replaceChildren();
    } else if (!db) {
      achados.replaceChildren(el('span', 'vazio', 'o banco de cartas ainda está carregando…'));
    } else {
      const hits = db.search(q, { limit: 8 });
      achados.replaceChildren(...(hits.length
        ? hits.map((c) => botao(c.name, null, () => escolher(Number(c.id))))
        : [el('span', 'vazio', 'nenhuma carta com esse nome')]));
    }
  };
  box.append(inp, achados);
  return box;
}

// ------------------------------------------------------------------ gravar

/** As dicas de um deck que não existe mais vão para outro (somadas às dele, até o teto). */
function moverOrfas() {
  const destino = $('dica-mover-para').value;
  const k = chaveNoRascunho(deckSel);
  if (!destino || !k) return;
  const alvo = chaveNoRascunho(destino) ?? destino;
  rascunho[alvo] = [...(rascunho[alvo] ?? []), ...rascunho[k]].slice(0, LIMITES.dicas);
  delete rascunho[k];
  deckSel = destino;
  pintar();
}

/** A gravação do documento `npcs`, esperando o banco responder (como o editor de Campanhas). */
function gravar(doc) {
  return new Promise((resolve) => {
    aoGravar('npcs', (r) => {
      aoGravar('npcs', null);
      resolve(r?.banco && !r.banco.ok ? { ok: false, erro: r.banco.erro } : { ok: true });
    });
    const r = definirSugestoes(npcId, doc);
    if (!r.ok) { aoGravar('npcs', null); resolve({ ok: false, erro: r.error }); }
  });
}

async function publicar() {
  const erro = (t) => { $('dica-err').textContent = t; };
  // Sem ter lido os NPCs publicados, gravar o documento inteiro passaria por cima
  // do banco com o que esta máquina tem (a trava `leu*Disco` do projectstore).
  if (!npcsLidos()) return erro('Não consegui ler os adversários publicados: recarregue a página antes de publicar.');
  for (const [deck, lista] of Object.entries(rascunho)) {
    if (lista.some((s) => !s.id)) return erro(`Há uma dica sem carta em "${deck}": escolha a carta ou remova a dica.`);
    if (lista.some((s) => !String(s.porque ?? '').trim())) return erro(`Há uma dica sem o "por quê" em "${deck}": é o texto que o jogador lê.`);
  }
  const doc = normalizarSugestoes(rascunho);
  erro('');
  $('dica-save').disabled = true;
  const r = await gravar(doc);
  $('dica-save').disabled = false;
  if (!r.ok) return erro(`NÃO publicado: ${r.erro ?? 'o banco recusou'}`);
  fechar();
  ctx.toast(`dicas de ${getNpc(npcId)?.name ?? 'adversário'} publicadas`);
  ctx.aoPublicar();
}

/**
 * Inventário — o que o jogador POSSUI, em duas abas.
 *
 * **Cards**: a coleção com a quantidade EXATA de cópias que os pacotes deram.
 * Isso é uma extensão, não uma troca de regra: o Deck Builder continua tratando
 * carta Normal como se você tivesse 3 (ver `availableCopies` em builder.js) —
 * aqui é onde a contagem real aparece, porque é ela que se vende.
 *
 * **Decks**: os decks montados, em quadros com moldura, no mesmo formato dos
 * boosters da Loja.
 *
 * Venda: N 5 · R 10 · SR 20 · UR 100 DP. A raridade vem dos boosters
 * (`rarityIndex`); carta que não está em nenhum booster vale como Normal.
 */

import { YgoDB } from '../../ygo-data/src/ygodb.js';
import { rarityIndex, RARITIES, hydrateBoosters } from './boosters.js';
import { carregarRaridades, completarIndice } from './raridades.js';
import { listCustom } from './customcards.js';
import { registrarCartasDoBuilder } from './cartasdobuilder.js';
import { ehIdDoBuilder } from './cardbuilder.js';
import {
  getDP, getCollection, totalCards, distinctCards,
  sellCards, sellPriceOf, SELL_PRICE, hydrateWallet, removeCards,
} from './wallet.js';
import { listDecks, saveDeck, getActiveIndex, setActiveIndex, hydrateDecks } from './storage.js';
import { RULES } from './deck.js';
import { showCardDetail, configureCardDetail } from './carddetail.js';
import { criarColecao } from './colecaopasta.js';
import { hydrateBanlist, getBanlist } from './banlist.js';
import { selosDaBanlist } from './selobanlist.js';
import { hydrateCardLists, getCardList } from './cardlists.js';
import { wireLongPress, injectHoldStyles, HOLD_MS } from './interact.js';
import { requireLogin } from './auth.js';
import { meusIcones } from './icones.js';
import { meusItens } from './itens.js';
import { itensDoJogador, etiquetaDe } from './inventarioitens.js';

const $ = (id) => document.getElementById(id);

const customArt = new Map();
const ART = (id, small = false) =>
  customArt.get(Number(id))
  ?? `https://images.ygoprodeck.com/images/cards${small ? '_small' : ''}/${id}.jpg`;

let db = null;
let rarIdx = new Map();

const nameOf = (id) => db?.brief(id)?.name ?? String(id);
/** Raridade para efeito de VENDA: sem booster, vale como Normal. */
const rarOf = (id) => rarIdx.get(Number(id))?.rarity ?? null;

/** Seleção atual: id → quantas cópias daquela carta estão selecionadas. */
const selecao = new Map();

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ------------------------------------------------------------------ abas

/**
 * As três abas. Antes eram duas e a conta era um booleano (`cards` × o resto),
 * o que só funciona com dois — a terceira aba obrigou a trocar por uma
 * comparação por NOME, senão "não é cards" passaria a significar duas coisas.
 */
const ABAS = ['cards', 'decks', 'itens'];

function mostrarAba(qual) {
  const alvo = ABAS.includes(qual) ? qual : 'cards';
  for (const a of ABAS) {
    $(`tab-${a}`).setAttribute('aria-selected', String(a === alvo));
    $(`pane-${a}`).classList.toggle('on', a === alvo);
  }
  // A barra de filtros é da aba CARDS: ela filtra a coleção, e nas outras não
  // teria o que filtrar. (Ver o comentário do CSS: `hidden` sozinho não a
  // esconde, porque `.filters` tem `display` próprio — a regra com o `[hidden]`
  // mora no HTML desta tela.)
  $('filtros-cards').hidden = alvo !== 'cards';
  $('modos-cards').hidden = alvo !== 'cards';
  if (alvo === 'decks') renderDecks();
  if (alvo === 'itens') renderItens();
}

// ------------------------------------------------------------------ Cards

/** A coleção como lista, já filtrada e ordenada pelos controles da tela. */
function listaCards() {
  const col = getCollection();
  const termo = $('f-nome').value.trim().toLowerCase();
  const rarFiltro = $('f-rar').value;
  const ordem = $('f-ord').value;

  let itens = Object.entries(col)
    .map(([id, qtd]) => ({ id: Number(id), qtd: Number(qtd) }))
    .filter((c) => c.qtd > 0)
    .map((c) => ({ ...c, rar: rarOf(c.id) ?? 'UR', nome: nameOf(c.id) }));   // sem raridade = UR (0083)

  if (termo) itens = itens.filter((c) => c.nome.toLowerCase().includes(termo));
  // Carta sem raridade nenhuma já chega aqui como UR (0083: ela exige posse como
  // uma UR), então o filtro "UR" a mostra. O preço de venda segue N (desligada).
  if (rarFiltro) {
    itens = itens.filter((c) => (c.rar ?? 'N') === rarFiltro);
  }

  const peso = (c) => RARITIES.indexOf(c.rar ?? 'N');
  const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
  if (ordem === 'nome') itens.sort(porNome);
  else if (ordem === 'qtd') itens.sort((a, b) => b.qtd - a.qtd || porNome(a, b));
  else itens.sort((a, b) => peso(a) - peso(b) || porNome(a, b));

  return itens;
}

// A aba CARDS é a PASTA (`colecaopasta.js`, 16/12/2026): o fichário de 9
// bolsos ou a lista, das cartas do jogador ou da banlist inteira. A venda que
// morava aqui (a seleção de cópias) está desligada — ver o CSS do HTML.
const NOME_RAR = { UR: 'Ultra Raras', SR: 'Super Raras', R: 'Raras', N: 'Normais' };
const NOME_LIM = { 0: 'Banidas', 1: 'Limitadas', 2: 'Semilimitadas' };
const nomeDoLimite = (lim) => NOME_LIM[lim] ?? `Máximo ${lim}`;
const VISTA = 'ygo:colecao-vista';
let fonte = 'minhas';
let vista = (() => { try { return localStorage.getItem(VISTA) === 'lista' ? 'lista' : 'pasta'; } catch { return 'pasta'; } })();
let colecao = null;

/** O teto da carta na banlist publicada, ou `null`. O zero é a BANIDA. */
function limDe(id) {
  const v = getBanlist().cardLimits?.[String(id)];
  if (v === undefined || v === null || v === '') return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? n : null;
}

/** A banlist como lista, com o que o jogador tem de cada uma. */
function listaBanlist() {
  const col = getCollection();
  const termo = $('f-nome').value.trim().toLowerCase();
  const limFiltro = $('f-lim').value;
  return Object.keys(getBanlist().cardLimits ?? {})
    .map(Number)
    .map((id) => ({ id, nome: nameOf(id), lim: limDe(id), qtd: Number(col[id] ?? 0) }))
    .filter((c) => c.lim !== null && (!termo || c.nome.toLowerCase().includes(termo))
      && (limFiltro === '' || c.lim === Number(limFiltro)))
    .sort((a, b) => a.lim - b.lim || a.nome.localeCompare(b.nome, 'pt-BR'))
    .map((c) => ({ ...c, rar: c.qtd > 0 ? (rarOf(c.id) ?? 'N') : null }));
}

function pintarResumoBanlist() {
  const r = $('bl-resumo');
  r.hidden = fonte !== 'banlist';
  if (r.hidden) return;
  const ids = Object.keys(getBanlist().cardLimits ?? {}).map(Number).filter((id) => limDe(id) !== null);
  const col = getCollection();
  const porLim = new Map();
  for (const id of ids) porLim.set(limDe(id), (porLim.get(limDe(id)) ?? 0) + 1);
  const partes = [...porLim.keys()].sort((a, b) => a - b)
    .map((l) => `${porLim.get(l)} ${nomeDoLimite(l).toLowerCase()}`);
  const lista = getCardList(getBanlist().listId)?.label ?? getBanlist().listId;
  const b = (t) => { const e = document.createElement('b'); e.textContent = t; return e; };
  r.replaceChildren('Banlist da ', b(lista), `: ${partes.join(' · ') || 'nenhuma carta'}. Você tem `,
    b(String(ids.filter((id) => Number(col[id] ?? 0) > 0).length)), ' delas.');
}

function renderCards(doInicio = false) {
  const banlist = fonte === 'banlist';
  const entradas = banlist
    ? listaBanlist()
    : listaCards().map((c) => ({ id: c.id, qtd: c.qtd, rar: c.rar ?? 'N', lim: limDe(c.id) }));
  const porRaridade = !banlist && $('f-ord').value === 'rar';
  colecao?.mostrar(entradas, {
    vista,
    doInicio,
    grupoDe: banlist ? (e) => nomeDoLimite(e.lim) : porRaridade ? (e) => NOME_RAR[e.rar] ?? 'Normais' : null,
    grupoNaFolha: banlist,
    vazio: banlist ? 'Nenhuma carta da banlist com esse filtro.' : 'Nenhuma carta com esse filtro.',
  });
  pintarResumoBanlist();
  $('cards-vazio').hidden = banlist || totalCards() > 0;
  $('n-cards').textContent = `${distinctCards()}`;
  renderResumo();
}

function marcarPar(a, b, liga) {
  $(a).setAttribute('aria-pressed', String(liga));
  $(b).setAttribute('aria-pressed', String(!liga));
}
function mudarFonte(f) {
  if (f === fonte || colecao?.ocupado()) return;
  fonte = f;
  marcarPar('fonte-minhas', 'fonte-banlist', f === 'minhas');
  $('f-rar').hidden = f !== 'minhas';
  $('f-ord').hidden = f !== 'minhas';
  $('f-lim').hidden = f === 'minhas';
  renderCards(true);
}
function mudarVista(v) {
  if (v === vista || colecao?.ocupado()) return;
  vista = v;
  marcarPar('vista-pasta', 'vista-lista', v === 'pasta');
  try { localStorage.setItem(VISTA, v); } catch { /* sem armazenamento: vale até fechar */ }
  renderCards(true);
}

/** Muta a seleção de uma carta, presa entre 0 e o que o jogador possui. */
function selecionar(id, delta, maximo) {
  const atual = selecao.get(id) ?? 0;
  const novo = Math.min(Math.max(0, atual + delta), maximo);
  if (novo === atual) {
    if (delta > 0) toast(`você só tem ${maximo} cópia${maximo > 1 ? 's' : ''} desta carta`);
    return;
  }
  if (novo === 0) selecao.delete(id); else selecao.set(id, novo);
  renderCards();
}

/** Total selecionado e quanto vale. */
function somaSelecao() {
  let copias = 0;
  let dp = 0;
  for (const [id, n] of selecao) {
    copias += n;
    dp += n * sellPriceOf(rarOf(id));
  }
  return { copias, dp };
}

function renderResumo() {
  const { copias, dp } = somaSelecao();
  $('resumo').innerHTML = copias
    ? `<b>${copias}</b> carta${copias > 1 ? 's' : ''} selecionada${copias > 1 ? 's' : ''} · vale <b>${dp} DP</b>`
    : 'nenhuma carta selecionada';
  $('btn-vender').disabled = copias === 0;
  $('btn-vender').textContent = copias ? `vender selecionadas (${dp} DP)` : 'vender selecionadas';
}

/**
 * Quais cartas da seleção ficariam com ZERO cópias — e portanto sumiriam do
 * Deck Builder — estando dentro de algum deck salvo. Vale o aviso: o deck
 * continuaria existindo, mas sem poder ser remontado.
 */
function alertasDeDeck() {
  const col = getCollection();
  const zerando = [...selecao.entries()]
    .filter(([id, n]) => n >= (col[id] ?? 0))
    .map(([id]) => Number(id));
  if (!zerando.length) return [];

  const avisos = [];
  for (const deck of listDecks()) {
    const usadas = zerando.filter((id) => deck.copies(id) > 0);
    if (usadas.length) avisos.push({ deck: deck.name, cartas: usadas });
  }
  return avisos;
}

function abrirVenda() {
  const { copias, dp } = somaSelecao();
  if (!copias) return;

  $('venda-sub').textContent =
    `${copias} cópia${copias > 1 ? 's' : ''} · você receberá ${dp} DP · saldo depois: ${getDP() + dp} DP`;

  const frag = document.createDocumentFragment();
  for (const [id, n] of [...selecao].sort((a, b) => sellPriceOf(rarOf(b[0])) - sellPriceOf(rarOf(a[0])))) {
    const linha = document.createElement('div');
    linha.className = 'linha';
    const rar = rarOf(id) ?? 'N';
    linha.innerHTML = `<span class="q">${n}×</span>`
      + `<span>${escapeHtml(nameOf(id))} <span class="muted">(${rar})</span></span>`
      + `<span class="v">${n * sellPriceOf(rarOf(id))} DP</span>`;
    frag.append(linha);
  }
  $('venda-lista').replaceChildren(frag);

  const avisos = alertasDeDeck();
  const box = $('venda-aviso');
  box.hidden = avisos.length === 0;
  if (avisos.length) {
    box.innerHTML = '⚠ Você ficará sem nenhuma cópia de cartas usadas em: '
      + avisos.map((a) => `<b>${escapeHtml(a.deck)}</b>`).join(', ')
      + '. O deck continua salvo, mas não dá para remontá-lo sem essas cartas.';
  }

  $('venda-back').classList.add('show');
}

/**
 * Cartas da Coleção que não estão em NENHUM booster.
 *
 * São registro morto: sobraram de um booster apagado ou reescrito durante o
 * balanceamento. O Deck Builder já as trata como carta sem raridade, e elas só
 * poluem o inventário.
 *
 * Cartas CUSTOMIZADAS ficam de fora da varredura de propósito — elas não vêm de
 * booster nenhum por natureza, e apagá-las junto seria destruir trabalho. Vale
 * para as do CARD BUILDER também (pela faixa de id, e não pela lista carregada:
 * sem rede a lista vem vazia, e a carta ganha como drop viraria "órfã" e seria
 * oferecida para apagar).
 */
function cartasOrfas() {
  const custom = new Set(listCustom().map((c) => Number(c.id)));
  return Object.keys(getCollection())
    .map(Number)
    .filter((id) => !rarOf(id) && !custom.has(id) && !ehIdDoBuilder(id));
}

function abrirLimpezaOrfas() {
  const orfas = cartasOrfas();
  if (!orfas.length) return void toast('nenhuma carta órfã — o inventário está limpo');

  const col = getCollection();
  const copias = orfas.reduce((n, id) => n + (col[id] ?? 0), 0);

  $('venda-sub').textContent =
    `${orfas.length} carta${orfas.length > 1 ? 's' : ''} · ${copias} cópia${copias > 1 ? 's' : ''} `
    + '· nenhum DP será pago (é registro morto, não venda)';

  const frag = document.createDocumentFragment();
  for (const id of orfas.sort((a, b) => (col[b] ?? 0) - (col[a] ?? 0))) {
    const linha = document.createElement('div');
    linha.className = 'linha';
    linha.innerHTML = `<span class="q">${col[id] ?? 0}×</span>`
      + `<span>${escapeHtml(nameOf(id))} <span class="muted">(sem booster)</span></span>`
      + '<span class="v">—</span>';
    frag.append(linha);
  }
  $('venda-lista').replaceChildren(frag);

  // Reaproveita a caixa de aviso da venda para o alerta de decks: apagar uma
  // carta usada num deck salvo impede remontá-lo, e isso vale ser dito ANTES.
  const usadas = decksQueUsam(orfas);
  const box = $('venda-aviso');
  box.hidden = usadas.length === 0;
  if (usadas.length) {
    box.innerHTML = '⚠ Estas cartas aparecem em: '
      + usadas.map((d) => `<b>${escapeHtml(d)}</b>`).join(', ')
      + '. O deck continua salvo, mas não dá para remontá-lo sem elas.';
  }

  modoLimpeza = true;
  $('venda-ok').textContent = 'apagar';
  $('venda-back').classList.add('show');
}

/** Nomes dos decks salvos que usam alguma destas cartas. */
function decksQueUsam(ids) {
  const alvo = new Set(ids.map(Number));
  const nomes = [];
  for (const d of listDecks()) {
    const usa = [...(d.main ?? []), ...(d.extra ?? [])].some((id) => alvo.has(Number(id)));
    if (usa) nomes.push(d.name || 'deck sem nome');
  }
  return nomes;
}

async function confirmarLimpezaOrfas() {
  const r = await removeCards(cartasOrfas());
  fecharDialogo();
  if (!r.ok) return void toast('nada foi apagado');
  renderDP();
  renderCards();
  toast(`${r.distintas} carta${r.distintas > 1 ? 's' : ''} `
      + `(${r.copias} cópia${r.copias > 1 ? 's' : ''}) apagada${r.distintas > 1 ? 's' : ''}`);
}

/** O overlay é compartilhado: sempre devolve o botão ao estado de venda. */
function fecharDialogo() {
  $('venda-back').classList.remove('show');
  $('venda-ok').textContent = 'vender';
  modoLimpeza = false;
}

let modoLimpeza = false;   // o overlay está servindo à limpeza, não à venda

async function confirmarVenda() {
  // A raridade NÃO viaja mais daqui: quem a determina, e com ela o preço, é o
  // servidor, contra os boosters publicados. Mandá-la do cliente seria deixar
  // qualquer um vender tudo a preço de UR.
  const lotes = [...selecao.entries()].map(([id, qty]) => ({ id, qty }));
  const r = await sellCards(lotes);
  fecharDialogo();
  if (!r.ok) return void toast('nada foi vendido');
  selecao.clear();
  renderDP();
  renderCards();
  toast(`+${r.total} DP · ${r.vendidas} carta${r.vendidas > 1 ? 's' : ''} vendida${r.vendidas > 1 ? 's' : ''}`);
}

/**
 * Seleciona tudo o que passa de `limite` cópias, deixando `limite` de cada carta.
 * `limite = 1` é a limpeza de duplicatas; `limite = 3` deixa um playset completo.
 * Só marca a seleção — a venda continua no botão "vender selecionadas".
 */
function selecionarAcimaDe(limite) {
  selecao.clear();
  for (const c of listaCards()) if (c.qtd > limite) selecao.set(c.id, c.qtd - limite);
  renderCards();
  const { copias } = somaSelecao();
  if (!copias) {
    toast(limite === 1 ? 'nenhuma duplicata' : `nada acima de ${limite} cópias`);
    return;
  }
  const s = copias > 1 ? 's' : '';
  toast(limite === 1
    ? `${copias} duplicata${s} selecionada${s}`
    : `${copias} cópia${s} acima de ${limite} selecionada${s}`);
}

// ----------------------------------------------------------- Itens gerais
//
// O que o jogador tem fora das cartas e dos decks. As duas fontes de posse
// (ícone e item) são lidas SEPARADAS e só a apresentação é comum — juntá-las no
// servidor seria uma terceira verdade sobre posse. A regra de junção mora em
// `inventarioitens.js`, sem DOM e com teste.

/** Guardado depois da primeira leitura: trocar de aba não precisa reconsultar,
 *  e o que muda esta lista (ganhar um item) acontece fora desta tela. */
let itensCache = null;

async function renderItens() {
  const grade = $('grid-itens');
  if (!grade) return;

  if (!itensCache) {
    grade.replaceChildren(Object.assign(document.createElement('div'),
      { className: 'empty', textContent: 'carregando…' }));
    // As duas em paralelo: são consultas independentes, e esperar uma para
    // pedir a outra dobraria a espera à toa.
    const [icones, itens] = await Promise.all([
      meusIcones().catch(() => []),
      meusItens().catch(() => []),
    ]);
    itensCache = itensDoJogador(icones, itens);
  }

  $('n-itens').textContent = `${itensCache.length}`;
  $('itens-vazio').hidden = itensCache.length > 0;

  const frag = document.createDocumentFragment();
  for (const it of itensCache) {
    const el = document.createElement('div');
    el.className = 'it';

    const arte = document.createElement('div');
    arte.className = 'arte';
    if (it.imagem) {
      const img = document.createElement('img');
      img.src = it.imagem;
      img.alt = '';
      // Só o ícone é redondo, e ele é redondo na ARTE e não na moldura: é
      // assim que ele aparece no perfil e na lista de amigos, e a miniatura
      // tem de parecer com o que a pessoa vai ver.
      if (it.redonda) img.className = 'redonda';
      arte.append(img);
    } else {
      arte.append(Object.assign(document.createElement('span'),
                                { className: 'sem', textContent: 'SEM ARTE' }));
    }
    el.append(arte);

    const corpo = document.createElement('div');
    corpo.className = 'corpo';
    // `textContent`, nunca `innerHTML`: o nome vem do banco e é escrito por
    // gente. É a mesma regra do chat.
    corpo.append(Object.assign(document.createElement('div'),
                               { className: 'nome', textContent: it.nome }));
    corpo.append(Object.assign(document.createElement('span'), {
      className: 'tag' + (it.tipo === 'icone' ? ' icone' : ''),
      textContent: etiquetaDe(it.tipo),
    }));
    el.append(corpo);
    frag.append(el);
  }
  grade.replaceChildren(frag);
}

// ------------------------------------------------------------------ Decks

function renderDecks() {
  const decks = listDecks();
  const ativo = getActiveIndex() ?? 0;
  $('n-decks').textContent = `${decks.length}`;
  $('decks-vazio').hidden = decks.length > 0;

  const frag = document.createDocumentFragment();
  decks.forEach((deck, i) => {
    const v = deck.validate();
    const capa = deck.cover;
    const el = document.createElement('div');
    el.className = 'dk' + (i === ativo ? ' ativo' : '');
    el.innerHTML =
      `<div class="art" style="background-image:${capa ? `url('${ART(capa)}')` : 'none'}">` +
        (i === ativo ? `<span class="badge">ATIVO</span>` : '') +
        (capa ? '' : `<span class="semarte">deck vazio — sem moldura</span>`) +
      `</div>` +
      `<div class="body">` +
        `<span class="name"></span>` +
        `<span class="meta">Main <b>${deck.main.length}</b>/${RULES.MAIN_MIN}–${RULES.MAIN_MAX}` +
          ` · Extra <b>${deck.extra.length}</b>/${RULES.EXTRA_MAX}</span>` +
        `<span class="pill ${v.valid ? 'ok' : 'err'}">${v.valid ? 'VÁLIDO' : 'INCOMPLETO'}</span>` +
        `<div class="acoes">` +
          `<button class="abrir">abrir</button>` +
          `<button class="moldura">moldura</button>` +
          (i === ativo ? '' : `<button class="ativar">usar</button>`) +
        `</div>` +
      `</div>`;

    // textContent, não innerHTML: nome de deck é texto do jogador.
    el.querySelector('.name').textContent = deck.name;
    el.querySelector('.abrir').onclick = () => (location.href = `deck.html?owned=1&deck=${i}`);
    el.querySelector('.moldura').onclick = () => abrirMoldura(i);
    el.querySelector('.ativar')?.addEventListener('click', () => {
      setActiveIndex(i);
      renderDecks();
      toast(`"${deck.name}" agora é o deck ativo`);
    });
    frag.append(el);
  });
  $('grid-decks').replaceChildren(frag);
}

let moldurando = null;   // índice do deck cuja moldura está sendo escolhida

/** Escolha da moldura entre as cartas do PRÓPRIO deck — é ele que ela ilustra. */
function abrirMoldura(i) {
  const deck = listDecks()[i];
  if (!deck) return;
  moldurando = i;

  const ids = [...new Set([...deck.main, ...deck.extra])];
  $('cover-sub').textContent = ids.length
    ? `${deck.name} — clique na carta que vai ilustrar o deck`
    : `${deck.name} — o deck está vazio`;

  const frag = document.createDocumentFragment();
  for (const id of ids) {
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.src = ART(id, true);
    img.alt = nameOf(id);
    img.title = nameOf(id);
    if (id === deck.coverId) img.className = 'atual';
    img.onclick = () => definirMoldura(id);
    frag.append(img);
  }
  $('cover-grid').replaceChildren(frag);
  $('cover-back').classList.add('show');
}

function definirMoldura(id) {
  const deck = listDecks()[moldurando];
  if (!deck) return;
  deck.coverId = id ? Number(id) : null;
  // A moldura é só visual, mas o deck INTEIRO é reenviado ao servidor — se ele
  // já estava inválido, a recusa aparece aqui. Melhor dizer do que fingir.
  saveDeck(deck, moldurando, (erro) => toast(`moldura trocada só aqui — ${erro}`));
  $('cover-back').classList.remove('show');
  renderDecks();
  toast(id ? `moldura: ${nameOf(id)}` : 'moldura: a primeira carta do Main');
}

// ------------------------------------------------------------------ topo

function renderDP() {
  $('dp').textContent = `${getDP()} DP`;
}

$('btn-home').onclick = () => (location.href = 'index.html');
$('tab-cards').onclick = () => mostrarAba('cards');
$('tab-decks').onclick = () => mostrarAba('decks');
$('tab-itens').onclick = () => mostrarAba('itens');

for (const id of ['f-nome', 'f-rar', 'f-lim', 'f-ord']) {
  $(id).addEventListener('input', () => renderCards(true));
}
$('btn-limpar').onclick = () => { selecao.clear(); renderCards(); };
$('btn-tudo').onclick = () => selecionarAcimaDe(1);
$('btn-acima3').onclick = () => selecionarAcimaDe(3);
$('btn-vender').onclick = abrirVenda;
$('btn-orfas').onclick = abrirLimpezaOrfas;
$('venda-cancelar').onclick = fecharDialogo;
// O mesmo overlay serve à venda e à limpeza — `modoLimpeza` diz qual das duas
// o botão de confirmar está executando. Sem essa flag, apagar cartas passaria
// pelo caminho da venda e pagaria DP por registro morto.
$('venda-ok').onclick = () => (modoLimpeza ? confirmarLimpezaOrfas() : confirmarVenda());
$('cover-fechar').onclick = () => $('cover-back').classList.remove('show');
$('cover-limpar').onclick = () => definirMoldura(null);
for (const id of ['venda-back', 'cover-back']) {
  $(id).addEventListener('click', (e) => {
    if (e.target !== $(id)) return;
    if (id === 'venda-back') fecharDialogo();   // repõe o rótulo do botão
    else $(id).classList.remove('show');
  });
}

// ---------------------------------------------------------------- boot
const username = await requireLogin();
if (!username) throw new Error('redirecionando para login');

await hydrateBoosters();   // raridades (store/boosters.json)
await hydrateWallet();     // DP + coleção (store/users/<u>/wallet.json)
await hydrateDecks();      // decks do jogador (decks/users/<u>/player/*.ydk)

try {
  db = await YgoDB.load('../ygo-data/data', { full: false });
} catch { /* segue sem nomes; a arte ainda vem por id */ }

for (const c of listCustom()) if (c.art) customArt.set(c.id, c.art);
// As do CARD BUILDER (ganhas em booster, Deck Estrutural ou drop): nome, arte e
// texto vêm do banco — sem isto a Coleção as mostra em branco, com o id cru.
const customDesc = new Map();
await registrarCartasDoBuilder(db, { arte: customArt, texto: customDesc });
rarIdx = completarIndice(rarityIndex(), await carregarRaridades());   // + drop e estrutural (0083)

configureCardDetail({
  db,
  artOf: (id) => customArt.get(Number(id)) ?? null,
  descOf: (id) => customDesc.get(Number(id)) ?? null,
});
injectHoldStyles(HOLD_MS);

// A banlist e o nome da lista dela, para a fonte "Banlist" e os selos. Sem
// alcançar, cada uma fica com a última cópia conhecida.
try { await hydrateBanlist(); } catch (e) { console.warn('[colecao] banlist', e); }
try { await hydrateCardLists(); } catch (e) { console.warn('[colecao] listas', e); }
colecao = criarColecao({
  pane: $('pane-cards'),
  pasta: $('pasta'),
  lista: $('lista-cartas'),
  nav: { ant: $('pg-ant'), prox: $('pg-prox'), rot: $('pg-rot') },
  arte: (id) => ART(id, true),
  nomeDe: nameOf,
  tipoDe: (id) => db?.brief(id)?.tl ?? '',
  selo: (id, temRaridade) => selosDaBanlist(getBanlist(), id, { hasTopLeft: temRaridade }),
  abrirDetalhe: (id) => showCardDetail(id),
});
$('fonte-minhas').onclick = () => mudarFonte('minhas');
$('fonte-banlist').onclick = () => mudarFonte('banlist');
$('vista-pasta').onclick = () => mudarVista('pasta');
$('vista-lista').onclick = () => mudarVista('lista');
marcarPar('vista-pasta', 'vista-lista', vista === 'pasta');

renderDP();
renderCards();
renderDecks();

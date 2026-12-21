/**
 * Booster Builder — mesma ideia do Deck Builder, mas as cartas vão para baldes
 * de RARIDADE (UR/SR/R/N) em vez de Main/Extra. Ao salvar, cada carta ganha as
 * tags do booster (nome + raridade) — ver boosters.js `annotateDb`.
 *
 * Reaproveita YgoDB, o navegador de detalhes, o "segurar para ver" e as cartas
 * customizadas. A lógica de pool/filtro é irmã da do builder.js (deck).
 */
import { YgoDB } from '../../ygo-data/src/ygodb.js';
import {
  RARITIES, RARITY_LABEL, listBoosters, listBoostersOrdered, getBoosterAt, saveBooster, deleteBooster,
  boosterSize, emptyBooster, downloadBooster, importBoosterFile, annotateDb,
  boostersDoFiltro, hydrateBoosters, salvarNoProjeto, reprintsOf, nivelDoBooster,
} from './boosters.js';
import { listCustom } from './customcards.js';
// As cartas do CARD BUILDER entram no pool: a carta criada ali pode ir para um
// booster (11/12/2026, pedido do dono). `ehIdDoBuilder` é a regra do [custom cards].
import { carregarCartasDoBuilder } from './cartasdobuilder.js';
import { ehIdDoBuilder } from './cardbuilder.js';
import { ordenarPool } from './poolordem.js';
import { ordenarDeck, jaOrganizado } from './organizardeck.js';
import { inLista1 } from './lista1.js';
import { hydrateCardLists } from './cardlists.js';
import { wireLongPress, injectHoldStyles, HOLD_MS } from './interact.js';
import { configureCardDetail, showCardDetail } from './carddetail.js';
// A barra de filtros: a mesma das cinco telas que montam coisa com carta.
import { montarFiltro, preencherTags } from './filtropainel.js';
// O layout de celular do Deck Builder (20/12/2026): o [≡], o [−][+] e a alça.
import { NO_CELULAR, menuDoMais, tamanhoDasCartas, alcaDoDivisor } from './layoutferramenta.js';

import { requireAdmin } from './auth.js';
// Ferramenta de ADMIN (Área de Teste): quem não é admin volta para a home.
// A trava de verdade é a RLS do servidor — isto é só não abrir a ferramenta
// para quem levaria 403 ao publicar. Ver requireAdmin() em auth.js.
if (!(await requireAdmin())) throw new Error('Área de Teste: só admin');

const $ = (id) => document.getElementById(id);
const MAX_RENDER = 240;

const customArt = new Map();
const customDesc = new Map();

function ART(id, small = true) {
  const a = customArt.get(Number(id));
  if (a) return a;
  return `https://images.ygoprodeck.com/images/cards${small ? '_small' : ''}/${id}.jpg`;
}

let db = null;
let booster = emptyBooster();
let boosterIndex = null;     // posição no localStorage; null = ainda não salvo
let activeRarity = 'UR';     // balde que recebe o clique
let dirty = false;
let pickingCover = false;    // aguardando o clique na carta que vira a capa

// ---------------------------------------------------------------- utilidades

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

function markDirty(v = true) {
  dirty = v;
  $('btn-save').textContent = v ? 'salvar *' : 'salvar';
}

const briefCache = new Map();
function brief(id) {
  if (!briefCache.has(id)) briefCache.set(id, db.brief(id));
  return briefCache.get(id);
}

function injectCustom(card) {
  db.addCustom(card);
  if (card.art) customArt.set(card.id, card.art);
  customDesc.set(card.id, card.desc || '');
  briefCache.delete(card.id);
}

// ---------------------------------------------------------------- capa

/** A capa é a carta que ilustra/define o booster (na Loja). Só visual. */
function renderCover() {
  const el = $('cover');
  const id = booster.coverId;
  el.style.backgroundImage = id ? `url("${ART(id, false)}")` : '';
  el.classList.toggle('empty', !id);
  el.classList.toggle('picking', pickingCover);
  el.title = pickingCover
    ? 'agora clique numa carta (Esc cancela)'
    : `capa: ${id ? (brief(id)?.name ?? id) : 'nenhuma'} — clique para trocar`;
}
function startPickCover() {
  pickingCover = true;
  document.body.classList.add('picking-cover');
  renderCover();
  toast('escolha a carta que vai ilustrar o booster (Esc cancela)');
}
function cancelPickCover() {
  if (!pickingCover) return;
  pickingCover = false;
  document.body.classList.remove('picking-cover');
  renderCover();
}
/** Consome o clique quando estamos escolhendo a capa. */
function tryPickCover(id) {
  if (!pickingCover) return false;
  booster.coverId = Number(id);
  cancelPickCover();
  markDirty();
  toast(`capa: ${brief(booster.coverId)?.name ?? booster.coverId}`);
  return true;
}

// ---------------------------------------------------------------- modelo

/** Em qual raridade do booster ATUAL a carta está (ou null). */
function currentRarityOf(id) {
  id = Number(id);
  for (const r of RARITIES) if (booster.cards[r].includes(id)) return r;
  return null;
}

/** Coloca a carta numa raridade (removendo de qualquer outra do MESMO booster). */
function setRarity(id, rarity) {
  id = Number(id);
  const cur = currentRarityOf(id);
  if (cur === rarity) return false;            // já está lá
  for (const r of RARITIES) {
    const i = booster.cards[r].indexOf(id);
    if (i >= 0) booster.cards[r].splice(i, 1);
  }
  booster.cards[rarity].push(id);
  return true;
}

function removeFromBooster(id) {
  id = Number(id);
  let removed = false;
  for (const r of RARITIES) {
    const i = booster.cards[r].indexOf(id);
    if (i >= 0) { booster.cards[r].splice(i, 1); removed = true; }
  }
  return removed;
}

/**
 * Em qual raridade esta carta JÁ está travada por outro booster (ou null).
 * Recalculado a cada consulta: o jogador pode salvar outro booster numa segunda
 * aba, e uma trava desatualizada é pior do que trava nenhuma.
 */
function travaDe(id) {
  return reprintsOf(id, boosterIndex);
}

/**
 * Põe a carta na raridade e devolve o que aconteceu. `avisar` é o toast; o popup
 * do celular passa um que não faz nada e mostra o texto devolvido DENTRO dele (o
 * `<dialog>` fica por cima da página, e o toast ficaria escondido atrás).
 */
function addCard(id, rarity = activeRarity, avisar = toast) {
  const nome = brief(id)?.name ?? id;
  const before = currentRarityOf(id);

  // Reprint é permitido, mas na MESMA raridade: a raridade é da carta, não do
  // pacote. Em vez de recusar o clique, a carta entra na raridade correta e o
  // aviso diz de onde ela veio — o jogador queria a carta, não o balde.
  const trava = travaDe(id);
  if (trava && trava.rarity !== rarity) {
    if (setRarity(id, trava.rarity)) { markDirty(); refresh(); }
    const msg = `${nome} é ${trava.rarity} em "${trava.boosters[0]}" — reprint entrou em ${trava.rarity}`;
    avisar(msg);
    return msg;
  }

  if (setRarity(id, rarity)) {
    markDirty();
    refresh();
    const msg = before ? `${nome}: ${before} → ${rarity}`
      : (trava ? `+ ${nome} → ${rarity} (reprint)` : `+ ${nome} → ${rarity}`);
    avisar(msg);
    return msg;
  }
  return '';
}

/**
 * **No CELULAR, tocar numa carta abre o popup dela** — do booster ou do pool, como
 * no Deck Builder: a carta grande, o texto, onde ela está, e [UR][SR][R][N] para
 * pôr (ou mudar) a raridade, [Remover] e [Usar como capa]. No PC nada muda: o
 * clique soma na raridade selecionada e arrastar tira. A raridade travada por
 * reprint deixa só o botão dela aceso.
 */
function abrirCarta(id) {
  id = Number(id);
  const nome = brief(id)?.name ?? id;
  const quieto = () => {};
  showCardDetail(id, {
    enxuto: true,
    linha: () => {
      const r = currentRarityOf(id);
      const t = travaDe(id);
      const capa = booster.coverId === id ? ' · é a capa' : '';
      if (r) return `Neste booster: ${r} (${RARITY_LABEL[r]})${capa}`;
      if (t) return `Fora do booster · reprint: já é ${t.rarity} em "${t.boosters[0]}"${capa}`;
      return `Fora do booster · toque numa raridade${capa}`;
    },
    acoes: [
      ...RARITIES.map((r) => ({
        rotulo: r, classe: `rar-btn rar-${r}`,
        pode: () => { const t = travaDe(id); return currentRarityOf(id) !== r && (!t || t.rarity === r); },
        faz: () => addCard(id, r, quieto),
      })),
      { rotulo: '− Remover', classe: 'btn-danger', pode: () => !!currentRarityOf(id),
        faz: () => { removeFromBooster(id); markDirty(); refresh(); return `${nome} saiu do booster`; } },
      { rotulo: 'Usar como capa', pode: () => booster.coverId !== id,
        faz: () => { booster.coverId = id; markDirty(); renderCover(); return `${nome} é a capa do booster`; } },
    ],
  });
}

// ---------------------------------------------------------------- render booster

function renderBoosterZones() {
  const wrap = $('booster-zones');
  wrap.replaceChildren();
  for (const r of RARITIES) {
    const block = document.createElement('div');
    block.className = 'rar-block';

    // O visual do cabeçalho (e o realce da raridade ativa, `.ativa`) é do CSS de
    // booster.html: no celular ele vira um traço fino, e estilo escrito aqui no
    // elemento venceria a folha.
    const head = document.createElement('div');
    head.className = 'sec-head';
    head.innerHTML = `<span class="rar rar-${r}">${r}</span>`
      + `<span style="color:var(--dim)">${RARITY_LABEL[r]}</span>`
      + `<span class="n" id="count-${r}">0</span>`
      + `<span class="spacer"></span>`
      + `<span id="active-${r}" class="rar-ativa" style="font-size:10px"></span>`;
    head.onclick = () => { activeRarity = r; refresh(); };

    const zone = document.createElement('div');
    zone.className = 'dropzone';
    zone.id = `zone-${r}`;
    const grid = document.createElement('div');
    grid.className = 'deck-grid';
    grid.id = `grid-${r}`;
    const empty = document.createElement('div');
    empty.className = 'zone-empty';
    empty.id = `empty-${r}`;
    empty.textContent = `Nenhuma carta em ${r}.`;
    zone.append(grid, empty);

    block.append(head, zone);
    wrap.append(block);
    setupDropZone(zone, r);
  }
}

function renderBooster() {
  if (!$('grid-UR')) renderBoosterZones();   // garante que as zonas existem
  for (const r of RARITIES) {
    const grid = $(`grid-${r}`);
    const frag = document.createDocumentFragment();
    for (const id of booster.cards[r]) {
      const c = brief(id);
      const el = document.createElement('div');
      el.className = 'thumb';
      el.draggable = true;
      el.dataset.id = id;
      el.dataset.zone = r;
      el.title = `${c?.name ?? id}\narraste para outra raridade ou para o pool (remover)`;
      el.innerHTML = `<img loading="lazy" src="${ART(id)}" alt="" draggable="false">`;
      const segurou = wireLongPress(el, HOLD_MS, () => showCardDetail(id));
      el.onclick = () => {
        if (segurou()) return;
        if (tryPickCover(id)) return;   // escolhendo a capa: usa esta carta
        if (NO_CELULAR.matches) abrirCarta(id); else showCardDetail(id);
      };
      el.oncontextmenu = (e) => { e.preventDefault(); showCardDetail(id); };
      wireDragSource(el, id, r);
      frag.append(el);
    }
    grid.replaceChildren(frag);
    $(`count-${r}`).textContent = booster.cards[r].length;
    $(`empty-${r}`).hidden = booster.cards[r].length > 0;
    $(`active-${r}`).textContent = activeRarity === r ? '◀ recebe o clique' : '';
    $(`active-${r}`).closest('.sec-head')?.classList.toggle('ativa', activeRarity === r);
  }
  $('booster-count').textContent = boosterSize(booster);
}

// ---------------------------------------------------------------- render pool

let poolResults = [];

function renderPool() {
  const frag = document.createDocumentFragment();
  for (const c of poolResults.slice(0, MAX_RENDER)) {
    const rar = currentRarityOf(c.id);
    // Só interessa a trava quando a carta ainda NÃO está neste booster: se já
    // está, o selo da raridade atual já conta a história (e ela obedece à trava).
    const trava = rar ? null : travaDe(c.id);

    const el = document.createElement('div');
    el.className = 'thumb' + (c.custom ? ' custom' : '')
      + (rar ? ' in-booster' : '') + (trava ? ' reprint' : '');
    el.draggable = true;
    el.dataset.id = c.id;
    el.title = `${c.name}\n${c.tl}`
      + (rar ? `\n(no booster: ${rar})` : '')
      + (trava ? `\n↺ já é ${trava.rarity} em: ${trava.boosters.join(', ')}`
               + `\nreprint mantém ${trava.rarity}` : '')
      + `\nclique = adicionar em ${trava ? trava.rarity : activeRarity} · segurar = detalhes`;
    el.innerHTML =
      (c.custom ? '<span class="badge">CST</span>' : '') +
      (rar ? `<span class="rarity ${rar}">${rar}</span>` : '') +
      (trava ? `<span class="rarity ${trava.rarity} reprint">↺${trava.rarity}</span>` : '') +
      `<img loading="lazy" src="${ART(c.id)}" alt="" draggable="false">`;

    const segurou = wireLongPress(el, HOLD_MS, () => showCardDetail(c.id));
    el.onclick = () => {
      if (segurou()) return;
      if (tryPickCover(c.id)) return;   // escolhendo a capa: não adiciona
      if (NO_CELULAR.matches) abrirCarta(c.id); else addCard(c.id);
    };
    el.oncontextmenu = (e) => { e.preventDefault(); showCardDetail(c.id); };
    wireDragSource(el, c.id, 'pool');
    frag.append(el);
  }
  $('pool-grid').replaceChildren(frag);
  $('pool-count').textContent = poolResults.length > MAX_RENDER
    ? `${poolResults.length} cartas (mostrando ${MAX_RENDER})`
    : `${poolResults.length} carta${poolResults.length === 1 ? '' : 's'}`;
}

function updateShopButton() {
  const btn = $('btn-shop');
  btn.classList.toggle('in-shop-on', !!booster.inShop);
  btn.textContent = booster.inShop ? 'na Loja ✓' : 'inserir na Loja';
}

function refresh() {
  renderBooster();
  renderPool();
  renderCover();
  updateShopButton();
  // reflete preço e ordem do booster atual (sem mexer no campo em foco, senão o
  // valor pula embaixo do cursor enquanto se digita)
  if (document.activeElement !== $('booster-price')) $('booster-price').value = booster.price;
  if (document.activeElement !== $('booster-order')) $('booster-order').value = booster.order;
  if (document.activeElement !== $('booster-nivel')) $('booster-nivel').value = booster.nivel ?? 1;
}

// ---------------------------------------------------------------- arrastar

let drag = null;

function wireDragSource(el, id, from) {
  el.addEventListener('dragstart', (e) => {
    drag = { id: Number(id), from };
    el.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(id));
  });
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging');
    drag = null;
    document.querySelectorAll('.dropzone.over, .dropzone.reject')
      .forEach((z) => z.classList.remove('over', 'reject'));
  });
}

/** zone = 'pool' ou uma raridade ('UR'...). */
function accepts(zone) {
  if (!drag) return false;
  if (zone === 'pool') return drag.from !== 'pool';   // devolver = remover
  return drag.from !== zone;                          // mover para outra raridade / do pool
}

function setupDropZone(el, zone) {
  el.addEventListener('dragover', (e) => {
    if (!drag) return;
    e.preventDefault();
    const ok = accepts(zone);
    e.dataTransfer.dropEffect = ok ? 'move' : 'none';
    el.classList.add('over');
    el.classList.toggle('reject', !ok);
  });
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove('over', 'reject');
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('over', 'reject');
    if (!drag || !accepts(zone)) return;
    const { id } = drag;
    if (zone === 'pool') {
      if (removeFromBooster(id)) { markDirty(); refresh(); toast(`− ${brief(id)?.name ?? id}`); }
    } else {
      addCard(id, zone);
    }
  });
}

// ---------------------------------------------------------------- filtros

// Os filtros RÁPIDOS desta tela. Busca, famílias, tipo, atributo, raça,
// magia/armadilha, efeito e arquétipo são do painel (`filtropainel.js`).
const FILTER_IDS = ['f-tag', 'f-sort', 'f-lvmin', 'f-lvmax', 'f-atk', 'f-def'];

const filtro = montarFiltro({
  barra: $('filtros'),
  aoMudar: () => applyFilters(),
  aoLimpar: () => {
    for (const id of FILTER_IDS) $(id).value = '';
    // UR → N é a ordem PADRÃO de toda tela de carta (pedido do dono, 20/12/2026,
    // como o Deck Builder desde 14/12): limpar volta para ela, não para "padrão".
    $('f-sort').value = 'raridade';
    $('f-lista1').checked = false;
    $('f-custom').checked = false;
  },
  grade: $('pool-grid'),
  base: 76,
  chave: 'booster',
  textoDe: (id) => customDesc.get(Number(id)),
});

function applyFilters() {
  const num = (id) => ($(id).value === '' ? null : Number($(id).value));
  poolResults = filtro.filtrar(db.filter({
    levelMin: num('f-lvmin'),
    levelMax: num('f-lvmax'),
  }));
  // ATK/DEF exatos (opcionais), combináveis entre si e com o nível.
  const atk = num('f-atk');
  if (atk != null) poolResults = poolResults.filter((c) => c.atk === atk);
  const def = num('f-def');
  if (def != null) poolResults = poolResults.filter((c) => c.def === def);
  const tag = $('f-tag').value;
  if (tag) poolResults = poolResults.filter((c) => (c.tags ?? []).includes(tag));
  if ($('f-lista1').checked) poolResults = poolResults.filter(inLista1);
  // [custom cards]: só as do Card Builder — entram no índice vindas do banco.
  if ($('f-custom').checked) poolResults = poolResults.filter((c) => ehIdDoBuilder(c.id));
  poolResults = ordenarPool(poolResults, $('f-sort').value);
  filtro.contagem(poolResults.length);
  renderPool();
}

/** O filtro de TAG: só os boosters, na [ordem] deles (`boostersDoFiltro`). */
function refreshTagSelect() {
  preencherTags($('f-tag'), boostersDoFiltro());
}

// ---------------------------------------------------------------- boosters salvos

function refreshBoosterSelect() {
  // Listado na ordem da vitrine, mas o valor continua sendo o índice real —
  // é ele que identifica o booster ao salvar.
  const list = listBoostersOrdered();
  const sel = $('booster-select');
  sel.replaceChildren();
  for (const b of list) {
    sel.append(new Option(`${b.order}. ${b.name} (${boosterSize(b)})`, String(b.index)));
  }
  if (!list.length) sel.append(new Option('(nenhum salvo)', ''));
  sel.value = boosterIndex === null ? '' : String(boosterIndex);
  $('btn-delete').disabled = boosterIndex === null;
}

function loadBooster(i) {
  const b = getBoosterAt(i);
  if (!b) return;
  booster = b;
  boosterIndex = i;
  $('booster-name').value = booster.name;
  $('booster-order').value = booster.order;
  $('booster-nivel').value = booster.nivel ?? 1;
  markDirty(false);
  refreshBoosterSelect();
  refresh();
}

function confirmDiscard() {
  return !dirty || confirm('Há alterações não salvas neste booster. Descartar?');
}

// ---------------------------------------------------------------- eventos

$('btn-save').onclick = () => {
  booster.name = $('booster-name').value.trim() || 'Novo Booster';
  boosterIndex = saveBooster(booster, boosterIndex);
  markDirty(false);
  // as tags de raridade/booster passam a valer no db e no filtro
  annotateDb(db);
  briefCache.clear();
  refreshTagSelect();
  refreshBoosterSelect();
  applyFilters();
  refresh();
  toast(`booster "${booster.name}" salvo — cartas marcadas com a raridade`);
};

$('btn-new').onclick = () => {
  if (!confirmDiscard()) return;
  booster = emptyBooster();
  boosterIndex = null;
  $('booster-name').value = booster.name;
  markDirty(false);
  refreshBoosterSelect();
  refresh();
};

$('btn-delete').onclick = () => {
  if (boosterIndex === null) return;
  if (!confirm(`Excluir "${booster.name}"? Isso não pode ser desfeito.`)) return;
  deleteBooster(boosterIndex);
  annotateDb(db);
  briefCache.clear();
  const list = listBoosters();
  if (list.length) loadBooster(Math.min(boosterIndex, list.length - 1));
  else {
    booster = emptyBooster(); boosterIndex = null;
    $('booster-name').value = booster.name; markDirty(false);
    refreshBoosterSelect(); refresh();
  }
  refreshTagSelect();
  applyFilters();
  toast('booster excluído');
};

$('btn-export').onclick = () => {
  booster.name = $('booster-name').value.trim() || 'booster';
  downloadBooster(booster);
  toast('.json exportado');
};

// Resgate: manda para store/boosters.json o que estiver só neste navegador.
// Existe porque a primeira leva de boosters ficou presa no localStorage de outra
// máquina e não sobreviveu à transferência — o arquivo é o que viaja no git.
$('btn-rescue').onclick = () => {
  const r = salvarNoProjeto();
  toast(r.ok
    ? `${r.quantos} booster(s) gravados em store/boosters.json — dê commit`
    : `não deu para gravar: ${r.motivo}`);
};

$('btn-import').onclick = async () => {
  if (!confirmDiscard()) return;
  const b = await importBoosterFile();
  if (!b) return void toast('arquivo inválido');
  booster = b;
  boosterIndex = null;
  $('booster-name').value = booster.name;
  markDirty();
  refresh();
  toast(`importado: ${booster.name} (${boosterSize(booster)} cartas)`);
};

// A seta volta para a Área de Teste, de onde se chega aqui (20/12/2026: ia para a
// home, e o admin era "expurgado" do painel a cada saída).
$('btn-home').onclick = () => {
  if (!confirmDiscard()) return;
  location.href = 'teste.html';
};

// [organizar]: cada raridade na ordem do [organizar deck] do Deck Builder (Ritual,
// Efeito, Normal, Extra, Magia, Armadilha — `ordenarDeck`), pedido do dono em
// 21/12/2026. Não troca carta de raridade; a ordem vai junto ao salvar.
$('btn-organizar').onclick = () => {
  if (RARITIES.every((r) => jaOrganizado(booster.cards[r], brief))) {
    return void toast('o booster já está organizado');
  }
  for (const r of RARITIES) booster.cards[r] = ordenarDeck(booster.cards[r], brief);
  markDirty();
  refresh();
  toast('booster organizado');
};

$('booster-select').onchange = (e) => {
  if (e.target.value === '') return;
  if (!confirmDiscard()) return void refreshBoosterSelect();
  loadBooster(Number(e.target.value));
};

$('booster-name').oninput = () => markDirty();
$('booster-price').oninput = () => {
  const v = Number($('booster-price').value);
  booster.price = Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
  markDirty();
};
// Ordem de prioridade na vitrine: menor aparece primeiro. Negativo é válido —
// é como se põe um lançamento na frente sem renumerar todos os outros.
$('booster-order').oninput = () => {
  const v = Number($('booster-order').value);
  booster.order = Number.isFinite(v) ? Math.round(v) : 0;
  markDirty();
};
// O NÍVEL do jogador que libera o booster (21/12/2026). 1 = liberado para todos.
$('booster-nivel').oninput = () => {
  booster.nivel = nivelDoBooster({ nivel: $('booster-nivel').value });
  markDirty();
};

// capa (mesma ideia do deck de NPC): clica no slot, depois numa carta
$('cover').onclick = () => (pickingCover ? cancelPickCover() : startPickCover());
$('cover').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('cover').onclick(); }
};

// "inserir na Loja": salva o booster já marcado como exposto — automatiza a
// entrada na Loja, sem precisar mexer em código a cada booster novo.
$('btn-shop').onclick = () => {
  if (!booster.inShop && boosterSize(booster) === 0) {
    return void toast('adicione cartas antes de pôr na Loja');
  }
  booster.name = $('booster-name').value.trim() || 'Novo Booster';
  booster.inShop = !booster.inShop;
  boosterIndex = saveBooster(booster, boosterIndex);
  annotateDb(db); briefCache.clear();
  refreshTagSelect(); refreshBoosterSelect(); applyFilters(); refresh();
  markDirty(false);
  toast(booster.inShop
    ? `"${booster.name}" está na Loja (custa 100 DP)`
    : `"${booster.name}" saiu da Loja`);
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') cancelPickCover();
});

for (const id of [...FILTER_IDS, 'f-lista1', 'f-custom']) $(id).addEventListener('input', applyFilters);

window.addEventListener('beforeunload', (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

setupDropZone($('pool-zone'), 'pool');

// ---------------------------------------------------------------- layout de celular
// O molde do Deck Builder (`layoutferramenta.js`). No PC nada disto aparece.
menuDoMais($('menu-deck'), $('btn-mais'));
// Escolher uma ação do menu também o fecha (o clique já sai dele, e o
// `menuDoMais` fecha com o clique fora do [≡]).
tamanhoDasCartas($('col-booster'), $('btn-carta-menor'), $('btn-carta-maior'), 'booster-builder:por-fileira', 6);
tamanhoDasCartas($('col-pool'), $('btn-pool-menor'), $('btn-pool-maior'), 'booster-builder:pool-por-fileira', 8);
const arrastouAAlca = alcaDoDivisor({
  alca: $('btn-filtros'), ws: document.querySelector('.workspace'),
  cima: $('booster-zones'), baixo: $('pool-zone'), chave: 'booster-builder:altura-booster',
});
$('btn-filtros').onclick = () => {
  if (arrastouAAlca()) return;
  const aberta = $('col-pool').classList.toggle('filtros-abertos');
  $('btn-filtros').setAttribute('aria-expanded', String(aberta));
};
$('booster-ajustes').onclick = () => {
  const aberta = $('booster-bar').classList.toggle('aberta');
  $('booster-ajustes').setAttribute('aria-expanded', String(aberta));
};

// ---------------------------------------------------------------- boot

try {
  db = await YgoDB.load('../ygo-data/data', { full: false });
} catch (e) {
  $('status').textContent =
    'Não consegui carregar o banco. Rode `npm run dev` a partir da raiz do projeto.';
  $('status').style.color = 'var(--red)';
  throw e;
}

injectHoldStyles(HOLD_MS);
configureCardDetail({
  db,
  artOf: (id) => customArt.get(Number(id)),
  descOf: (id) => customDesc.get(Number(id)),
});

// Traz os boosters do projeto (store/boosters.json) antes de qualquer leitura.
await hydrateBoosters();
await hydrateCardLists();   // o pool permitido publicado, antes de filtrar por ele

for (const c of listCustom()) injectCustom(c);
// As do Card Builder, do banco (ids 950000000+, nenhuma cobre as importadas). Sem
// rede a lista vem vazia e o builder segue igual.
for (const { entrada } of await carregarCartasDoBuilder()) injectCustom(entrada);
annotateDb(db);
briefCache.clear();

filtro.definirPool(db.filter({}));
refreshTagSelect();

$('status').textContent = NO_CELULAR.matches
  ? 'Toque numa carta e escolha a raridade dela.'
  : 'Monte o booster: escolha uma raridade (clique no cabeçalho) e clique nas cartas.';
renderBoosterZones();

// Abre o primeiro da VITRINE, não o primeiro do arquivo: é a mesma ordem que o
// select mostra, então o que abre é o que está no topo da lista.
const list = listBoostersOrdered();
if (list.length) loadBooster(list[0].index);
else { $('booster-name').value = booster.name; refreshBoosterSelect(); refresh(); }

applyFilters();
refresh();

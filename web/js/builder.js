/**
 * Deck Builder — liga o modelo de deck, a persistência e o pool de cartas.
 *
 * Reaproveita a `YgoDB` do pacote ygo-data em vez de reimplementar busca e
 * filtro. Carrega só o índice (~2 MB); o `cards.json` completo (~14 MB) entra
 * sob demanda, na primeira vez que alguém pede o detalhe de uma carta.
 */
import { abrirAnimacoesDoDeck } from './animacoesdodeck.js';
import { YgoDB } from '../../ygo-data/src/ygodb.js';
import { Deck, RULES, isExtraDeck } from './deck.js';
import {
  listDecks, saveDeck, deleteDeck, getActiveIndex, setActiveIndex,
  downloadYdk, importYdk, hydrateDecks,
} from './storage.js';
// Só a LEITURA das cartas importadas de um card maker: o "＋ carta" que as
// criava saiu (09/12/2026) — carta nova nasce no Card Builder.
import { listCustom } from './customcards.js';
import {
  getNpc, getNpcState, getNpcDeckAt, getNpcDecks, saveNpcDeckAt, loadNpcDecks,
  hydrateCustomNpcs,
} from './npcs.js';
import { CEREBROS, normalizarCerebro } from './decksnpc.js';
import { inLista1 } from './lista1.js';
import { hydrateCardLists, getCardList, foraDaLista } from './cardlists.js';
import { problemasDoDeck, marcasDoDeck } from './deckinvalido.js';
// A raridade tambem vem dos Decks Estruturais, nao so' dos boosters — a mesma
// ordem do servidor (`raridade_da_carta`, migration 0019).
import { listarEstruturaisEx } from './estruturais.js';
import { raridadesDosEstruturais } from './ydk.js';
import { montarAuto } from './automontagem.js';
import { hydrateBanlist, getBanlist, validateBanlist, textoDoProblema } from './banlist.js';
import { selosDaBanlist, textoDaBanlist } from './selobanlist.js';
import { annotateDb, boostersDoFiltro, rarityIndex, hydrateBoosters, listBoostersOrdered, boosterSize } from './boosters.js';
import { carregarReceitas, publicarReceitas, receitaDoDeck } from './receitas.js';
import { idLivre } from './gravarconteudo.js';
import { carregarRaridades, completarIndice } from './raridades.js';
import { ordenarPool } from './poolordem.js';
// A ordem DENTRO do deck (Ritual → Efeito → Normal → Magia → Armadilha, e as
// de 3 cópias na frente). Mora fora daqui porque erra calada: carta na gaveta
// errada continua sendo um deck plausível.
import { ordenarDeck, jaOrganizado } from './organizardeck.js';
import {
  carregarDrops, salvarDrops, dropsDoDeck, chancesDe, totalDoPool, poolVazio,
  RARIDADES, MAX_DROPS, planoRapido, chanceDoIcone,
  bonusVazio, normalizarBonus, MAX_COPIAS_BONUS,
} from './drops.js';
import { ownsCard, ownedCount, hydrateWallet } from './wallet.js';
// O ícone como prêmio de vitória: a lista sai do catálogo publicado, e quem
// sorteia é o servidor (`premiar_vitoria`, migration 0038).
import { catalogo as catalogoDeIcones, caminhoDoIcone } from './icones.js';
import { requireLogin, requireAdmin } from './auth.js';
import { perfilAtual } from './supabase.js';
import { wireLongPress, injectHoldStyles, HOLD_MS } from './interact.js';
import { configureCardDetail, showCardDetail } from './carddetail.js';
import { carregarCartasDoBuilder } from './cartasdobuilder.js';
// A faixa de id do Card Builder (a CHECK da migration 0058): é a regra do
// filtro rápido [custom cards], a mesma que o duelo usa para saber o que pedir
// ao banco (`cartasCustomDoDuelo`).
import { ehIdDoBuilder } from './cardbuilder.js';
// A barra de filtros (busca, famílias, filtro detalhado, lupa): a mesma das
// cinco telas que montam coisa com carta.
import { montarFiltro, preencherTags } from './filtropainel.js';
import { carregarTextos as carregarTextosDoBanco } from './textoscartas.js';

const $ = (id) => document.getElementById(id);
const MAX_RENDER = 240;

// Arte e texto das cartas customizadas (fora do banco oficial).
const customArt = new Map();   // id -> data URL (arte reduzida)
const customDesc = new Map();  // id -> texto do efeito

/** URL/arte da carta: data URL para customizadas, ygoprodeck para as oficiais. */
function ART(id, small = true) {
  const a = customArt.get(Number(id));
  if (a) return a;
  return `https://images.ygoprodeck.com/images/cards${small ? '_small' : ''}/${id}.jpg`;
}

/** Injeta uma carta customizada no índice em memória e nos caches de arte/texto. */
function injectCustom(card) {
  db.addCustom(card);
  if (card.art) customArt.set(card.id, card.art);
  else customArt.delete(card.id);
  customDesc.set(card.id, card.desc || '');
  briefCache.delete(card.id); // se já havia um brief cacheado, força reler do índice
}

let db = null;         // índice
let fullDb = null;     // cards.json, carregado sob demanda
let banlist = null;    // pontos + grupos de cópias (web/js/banlist.js), só some se Lista 1 estiver ligada
let deck = new Deck();
let deckIndex = null;  // posição no localStorage; null = ainda não salvo
let dirty = false;

// Modo NPC: quando ?npc=<id>&deck=<i|new>, o builder edita UM dos decks daquele
// NPC. `npcMode` guarda o NPC; `npcDeckIndex`, qual deck (null = novo);
// `npcSignature`, a carta que esse deck dropa.
let npcMode = null;
// O MODO RECEITA (`?receita=<id>`, ou vazio para uma nova — 21/12/2026): o Deck
// Builder edita uma RECEITA de deck (`receitas.js`), a lista que um NPC ou uma
// campanha dá ao jogador. Ferramenta de admin, como o modo NPC: não toca os decks
// nem a Coleção da conta. `receitasDoc` é o documento inteiro (uma chave só no
// banco), lido também no modo NPC para o bônus oferecer as receitas.
let receitaMode = null;          // { id: string|null, origem: string|null }
let receitasDoc = {};
let receitasLidas = false;   // a leitura ALCANÇOU a fonte? sem isso, publicar apagaria as outras
let npcDeckIndex = null;
let npcSignature = null;
// ---------------------------------------------------------------- pool de drop
// As cartas que ESTE DECK do adversário pode largar ao ser derrotado, por
// raridade, e quantas ele larga por vitória. Não é parte do deck: mora em
// `conteudo/npc-drops`, hoje por DECK (`decks[<nome>]`, com o pool do NPC como
// reserva), e quem sorteia é o servidor.
let dropsCfg = {};              // a configuração de TODOS os NPCs (é uma chave só)
let dropPool = poolVazio();     // a do DECK aberto aqui
let dropQtd = 0;
// Os ÍCONES que este deck pode largar, e a chance por vitória. Ficam ao lado
// do pool e não dentro dele: carta repete e ícone não, e as gavetas já
// significam a % que a tela promete (ver `chanceDoIcone` em drops.js).
let dropIcones = [];
let dropChanceIcone = 0;
// O BÔNUS DE PRIMEIRA VITÓRIA deste deck: cartas com quantidade + itens
// ({tipo, id}). Não é sorteio — sai exatamente o que está aqui, uma vez só.
let bonus = bonusVazio();
let estruturaisDoBonus = [];   // catálogo, para o select de itens
// O catálogo publicado, para a aba oferecer os ícones pelo nome e pela arte.
let catalogoIcones = [];
// Sob qual nome o pool foi CARREGADO. Renomear o deck e salvar precisa mover o
// pool de chave; sem isto ele ficaria órfão na chave antiga e o deck renomeado
// nasceria sem drop.
let nomeDoDropAntigo = null;
// Qual QUADRO de raridade está aberto. O quadro aberto é o alvo do clique nas
// cartas do pool da direita — é o que dá um caminho que não depende de arrastar.
let dropAberto = null;
// Qual aba da coluna da esquerda está à vista: 'deck' ou 'drops'.
let abaAtual = 'deck';

// Modo Coleção (?owned=1): o pool mostra só as cartas que o jogador POSSUI —
// é o Deck Builder "real". Sem a flag (Área de Teste), o pool é o banco inteiro.
let ownedMode = new URLSearchParams(location.search).get('owned') === '1';

// Raridade das cartas (dos boosters). Estável durante a sessão do builder, então
// calculo uma vez no boot.
let rarIdx = new Map();

// A OUTRA fonte de raridade: os Decks Estruturais, cada um com o seu mapa
// (`decks_estruturais.raridades`). É ela que dá raridade à carta que nunca
// entrou em pacote nenhum, e é a mesma ordem que o servidor segue —
// booster primeiro, estrutural depois (`raridade_da_carta`, migration 0019).
//
// `null` enquanto não foi lido, e `null` se a leitura FALHOU: as duas coisas
// significam "não sei", e o [definir rápido] se recusa a rodar sem saber. Um
// preenchimento que ignora os estruturais em silêncio deixaria de fora
// justamente as cartas que só existem neles — e um pool cheio parece certo.
let rarEstrutural = null;

/**
 * Gravar no banco SEM a conferência de Coleção (`p_livre` de `salvar_deck`).
 * Só liga na Área de Teste (fora do modo Coleção e fora do modo NPC) e só
 * para admin — é a mesma trava do "+ creditar DP" da `teste.html`: quem
 * recusa de verdade é o servidor, isto aqui só evita pedir o que seria
 * negado. Sem ele, o deck montado com o banco inteiro nunca chegava ao
 * banco: ficava só no localStorage, e o alerta era "cartas que você não
 * possui" — num builder que existe justamente para ignorar a Coleção.
 */
let gravarLivre = false;

/**
 * Quantas cópias desta carta o jogador pode usar no deck — a MESMA conta de
 * `copias_disponiveis` no servidor (migration 0083):
 *   • Área de Teste (sem Coleção): a regra normal, 3.
 *   • Coleção, carta Normal: sempre 3 — possuir 1 vale por 3.
 *   • Coleção, carta R/SR/UR, ou SEM raridade (vale como UR): as cópias EXATAS
 *     que possui (no teto de 3).
 * Até 17/12/2026 "sem raridade" era livre como a N, e uma carta da Lista 1 fora
 * de qualquer booster entrava 3 vezes no deck de quem tinha 1 (ou nenhuma).
 */
function availableCopies(id) {
  if (!ownedMode) return RULES.MAX_COPIES;
  const rar = rarIdx.get(Number(id))?.rarity;
  if (rar === 'N') return RULES.MAX_COPIES;
  return Math.min(RULES.MAX_COPIES, ownedCount(id));
}
let npcCover = null;      // carta que ilustra o deck (só visual)
let pickingCover = false; // aguardando o clique na carta que virará a moldura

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
  const base = npcMode ? 'salvar NPC' : receitaMode ? 'salvar receita' : 'salvar deck';
  $('btn-save').textContent = v ? `${base} *` : base;
}

/**
 * **O selo da banlist aparece SEMPRE.**
 *
 * Ele dependia do checkbox "Lista 1" — e esse checkbox é um FILTRO DO POOL
 * ("só as cartas jogáveis nesta fase"), não um interruptor da banlist. Ele
 * nasce desmarcado, então na prática o jogador montava o deck inteiro sem ver
 * um [L1] sequer, e só descobria o limite quando o servidor recusava.
 *
 * A banlist está EM VIGOR: quem a aplica é `salvar_deck` no Postgres, pela
 * lista ativa (`lista_ativa()`, migration 0020), marcado ou não. Esconder o
 * selo não desligava regra nenhuma — só escondia a regra de quem precisava
 * dela.
 *
 * O selo continua aparecendo até no modo NPC com "ignorar banlist" ligado: ali
 * ele é informação ("esta carta é Limitada"), e o checkbox ao lado já diz que
 * aquele deck está dispensado dela. Um selo é um rótulo, não uma trava.
 */
const banlistTooltip = (id) => textoDaBanlist(banlist, id);

/** Os selos visuais da banlist na miniatura — ver `selobanlist.js`. */
const banlistBadges = (id, cantos) => selosDaBanlist(banlist, id, cantos);

/** O índice traz só id/nome/stats; para nome de carta no deck usamos o cache. */
const briefCache = new Map();
function brief(id) {
  if (!briefCache.has(id)) briefCache.set(id, db.brief(id));
  return briefCache.get(id);
}

/**
 * Estado de validade do deck: regras oficiais (`deck.js`, sempre) + a LISTA
 * ativa + a banlist. Uma função só, reaproveitada tanto pelo status visual
 * (`renderDeck`) quanto pelo bloqueio de salvar — o mesmo texto que aparece na
 * tela é o motivo que impede o "salvar", nunca dois cálculos divergentes.
 *
 * **As duas conferências deixaram de depender do checkbox "Lista 1"**, e essa
 * era a falha: aquele checkbox filtra o POOL, e nasce desmarcado. Com ele
 * desligado o builder dizia "deck válido" para um deck com três cópias de uma
 * carta Limitada, deixava salvar, e o banco recusava — o deck ficava só naquele
 * navegador e sumia no primeiro duelo online. Quem cobra a regra é o servidor
 * (`salvar_deck` + `lista_ativa()`), marcado ou não; o builder só estava
 * deixando de avisar.
 *
 * A ORDEM das mensagens é a do prejuízo: primeiro o tamanho do deck (sem ele
 * nada mais importa), depois a carta que não é do jogo desta fase, e por último
 * quantas cópias dela cabem.
 *
 * `ignoreBanlist` é a liberdade do modo NPC (checkbox "ignorar banlist") — as
 * regras de CONSTRUÇÃO (min/max, 3 cópias) nunca são puladas, nem lá. A lista
 * ativa também não é cobrada do NPC: o adversário é conteúdo de admin, e
 * `salvar_deck` já o trata assim (`p_livre`).
 *
 * `livre` é a MESMA dispensa para o deck do próprio admin na Área de Teste
 * (`gravarLivre`): ali o salvamento vai com `p_livre`, e o servidor não cobra
 * posse, lista permitida, pontos nem banlist — `iniciar_duelo` (0047) dispensa
 * o admin igual, com o comentário dizendo "a tela avisa dos dois lados". Barrar
 * aqui era o builder recusando exatamente o que o banco aceita: a divergência
 * "cada tela certa pela sua conta" que este projeto já pagou caro, só que
 * invertida — antes o builder deixava e o banco recusava, agora o builder
 * recusava e o banco deixaria. O tamanho continua barrando dos dois lados.
 */
function deckStatus({ ignoreBanlist = false, livre = gravarLivre } = {}) {
  const v = deck.validate();
  const bl = ignoreBanlist ? { ok: true, problems: [] } : validateBanlist(deck, banlist);

  // O TAMANHO vale sempre, inclusive no caminho livre: `salvar_deck` o cobra de
  // admin também, e um main de 12 é deck que o motor recusa.
  if (!v.valid) {
    return { ok: false, message: v.errors[0], color: 'var(--dim)' };
  }

  // As duas perguntas do JOGO, na ordem do prejuízo. Elas se ACUMULAM numa
  // lista em vez de sair por `return`: no caminho livre não barram nada, viram
  // aviso, e um `return` já dado não tem como virar aviso depois.
  const achados = [];

  // A LISTA ATIVA — a mesma pergunta que `salvar_deck` faz. Só para o deck do
  // JOGADOR: o deck de adversário é conteúdo de admin e vai pelo caminho livre.
  if (!npcMode) {
    const fora = foraDaLista([...deck.main, ...deck.extra],
                             getCardList(banlist?.listId), brief);
    if (fora.length) {
      const nome = brief(fora[0])?.name ?? fora[0];
      achados.push(`fora da lista permitida: ${nome}`
                 + (fora.length > 1 ? ` (e mais ${fora.length - 1})` : ''));
    }
  }

  if (!bl.ok) {
    // A frase mora em `banlist.js` (`textoDoProblema`): a porta do duelo faz a
    // MESMA pergunta, e duas frases escritas em lugares diferentes recusariam a
    // mesma carta com dois motivos, conforme onde o jogador esbarrasse nela.
    achados.push('banlist: '
      + textoDoProblema(bl.problems[0], (id) => brief(id)?.name ?? id));
  }

  if (achados.length) {
    // No caminho livre isto AVISA e deixa salvar — ver o doc acima. O aviso não
    // some de propósito: quem monta o deck precisa enxergar que ele não é
    // jogável por um jogador comum, que é a informação que o admin perde ao ser
    // dispensado da regra.
    if (livre) {
      return {
        ok: true,
        aviso: true,
        color: 'var(--gold)',
        message: `admin (deck livre): ${achados[0]}`
               + (achados.length > 1 ? ` (e mais ${achados.length - 1})` : ''),
      };
    }
    return { ok: false, message: achados[0], color: 'var(--red)' };
  }

  return {
    ok: true,
    message: `deck válido — Main ${deck.main.length}, Extra ${deck.extra.length}`,
    color: 'var(--green)',
  };
}

// ---------------------------------------------------------------- render deck

/** Chegou pelo popup de deck inválido (`&marcar=1`): as culpadas piscam uma vez. */
const MARCAR = new URLSearchParams(location.search).has('marcar');
let jaChamou = false;

/**
 * Qual carta deste deck impede o duelo, e por quê (`deckinvalido.js`): a mesma
 * conta do popup da Trilha. Só no deck do JOGADOR — o do adversário vai pelo
 * caminho livre. O tamanho não marca carta nenhuma.
 */
function marcasDoBuilder() {
  if (npcMode || !db) return new Map();
  const ps = problemasDoDeck(deck, {
    banlist, fora: foraDaLista([...deck.main, ...deck.extra], getCardList(banlist?.listId), brief),
    nomeDe: (id) => brief(id)?.name ?? String(id),
  });
  return marcasDoDeck(ps, deck, banlist);
}

function renderDeck() {
  const marcas = marcasDoBuilder();
  const chamar = MARCAR && !jaChamou && marcas.size > 0;
  if (chamar) jaChamou = true;
  for (const zone of ['main', 'extra']) {
    const grid = $(`${zone}-grid`);
    const groups = deck.grouped(zone);
    const frag = document.createDocumentFragment();

    for (const { id, count } of groups) {
      const c = brief(id);
      const el = document.createElement('div');
      const motivo = marcas.get(Number(id));
      el.className = 'thumb' + (motivo ? ' erro' + (chamar ? ' chamando' : '') : '');
      if (motivo) el.dataset.motivo = motivo;
      el.draggable = true;
      el.dataset.id = id;
      el.dataset.zone = zone;
      el.title = `${c?.name ?? id}` + banlistTooltip(id) +
               `\nclique: +1 cópia · segurar: detalhes · arraste para o pool: remover`;
      el.innerHTML = banlistBadges(id) +
                     `<img loading="lazy" src="${ART(id)}" alt="" draggable="false">` +
                     (count > 1 ? `<span class="count">×${count}</span>` : '');

      // Segurar abre a janela de detalhes, igual ao pool.
      const segurou = wireLongPress(el, HOLD_MS, () => showDetail(id));

      // Clique ADICIONA. Remover é só arrastando de volta para o pool — assim
      // não dá para perder uma carta por engano num clique perdido.
      el.onclick = () => {
        if (segurou()) return;          // acabou de abrir o detalhe: não adiciona
        if (tryPickCover(id)) return;   // escolhendo moldura: não mexe no deck
        if (popupNoToque()) return void abrirCartaNoDeck(id);   // celular: o popup
        const cc = brief(id);
        if (cc) addCard(cc);
      };
      el.oncontextmenu = (e) => { e.preventDefault(); showDetail(id); };
      wireDragSource(el, id, zone);
      frag.append(el);
    }
    grid.replaceChildren(frag);
    $(`${zone}-empty`).hidden = groups.length > 0;
  }

  // contadores + estado das regras
  const m = deck.main.length, x = deck.extra.length;
  const mEl = $('main-count'), xEl = $('extra-count');
  mEl.textContent = m;
  xEl.textContent = x;
  mEl.className = 'n ' + (m >= RULES.MAIN_MIN && m <= RULES.MAIN_MAX ? 'good' : 'bad');
  xEl.className = 'n ' + (x <= RULES.EXTRA_MAX ? 'good' : 'bad');

  const st = deckStatus({ ignoreBanlist: npcMode && $('npc-ignore-banlist').checked });
  $('status').textContent = st.message;
  $('status').style.color = st.color;
  // No layout de celular a linha só aparece quando há o que dizer: com o deck
  // válido ela some (`.certo`) e a altura fica para as cartas.
  $('status').classList.toggle('certo', st.ok && !st.aviso);

  // Desabilita os botões de salvar em vez de só recusar no clique — o
  // usuário vê ANTES de tentar que o deck não bate com as regras.
  const motivo = st.ok
    ? (st.aviso ? st.message : '')
    : `não é possível salvar: ${st.message}`;
  $('btn-save').disabled = !st.ok;
  $('btn-save').title = motivo;
  if (npcMode) {
    // "salvar p/ mim" vira deck do JOGADOR — checa sem a liberdade de ignorar banlist do NPC.
    const stStrict = deckStatus({ ignoreBanlist: false });
    $('npc-copy').disabled = !stStrict.ok;
    $('npc-copy').title = stStrict.ok ? '' : `não é possível salvar: ${stStrict.message}`;
  }
}

// ---------------------------------------------------------------- render pool

let poolResults = [];

function renderPool() {
  const frag = document.createDocumentFragment();
  // A carta que deixaria o deck fora da lista permitida, marcada antes de entrar.
  const lista = npcMode ? null : getCardList(banlist?.listId);
  for (const c of poolResults.slice(0, MAX_RENDER)) {
    const copies = deck.copies(c.id);
    const avail = availableCopies(c.id);       // quantas o jogador pode usar
    const full = copies >= avail;
    // No Deck Builder da Coleção a carta sem raridade é UR (0083): o selo diz isso.
    const rar = rarIdx.get(c.id)?.rarity ?? (ownedMode ? 'UR' : undefined);
    const paraDrop = abaAtual === 'drops' && !!dropAberto;   // clique alimenta o pool de drop
    const el = document.createElement('div');
    el.className = 'thumb' + (full ? ' full' : '') + (c.custom ? ' custom' : '')
      + (lista && !lista.filter(brief(c.id) ?? c) ? ' fora' : '');
    // No modo NPC a carta arrasta MESMO no limite de cópias: o destino pode ser
    // um quadro do pool de drop, que não tem nada a ver com quantas cópias o
    // deck já tem. Era exatamente isto que travava o gesto — as cartas de que o
    // adversário joga 3, as que mais se quer dar de prêmio, nasciam sem
    // `draggable` e nenhum aviso dizia por quê.
    el.draggable = !full || !!npcMode;
    el.dataset.id = c.id;
    el.title = `${c.name}\n${c.tl}` +
      (rar ? `\nraridade: ${rar}` : '') +
      (ownedMode ? `\nvocê pode usar: ${avail}` : '') +
      (c.custom ? '\n(carta customizada — sem efeito em duelo)' : '') +
      banlistTooltip(c.id) +
      (paraDrop
        ? `\nclique: mandar para o quadro ${dropAberto} do pool de drop`
        : (full ? `\n(no limite: ${avail})` : '\nclique ou arraste para adicionar')) +
      '\nsegurar: ver detalhes';
    el.innerHTML = (c.custom ? '<span class="badge">CST</span>' : '') +
                   (rar ? `<span class="rarity ${rar}">${rar}</span>` : '') +
                   // no modo Coleção, mostra QUANTAS o jogador tem disponíveis (×N)
                   (ownedMode ? `<span class="avail">×${avail}</span>` : '') +
                   banlistBadges(c.id, { hasTopLeft: c.custom, hasTopRight: !!rar }) +
                   `<img loading="lazy" src="${ART(c.id)}" alt="" draggable="false">` +
                   (copies ? `<span class="count">${copies}</span>` : '');

    // Segurar abre os detalhes. Antes isso era no passar do mouse, o que fazia o
    // painel aparecer sozinho enquanto se procurava carta — mais atrapalhava.
    const segurou = wireLongPress(el, HOLD_MS, () => showDetail(c.id));

    el.onclick = () => {
      if (segurou()) return;            // acabou de abrir o detalhe: não adiciona
      if (tryPickCover(c.id)) return;   // escolhendo moldura: não adiciona
      // Com a aba DROPS aberta, o clique alimenta o quadro aberto. É o caminho
      // que não depende de arrastar — e o arrasto continua valendo do mesmo jeito.
      if (paraDrop) return void porNoQuadro(c.id, dropAberto);
      if (popupNoToque()) return void abrirCartaNoDeck(c.id);   // celular: o popup
      addCard(c);
    };
    el.oncontextmenu = (e) => { e.preventDefault(); showDetail(c.id); };
    if (el.draggable) wireDragSource(el, c.id, 'pool');
    frag.append(el);
  }
  $('pool-grid').replaceChildren(frag);
  $('pool-count').textContent = poolResults.length > MAX_RENDER
    ? `${poolResults.length} cartas (mostrando ${MAX_RENDER})`
    : `${poolResults.length} carta${poolResults.length === 1 ? '' : 's'}`;
}

/** Põe UMA cópia no deck. Devolve a frase que mostrou (o popup do celular a repete). */
function addCard(c) {
  // Na Coleção, o teto por carta vem da raridade × cópias possuídas.
  const lim = availableCopies(c.id);
  let msg;
  if (deck.copies(c.id) >= lim) {
    msg = ownedMode && lim === 0
      ? `você não possui "${c.name}"`
      : `limite: ${lim} cópia${lim === 1 ? '' : 's'} de "${c.name}"`;
    toast(msg);
    return msg;
  }
  const r = deck.add(c);
  if (!r.ok) { toast(r.reason); return r.reason; }
  markDirty();
  refresh();
  msg = `+ ${c.name} → ${r.zone === 'extra' ? 'Extra' : 'Main'}`;
  toast(msg);
  return msg;
}

/** Tira UMA cópia do deck, de onde ela estiver. Devolve a frase que mostrou. */
function removerUma(id) {
  id = Number(id);
  const zona = deck.main.includes(id) ? 'main' : 'extra';
  if (!deck.remove(id, zona)) return '';
  markDirty();
  refresh();
  const msg = `− ${brief(id)?.name ?? id}`;
  toast(msg);
  return msg;
}

/**
 * **No CELULAR, tocar numa carta abre o popup dela** (11/12/2026) — do deck ou
 * do pool: a carta grande, o texto, quantas há no deck, e [+ Adicionar]
 * [− Remover], uma cópia por toque. É o pedido, e é o que o dedo consegue:
 * no PC tirar carta é ARRASTAR para o pool, e arrastar não funciona no toque.
 * No PC nada muda — clique soma, arrastar tira.
 *
 * A largura é a MESMA da media query do celular em `deck.html` (880px), e
 * `meusdecks.test.mjs` cobra que as duas batam: com números diferentes haveria
 * uma faixa de tela com o layout do celular e o clique do PC, ou o contrário.
 */
const NO_CELULAR = window.matchMedia('(max-width: 880px)');
const popupNoToque = () => NO_CELULAR.matches;

function abrirCartaNoDeck(id) {
  id = Number(id);
  const c = brief(id);
  if (!c) return;
  showCardDetail(id, {
    enxuto: true,
    linha: () => {
      const n = deck.copies(id);
      const lim = availableCopies(id);
      return `No deck: ${n} · você pode usar até ${lim}`;
    },
    acoes: [
      { rotulo: '+ Adicionar', classe: 'btn-primary',
        pode: () => deck.copies(id) < availableCopies(id), faz: () => addCard(c) },
      { rotulo: '− Remover', classe: 'btn-danger',
        pode: () => deck.copies(id) > 0, faz: () => removerUma(id) },
    ],
  });
}

function refresh() {
  renderDeck();
  renderPool();   // recalcula os contadores nas miniaturas do pool
  if (npcMode) { renderDropPool(); renderCover(); }
}

// ---------------------------------------------------------------- modo NPC

/** Ajusta a UI para editar um deck de um NPC. */
function enterNpcModeUI() {
  $('npc-bar').hidden = false;
  $('deck-tabs').hidden = false;
  $('tab-deck').onclick = () => mostrarAba('deck');
  $('tab-drops').onclick = () => mostrarAba('drops');
  $('drop-rapido').onclick = definirRapido;
  $('drop-organizar').onclick = organizarDrops;

  // O BÔNUS. O cabeçalho abre e fecha (é o pedido), e o `aberto` do HTML é só o
  // estado inicial — ver o comentário do `<section>` em deck.html.
  const quadroBonus = $('quadro-bonus');
  $('bonus-head').onclick = () => {
    const abriu = quadroBonus.classList.toggle('aberto');
    quadroBonus.querySelector('.seta').textContent = abriu ? '▾' : '▸';
  };
  setupBonusZone($('bonus-zona'));
  $('bonus-item-tipo').onchange = encherSelectDoItem;
  $('bonus-item-add').onclick = () => {
    const tipo = $('bonus-item-tipo').value;
    const id = $('bonus-item-id').value;
    if (!id) return;
    if (bonus.itens.some((x) => x.tipo === tipo && x.id === id))
      return void toast('este item já está no bônus');
    bonus.itens.push({ tipo, id });
    markDirty();
    renderBonus();
  };
  // A DEFINIÇÃO RÁPIDA (pedido do dono): a receita do deck que o próprio NPC usa.
  // Apertar de novo ATUALIZA a mesma receita (achada pela `origem`), em vez de
  // criar uma cópia a cada clique; e ela entra no bônus deste deck.
  $('bonus-receita-rapida').onclick = async () => {
    const nomeDoDeck = $('deck-name').value.trim() || deck.name;
    if (!deck.main.length) return void toast('o deck está vazio: monte o deck antes da receita');
    if (!receitasLidas) return void alert('Não consegui ler as receitas publicadas: recarregue a página antes (publicar agora apagaria as outras).');
    const origem = `npc:${npcMode.id}:${nomeDoDeck}`;
    const ja = Object.entries(receitasDoc).find(([, r]) => r.origem === origem)?.[0];
    const nome = `${npcMode.name} — ${nomeDoDeck}`;
    const id = ja ?? idLivre(nome, receitasDoc);
    const doc = { ...receitasDoc, [id]: receitaDoDeck(nome, deck, origem) };
    $('bonus-receita-rapida').disabled = true;
    const r = await publicarReceitas(doc);
    $('bonus-receita-rapida').disabled = false;
    if (!r.ok) return void alert(`A receita NÃO foi publicada:\n\n${r.erro}`);
    receitasDoc = doc;
    if (!bonus.itens.some((x) => x.tipo === 'receita' && x.id === id)) bonus.itens.push({ tipo: 'receita', id });
    $('bonus-item-tipo').value = 'receita';
    encherSelectDoItem();
    markDirty();
    renderBonus();
    toast(`receita "${nome}" ${ja ? 'atualizada' : 'criada'} e posta no bônus — salve o NPC`);
  };
  // Abre o quadro que já tem carta; sem nenhuma, o primeiro. Um quadro aberto
  // desde o começo é o que faz o clique no pool da direita ter para onde ir.
  dropAberto = RARIDADES.find((r) => dropPool[r].length) ?? RARIDADES[0];
  $('npc-name').textContent = npcMode.name;
  // O mesmo layout do deck do jogador; a classe marca o que só o adversário tem
  // (a altura do deck em `grafite-telas.css`, as animações em `efeitos.css`).
  document.body.classList.add('modo-npc');
  $('btn-home').textContent = '← NPCs';
  $('btn-home').title = 'voltar para os NPCs';
  $('npc-ajustes').onclick = () => {
    const aberta = $('npc-bar').classList.toggle('aberta');
    $('npc-ajustes').setAttribute('aria-expanded', String(aberta));
  };
  // o campo de nome passa a ser o nome DESTE deck do NPC (editável).
  for (const id of ['deck-select', 'btn-new', 'btn-delete']) $(id).hidden = true;
  const cover = $('npc-cover');
  cover.onclick = () => (pickingCover ? cancelPickCover() : startPickCover());
  cover.onkeydown = (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cover.onclick(); }
  };
  renderCover();

  // salva o deck atual do NPC como um deck SEU (ex.: "joey 1"). Vira deck do
  // JOGADOR — o "ignorar banlist" do NPC não viaja junto, checa sem essa liberdade.
  $('npc-copy').onclick = () => {
    const st = deckStatus({ ignoreBanlist: false });
    if (!st.ok) return void toast(`não é possível salvar: ${st.message}`);
    const n = (npcDeckIndex ?? 0) + 1;
    const name = `${npcMode.id} ${n}`;
    // Copiar o deck de um NPC costuma trazer cartas que você NÃO possui — é o
    // caso mais provável de o servidor recusar, e o mais confuso se calar.
    saveDeck(new Deck({ name, main: deck.main, extra: deck.extra }), null, (erro) =>
      alert(`"${name}" ficou salvo só neste navegador.\n\n${erro}\n\n`
          + 'Decks de NPC costumam ter cartas que você ainda não abriu.'));
    toast(`salvo nos seus decks como "${name}"`);
  };
}

/** Troca a aba da coluna da esquerda ('deck' | 'drops'). */
function mostrarAba(qual) {
  abaAtual = qual;
  $('aba-deck').hidden = qual !== 'deck';
  $('aba-drops').hidden = qual !== 'drops';
  $('tab-deck').classList.toggle('is-on', qual === 'deck');
  $('tab-drops').classList.toggle('is-on', qual === 'drops');
  // O clique numa carta do pool da direita muda de significado com a aba, então
  // as miniaturas precisam ser redesenhadas (título e cursor).
  renderPool();
  atualizaAlvoDeClique();
}

/** Liga/desliga o cursor que avisa que o clique alimenta o pool de drop. */
function atualizaAlvoDeClique() {
  document.body.classList.toggle('drop-alvo', abaAtual === 'drops' && !!dropAberto);
}

/**
 * **A raridade da carta, na MESMA ordem do servidor**: o booster primeiro, o
 * Deck Estrutural depois (`raridade_da_carta`, migration 0019). `null` quando
 * ela não está em nenhum dos dois — e aí ela não tem raridade nenhuma, o que é
 * diferente de ser N.
 *
 * Inverter a ordem, ou parar no booster, faz a mesma carta valer uma coisa aqui
 * e outra na venda do Inventário — cada tela "certa" pela sua conta, e nada
 * acusa. É por isso que a fonte é uma só, e não um `reprintsOf` solto em cada
 * lugar que precisa de raridade.
 */
function raridadeReal(id) {
  id = Number(id);
  return rarIdx.get(id)?.rarity ?? rarEstrutural?.get(id) ?? null;
}

/**
 * A raridade para a SUGESTÃO de arrasto: ao arrastar, o quadro correspondente
 * se destaca. Sem raridade em lugar nenhum, sugere N.
 *
 * Quem manda é o quadro em que a carta foi solta, porque é a gaveta gravada que
 * o servidor lê no sorteio (`premiar_vitoria`) — o mesmo adversário pode querer
 * largar uma Normal como prêmio raro, e o contrário também.
 */
const raridadeDe = (id) => raridadeReal(id) ?? 'N';

/** Em qual quadro esta carta está, ou `null`. */
function raridadeNoPool(id) {
  id = Number(id);
  return RARIDADES.find((r) => dropPool[r].includes(id)) ?? null;
}

/**
 * Põe a carta no quadro `rar`. Já estando em OUTRO quadro, é uma troca de
 * raridade (arrastar de um quadro para o outro), não uma segunda cópia: a mesma
 * carta em duas gavetas viciaria a chance dela.
 */
function porNoQuadro(id, rar) {
  id = Number(id);
  if (!id || !RARIDADES.includes(rar)) return;
  const nome = brief(id)?.name ?? id;
  const atual = raridadeNoPool(id);
  if (atual === rar) return void toast(`"${nome}" ja' esta' no quadro ${rar}`);
  if (atual) tiraDoDropPool(id);
  const eraVazio = !totalDoPool(dropPool);
  dropPool[rar].push(id);
  dropAberto = rar;

  // A PRIMEIRA carta liga a quantidade. Sem isto, montar o pool inteiro e
  // salvar não guardava NADA: a configuração de um NPC com quantidade 0 é
  // descartada de propósito (é o mesmo que "não tem drop"), e a tela nem
  // avisava. Um pool com carta e nenhuma vitória dando carta é sempre engano.
  if (eraVazio && dropQtd <= 0) {
    dropQtd = 1;
    $('npc-drop-qtd').value = '1';
    toast('quantidade por vitoria: 1 (mude no campo acima se quiser mais)');
  }

  markDirty();
  renderDropPool();
  toast(atual ? `${nome}: ${atual} -> ${rar}` : `+ ${nome} -> ${rar}`);
}

/**
 * **[definir rápido]** — enche o pool com as cartas DESTE deck que já têm
 * raridade, cada uma na gaveta dela.
 *
 * O pool de drop quase sempre quer as cartas do próprio deck: é o prêmio que
 * faz sentido para quem acabou de enfrentá-lo. Montar isso à mão é clicar carta
 * por carta num deck de 40 a 60.
 *
 * A regra mora em `planoRapido` (drops.js), com teste, porque cada uma das
 * decisões dela erra em silêncio — carta sem raridade ficando de fora, a carta
 * já posta à mão numa gaveta diferente não sendo mexida, e a cópia repetida
 * contando uma vez só. Aqui fica só o que é da TELA: a raridade sai de
 * `raridadeReal` (booster e estrutural, na ordem do servidor) e o relato diz o
 * que entrou E o que ficou de fora — a metade que ninguém confere carta por
 * carta depois.
 */
function definirRapido() {
  // Sem os estruturais lidos, ficariam de fora justamente as cartas que só
  // existem neles — e o pool cheio pareceria certo. Não sabendo, não faz.
  if (!rarEstrutural) {
    return void toast('nao consegui ler os decks estruturais, e sem eles o '
                    + 'preenchimento sairia incompleto — recarregue a pagina');
  }

  const plano = planoRapido([...deck.main, ...deck.extra], dropPool, raridadeReal);

  if (!plano.total) {
    return void toast(plano.semRaridade.length
      ? `nenhuma carta nova: as ${plano.semRaridade.length} de fora nao tem raridade `
        + 'em booster nem em estrutural'
      : 'nenhuma carta nova para o pool — o deck ja esta todo nos quadros');
  }

  for (const r of RARIDADES) dropPool[r].push(...plano.novas[r]);

  // A MESMA regra da carta posta à mão (`porNoQuadro`): pool com carta e
  // quantidade 0 é descartado na hora de salvar, e a tela não avisava.
  if (dropQtd <= 0) {
    dropQtd = 1;
    $('npc-drop-qtd').value = '1';
  }

  // Abre a gaveta mais alta que ganhou carta: é onde estão as que o admin mais
  // provavelmente quer conferir.
  dropAberto = RARIDADES.find((r) => plano.novas[r].length) ?? dropAberto;

  markDirty();
  renderDropPool();

  const porGaveta = RARIDADES
    .filter((r) => plano.novas[r].length)
    .map((r) => `${plano.novas[r].length} ${r}`)
    .join(', ');
  const sobras = [];
  if (plano.jaNoPool.length) sobras.push(`${plano.jaNoPool.length} ja estava(m) no pool`);
  if (plano.semRaridade.length) sobras.push(`${plano.semRaridade.length} sem raridade`);
  toast(`+ ${plano.total} carta(s): ${porGaveta}`
      + (sobras.length ? ` — de fora: ${sobras.join(', ')}` : ''));
}

/**
 * [organizar] do pool de drop: cada quadro na ordem do [organizar deck] (Ritual,
 * Efeito, Normal, Extra, Magia, Armadilha — `ordenarDeck`), pedido do dono em
 * 21/12/2026. Não tira nem põe carta e não troca carta de quadro; só a ordem, que
 * é gravada junto (`conteudo/npc-drops` guarda a lista como está).
 */
function organizarDrops() {
  if (RARIDADES.every((r) => jaOrganizado(dropPool[r], brief))) {
    return void toast('o pool de drop já está organizado');
  }
  for (const r of RARIDADES) dropPool[r] = ordenarDeck(dropPool[r], brief);
  markDirty();
  renderDropPool();
  toast('pool de drop organizado');
}

function tiraDoDropPool(id) {
  id = Number(id);
  for (const r of RARIDADES) dropPool[r] = dropPool[r].filter((c) => c !== id);
}

/**
 * Desenha os quatro QUADROS de raridade. Cada um é o seu próprio alvo de
 * arrasto (aberto ou fechado) e, quando aberto, o alvo do clique nas cartas do
 * pool da direita. A % ao lado é a chance real daquele quadro.
 */
function renderDropPool() {
  const caixa = $('drop-buckets');
  if (!caixa) return;
  const chances = chancesDe(dropPool);
  const total = totalDoPool(dropPool);
  const frag = document.createDocumentFragment();

  for (const r of RARIDADES) {
    const ids = dropPool[r];
    const aberto = dropAberto === r;

    const quadro = document.createElement('section');
    quadro.className = 'quadro' + (aberto ? ' aberto' : '');
    quadro.dataset.rar = r;

    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'quadro-head';
    head.title = aberto
      ? `quadro ${r} aberto — clicar numa carta do pool manda ela para ca'`
      : `abrir o quadro ${r}`;
    head.innerHTML = `<span class="seta">${aberto ? '▾' : '▸'}</span>`
      + `<b class="${r}">${r}</b>`
      + `<span class="qtd">${ids.length} carta${ids.length === 1 ? '' : 's'}</span>`
      + `<span class="chance${chances[r] ? '' : ' zero'}">${chances[r]}% de chance</span>`;
    // Um aberto por vez: é o que faz "o quadro aberto" ser um alvo sem dúvida.
    head.onclick = () => {
      dropAberto = aberto ? null : r;
      renderDropPool();
      renderPool();
    };
    quadro.append(head);

    const corpo = document.createElement('div');
    corpo.className = 'quadro-corpo';
    if (!ids.length) {
      corpo.append(Object.assign(document.createElement('div'), {
        className: 'quadro-vazio',
        textContent: 'nenhuma carta aqui — arraste uma para este quadro, '
                   + 'ou clique numa do pool com ele aberto.',
      }));
    } else {
      const grid = document.createElement('div');
      grid.className = 'deck-grid';
      for (const id of ids) {
        const c = brief(id);
        const el = document.createElement('div');
        el.className = 'thumb';
        el.draggable = true;
        el.dataset.id = id;
        el.title = `${c?.name ?? id}\nclique: tirar do pool`
                 + '\narraste para outro quadro: trocar a raridade'
                 + '\nsegurar: ver detalhes';
        el.innerHTML = `<img loading="lazy" src="${ART(id)}" alt="" draggable="false">`;
        // Segurar abre o detalhe, o mesmo gesto do deck e do pool da direita. A
        // consulta ao `segurou()` não é enfeite AQUI: o clique nesta carta a TIRA
        // do pool, então soltar o botão depois de ler a carta a apagaria.
        const segurou = wireLongPress(el, HOLD_MS, () => showDetail(id));
        el.onclick = () => {
          if (segurou()) return;
          tiraDoDropPool(id);
          markDirty();
          renderDropPool();
          toast(`− ${c?.name ?? id} (pool de drop)`);
        };
        el.oncontextmenu = (e) => { e.preventDefault(); showDetail(id); };
        wireDragSource(el, id, 'drop', r);
        grid.append(el);
      }
      corpo.append(grid);
    }
    quadro.append(corpo);
    setupQuadroZone(quadro, r);
    frag.append(quadro);
  }

  caixa.replaceChildren(frag);
  $('drop-count').textContent = String(total);
  $('tab-drops-n').textContent = String(total);
  $('drop-resumo').innerHTML = total === 0
    ? 'Sem carta nenhuma nos quadros, a vitória entrega a <b>carta de assinatura</b> '
      + 'deste adversário, como era antes de existir pool.'
    : dropQtd > 0
      ? `Cada vitória entrega <b>${dropQtd} carta(s)</b>, sorteadas entre as <b>${total}</b> `
        + 'destes quadros: primeiro a raridade, pela % de cada quadro, depois uma carta dentro dela.'
      : 'Quantidade <b>0</b> — nada é sorteado. Ajuste "por vitória" aí em cima.';
  renderIcones();
  encherSelectDoItem();
  renderBonus();
  atualizaAlvoDeClique();
}

/**
 * Os ÍCONES que este deck pode largar.
 *
 * O catálogo inteiro aparece; o que não está escolhido fica apagado, e não
 * escondido — escolher o prêmio à luz do que existe é diferente de escolher
 * de memória. Ícone GRATUITO fica de fora: o servidor nunca o sortearia (todo
 * mundo já o tem), e oferecê-lo aqui seria prometer um prêmio impossível.
 */
function renderIcones() {
  const caixa = $('icone-escolha');
  if (!caixa) return;

  const oferecidos = catalogoIcones.filter((i) => !i.gratuito);

  if (!oferecidos.length) {
    caixa.innerHTML = catalogoIcones.length
      ? '<div class="quadro-vazio">só há ícones gratuitos no catálogo — '
        + 'e esses todo mundo já tem, então não servem de prêmio.</div>'
      : '<div class="quadro-vazio">nenhum ícone cadastrado ainda. '
        + 'Cadastre em Área de Teste → Ícones de perfil.</div>'
    ;
    $('icone-conta').textContent = 'nenhum';
    return;
  }

  const grade = document.createElement('div');
  grade.className = 'icone-ops';

  for (const ic of oferecidos) {
    const escolhido = dropIcones.includes(ic.id);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icone-op' + (escolhido ? ' on' : '');
    b.title = escolhido ? `${ic.nome} — clique para tirar do prêmio`
                        : `${ic.nome} — clique para incluir no prêmio`;
    const img = document.createElement('img');
    img.src = caminhoDoIcone(ic);
    img.alt = '';

    const rot = document.createElement('span');
    rot.className = 'rot';
    rot.textContent = ic.nome;
    b.append(img, rot);
    b.onclick = () => {
      dropIcones = escolhido ? dropIcones.filter((x) => x !== ic.id)
                             : [...dropIcones, ic.id];
      // A PRIMEIRA escolha liga a chance, pela mesma razão que a primeira
      // carta liga a quantidade: uma lista montada com chance 0 é descartada
      // ao salvar, e a tela não dizia nada.
      if (dropIcones.length && dropChanceIcone <= 0) {
        dropChanceIcone = 5;
        $('npc-drop-chance-icone').value = '5';
        toast('chance do icone: 5% (mude no campo ao lado se quiser)');
      }
      markDirty();
      renderIcones();
    };
    grade.append(b);
  }

  caixa.replaceChildren(grade);
  $('icone-conta').textContent = dropIcones.length
    ? `${dropIcones.length} de ${oferecidos.length}` : `nenhum de ${oferecidos.length}`;
}

/* ------------------------------------------------ bônus de primeira vitória
 *
 * As gavetas de raridade acima são a economia CONTÍNUA: sorteio, repetição, e
 * é ela que faz querer duelar de novo. Este quadro é o contrário — **fixo,
 * garantido e uma vez só**, na primeira vitória contra ESTE deck.
 *
 * Por isso a carta daqui tem QUANTIDADE própria em vez de cair numa gaveta:
 * não há sorteio para a raridade pesar. Quem paga é o servidor
 * (`premiar_vitoria`, migration 0050), que também é quem sabe se é a primeira
 * vitória — a tela não tem como saber, e não deveria.
 */
function renderBonus() {
  const grade = $('bonus-cartas');
  if (!grade) return;

  const frag = document.createDocumentFragment();
  for (const { id, qtd } of bonus.cartas) {
    const c = brief(id);
    const el = document.createElement('div');
    el.className = 'thumb';
    el.title = `${c?.name ?? id}\nclique: tirar · mude o número para a quantidade`
             + '\nsegurar: ver detalhes';
    el.innerHTML = `<img loading="lazy" src="${ART(id)}" alt="" draggable="false">`;
    // O mesmo gesto dos quadros de raridade, e pelo mesmo motivo o clique
    // consulta o `segurou()`: aqui ele também TIRA a carta.
    const segurou = wireLongPress(el, HOLD_MS, () => showDetail(id));

    // A quantidade é um CONTROLE, não um contador: aqui ela é o que se está
    // escolhendo, ao contrário do `×N` do pool, que só informa.
    const n = document.createElement('input');
    n.type = 'number'; n.className = 'bonus-qtd';
    n.min = '1'; n.max = String(MAX_COPIAS_BONUS); n.step = '1';
    n.value = String(qtd);
    n.title = `quantas cópias desta carta o jogador ganha (1 a ${MAX_COPIAS_BONUS})`;
    n.onclick = (e) => e.stopPropagation();   // senão o clique na carta a remove
    // E o apertar também: segurar a setinha do número para subir a quantidade
    // contaria como segurar a CARTA e abriria o detalhe por cima.
    n.onpointerdown = (e) => e.stopPropagation();
    n.oninput = () => {
      const v = Math.max(1, Math.min(MAX_COPIAS_BONUS, Number(n.value) || 1));
      const alvo = bonus.cartas.find((x) => x.id === id);
      if (alvo) alvo.qtd = v;
      markDirty();
      atualizarContaDoBonus();
    };
    el.append(n);

    el.onclick = () => {
      if (segurou()) return;
      bonus.cartas = bonus.cartas.filter((x) => x.id !== id);
      markDirty();
      renderBonus();
    };
    frag.append(el);
  }
  grade.replaceChildren(frag);
  $('bonus-vazio').hidden = bonus.cartas.length > 0;

  renderItensDoBonus();
  atualizarContaDoBonus();
}

/** O resumo do cabeçalho — é ele que diz que há algo configurado com o quadro
 *  fechado, que é justamente quando ninguém está olhando o conteúdo. */
function atualizarContaDoBonus() {
  const el = $('bonus-conta');
  if (!el) return;
  const cartas = bonus.cartas.reduce((n, c) => n + c.qtd, 0);
  const partes = [];
  if (cartas) partes.push(`${cartas} carta(s)`);
  if (bonus.itens.length) partes.push(`${bonus.itens.length} item(ns)`);
  el.textContent = partes.length ? partes.join(' + ') : 'nada';
}

/** O catálogo do tipo escolhido no select — hoje ícones e estruturais. */
function opcoesDoTipo(tipo) {
  if (tipo === 'icone') {
    return catalogoIcones.filter((i) => !i.gratuito)
      .map((i) => ({ id: i.id, nome: i.nome, imagem: caminhoDoIcone(i) }));
  }
  if (tipo === 'estrutural') {
    return estruturaisDoBonus.map((d) => ({ id: d.id, nome: d.nome ?? d.id, imagem: null }));
  }
  // A RECEITA (a lista de um deck, `conteudo/receitas`) e o PACOTE de um booster
  // para abrir na Loja (21/12/2026). O pacote é pelo NOME: o booster não tem id.
  if (tipo === 'receita') {
    return Object.entries(receitasDoc).map(([id, r]) => ({ id, nome: r.nome, imagem: null }));
  }
  if (tipo === 'pacote') {
    return listBoostersOrdered().filter((b) => boosterSize(b) > 0)
      .map((b) => ({ id: b.name, nome: (b.nivel ?? 1) > 1 ? `${b.name} (nível ${b.nivel})` : b.name, imagem: null }));
  }
  return [];
}

function renderItensDoBonus() {
  const lista = $('bonus-item-lista');
  if (!lista) return;

  const frag = document.createDocumentFragment();
  for (const it of bonus.itens) {
    const achado = opcoesDoTipo(it.tipo).find((o) => o.id === it.id);
    const linha = document.createElement('div');
    linha.className = 'bonus-item';

    const tipo = document.createElement('span');
    tipo.className = 'tipo';
    tipo.textContent = it.tipo === 'estrutural' ? 'deck' : it.tipo;
    linha.append(tipo);

    if (achado?.imagem) {
      const img = document.createElement('img');
      img.src = achado.imagem; img.alt = '';
      linha.append(img);
    }

    const nome = document.createElement('span');
    // O item que o catálogo não conhece mais (ícone apagado, estrutural
    // removido) continua VISÍVEL, e dizendo que sumiu: escondê-lo deixaria uma
    // configuração fantasma que o servidor ignora e ninguém consegue tirar.
    nome.textContent = achado ? achado.nome : `${it.id} — não está mais no catálogo`;
    if (!achado) nome.style.color = 'var(--red)';
    linha.append(nome);

    const sp = document.createElement('span'); sp.className = 'spacer'; linha.append(sp);

    const tirar = document.createElement('button');
    tirar.type = 'button'; tirar.textContent = 'tirar';
    tirar.onclick = () => {
      bonus.itens = bonus.itens.filter((x) => !(x.tipo === it.tipo && x.id === it.id));
      markDirty();
      renderBonus();
    };
    linha.append(tirar);
    frag.append(linha);
  }
  lista.replaceChildren(frag);
}

/** Enche o segundo select com o catálogo do tipo escolhido no primeiro. */
function encherSelectDoItem() {
  const sel = $('bonus-item-id');
  if (!sel) return;
  const tipo = $('bonus-item-tipo').value;
  const ops = opcoesDoTipo(tipo);
  sel.replaceChildren(...(ops.length
    ? ops.map((o) => Object.assign(document.createElement('option'),
                                   { value: o.id, textContent: o.nome }))
    : [Object.assign(document.createElement('option'),
                     { value: '', textContent: '(nenhum cadastrado)' })]));
  $('bonus-item-add').disabled = !ops.length;
}

/* ---------------------------------------------------------------- moldura
 * A "moldura" é a carta que ilustra o deck na lista de NPCs. É só visual —
 * quem define a recompensa continua sendo a "carta que dropa".
 */

/** Desenha o quadrinho da moldura com a arte atual. */
function renderCover() {
  const el = $('npc-cover');
  if (!el) return;
  const id = npcCover || npcSignature;
  el.style.backgroundImage = id ? `url("${ART(id, false)}")` : '';
  el.classList.toggle('empty', !id);
  el.classList.toggle('picking', pickingCover);
  const nome = id ? (brief(id)?.name ?? id) : 'nenhuma';
  el.title = pickingCover
    ? 'agora clique numa carta (Esc cancela)'
    : `moldura: ${nome} — clique para trocar`;
}

function startPickCover() {
  pickingCover = true;
  document.body.classList.add('picking-cover');
  renderCover();
  toast('escolha a carta que vai ilustrar o deck (Esc cancela)');
}

function cancelPickCover() {
  if (!pickingCover) return;
  pickingCover = false;
  document.body.classList.remove('picking-cover');
  renderCover();
}

/** Consome o clique quando estamos escolhendo a moldura. */
function tryPickCover(id) {
  if (!pickingCover) return false;
  npcCover = Number(id);
  cancelPickCover();
  markDirty();
  toast(`moldura: ${brief(npcCover)?.name ?? npcCover}`);
  return true;
}

/**
 * Preenche o select "libera" com os OUTROS decks deste adversário.
 *
 * O próprio deck fica de fora: um deck que se libera seria um nó que só abre
 * depois de já estar aberto. Quando o valor gravado aponta para um deck que não
 * existe mais (apagado, ou renomeado noutra máquina), ele entra na lista como
 * uma opção "(ausente)" em vez de sumir calado — sumindo, salvar de novo
 * apagaria a cadeia sem ninguém pedir.
 */
function preencherLibera(npcId, nomeDoProprio, atual) {
  const sel = $('npc-libera');
  const nomes = getNpcDecks(npcId)
    .map((d) => d.name)
    .filter((n) => n && n !== nomeDoProprio);

  sel.replaceChildren(new Option('— nenhum —', ''));
  for (const n of nomes) sel.append(new Option(n, n));
  if (atual && !nomes.includes(atual)) sel.append(new Option(`${atual} (ausente)`, atual));
  sel.value = atual || '';
}

/**
 * Preenche o select "cérebro" com a lista de `decksnpc.js` — a mesma que o
 * teste confere contra o motor. Opções escritas à mão no HTML seriam uma
 * TERCEIRA lista, e a que ficasse para trás gravaria um cérebro que o motor
 * descarta calado.
 */
function preencherCerebro(atual) {
  const sel = $('npc-cerebro');
  sel.replaceChildren(...CEREBROS.map((c) => new Option(c.rotulo, c.id)));
  sel.value = normalizarCerebro(atual);
}

async function saveNpcDeckFromUI() {
  const st = deckStatus({ ignoreBanlist: $('npc-ignore-banlist').checked });
  if (!st.ok) return void toast(`não é possível salvar: ${st.message}`);

  // A carta de assinatura continua sendo a que ILUSTRA o deck e o premio de
  // quem nao tem pool configurado; ela deixou de ser escolhida num select e
  // passou a ser a moldura, que e' a mesma decisao visual.
  const sig = npcCover || npcSignature;
  const name = $('deck-name').value.trim() || `Deck ${npcMode.name}`;
  // Prêmio em DP por vencer este deck. Campo vazio = padrão; 0 é válido.
  const rw = $('npc-reward').value;
  const rewardDp = rw === '' ? undefined : Math.max(0, Number(rw) || 0);
  // XP da vitória (0091). Vazio = o padrão de Recompensas de nível; 0 é válido
  // ("este deck não dá XP") e por isso não se usa `||` aqui.
  const xv = $('npc-xp').value;
  const xp = xv === '' ? null : Math.max(0, Math.min(100000, Math.trunc(Number(xv) || 0)));

  const r = await saveNpcDeckAt(npcMode.id, npcDeckIndex, {
    name, deck, signatureId: sig, coverId: npcCover || sig, rewardDp, xp,
    dificuldade: $('npc-dificuldade').value,
    libera: $('npc-libera').value,
    cerebro: $('npc-cerebro').value,
  });
  if (r.index < 0) return void toast(r.error ?? 'falha ao salvar');
  // Salvou no disco mas NAO publicou: o adversario continua so' nesta maquina.
  // O aviso e' separado do "salvo em decks/..." de proposito — sao dois fatos
  // diferentes, e juntar os dois foi o que escondeu o problema ate' agora.
  if (r.publicado === false) {
    // "Vale só nesta máquina" só é verdade se o disco guardou. Na URL não há
    // disco: o deck continua só NESTA ABA, e dizer outra coisa faria fechá-la.
    const onde = (r.path || r.downloaded) ? 'vale so nesta maquina' : 'nada foi salvo, continua so nesta aba';
    toast(`deck NAO publicado: ${r.erroRemoto || 'sem sessao de admin'} — ${onde}`);
  }
  npcDeckIndex = r.index;
  npcSignature = sig;
  // Só limpa o "sujo" se o deck ficou guardado em ALGUM lugar. Na URL não há
  // disco: banco recusado = nada guardado, e limpar aqui deixaria sair da tela
  // sem o "descartar alterações?" — o deck sumiria com a aba.
  if (r.path || r.downloaded) markDirty(false);

  // O pool de drop vai junto, mas para OUTRO lugar: `conteudo/npc-drops`. Ele
  // e' por DECK — e' o que faz destrancar o deck dificil valer a pena, ja' que
  // o premio de cada um e' diferente. O pool do NPC continua existindo debaixo
  // dele, como reserva de quem ainda nao tem pool proprio.
  //
  // A chave e' o nome do deck RECEM-SALVO (`name`), nao o que estava carregado:
  // renomear e salvar na mesma acao gravaria o pool na chave velha, e o deck
  // novo nasceria sem drop nenhum.
  dropQtd = Math.max(0, Math.min(MAX_DROPS, Number($('npc-drop-qtd').value) || 0));
  const temCarta = totalDoPool(dropPool) > 0;
  const doNpc = { ...(dropsCfg[npcMode.id] ?? {}) };
  const porDeck = { ...(doNpc.decks ?? {}) };
  if (nomeDoDropAntigo && nomeDoDropAntigo !== name) delete porDeck[nomeDoDropAntigo];
  const temIcone = dropIcones.length > 0 && dropChanceIcone > 0;
  // O BÔNUS passa pelo mesmo normalizador do servidor antes de ir: é ele que
  // prende a quantidade em 1..3, tira id repetido e descarta item de tipo
  // desconhecido. Gravar o objeto cru deixaria a tela e o banco discordando
  // sobre o que está configurado — e o banco só fala na hora da vitória.
  const bonusPronto = normalizarBonus(bonus);
  // Um deck que só dá ÍCONE (ou só bônus) é configuração legítima: nem todo
  // adversário precisa largar carta. Exigir carta aqui faria o resto sumir
  // junto, calado.
  if ((temCarta && dropQtd > 0) || temIcone || bonusPronto) {
    porDeck[name] = {
      quantidade: temCarta ? dropQtd : 0,
      pool: dropPool,
      ...(temIcone ? { icones: dropIcones, chanceIcone: dropChanceIcone } : {}),
      ...(bonusPronto ? { bonus: bonusPronto } : {}),
    };
  } else delete porDeck[name];

  if (Object.keys(porDeck).length) doNpc.decks = porDeck; else delete doNpc.decks;
  if (Object.keys(doNpc).length) dropsCfg[npcMode.id] = doNpc;
  else delete dropsCfg[npcMode.id];
  nomeDoDropAntigo = name;
  const pub = await salvarDrops(dropsCfg);

  // O caso que passava em SILÊNCIO: pool montado, quantidade em zero. A
  // configuração é descartada (por regra, e a regra está certa: 0 por vitória é
  // o mesmo que não ter drop), só que a tela não dizia nada — o pool sumia e
  // quem montou continuava achando que tinha salvado.
  if (pub?.banco && !pub.banco.ok) {
    toast(`pool de drop NAO publicado: ${pub.banco.erro}`);
  } else if (temCarta && dropQtd <= 0) {
    toast('pool de drop NAO salvo: falta a quantidade por vitoria (esta zerada)');
    $('npc-drop-qtd').focus();
  } else if (dropQtd > 0 || temIcone) {
    const partes = [];
    if (temCarta && dropQtd > 0) partes.push(`${dropQtd} carta(s) de ${totalDoPool(dropPool)}`);
    if (temIcone) partes.push(`${dropIcones.length} icone(s) a ${dropChanceIcone}%`);
    toast(`pool de drop publicado: ${partes.join(' + ')}`);
  }

  if (r.semDisco && r.publicado) {
    // A URL (ou o `.exe` com o disco fora): publicado é o fim da linha, e
    // "salvo em decks/…" apontaria para uma pasta que não existe aqui.
    toast('deck publicado — já vale para quem joga');
  } else if (r.path) {
    toast(`salvo em decks/${r.path}`);
  } else if (r.downloaded) {
    // Sem servidor de desenvolvimento não dá para escrever no projeto; o .ydk
    // foi baixado e precisa ser colocado em decks/ na mão.
    toast('servidor fora do ar — .ydk baixado, mova para decks/npc/');
  } else if (r.publicado === false) {
    // Nada guardado em lugar nenhum (a URL, banco recusado): o "NAO publicado"
    // já saiu acima, e um "salvo" aqui o desmentiria.
  } else {
    toast('salvo');
  }
}

// ---------------------------------------------------------------- arrastar

/**
 * Estado do arrasto em memória. O `dataTransfer` só é legível no `drop` na
 * maioria dos navegadores, mas precisamos saber a origem já no `dragover`
 * para decidir se o alvo aceita ou recusa.
 */
let drag = null;

/**
 * `rar` só existe para as cartas que já estão num quadro do pool de drop: é de
 * qual quadro ela saiu, para arrastar de um quadro para o outro poder trocar a
 * raridade em vez de duplicar.
 */
function wireDragSource(el, id, from, rar = null) {
  el.addEventListener('dragstart', (e) => {
    drag = { id: Number(id), from, rar };
    el.classList.add('dragging');
    // `copyMove` para TODA origem, e não "copy ou move conforme de onde veio".
    // O navegador cruza este valor com o `dropEffect` que o ALVO escreve no
    // dragover, e a combinação que a especificação não prevê — origem `move`,
    // alvo `copy` — vira operação NENHUMA: o `drop` nem dispara, a carta volta
    // para o lugar e nada acusa. Era a linha antiga (`from === 'pool' ? 'copy'
    // : 'move'`), e com ela morriam calados arrastar de um quadro de raridade
    // para outro (o R → UR), do deck para um quadro, de um quadro para o bônus
    // e reordenar o deck. Só o pool da direita funcionava, por sair `copy`.
    // Quem diz o que o gesto FAZ continua sendo o alvo; a origem só não pode
    // recusar o que ele pedir. Guardado por `drops.test.mjs`.
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', String(id));   // exigido pelo Firefox
    // Destaca o quadro que os boosters SUGEREM para esta carta. É só sugestão:
    // quem manda é onde ela for solta.
    if (npcMode && from !== 'drop') {
      document.querySelector(`.quadro[data-rar="${raridadeDe(id)}"]`)
        ?.classList.add('sugerido');
    }
  });
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging');
    drag = null;
    document.querySelectorAll('.dropzone.over, .dropzone.reject, .quadro.over, .quadro.reject')
      .forEach((z) => z.classList.remove('over', 'reject'));
    document.querySelectorAll('.quadro.sugerido')
      .forEach((q) => q.classList.remove('sugerido'));
    document.querySelectorAll('.thumb.drop-before')
      .forEach((t) => t.classList.remove('drop-before'));
  });
}

/** O alvo aceita o que está sendo arrastado? */
function accepts(zone) {
  if (!drag) return false;
  // Devolver ao pool = remover: uma cópia do deck, ou a carta do pool de drop.
  if (zone === 'pool') return drag.from !== 'pool';
  return drag.from === 'pool' || drag.from === zone;          // adicionar ou reordenar
}

/**
 * Cada QUADRO de raridade é um alvo por si — aberto ou fechado, porque um
 * quadro fechado precisa aceitar a carta também. Ele aceita de qualquer origem
 * (pool da direita, deck, outro quadro): o pool de drop não é parte do deck,
 * então arrastar uma carta do Main para cá NÃO a tira do deck — a carta que o
 * adversário joga costuma ser a mesma que ele larga.
 */
function setupQuadroZone(el, rar) {
  const ok = () => !!drag && !(drag.from === 'drop' && drag.rar === rar);

  el.addEventListener('dragover', (e) => {
    if (!drag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = ok() ? 'copy' : 'none';
    el.classList.add('over');
    el.classList.toggle('reject', !ok());
  });
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove('over', 'reject');
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('over', 'reject');
    if (!ok()) return;
    porNoQuadro(drag.id, rar);
  });
}

/**
 * A zona do BÔNUS. Ela aceita de qualquer origem, como os quadros de raridade
 * — inclusive de um quadro de raridade, e sem tirar a carta de lá: são dois
 * prêmios diferentes, e a mesma carta pode estar nos dois (uma no sorteio de
 * toda vitória, outra garantida na primeira).
 *
 * O que ela NÃO aceita é a carta que já está nela: repetir não é o gesto — para
 * mais cópias existe o número no canto da miniatura.
 */
function setupBonusZone(el) {
  const temNoBonus = () => !!drag && bonus.cartas.some((c) => c.id === drag.id);
  const ok = () => !!drag && !temNoBonus();

  el.addEventListener('dragover', (e) => {
    if (!drag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = ok() ? 'copy' : 'none';
    el.classList.add('over');
    el.classList.toggle('reject', !ok());
  });
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove('over', 'reject');
  });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove('over', 'reject');
    if (!drag) return;
    if (temNoBonus()) {
      toast('esta carta já está no bônus — mude o número para dar mais cópias');
      return;
    }
    bonus.cartas.push({ id: drag.id, qtd: 1 });
    markDirty();
    renderBonus();
    toast(`+ ${brief(drag.id)?.name ?? drag.id} (bônus de 1ª vitória)`);
  });
}

/**
 * Soltar DENTRO da aba de drops mas FORA de um quadro: a carta cai no quadro que
 * os boosters sugerem. Sem isto o espaço em volta dos quadros seria um alvo
 * morto que engole o gesto sem dizer nada — que é a versão pequena do bug que
 * esta tela toda veio consertar. Os quadros param a propagação, então um gesto
 * que acertou um quadro nunca chega aqui.
 *
 * Carta que já está num quadro é EXCEÇÃO: um solto desleixado no vão não pode
 * mudar a raridade que alguém escolheu a dedo.
 */
function setupAutoDropZone(el) {
  el.addEventListener('dragover', (e) => {
    if (!drag || drag.from === 'drop') return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  el.addEventListener('drop', (e) => {
    if (!drag || drag.from === 'drop') return;
    e.preventDefault();
    porNoQuadro(drag.id, raridadeDe(drag.id));
  });
}

function setupDropZone(el, zone) {
  el.addEventListener('dragover', (e) => {
    if (!drag) return;
    e.preventDefault();
    const ok = accepts(zone);
    e.dataTransfer.dropEffect = ok ? (zone === 'pool' ? 'move' : 'copy') : 'none';
    el.classList.add('over');
    el.classList.toggle('reject', !ok);

    // marca a posição de inserção ao reordenar dentro da mesma zona
    document.querySelectorAll('.thumb.drop-before')
      .forEach((t) => t.classList.remove('drop-before'));
    if (ok && drag.from === zone && zone !== 'pool') {
      const t = e.target.closest?.('.thumb');
      if (t && Number(t.dataset.id) !== drag.id) t.classList.add('drop-before');
    }
  });

  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove('over', 'reject');
  });

  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('over', 'reject');
    document.querySelectorAll('.thumb.drop-before')
      .forEach((t) => t.classList.remove('drop-before'));
    if (!drag || !accepts(zone)) return;

    const { id, from } = drag;

    if (zone === 'pool') {
      // Veio de um quadro de raridade: devolver ao pool é tirar do pool de drop.
      if (from === 'drop') {
        tiraDoDropPool(id);
        markDirty();
        renderDropPool();
        toast(`− ${brief(id)?.name ?? id} (pool de drop)`);
        return;
      }
      // devolver ao pool = remover uma cópia
      if (deck.remove(id, from)) {
        markDirty();
        refresh();
        toast(`− ${brief(id)?.name ?? id}`);
      }
      return;
    }

    if (from === 'pool') {
      const c = brief(id);
      if (c) addCard(c);
      return;
    }

    // reordenar dentro da mesma zona
    const target = e.target.closest?.('.thumb');
    const toId = target ? Number(target.dataset.id) : null;
    if (toId !== null && toId !== id) {
      reorder(zone, id, toId);
      markDirty();
      refresh();
    }
  });
}

/** Move todas as cópias de `fromId` para a posição ocupada por `toId`. */
function reorder(zone, fromId, toId) {
  const groups = deck.grouped(zone);
  const from = groups.findIndex((g) => g.id === fromId);
  const to = groups.findIndex((g) => g.id === toId);
  if (from === -1 || to === -1) return;
  const [moved] = groups.splice(from, 1);
  groups.splice(to, 0, moved);
  deck[zone] = groups.flatMap((g) => Array(g.count).fill(g.id));
}

// ---------------------------------------------------------------- detalhe

// Passou a ser a mesma janela do navegador de cartas (web/js/carddetail.js).
// O painelzinho flutuante que existia aqui mostrava menos e abria sozinho no
// passar do mouse.
const showDetail = (id) => showCardDetail(id);

// ---------------------------------------------------------------- filtros

// Busca, famílias, tipo, atributo, raça, magia/armadilha, efeito e arquétipo
// moram no painel (`filtropainel.js` + a regra em `filtrocartas.js`); aqui
// ficam só os filtros RÁPIDOS que são desta tela. Os três <select> de tipo
// mutuamente exclusivos que existiam antes eram uma das quatro cópias da mesma
// regra — e cópia de filtro diverge calada.
const filtro = montarFiltro({
  barra: $('filtros'),
  aoMudar: () => applyFilters(),
  aoLimpar: () => {
    for (const id of FILTER_IDS) $(id).value = '';
    $('f-sort').value = 'raridade';   // a ordem PADRÃO desta tela (pedido do dono, 14/12/2026)
    $('f-lista1').checked = false;
    $('f-custom').checked = false;
    renderDeck();   // a Lista 1 muda o status do deck (ver o comentário do listener)
  },
  grade: $('pool-grid'),
  base: 76,
  chave: 'deck',
  textoDe: (id) => customDesc.get(Number(id)),
});

function applyFilters() {
  const num = (id) => ($(id).value === '' ? null : Number($(id).value));
  poolResults = filtro.filtrar(db.filter({
    levelMin: num('f-lvmin'),
    levelMax: num('f-lvmax'),
  }));
  // ATK/DEF EXATOS (cada um opcional): combina entre si e com o nível. Ex.: nível
  // 4 + DEF 2000 traz todos os 4 com 2000 de defesa; + ATK 800 afunila p/ 800/2000.
  const atk = num('f-atk');
  if (atk != null) poolResults = poolResults.filter((c) => c.atk === atk);
  const def = num('f-def');
  if (def != null) poolResults = poolResults.filter((c) => c.def === def);
  // Filtro por tag: customizadas trazem tags próprias; boosters injetam
  // nome+raridade nas entradas do índice (annotateDb).
  const tag = $('f-tag').value;
  if (tag) poolResults = poolResults.filter((c) => (c.tags ?? []).includes(tag));
  // Raridade (dos boosters): filtra pela raridade explícita atribuída num booster.
  // Carta fora de qualquer booster não tem raridade e some com qualquer filtro aqui.
  const rar = $('f-rar').value;
  if (rar) poolResults = poolResults.filter((c) => rarIdx.get(c.id)?.rarity === rar);
  // Banlist (web/banlist.html): acha as cartas que já têm regra atribuída.
  const bl = $('f-banlist').value;
  if (bl === 'limit1') poolResults = poolResults.filter((c) => banlist.cardLimits[String(c.id)] === 1);
  else if (bl === 'limit2') poolResults = poolResults.filter((c) => banlist.cardLimits[String(c.id)] === 2);
  else if (bl === 'points') poolResults = poolResults.filter((c) => (banlist.cardPoints[String(c.id)] ?? 0) > 0);
  else if (bl === 'group') poolResults = poolResults.filter((c) => (banlist.cardGroups[String(c.id)] ?? 0) > 0);
  // Lista 1: restringe ao pool jogável desta fase.
  if ($('f-lista1').checked) poolResults = poolResults.filter(inLista1);
  // [custom cards]: só as cartas do Card Builder. Elas só entram no índice
  // vindas do banco (`carregarCartasDoBuilder`), então estar na faixa É estar
  // registrada. No modo Coleção valem as que o jogador possui, como o resto.
  if ($('f-custom').checked) poolResults = poolResults.filter((c) => ehIdDoBuilder(c.id));
  // Coleção: no Deck Builder "real", só o que o jogador possui.
  if (ownedMode) poolResults = poolResults.filter((c) => ownsCard(c.id));
  // A raridade daqui e' a `raridadeReal` (booster e DEPOIS estrutural, na ordem
  // do servidor), e nao a `rarity` que o `annotateDb` escreve: e' o unico lugar
  // que conhece as 36 cartas que so' existem em Deck Estrutural, e ordenar sem
  // elas as jogaria todas para o fim como "sem raridade".
  poolResults = ordenarPool(poolResults, $('f-sort').value, (c) => raridadeReal(c.id));
  filtro.contagem(poolResults.length);
  renderPool();
}

/**
 * Ordena por ATK/DEF/nível. O sufixo `-asc` é crescente (menor primeiro); sem
 * ele, decrescente (maior primeiro). Cartas sem o valor vão sempre para o fim,
 * independente da direção.
 */
/**
 * O filtro de TAG: só os boosters, na [ordem] deles (`boostersDoFiltro`). Antes
 * vinham também as raridades e as tags das customizadas antigas, em ordem
 * alfabética (o dono, 20/12/2026: "vai ser por booster só").
 */
function refreshTagSelect() {
  preencherTags($('f-tag'), boostersDoFiltro());
}

// ---------------------------------------------------------------- decks salvos

function refreshDeckSelect() {
  const decks = listDecks();
  const sel = $('deck-select');
  sel.replaceChildren();
  decks.forEach((d, i) => {
    const o = new Option(`${d.name} (${d.main.length}/${d.extra.length})`, String(i));
    sel.append(o);
  });
  if (!decks.length) sel.append(new Option('(nenhum salvo)', ''));
  sel.value = deckIndex === null ? '' : String(deckIndex);
  $('btn-delete').disabled = deckIndex === null;
}

/**
 * Põe cada carta na zona dela num deck que chegou PRONTO (aberto, importado, de
 * NPC) e avisa. O arrasto só reordena DENTRO da zona (`accepts`), então a fusão
 * que chegasse no Main não tinha como sair de lá — foi o Deck Estrutural do
 * Gaia (11/12/2026). Fica como alteração por salvar: quem grava é o jogador.
 */
function consertarZonas() {
  const movidas = deck.arrumarZonas(brief);
  if (!movidas.length) return;
  markDirty();
  const nomes = [...new Set(movidas)].map((id) => brief(id)?.name ?? id);
  toast(`${nomes.slice(0, 2).join(', ')}${nomes.length > 2 ? ` e mais ${nomes.length - 2}` : ''}`
      + ' estava na zona errada — corrigido. Salve o deck para guardar.');
}

function loadDeck(i) {
  const decks = listDecks();
  if (!decks[i]) return;
  deck = decks[i];
  deckIndex = i;
  // ABRIR não torna o deck ativo (11/12/2026). Antes, abrir um deck só para
  // olhar já o mandava para o próximo duelo, calado. O deck em uso muda pelo
  // [Usar] de Meus Decks (`decks.html`) e do Inventário.
  $('deck-name').value = deck.name;
  markDirty(false);
  consertarZonas();
  refreshDeckSelect();
  refresh();
}

function confirmDiscard() {
  return !dirty || confirm('Há alterações não salvas neste deck. Descartar?');
}

// ---------------------------------------------------------------- eventos

/** Salva a RECEITA aberta (`?receita=`): o documento inteiro, como os outros conteúdos. */
async function salvarReceitaDaTela() {
  const st = deckStatus();
  if (!st.ok) return void toast(`não é possível salvar: ${st.message}`);
  if (!receitasLidas) return void alert('Não consegui ler as receitas publicadas: recarregue a página antes de salvar (publicar agora apagaria as outras).');
  const nome = $('deck-name').value.trim() || 'Receita';
  const id = receitaMode.id ?? idLivre(nome, receitasDoc);
  const doc = { ...receitasDoc, [id]: receitaDoDeck(nome, deck, receitaMode.origem) };
  $('btn-save').disabled = true;
  const r = await publicarReceitas(doc);
  $('btn-save').disabled = false;
  if (!r.ok) return void alert(`A receita NÃO foi publicada:\n\n${r.erro}`);
  receitasDoc = doc;
  receitaMode.id = id;
  // A URL passa a apontar para a receita salva: recarregar abre ela, não uma nova.
  history.replaceState(null, '', `?receita=${encodeURIComponent(id)}`);
  markDirty(false);
  toast(`receita "${nome}" publicada`);
}

$('btn-save').onclick = () => {
  if (npcMode) return void saveNpcDeckFromUI();
  if (receitaMode) return void salvarReceitaDaTela();
  const st = deckStatus();   // fora do modo NPC, ignoreBanlist é sempre false
  if (!st.ok) return void toast(`não é possível salvar: ${st.message}`);
  deck.name = $('deck-name').value.trim() || 'Novo Deck';
  // O 3º argumento é o que faz a recusa do servidor CHEGAR ao jogador. Sem ele,
  // "deck salvo" aparecia mesmo quando o banco tinha recusado — e o deck existia
  // só neste navegador, sumindo na hora de entrar num duelo online.
  deckIndex = saveDeck(deck, deckIndex, (erro) => {
    markDirty();                       // não salvou de verdade: o `*` volta
    alert(`O deck ficou salvo só neste navegador.\n\n${erro}\n\n`
        + 'Ajuste o deck e salve de novo — assim ele vale em qualquer máquina '
        + 'e nos duelos online.');
  }, { livre: gravarLivre });
  // Salvar também não troca o deck em uso — a não ser que não haja NENHUM: o
  // primeiro deck de quem começa vira o deck do duelo sem precisar de um [Usar].
  if (getActiveIndex() === null) setActiveIndex(deckIndex);
  markDirty(false);
  refreshDeckSelect();
  // O texto diferente não é enfeite: é como se sabe, olhando a tela, se o
  // deck foi pelo caminho normal ou pelo de admin.
  toast(gravarLivre ? 'deck salvo no banco (admin — sem conferir a Coleção)' : 'deck salvo');
};

// As ANIMAÇÕES do deck: a escolha entra no deck aberto e vale quando ele for salvo.
$('btn-animacoes').onclick = () => abrirAnimacoesDoDeck(deck, { livre: !!npcMode, aoMudar: () => markDirty() });

$('btn-new').onclick = () => {
  if (!confirmDiscard()) return;
  deck = new Deck();
  deckIndex = null;
  $('deck-name').value = deck.name;
  markDirty(false);
  refreshDeckSelect();
  refresh();
};

/**
 * ⚡ AUTO MONTAGEM.
 *
 * Monta um deck de 40 com o que o jogador tem. A lógica mora em
 * `automontagem.js` (sem DOM, testada em Node); aqui só se junta o POOL — que é
 * o único lugar que sabe quantas cópias cada carta vale, se a Lista 1 está
 * ligada e o que a banlist limita.
 *
 * O texto das cartas (`cards.json`, ~14 MB) é carregado SÓ AQUI, no clique. Sem
 * ele não há como saber qual magia invoca qual Ritual nem quais são os materiais
 * de uma Fusão — e sem isso o botão entregaria cartas mortas. Pagar 14 MB uma
 * vez, quando o jogador pediu, é melhor que carregar sempre "por via das
 * dúvidas".
 */
$('btn-auto').onclick = async () => {
  if (!confirmDiscard()) return;

  const antes = $('btn-auto').textContent;
  toast('montando o deck…');   // no celular o botão está dentro do menu, já fechado
  $('btn-auto').disabled = true;
  $('btn-auto').textContent = 'montando…';
  try {
    const textos = await carregarTextos();

    // O pool respeita TUDO que a tela já respeita: Lista 1 marcada, o teto da
    // banlist e as cópias que a Coleção realmente tem.
    const usarLista1 = $('f-lista1').checked;
    const pool = [];
    // `db.filter({})` é a porta pública para o índice inteiro — e já descarta
    // arte alternativa, que contaria como cópia da mesma carta.
    for (const c of db.filter({})) {
      if (usarLista1 && !inLista1(c)) continue;
      if (ownedMode && !ownsCard(c.id)) continue;
      let copias = availableCopies(c.id);
      if (usarLista1 && banlist) {
        const lim = banlist.cardLimits[String(c.id)];
        if (Number.isFinite(lim)) copias = Math.min(copias, lim);
      }
      if (copias > 0) pool.push({ card: c, copias });
    }

    const { main, extra, relatorio } = montarAuto(pool, { descOf: (id) => textos.get(Number(id)) ?? '' });
    if (!main.length) return void toast('sua Coleção ainda não dá para montar um deck');

    deck = new Deck({ ...deck.toJSON(), name: deck.name || 'Auto', main, extra, coverId: main[0] ?? null });
    markDirty();
    refresh();

    // O relatório vai para o console porque é longo e detalhado: quem quer saber
    // POR QUE tal carta entrou abre o F12; quem só queria o deck já o tem.
    console.groupCollapsed(`⚡ auto montagem — ${main.length} no main, ${extra.length} no extra`);
    for (const l of relatorio) console.log(l);
    console.groupEnd();

    const problemas = relatorio.filter((l) => l.startsWith('✗') || l.startsWith('⚠'));
    toast(problemas.length
      ? `deck montado — ${problemas.length} ressalva(s), veja o console (F12)`
      : `deck montado: ${main.length} cartas`);
  } catch (e) {
    toast(`não consegui montar: ${e.message}`);
  } finally {
    $('btn-auto').disabled = false;
    $('btn-auto').textContent = antes;
  }
};

/**
 * `id -> desc`, carregado uma vez por página. É o MESMO carregador da busca por
 * texto da barra de filtros (`textoscartas.js`): duas cópias baixariam e
 * parseariam os mesmos 14 MB duas vezes.
 */
const carregarTextos = () => carregarTextosDoBanco();

$('btn-delete').onclick = () => {
  if (deckIndex === null) return;
  if (!confirm(`Excluir "${deck.name}"? Isso não pode ser desfeito.`)) return;
  deleteDeck(deckIndex);
  const decks = listDecks();
  if (decks.length) loadDeck(Math.min(deckIndex, decks.length - 1));
  else { deck = new Deck(); deckIndex = null; $('deck-name').value = deck.name;
         markDirty(false); refreshDeckSelect(); refresh(); }
  toast('deck excluído');
};

$('btn-export').onclick = () => {
  deck.name = $('deck-name').value.trim() || 'deck';
  downloadYdk(deck);
  toast('.ydk exportado');
};

$('btn-import').onclick = async () => {
  if (!confirmDiscard()) return;
  const d = await importYdk();
  if (!d) return;
  deck = d;
  deckIndex = null;
  $('deck-name').value = deck.name;
  markDirty();
  consertarZonas();
  refresh();
  toast(`importado: Main ${deck.main.length}, Extra ${deck.extra.length}`);
};

// Cada um volta de onde veio: o jogador para MEUS DECKS (home → decks → builder),
// o deck do adversário para os NPCs, e o Deck Builder aberto pelo painel do admin
// (`deck.html?painel=1`, da Área de Teste) para o painel — antes ele caía em Meus
// Decks, e o admin saía do painel a cada volta (20/12/2026).
const DO_PAINEL = new URLSearchParams(location.search).has('painel');
$('btn-home').onclick = () => {
  if (!confirmDiscard()) return;
  location.href = npcMode ? 'npcs.html' : receitaMode ? 'receitas.html' : DO_PAINEL ? 'teste.html' : 'decks.html';
};

// [decks], no menu do [≡], só no builder aberto pelo PAINEL (21/12/2026, pedido do
// dono): escolher qualquer deck da conta para editar, salvar ou excluir sem sair
// para Meus Decks. O jogador continua escolhendo o deck em Meus Decks.
if (DO_PAINEL) {
  $('btn-decks').hidden = false;
  $('btn-decks').onclick = () => abrirEscolhaDeDeck();
}

/** A janela com os decks da conta: tocar num abre ele aqui. */
function abrirEscolhaDeDeck() {
  const d = document.createElement('dialog');
  d.className = 'animacoes escolher-deck';
  d.setAttribute('aria-label', 'Decks desta conta');
  d.innerHTML = '<h2>Decks desta conta</h2>'
    + '<p>Toque num deck para abrir. Aberto, ele se edita, salva e exclui pelos botões do alto.</p>'
    + '<div class="ed-lista"></div><button class="an-fechar">Fechar</button>';
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.an-fechar')) d.close(); });
  d.addEventListener('close', () => d.remove());
  const lista = d.querySelector('.ed-lista');
  const decks = listDecks();
  const emUso = getActiveIndex();
  if (!decks.length) lista.textContent = 'Nenhum deck salvo nesta conta.';
  decks.forEach((dk, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ed-deck';
    b.classList.toggle('aberto', i === deckIndex);
    // O nome é texto de quem salvou: entra por `textContent`.
    const nome = document.createElement('b');
    nome.textContent = dk.name;
    const info = document.createElement('span');
    info.textContent = `${dk.main.length}/${dk.extra.length}`
      + (i === deckIndex ? ' · aberto' : '') + (i === emUso ? ' · em uso' : '');
    b.append(nome, info);
    b.onclick = () => {
      if (i !== deckIndex) {
        if (!confirmDiscard()) return;
        loadDeck(i);
        toast(`"${dk.name}" aberto`);
      }
      d.close();
    };
    lista.append(b);
  });
  document.body.append(d);
  d.showModal();
}

// No CELULAR a barra de filtros INTEIRA (busca, famílias, filtro detalhado,
// filtros rápidos) é um dropdown, a pedido: este botão a abre e fecha. Quem a
// esconde é o CSS (`.col-pool:not(.filtros-abertos)`); no PC o botão nem
// aparece e a barra fica sempre à vista.
$('btn-filtros').onclick = () => {
  if (arrastouODivisor) { arrastouODivisor = false; return; }
  const aberta = $('col-pool').classList.toggle('filtros-abertos');
  $('btn-filtros').setAttribute('aria-expanded', String(aberta));
};

// No CELULAR o mesmo [BUSCA E FILTROS] é a ALÇA do painel de baixo (pedido do
// dono, 14/12/2026): arrastar para CIMA mostra mais cartas do pool (o deck
// encolhe), para BAIXO esconde as cartas do pool e deixa o deck à vista. Um
// toque sem arrastar continua abrindo o dropdown — por isso o clique que vem
// depois de um arrasto é engolido. A altura do deck vai em `--altura-deck`, que
// só o CSS do celular (`grafite-telas.css`) lê, e fica no aparelho: é
// preferência, não dado.
let arrastouODivisor = false;
(() => {
  const alca = $('btn-filtros'), ws = document.querySelector('.workspace');
  const deckScroll = document.querySelector('.deck-scroll'), poolEl = $('pool-zone');
  if (!alca || !ws || !deckScroll || !poolEl) return;
  // No deck do adversário, a aba DROPS fica no lugar do deck.
  const alturaDeCima = () => ($('aba-drops').hidden ? deckScroll : $('drop-scroll')).getBoundingClientRect().height;
  // O `-2`: a altura guardada antes do menu do [≡] (19/12/2026) foi medida com
  // três fileiras de botões em cima, e prenderia o deck no tamanho antigo.
  const CHAVE = 'deck-builder:altura-deck-2';
  const aplicar = (px) => {
    ws.style.setProperty('--altura-deck', `${Math.round(px)}px`);
    ws.classList.add('deck-medido');
    ws.classList.toggle('deck-recolhido', px < 24);
  };
  const salvo = localStorage.getItem(CHAVE);
  // Guardada noutra orientação, a altura podia empurrar o pool para fora da tela.
  if (salvo !== null && NO_CELULAR.matches) aplicar(Math.min(Math.max(0, Number(salvo) || 0), innerHeight * 0.7));
  let ini = null;
  alca.addEventListener('pointerdown', (e) => {
    if (!NO_CELULAR.matches || e.button > 0) return;
    const deck = alturaDeCima();
    ini = { y: e.clientY, deck, max: deck + poolEl.getBoundingClientRect().height, movendo: false };
  });
  alca.addEventListener('pointermove', (e) => {
    if (!ini) return;
    const dy = e.clientY - ini.y;
    if (!ini.movendo) {
      if (Math.abs(dy) < 8) return;   // a tremida de um toque não é arrasto
      ini.movendo = true;
      alca.setPointerCapture?.(e.pointerId);
    }
    e.preventDefault();
    aplicar(Math.min(ini.max, Math.max(0, ini.deck + dy)));
  });
  const soltar = () => {
    if (!ini) return;
    if (ini.movendo) {
      arrastouODivisor = true;
      setTimeout(() => { arrastouODivisor = false; }, 400);   // o clique de soltar, se vier
      localStorage.setItem(CHAVE, String(Math.round(alturaDeCima())));
    }
    ini = null;
  };
  alca.addEventListener('pointerup', soltar);
  alca.addEventListener('pointercancel', soltar);
})();

// O MENU do [≡], no layout de celular: animações, auto montagem, importar e
// exportar. Escolher uma fecha; tocar fora ou o Esc também.
(() => {
  const menu = $('menu-deck'), botao = $('btn-mais');
  const abrir = (sim) => { menu.classList.toggle('aberto', sim); botao.setAttribute('aria-expanded', String(sim)); };
  botao.onclick = () => abrir(!menu.classList.contains('aberto'));
  document.addEventListener('click', (e) => { if (!botao.contains(e.target)) abrir(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.classList.contains('aberto')) { abrir(false); botao.focus(); }
  });
})();

// O TAMANHO das cartas, no layout de celular: quantas cabem por fileira, uma conta
// para o deck e outra para o pool. [−] diminui a carta (cabem mais), [+] aumenta.
// É preferência, fica no aparelho.
function tamanhoDasCartas(aba, menor, maior, CHAVE, PADRAO) {
  const MIN = 4, MAX = 8;
  let n = Math.trunc(Number(localStorage.getItem(CHAVE))) || PADRAO;
  const aplicar = (novo) => {
    n = Math.min(MAX, Math.max(MIN, novo));
    aba.style.setProperty('--por-fileira', n);
    aba.classList.toggle('cartas-miudas', n >= 7);
    menor.disabled = n === MAX;
    maior.disabled = n === MIN;
  };
  const mudar = (passo) => {
    aplicar(n + passo);
    try { localStorage.setItem(CHAVE, String(n)); } catch { /* preferência, não dado */ }
  };
  menor.onclick = () => mudar(+1);
  maior.onclick = () => mudar(-1);
  aplicar(n);
}
tamanhoDasCartas($('aba-deck'), $('btn-carta-menor'), $('btn-carta-maior'), 'deck-builder:por-fileira', 6);
tamanhoDasCartas($('col-pool'), $('btn-pool-menor'), $('btn-pool-maior'), 'deck-builder:pool-por-fileira', 8);

// Limpar deck: tira todas as cartas (Main + Extra), mas mantém o deck aberto.
$('btn-clear').onclick = () => {
  if (deck.size === 0) return void toast('o deck já está vazio');
  if (!confirm(`Remover todas as ${deck.size} cartas de "${deck.name}"?`)) return;
  deck.main = [];
  deck.extra = [];
  markDirty();
  refresh();
  toast('deck limpo');
};

// Organizar deck: reordena Main e Extra sem tirar nem pôr carta nenhuma.
// Vale para os dois builders — este arquivo serve tanto o deck do JOGADOR
// quanto o `?npc=<id>` do admin, e a ordem de leitura é a mesma nos dois.
//
// Ele NÃO pede confirmação, ao contrário do [limpar deck]: nada se perde, e
// clicar de novo devolve exatamente a mesma ordem. O que ele faz é sujar o
// deck (`markDirty`) — a ordem é o que vira o `.ydk`, então organizar e não
// salvar não organiza nada. Por isso o "já está organizado" sai ANTES: sem
// ele, o botão marcaria como não-salvo um deck em que não mexeu, e quem
// saísse da tela levaria o "descartar alterações?" por um clique à toa.
$('btn-organizar').onclick = () => {
  if (deck.size === 0) return void toast('o deck está vazio');
  if (jaOrganizado(deck.main, brief) && jaOrganizado(deck.extra, brief)) {
    return void toast('o deck já está organizado');
  }
  deck.main = ordenarDeck(deck.main, brief);
  deck.extra = ordenarDeck(deck.extra, brief);
  markDirty();
  refresh();
  toast('deck organizado');
};

$('deck-select').onchange = (e) => {
  if (e.target.value === '') return;
  if (!confirmDiscard()) return void refreshDeckSelect();
  loadDeck(Number(e.target.value));
};

$('deck-name').oninput = () => markDirty();
$('npc-reward').oninput = () => markDirty();
$('npc-xp').oninput = () => markDirty();
$('npc-drop-qtd').oninput = () => {
  dropQtd = Math.max(0, Math.min(MAX_DROPS, Number($('npc-drop-qtd').value) || 0));
  markDirty();
  renderDropPool();
};

// A CHANCE do ícone. Presa em 0..100 pela mesma função que o `normalizarDrops`
// usa — e o mesmo teto está no servidor, que é quem sorteia.
$('npc-drop-chance-icone').oninput = () => {
  dropChanceIcone = chanceDoIcone($('npc-drop-chance-icone').value);
  markDirty();
  renderIcones();
};

// Os filtros RÁPIDOS desta tela. A busca (`f-name`) é do painel, que a escuta.
const FILTER_IDS = ['f-tag', 'f-rar', 'f-banlist', 'f-sort', 'f-lvmin', 'f-lvmax', 'f-atk', 'f-def'];
for (const id of [...FILTER_IDS, 'f-lista1', 'f-custom']) $(id).addEventListener('input', applyFilters);
// A banlist só vale com a Lista 1 ligada — ligar/desligar o filtro muda o
// status de validade do deck sem tocar em nenhuma carta, então precisa
// recalcular o status mesmo sem passar por `refresh()`. O mesmo vale pro
// "ignorar banlist" do modo NPC.
$('f-lista1').addEventListener('input', renderDeck);
$('npc-ignore-banlist').addEventListener('input', renderDeck);

// A janela de detalhes é um <dialog>: fecha sozinha no Esc e no clique fora.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') cancelPickCover();   // sai do modo de escolher moldura
});

setupDropZone($('main-zone'), 'main');
setupDropZone($('extra-zone'), 'extra');
setupDropZone($('pool-zone'), 'pool');
// Os quadros de raridade do pool de drop são ligados em `renderDropPool`: eles
// nascem e morrem a cada desenho, e cada um é o seu próprio alvo. O que sobra
// da aba (o vão em volta dos quadros) cai na raridade sugerida pelos boosters.
setupAutoDropZone($('drop-scroll'));

window.addEventListener('beforeunload', (e) => {
  if (dirty) { e.preventDefault(); e.returnValue = ''; }
});

// ---------------------------------------------------------------- boot

try {
  db = await YgoDB.load('../ygo-data/data', { full: false });
} catch (e) {
  $('status').textContent =
    'Não consegui carregar o banco. Rode `npm run dev` a partir da raiz do projeto.';
  $('status').style.color = 'var(--red)';
  throw e;
}

// A janela de detalhes usa o índice já carregado e sabe pedir a arte/texto das
// cartas customizadas, que não existem no cards.json.
injectHoldStyles(HOLD_MS);
configureCardDetail({
  db,
  artOf: (id) => customArt.get(Number(id)),
  descOf: (id) => customDesc.get(Number(id)),
});

// modo NPC (?npc=<id>) é ferramenta da Área de Teste, não tela de progresso
// do jogador — exige sessão de ADMIN, e por isso também não toca
// wallet/decks DO JOGADOR (que agora são dado de conta). Lido cedo, antes
// do gate.
const params = new URLSearchParams(location.search);
const npcId = params.get('npc');
// `?receita=<id>` abre uma receita; `?receita=` (vazio), uma nova.
const receitaPedida = params.get('receita');
const ehReceita = !npcId && receitaPedida !== null;

// O modo NPC é ferramenta da Área de Teste: ele edita o deck e o pool de
// drop de um ADVERSÁRIO, conteúdo publicado para todo mundo, e a RLS de
// `decks_npc`/`conteudo` exige `eh_admin()`. Sem o guarda, um jogador que
// digitasse ?npc= montava o baralho inteiro e levava 403 ao salvar.
if (npcId || ehReceita) {
  if (!(await requireAdmin())) throw new Error('Área de Teste: só admin');
} else {
  const username = await requireLogin();
  if (!username) throw new Error('redirecionando para login');
}

// Admin na Área de Teste grava direto no banco (ver `gravarLivre`). Falha de
// rede aqui não é erro: sem perfil, salva pelo caminho normal de sempre.
if (!npcId && !ehReceita && !ownedMode) {
  const perfil = await perfilAtual().catch(() => null);
  gravarLivre = !!perfil?.admin;
}

// injeta as cartas customizadas salvas (localStorage) antes de tudo que usa
// o índice — assim elas aparecem no pool e nos decks que já as referenciam.
// Boosters + carteira do projeto (store/*.json) antes de ler raridade/coleção.
await hydrateBoosters();
if (!npcId && !ehReceita) {
  await hydrateWallet();
  await hydrateDecks();        // decks/users/<u>/player/*.ydk ANTES de qualquer gravação
}
await hydrateCustomNpcs();   // adversários criados na Área de Teste (outra máquina inclusive)
await hydrateCardLists();    // o pool permitido publicado (Lista 1 e as que vierem)
await hydrateBanlist();
banlist = getBanlist();

for (const c of listCustom()) injectCustom(c);
// As cartas do CARD BUILDER (Área de Teste → Card Builder, tabela `cartas_custom`).
// Vêm DEPOIS das importadas no navegador: ids diferentes (950000000+ contra
// 900000000+), então nenhuma cobre a outra. Sem rede, a lista vem vazia e o
// resto do builder segue igual.
for (const { entrada } of await carregarCartasDoBuilder()) injectCustom(entrada);
// Marca as cartas com a raridade/booster salvos (tags + selo).
annotateDb(db);
rarIdx = rarityIndex();
// A raridade do SERVIDOR por cima da dos boosters: drop e estrutural também
// contam (0083), e a conta de cópias tem de ser a do `salvar_deck`.
completarIndice(rarIdx, await carregarRaridades());
briefCache.clear();
refreshTagSelect();

// O painel oferece o que ESTA tela tem: no Deck Builder da Coleção, só o que o
// jogador possui — opção sem carta nenhuma fica apagada em vez de devolver zero.
const all = db.filter({});
filtro.definirPool(ownedMode ? all.filter((c) => ownsCard(c.id)) : all);

// modo NPC (?npc=<id>&deck=<i|new>) tem prioridade sobre os decks do jogador
// (params/npcId já foram lidos lá em cima, antes do gate de login)
const npc = npcId ? getNpc(npcId) : null;
if (npc) {
  npcMode = npc;
  // Os decks dos NPCs vivem em arquivos (decks/npc/), então precisam ser
  // carregados do disco antes de qualquer leitura do estado.
  await loadNpcDecks();
  const st = getNpcState(npcId);
  const deckParam = params.get('deck');
  // qual deck: índice explícito, 'new', ou o ativo (novo se o NPC não tem nenhum)
  if (deckParam === 'new') npcDeckIndex = null;
  else if (deckParam !== null && deckParam !== '') npcDeckIndex = Number(deckParam);
  else npcDeckIndex = st.decks.length ? st.activeIndex : null;

  const slot = npcDeckIndex == null ? null : getNpcDeckAt(npcId, npcDeckIndex);
  deck = slot ? slot.deck : new Deck({ name: `Deck ${st.decks.length + 1}` });
  deckIndex = null;
  npcSignature = slot ? slot.signatureId : npc.signatureId;
  npcCover = slot ? (slot.coverId ?? slot.signatureId) : npc.signatureId;
  $('deck-name').value = deck.name;
  // prêmio em DP do deck (deixa em branco = usa o padrão ao salvar)
  $('npc-reward').value = slot && Number.isFinite(Number(slot.rewardDp)) ? slot.rewardDp : '';
  // XP do deck: em branco = o padrão de Recompensas de nível (o `#xp` não existe).
  $('npc-xp').value = slot?.xp != null ? String(slot.xp) : '';

  // A cadeia e' por NOME, entao a lista de "libera" so' pode ser montada com os
  // decks que ja' existem — e nunca com o proprio, que seria um no' que so' abre
  // depois de ja' estar aberto.
  $('npc-dificuldade').value = slot?.dificuldade ?? '';
  preencherLibera(npcId, slot?.name ?? null, slot?.libera ?? '');
  preencherCerebro(slot?.cerebro ?? '');

  // O POOL DE DROP e' do DECK (`conteudo/npc-drops`, em `decks[<nome>]`), com o
  // pool do NPC como reserva para o deck que ainda nao tem o seu. Falha de rede
  // nao derruba o builder — so' deixa o pool vazio, e o aviso aparece ao salvar.
  try { dropsCfg = await carregarDrops(); } catch { dropsCfg = {}; }

  // A SEGUNDA fonte de raridade. Precisa vir do banco: os estruturais não têm
  // espelho em `store/`, e é neles que mora a raridade da carta que nunca
  // entrou em booster. Falha de rede deixa `rarEstrutural` em `null`, e o
  // [definir rápido] se recusa a rodar sem saber — em vez de preencher pela
  // metade e parecer certo.
  try {
    const r = await listarEstruturaisEx();
    rarEstrutural = r.ok ? raridadesDosEstruturais(r.decks) : null;
  } catch { rarEstrutural = null; }
  nomeDoDropAntigo = slot?.name ?? null;
  const meuDrop = dropsDoDeck(dropsCfg, npcId, nomeDoDropAntigo);
  dropPool = meuDrop ? meuDrop.pool : poolVazio();
  dropQtd = meuDrop ? meuDrop.quantidade : 0;
  dropIcones = meuDrop?.icones ?? [];
  dropChanceIcone = meuDrop?.chanceIcone ?? 0;
  // O BÔNUS vem do mesmo lugar (`dropsDoDeck` devolve a configuração inteira),
  // e por isso não precisou de leitura nova. Uma cópia rasa das listas: o
  // editor as muta, e mutar o objeto que veio da configuração faria a tela
  // "salvar" sozinha antes de alguém clicar em salvar.
  bonus = meuDrop?.bonus
    ? { cartas: meuDrop.bonus.cartas.map((c) => ({ ...c })), itens: meuDrop.bonus.itens.map((i) => ({ ...i })) }
    : bonusVazio();
  // Os estruturais são o outro tipo de item que o bônus sabe pagar. Leitura de
  // uma vez, como o catálogo de ícones: a lista é curta e muda pouco.
  try { const e = await listarEstruturaisEx(); estruturaisDoBonus = e.ok ? e.decks : []; }
  catch { estruturaisDoBonus = []; }
  // O catálogo é de leitura aberta e muda pouco: uma vez no boot basta, e é
  // dele que sai o nome e a arte de cada ícone oferecido na aba.
  try { catalogoIcones = await catalogoDeIcones(); } catch { catalogoIcones = []; }
  // As RECEITAS, para o bônus oferecer e para o [receita deste deck] não duplicar.
  try { ({ receitas: receitasDoc, alcancou: receitasLidas } = await carregarReceitas()); } catch { receitasDoc = {}; }
  $('npc-drop-qtd').value = dropQtd ? String(dropQtd) : '';
  $('npc-drop-chance-icone').value = dropChanceIcone ? String(dropChanceIcone) : '';

  enterNpcModeUI();
  markDirty(false);
  consertarZonas();
} else if (ehReceita) {
  // A RECEITA: o deck abre da lista publicada; sem a receita pedida, abre vazio
  // (e ganha id ao salvar). Os controles dos decks DA CONTA somem, como no NPC.
  try { ({ receitas: receitasDoc, alcancou: receitasLidas } = await carregarReceitas()); } catch { receitasDoc = {}; }
  const r = receitaPedida ? receitasDoc[receitaPedida] : null;
  receitaMode = { id: r ? receitaPedida : null, origem: r?.origem ?? null };
  // Banlist e lista viram AVISO, não trava: a receita é conteúdo de admin (como o
  // deck do NPC), e quem decide se ela vai fora da lista é quem a publica. O
  // tamanho e as 3 cópias continuam barrando.
  gravarLivre = true;
  deck = new Deck({ name: r?.nome ?? 'Nova receita', main: r?.main ?? [], extra: r?.extra ?? [] });
  deckIndex = null;
  $('deck-name').value = deck.name;
  for (const id of ['deck-select', 'btn-new', 'btn-delete']) $(id).hidden = true;
  const h1 = document.querySelector('.topbar h1');
  if (h1) h1.textContent = '▚ RECEITA DE DECK';
  $('btn-home').textContent = '← Receitas';
  $('btn-home').title = 'voltar para as receitas';
  if (receitaPedida && !r) toast(`a receita "${receitaPedida}" não existe: abrindo uma nova`);
  markDirty(false);
} else {
  // carrega o deck pedido em `?deck=<i>` (o Inventário abre por aqui) ou o ativo
  const active = getActiveIndex();
  const saved = listDecks();
  const pedido = params.get('deck');
  const escolhido = pedido !== null && pedido !== '' && saved[Number(pedido)]
    ? Number(pedido)
    : (active !== null && saved[active] ? active : 0);
  // `?novo=1` é o [+ novo deck] de Meus Decks: abre o builder com um deck vazio,
  // em vez do ativo.
  if (params.get('novo') === '1' || !saved.length) { $('deck-name').value = deck.name; refreshDeckSelect(); }
  else loadDeck(escolhido);
}

// No Deck Builder "real" (Coleção), deixa claro o modo.
if (ownedMode && !npcMode) {
  const h1 = document.querySelector('.topbar h1');
  if (h1) h1.textContent = '▚ DECK BUILDER — COLEÇÃO';
}

applyFilters();
refresh();

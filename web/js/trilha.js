/**
 * **Trilha de Duelos** — a porta de entrada dos adversários.
 *
 * Substitui a grade de cards da antiga tela "Adversário". A campanha é definida
 * pelo ADMIN (o campo `campaign` de cada adversário, editado na Área de Teste) e
 * vira um CAMINHO: os adversários daquela campanha, em ordem, ligados por
 * traços. Cada um **libera o próximo ao ser vencido**.
 *
 * Três decisões que o desenho pediu e valem registro:
 *
 * 1. **O progresso mora no BANCO**, não no navegador (`npcsVencidos`, que lê
 *    `duelos`). Progresso em `localStorage` some ao trocar de máquina ou limpar
 *    o site — e liberaria a trilha inteira para quem abrisse o console.
 * 2. **O popup do adversário só abre em quadro LIBERADO.** Mostrar o deck e a
 *    lista de drops de quem ainda está trancado entregaria a campanha inteira
 *    de graça; o quadro trancado mostra só o cadeado. (Até 11/12/2026 era um
 *    painel fixo à esquerda, aberto pelo MOUSE: no celular ele comia a tela e
 *    espremia a trilha. Hoje a trilha tem a tela toda e o painel abre por
 *    toque, como popup — ver `abrirAdversario`.)
 * 3. **A ordem da trilha é a ordem em que os adversários aparecem** na lista
 *    (`NPCS`), respeitando um campo `ordem` quando ele existir. Não há tela para
 *    editar essa ordem ainda — quem manda é a ordem de criação.
 */
import { YgoDB } from '../../ygo-data/src/ygodb.js';
import {
  NPCS, npcsDoJogo, loadNpcDecks, getNpcActiveDeck, getNpcDecks, hydrateCustomNpcs,
  npcLevel,
} from './npcs.js';
import {
  getDP, hydrateWallet, npcsVencidos, decksVencidos, vitoriasPorNpc, ownedCount,
} from './wallet.js';
import {
  carregarDrops, dropsDoDeck, chancesDe, totalDoPool,
} from './drops.js';
import { renderGavetas, fraseDaColecao } from './gavetas.js';
import { registrarCartasDoBuilder } from './cartasdobuilder.js';
import { pullFile } from './projectstore.js';
import { trilhas, ordenarCampanha, liberados } from './trilhaordem.js';
import { quantosCabem } from './serpentina.js';
import { decksLiberados } from './decksnpc.js';
import { requireLogin } from './auth.js';
import { hydrateDecks, listDecks, getActiveDeck, getActiveIndex, setActiveIndex } from './storage.js';
import { hydrateBanlist, getBanlist } from './banlist.js';
import { hydrateCardLists, getCardList, foraDaLista } from './cardlists.js';
import { perfilAtual, req, contaAtual } from './supabase.js';
import { resumoDoDeck } from './meusdecks.js';
import { problemasDoDeck, abrirDeckInvalido, abrirSeletorDeDecks } from './deckinvalido.js';
import { montarSugestoes } from './sugestoes.js';
import { carregarRaridades } from './raridades.js';
import { hydrateBoosters, listShopBoosters, nivelDoBooster } from './boosters.js';
import { listarEstruturais } from './estruturais.js';
import { configureCardDetail, showCardDetail } from './carddetail.js';

const $ = (id) => document.getElementById(id);
// A carta do CARD BUILDER não existe no ygoprodeck: a arte dela é a carta
// desenhada (`registrarCartasDoBuilder`). Ela aparece aqui como prêmio de drop e
// como capa de deck de adversário.
const customArt = new Map();
const ART = (id) => customArt.get(Number(id)) ?? `https://images.ygoprodeck.com/images/cards/${id}.jpg`;
const ART_P = (id) => customArt.get(Number(id)) ?? `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
const ART_G = (id) => customArt.get(Number(id)) ?? `https://images.ygoprodeck.com/images/cards_cropped/${id}.jpg`;

let db = null;
const nameOf = (id) => db?.brief(id)?.name ?? String(id);

let toastT = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 2600);
}

// ------------------------------------------------------------------ estado
let campanhas = [];        // nomes, na ordem em que aparecem
let iCampanha = 0;
let vencidos = new Set();  // ids que este jogador já derrotou
// Quantas vezes venci/perdi para cada um — `{ <npc>: {vitorias, derrotas} }`.
// NÃO são consecutivas: é o total. O `group by` é do banco (migration 0045).
let placar = {};
let drops = {};            // conteudo/npc-drops normalizado
let ordemPublicada = {};   // conteudo/npc-trilha: { campanha: [id, …] }
let deckVencido = {};      // { npcId: Set<nome de deck já derrotado> }
const escolhaDeDeck = {};  // { npcId: nome } — qual deck o jogador selecionou
let listaAberta = false;   // o seletor "▾" do popup está aberto?
let noPainel = null;       // de qual adversário é o popup aberto agora (ou null)

/** Os adversários de uma campanha, na ordem da trilha. */
function daCampanha(nome) {
  // NPC sem campanha está em standby (21/12/2026): não entra em trilha nenhuma.
  const dela = npcsDoJogo().filter((n) => n.campaign && n.campaign === nome);
  return ordenarCampanha(dela, ordemPublicada[nome]);
}

// ------------------------------------------------------------------ popup
/**
 * Abre o popup de um adversário. O seletor de deck ("▾") começa FECHADO a cada
 * adversário novo — aberto, ele empurraria a carta para baixo antes de a pessoa
 * ver de quem é o popup —, mas continua como estava quando é o mesmo.
 */
function abrirAdversario(npc) {
  if (noPainel !== npc) listaAberta = false;
  mostrarPainel(npc);
  $('adv-back').classList.add('show');
  // O foco vai para o popup: é o que deixa o Esc e o Tab trabalharem nele, e
  // não no quadro que ficou atrás do vidro.
  $('pn-duelar')?.focus({ preventScroll: true });
}

function fecharAdversario() {
  $('adv-back').classList.remove('show');
  listaAberta = false;
  noPainel = null;
}

/** Escapa texto de quem edita — a dificuldade é campo livre e vai para innerHTML. */
const esc = (s) => String(s ?? '').replace(/[&<>"]/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * Os decks do adversário, na ordem da cadeia e com o cadeado resolvido.
 * Um deck só destranca depois que o deck que aponta para ele cai (`#libera`).
 */
function decksDo(npc) {
  return decksLiberados(getNpcDecks(npc.id), deckVencido[npc.id] ?? new Set());
}

/** O deck que o painel mostra: o escolhido no seletor, ou o primeiro liberado. */
function deckAtual(npc) {
  const lista = decksDo(npc);
  if (!lista.length) return null;

  const querido = escolhaDeDeck[npc.id];
  const achado = querido ? lista.find((x) => x.deck.name === querido && x.aberto) : null;
  if (achado) return achado.deck;

  // Sem escolha (ou escolha que trancou de novo): o primeiro ABERTO da cadeia.
  // O deck ativo do NPC entra só como desempate — ele é a preferência do admin
  // para quem chega pelo caminho curto, e não pode furar o cadeado.
  const ativo = getNpcActiveDeck(npc.id);
  const ativoAberto = ativo ? lista.find((x) => x.deck.name === ativo.name && x.aberto) : null;
  return (ativoAberto ?? lista.find((x) => x.aberto) ?? lista[0]).deck;
}

function mostrarPainel(npc) {
  const p = $('painel');
  noPainel = npc;
  const lista = decksDo(npc);
  const deck = deckAtual(npc);
  const cover = deck?.coverId ?? deck?.signatureId ?? npc.signatureId;
  const temDeck = deck && deck.deck && deck.deck.main.length > 0;
  const cfg = dropsDoDeck(drops, npc.id, deck?.name);
  const venceu = vencidos.has(npc.id);
  const venceuEste = (deckVencido[npc.id] ?? new Set()).has(deck?.name);
  // O "▾" só faz sentido com mais de um deck: com um só ele abriria uma lista
  // de um item e prometeria uma escolha que não existe.
  const temEscolha = lista.length > 1;

  p.innerHTML =
    `<div class="titulo${temEscolha ? ' com-seletor' : ''}" ${temEscolha ? 'id="pn-titulo" tabindex="0" role="button"' : ''}>`
      + `<span class="nm">${esc(deck?.name ?? '(sem deck)')}</span>`
      + (temEscolha ? `<span class="seta">${listaAberta ? '▴' : '▾'}</span>` : '')
      + `<span class="adv">${esc(npc.name)}</span>`
      + (deck?.dificuldade ? `<span class="dif">${esc(deck.dificuldade)}</span>` : '')
    + '</div>'
    + (listaAberta && temEscolha ? listaDeDecks(npc, lista, deck) : '')
    + `<div class="arte" style="${cover ? `background-image:url('${ART(cover)}')` : ''}"></div>`
    + '<div class="info">'
      + `<span>tema: <b>${esc(npc.theme ?? '—')}</b></span>`
      + `<span>cartas no deck: <b>${temDeck ? deck.deck.main.length : 0}</b></span>`
      + `<span>recompensa: <b>${npc.rewardDp ?? deck?.rewardDp ?? 100} DP</b></span>`
      + (cfg
          ? `<span>drop: <b>${cfg.quantidade} carta(s)</b> de um pool de ${totalDoPool(cfg.pool)}</span>`
          : '<span>drop: a carta de assinatura</span>')
      + (npcLevel(npc) === 'avancado'
          ? '<span class="aviso">▲ avançado — lê a sua mão</span>' : '')
      + (venceuEste ? '<span style="color:var(--green,#3fd68a)">✔ este deck já foi vencido</span>'
         : venceu ? '<span style="color:var(--green,#3fd68a)">✔ adversário já vencido</span>' : '')
      + placarDe(npc)
    + '</div>'
    + '<button class="sug-faixa" id="pn-sug" type="button" hidden></button>'
    + '<div class="acoes">'
      + `<button class="btn-primary" id="pn-duelar" ${temDeck ? '' : 'disabled'}>`
        + (temDeck ? 'duelar' : 'sem deck (monte na Área de Teste)')
      + '</button>'
      + `<button id="pn-drops" ${cfg ? '' : 'disabled'}>visualizar lista de drops</button>`
      + '<button id="pn-fechar">fechar</button>'
    + '</div>';

  if (temEscolha) {
    const abre = () => { listaAberta = !listaAberta; mostrarPainel(npc); };
    $('pn-titulo').onclick = abre;
    $('pn-titulo').onkeydown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abre(); }
    };
    for (const b of p.querySelectorAll('[data-deck]')) {
      b.onclick = () => {
        if (b.dataset.trancado === '1') return void toast('vença o deck anterior para liberar este');
        escolhaDeDeck[npc.id] = b.dataset.deck;
        listaAberta = false;
        mostrarPainel(npc);
      };
    }
  }

  $('pn-duelar').onclick = () => {
    if (!temDeck) return;
    duelarCom(npc, deck);
  };
  $('pn-drops').onclick = () => abrirDrops(npc, cfg, deck?.name);
  pintarFaixa();
  $('pn-fechar').onclick = fecharAdversario;
}

// ---------------------------------------------------------------- a porta do deck

/**
 * O que a porta do deck precisa, carregado em segundo plano desde a entrada
 * na Trilha: os decks do BANCO, a banlist e a lista publicadas, e se quem
 * joga é admin (dispensado da lista, como no servidor).
 */
let preparoDoDeck = null;
function prepararDeck() {
  preparoDoDeck ??= (async () => {
    await Promise.allSettled([hydrateDecks(), hydrateBanlist(), hydrateCardLists()]);
    const p = await perfilAtual().catch(() => null);
    return { livre: !!p?.admin };
  })();
  return preparoDoDeck;
}

const foraDe = (deck, livre) => (livre || !db) ? []
  : foraDaLista([...deck.main, ...deck.extra], getCardList(getBanlist()?.listId), (id) => db.brief(id));

function indiceDoAtivo() {
  const i = getActiveIndex();
  return listDecks()[i] ? i : 0;
}

/**
 * DUELAR: o deck em uso é conferido AQUI, antes de o campo ser chamado
 * (16/12/2026 — o dono ficou 5 min na tela do duelo achando que era o
 * servidor). Em regra, abre o duelo como sempre; fora dela, o popup
 * (`deckinvalido.js`). O duelo confere de novo na porta dele, e quem tranca é
 * o servidor.
 *
 * O nome do deck do ADVERSÁRIO viaja na URL e daí para o banco: é ele que
 * decide de que pool o drop sai e qual deck a vitória destranca.
 */
async function duelarCom(npc, deckNpc) {
  const url = `duel.html?npc=${encodeURIComponent(npc.id)}&deck=${encodeURIComponent(deckNpc.name)}`;
  const { livre } = await prepararDeck();
  const meu = getActiveDeck();
  // Sem deck nenhum o duelo já diz o que fazer.
  const ps = meu ? problemasDoDeck(meu, { banlist: getBanlist(), fora: foraDe(meu, livre), nomeDe: nameOf }) : [];
  if (!ps.length) { location.href = url; return; }
  const abrir = () => abrirDeckInvalido({
    nomeDoDeck: meu.name, problemas: ps, nomeDe: nameOf, arte: ART_P,
    aoAjustar: () => { location.href = `deck.html?owned=1&deck=${indiceDoAtivo()}&marcar=1`; },
    // "Duelar com outro deck": a grade do Meus Decks. Escolher um bom o torna
    // o deck EM USO (o mesmo "usar" do Meus Decks) e abre o duelo.
    aoOutroDeck: () => abrirSeletorDeDecks({
      decks: listDecks().map((d, i) => ({
        ...resumoDoDeck(d, { banlist: getBanlist(), nomeDe: nameOf, ativo: i === indiceDoAtivo(), fora: foraDe(d, livre) }),
        arte: ART_P, arteGrande: ART_G,
      })),
      aoEscolher: (i) => { setActiveIndex(i); location.href = url; },
      aoRecusado: (r) => toast(`${r.nome}: ${r.motivo}`),
      aoFechar: abrir,
    }),
    // O X volta para o popup do adversário: ninguém vai parar no campo.
    aoFechar: () => {},
  });
  abrir();
}

/**
 * A lista do seletor. Cada deck mostra o rótulo de dificuldade e, quando
 * trancado, o cadeado — sem revelar o pool nem o tamanho, pela mesma razão do
 * quadro trancado na trilha: entregaria de graça o que ainda não foi ganho.
 */
function listaDeDecks(npc, lista, atual) {
  const linhas = lista.map(({ deck, aberto }) => {
    const eu = deck.name === atual?.name;
    const ganho = (deckVencido[npc.id] ?? new Set()).has(deck.name);
    return `<button class="deck-op${eu ? ' atual' : ''}${aberto ? '' : ' trancado'}"`
      + ` data-deck="${esc(deck.name)}" data-trancado="${aberto ? '0' : '1'}">`
      + `<span class="nm">${aberto ? esc(deck.name) : '🔒 ' + esc(deck.name)}</span>`
      + (deck.dificuldade ? `<span class="dif">${esc(deck.dificuldade)}</span>` : '')
      + (ganho ? '<span class="ok">✔</span>' : '')
      + '</button>';
  }).join('');
  return `<div class="deck-lista">${linhas}</div>`;
}

// ------------------------------------------------------------- lista de drops
/**
 * A lista de drops com a CHANCE de cada raridade e o que já caiu.
 *
 * A chance sai de `chancesDe`, a mesma conta que o servidor usa para sortear —
 * renormalizada entre as gavetas que têm carta. Repetir o número aqui à mão
 * seria prometer na tela o que o sorteio não cumpre.
 *
 * "Já dropamos" é lido da COLEÇÃO: uma carta que você tem pode ter vindo de um
 * booster, e ainda assim marcá-la é o que o jogador quer saber ("falta esta").
 */
function abrirDrops(npc, cfg, nomeDoDeck) {
  if (!cfg) return;
  // O pool e' do DECK, entao o titulo diz de qual — dois decks do mesmo
  // adversario largam coisas diferentes, e so' "Drops — Para & Dox" mentiria
  // sobre qual lista esta' na tela.
  $('drops-titulo').textContent = nomeDoDeck
    ? `Drops — ${npc.name} · ${nomeDoDeck}` : `Drops — ${npc.name}`;

  // As gavetas sao as MESMAS da Loja (`gavetas.js`): a pergunta do jogador e'
  // a mesma nos dois lugares, e duas copias da caixa divergiriam calado.
  const resumo = renderGavetas($('drops-corpo'), cfg.pool, {
    nomeDe: nameOf,
    arte: ART_P,
    chances: chancesDe(cfg.pool),
  });

  $('drops-sub').innerHTML =
    `${cfg.quantidade} carta(s) por vitória, sorteadas de um pool de ${totalDoPool(cfg.pool)}. `
    + 'A raridade é sorteada primeiro (pelas chances abaixo), a carta depois. '
    + '<b style="color:var(--green,#3fd68a)">✔</b> = já está na sua Coleção — '
    + fraseDaColecao(resumo);

  $('drops-back').classList.add('show');
}

// ----------------------------------------------------------- cards sugeridos
/**
 * Raridade, Loja e Decks Estruturais vêm em segundo plano: a trilha não espera
 * por eles. O popup aberto antes disso já mostra as cartas (a curadoria mora no
 * código), e a faixa se refaz quando o resto chega.
 */
let raridades = null;
let naLoja = { boosters: [], estruturais: [] };
const RARIDADE = { N: 'Normal', R: 'Rara', SR: 'Super Rara', UR: 'Ultra Rara' };

async function prepararSugestoes() {
  const [rar, , est, , nivel] = await Promise.all([
    carregarRaridades(), hydrateBoosters().catch(() => false), listarEstruturais().catch(() => []),
    prepararDeck(),   // a banlist: é ela que diz quantas cópias cabem
    nivelDaConta(),
  ]);
  raridades = rar;
  // O "onde pegar" só cita booster que JÁ abre para esta conta (21/12/2026, o dono:
  // "remove menção a booster futuros"): mandar quem está no nível 1 a um booster de
  // nível 20 é apontar para uma caixa trancada na Loja (`nivelDoBooster`, 0090).
  naLoja = { boosters: listShopBoosters().filter((b) => nivelDoBooster(b) <= nivel), estruturais: est };
  if (noPainel) pintarFaixa();
}

/** O nível da conta (`perfis.nivel`, 0089), como a Loja lê. Sem conta ou sem rede, 1. */
async function nivelDaConta() {
  const conta = await contaAtual().catch(() => null);
  if (!conta?.id) return 1;
  const r = await req(`perfis?select=nivel&id=eq.${encodeURIComponent(conta.id)}`).catch(() => ({ ok: false }));
  const n = Number(r.ok ? r.dados?.[0]?.nivel : NaN);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

/** As sugestões contra o deck que o popup mostra, com os dados vivos por cima. */
function sugestoesDo(npc) {
  const limites = getBanlist()?.cardLimits ?? {};
  // Quem está liberado em CADA campanha: só esse adversário ganha nome no
  // "onde pegar" — o trancado é "???" na trilha, e continua sendo aqui.
  const npcs = campanhas.flatMap((nome) => {
    const lista = daCampanha(nome);
    const abertos = liberados(lista, vencidos);
    return lista.map((n, i) => ({ id: n.id, name: n.name, aberto: abertos[i] }));
  });
  return montarSugestoes(npc.id, deckAtual(npc)?.name, {
    raridades, tenho: ownedCount,
    publicadas: npc.sugestoes,   // as do NPC Builder (sem o campo, valem as do código)
    limiteDe: (id) => Math.min(3, Number(limites[String(id)] ?? 3)),
    fontes: { ...naLoja, drops, npcs },
  });
}

function pintarFaixa() {
  const faixa = $('pn-sug');
  if (!faixa || !noPainel) return;
  const lista = sugestoesDo(noPainel);
  faixa.hidden = !lista.length;
  faixa.innerHTML = '<span class="cab">Cards sugeridos <u>ver por quê</u></span>'
    + lista.map((s) => `<span class="linha-sug"><img src="${ART_P(s.id)}" alt="">x${s.copias} ${esc(nameOf(s.id))}</span>`).join('');
  const npc = noPainel;
  faixa.onclick = () => abrirSugestoes(npc);
}

const raridadeDe = (s) => (s.raridade ? RARIDADE[s.raridade] : '');
/** "Rara · você já tem 3" — o verde só quando já dá para montar o que se sugere. */
function metaDa(s) {
  const posse = s.tenho >= s.copias ? `<span class="tem">você já tem ${s.tenho}</span>`
    : s.tenho ? `você tem ${s.tenho}` : 'você ainda não tem';
  return [raridadeDe(s), posse].filter(Boolean).join(' · ');
}

function abrirSugestoes(npc) {
  const lista = sugestoesDo(npc);
  if (!lista.length) return;
  $('sug-sub').textContent = `Para vencer o deck ${deckAtual(npc)?.name ?? ''}, de ${npc.name}. Toque numa carta para ler o efeito.`;
  $('sug-corpo').innerHTML = lista.map((s) => {
    const mais = s.onde.length - 3;
    return '<section class="sug"><div class="alto">'
      + `<button type="button" data-carta="${s.id}" aria-label="ler ${esc(nameOf(s.id))}"><img src="${ART(s.id)}" alt=""></button>`
      + `<div><h3>x${s.copias} ${esc(nameOf(s.id))}</h3><div class="meta">${metaDa(s)}</div><p>${esc(s.porque)}</p>`
      + (s.onde.length ? `<div class="onde">Onde pegar: <b>${esc(s.onde.slice(0, 3).join(', '))}</b>${mais > 0 ? ` e mais ${mais}` : ''}</div>` : '')
      + '</div></div>'
      + (s.parecidas.length ? '<h4>Também servem</h4><div class="par">' + s.parecidas.map((p) =>
        `<button type="button" data-carta="${p.id}"><img src="${ART_P(p.id)}" alt=""><span><span class="nm">${esc(nameOf(p.id))}</span>`
        + `<span class="nota">${esc(p.porque)}</span>`
        + `<span class="de">${esc([raridadeDe(p), p.onde[0], p.tenho ? `você tem ${p.tenho}` : ''].filter(Boolean).join(' · '))}</span></span></button>`).join('') + '</div>' : '')
      + '</section>';
  }).join('');
  for (const b of $('sug-corpo').querySelectorAll('[data-carta]')) {
    b.onclick = () => showCardDetail(b.dataset.carta, { enxuto: true });
  }
  $('sug-back').classList.add('show');
  $('sug-back').firstElementChild.scrollTop = 0;
}

// ------------------------------------------------------------------ trilha

/**
 * **As medidas do desenho, lidas do CSS.**
 *
 * `--no` e `--gap` são declarados em `.trilha` (ver `web/trilha.html`) e valem
 * para o quadro, para o vão entre linhas e para o comprimento dos dois
 * conectores. Ter uma cópia deles aqui seria um segundo lugar para o mesmo
 * número — e o dia em que só um mudasse, o traço passaria a parar antes (ou
 * depois) do quadro seguinte, sem erro nenhum.
 */
function medidas() {
  const cs = getComputedStyle($('trilha'));
  return {
    quadro: parseFloat(cs.getPropertyValue('--no')),
    vao: parseFloat(cs.getPropertyValue('--gap')),
  };
}

/** Quantos quadros cabem por linha AGORA (ver `serpentina.js`). */
function porLinha() {
  const { quadro, vao } = medidas();
  return quantosCabem($('trilha').clientWidth, quadro, vao);
}

/**
 * Quantas colunas a trilha na tela foi desenhada com. Impede o
 * `ResizeObserver` de redesenhar a cada pixel de arrasto da janela, e impede a
 * RECURSÃO: redesenhar mexe no conteúdo da trilha, o observador acorda de novo,
 * e sem esta comparação ele se chamaria para sempre.
 *
 * **O que ela NÃO impede é o aviso do navegador** — e essa distinção custou uma
 * tela travada. Mexer no layout DENTRO da entrega de um `ResizeObserver` deixa
 * notificações pendentes no fim do quadro, e o navegador dispara
 * *"ResizeObserver loop completed with undelivered notifications"*. Ele é
 * benigno (a segunda volta simplesmente não acontece, por causa desta variável),
 * mas chega como um `ErrorEvent` na `window` — e o `bootguard` o lia como uma
 * falha de boot e punha a faixa vermelha por cima do jogo. Por isso o redesenho
 * saiu de dentro da entrega: ver `agendarRedesenho`.
 */
let colsDesenhadas = 0;

function render() {
  const nome = campanhas[iCampanha] ?? '—';
  $('camp-nome').textContent = nome;
  $('camp-ant').disabled = campanhas.length < 2;
  $('camp-prox').disabled = campanhas.length < 2;

  const lista = daCampanha(nome);
  // Quantos desta campanha já caíram — a frase e a barra da placa (a barra é
  // do celular, `grafite-telas.css`, e lê `--feito`).
  const feitos = lista.filter((n) => vencidos.has(n.id)).length;
  $('camp-conta').textContent = (campanhas.length > 1 ? `Campanha ${iCampanha + 1} de ${campanhas.length} · ` : '')
    + (lista.length ? `${feitos} de ${lista.length} vencidos` : '');
  $('camp-conta').parentElement.style.setProperty('--feito', `${lista.length ? Math.round((feitos / lista.length) * 100) : 0}%`);
  const abertos = liberados(lista, vencidos);
  const trilha = $('trilha');
  trilha.replaceChildren();

  if (!lista.length) {
    trilha.innerHTML = '<div style="color:var(--dim);font-size:12px">'
      + (campanhas.length
        ? 'Esta campanha ainda não tem adversário. Crie um na Área de Teste e dê a ele esta campanha.'
        : 'Nenhuma campanha por enquanto.')
      + '</div>';
    return;
  }

  // Medido com a trilha JÁ VAZIA (o `replaceChildren` acima): com os quadros
  // dentro, uma linha que transbordasse entraria na conta da largura e a
  // medição seguinte devolveria um número menor que o anterior, a cada vez.
  const cols = porLinha();
  colsDesenhadas = cols;
  trilha.style.setProperty('--cols', String(cols));

  for (let inicio = 0; inicio < lista.length; inicio += cols) {
    const fatia = lista.slice(inicio, inicio + cols);
    const linha = document.createElement('div');
    // Serpentina: as linhas ímpares correm ao contrário, e o caminho fecha.
    linha.className = 'linha' + ((inicio / cols) % 2 ? ' invertida' : '');

    fatia.forEach((npc, k) => {
      const i = inicio + k;
      const aberto = abertos[i];
      const venceu = vencidos.has(npc.id);
      const deck = aberto ? getNpcActiveDeck(npc.id) : null;
      const cover = deck?.coverId ?? deck?.signatureId ?? npc.signatureId;

      const no = document.createElement('div');
      no.className = 'no ' + (aberto ? (venceu ? 'aberto vencido' : 'aberto') : 'trancado');
      // O conector: para o lado enquanto houver próximo NA LINHA, para baixo no
      // último de cada linha que ainda tem trilha embaixo.
      if (i < lista.length - 1) no.classList.add(k < fatia.length - 1 ? 'liga-lado' : 'liga-baixo');
      if (aberto && cover) no.style.backgroundImage = `url('${ART(cover)}')`;
      no.innerHTML = (aberto ? '' : '<span class="cadeado">🔒</span>')
        + (venceu ? '<span class="selo">✔</span>' : '')
        // O próximo a enfrentar: o selo só aparece no celular (`grafite-telas.css`).
        + (aberto && !venceu ? '<span class="prox">Próximo</span>' : '')
        + `<span class="rotulo">${aberto ? npc.name : '???'}</span>`;

      if (aberto) {
        // Tocar (ou clicar) ABRE o popup. Não há mais nada no passar do mouse:
        // no celular ele não existe, e no PC um painel que abria e fechava
        // conforme o mouse cruzava a trilha precisava de um clique para
        // "fixar" antes de alcançar o [duelar].
        no.tabIndex = 0;
        no.setAttribute('role', 'button');
        no.onclick = () => abrirAdversario(npc);
        no.onkeydown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirAdversario(npc); }
        };
      } else {
        no.onclick = () => toast('vença o adversário anterior para liberar este');
      }
      linha.append(no);
    });
    trilha.append(linha);
  }
}

// ------------------------------------------------------------------ boot
if (!(await requireLogin())) throw new Error('sem sessão');
prepararDeck();

$('btn-home').onclick = () => { location.href = 'modos.html'; };
$('drops-fechar').onclick = () => $('drops-back').classList.remove('show');
$('drops-back').onclick = (e) => { if (e.target === $('drops-back')) $('drops-back').classList.remove('show'); };
$('sug-fechar').onclick = () => $('sug-back').classList.remove('show');
$('sug-back').onclick = (e) => { if (e.target === $('sug-back')) $('sug-back').classList.remove('show'); };
$('camp-ant').onclick = () => { iCampanha = (iCampanha - 1 + campanhas.length) % campanhas.length; render(); };
$('camp-prox').onclick = () => { iCampanha = (iCampanha + 1) % campanhas.length; render(); };
// Tocar FORA do popup o fecha (o vidro escuro em volta dele).
$('adv-back').onclick = (e) => { if (e.target === $('adv-back')) fecharAdversario(); };
// Esc fecha a camada de CIMA, uma por vez: a lista de drops abre por cima do
// popup, e fechá-la tem de devolver o popup — não levar os dois juntos.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // A carta ampliada é um <dialog>, e quem a fecha no Esc é o navegador.
  if (document.querySelector('dialog[open]')) return;
  if ($('sug-back').classList.contains('show')) return void $('sug-back').classList.remove('show');
  if ($('drops-back').classList.contains('show')) $('drops-back').classList.remove('show');
  else if ($('adv-back').classList.contains('show')) fecharAdversario();
});

/**
 * **A serpentina se refaz sozinha quando o espaço muda.**
 *
 * Quantos quadros cabem por linha é uma conta sobre a largura, e a largura muda
 * por três caminhos: redimensionar a janela, mudar o zoom do navegador e a
 * barra de rolagem aparecendo quando a trilha cresce. Um `resize` de `window`
 * pega só o primeiro; o `ResizeObserver` olha o elemento e pega os três.
 *
 * **O redesenho acontece FORA da entrega do observador**, num
 * `requestAnimationFrame`. Não é otimização: mexer no layout dentro da entrega
 * deixa notificações pendentes no fim do quadro, e o navegador dispara
 * *"ResizeObserver loop completed with undelivered notifications"* — que chega
 * como erro de `window` e fazia o `bootguard` cobrir o jogo com a faixa
 * vermelha de "esta tela nao terminou de abrir". O quadro seguinte é fora da
 * entrega, e aí não sobra notificação nenhuma.
 *
 * Só redesenha quando o NÚMERO DE COLUNAS muda — arrastar a borda da janela
 * dispara dezenas de eventos por segundo, e refazer a trilha em todos custaria
 * caro para nada.
 *
 * O popup aberto sobrevive ao redesenho sem ajuda: ele mora FORA da trilha
 * (`#adv-back`), e `render()` só refaz os quadros. Girar o celular com o popup
 * aberto não o fecha.
 */
let redesenhoAgendado = 0;
function agendarRedesenho() {
  if (redesenhoAgendado) return;          // já há um quadro a caminho
  redesenhoAgendado = requestAnimationFrame(() => {
    redesenhoAgendado = 0;
    if (porLinha() === colsDesenhadas) return;
    render();
  });
}

try { db = await YgoDB.load('../ygo-data/data', { full: false }); } catch { /* sem arte/nome */ }
await registrarCartasDoBuilder(db, { arte: customArt });
configureCardDetail({ db, artOf: (id) => customArt.get(Number(id)) });

/**
 * O carregamento morria CALADO. Este bloco é `await`-atrás-de-`await` num
 * módulo com top-level await: qualquer rejeição aborta o módulo inteiro, e o
 * `render()` no fim nunca roda. O que o jogador vê é a moldura estática da
 * página — barra de campanha em "—", trilha vazia — que é indistinguível de
 * "esta campanha não tem adversário". Nenhum aviso, nenhum toast: a mesma
 * classe de falha silenciosa que o `pushFile` tinha ao publicar.
 *
 * Agora a falha aparece NA TELA, com a etapa em que caiu — sem isso, quem
 * relata "não aparece nada" não tem o que contar, e quem investiga não tem
 * onde olhar.
 */
/**
 * O retrospecto contra este adversário: quantas vezes venci e perdi.
 *
 * Some quando nunca houve duelo — um "0 × 0" antes do primeiro confronto é
 * ruído, e a trilha já diz que o quadro está liberado.
 *
 * As vitórias NÃO precisam ser consecutivas: é o total, que é o número que o
 * jogador reconhece ("já ganhei 7 do Weevil"). Um contador de sequência
 * zeraria numa derrota e apagaria o histórico de quem está treinando.
 */
function placarDe(npc) {
  const p = placar?.[npc.id];
  const v = Number(p?.vitorias ?? 0);
  const d = Number(p?.derrotas ?? 0);
  if (!v && !d) return '';
  return `<span class="placar">retrospecto: <b>${v}</b> vitória${v === 1 ? '' : 's'}`
       + (d ? ` · <i>${d} derrota${d === 1 ? '' : 's'}</i>` : '')
       + '</span>';
}

async function carregar() {
  await hydrateWallet();
  $('dp').textContent = `${getDP()} DP`;

  await hydrateCustomNpcs();
  await loadNpcDecks();
  let ordem;
  // Tudo de uma vez: são leituras independentes, e em série somariam os
  // tempos de ida e volta antes de a trilha aparecer.
  [vencidos, drops, ordem, deckVencido, placar] = await Promise.all([
    npcsVencidos(), carregarDrops(), pullFile('npc-trilha'), decksVencidos(),
    vitoriasPorNpc(),
  ]);
  ordemPublicada = (ordem && typeof ordem === 'object') ? ordem : {};

  // Só as campanhas de verdade: NPC sem campanha está em standby (21/12/2026) —
  // até então ele virava uma trilha "Sem campanha", jogável.
  campanhas = trilhas(npcsDoJogo()).map((tr) => tr.nome);
  // A tela Jogar abre direto na campanha da placa (`?campanha=`). Nome que não
  // existe mais cai na primeira, como sempre foi.
  iCampanha = Math.max(0, campanhas.indexOf(new URLSearchParams(location.search).get('campanha')));

  render();
}

try {
  await carregar();
  prepararSugestoes().catch((e) => console.warn('[trilha] sugestões sem os dados da Loja:', e));
  /**
   * O observador entra **aqui**, e não lá em cima com os outros ouvintes: ele
   * dispara uma vez sozinha ao começar a observar, e naquele instante
   * `campanhas` ainda está vazia — o `render()` escreveria "Esta campanha ainda
   * não tem adversário" na tela, que é justamente a frase que o carregamento
   * bem-sucedido existe para nunca mostrar.
   *
   * E não vai no `catch`: com a trilha em estado de erro, um redimensionamento
   * apagaria a mensagem que diz onde o carregamento parou.
   */
  new ResizeObserver(agendarRedesenho).observe($('trilha'));
} catch (e) {
  console.error('[trilha] o carregamento falhou:', e);
  $('trilha').innerHTML =
    '<div style="color:var(--gold);font-size:12px;line-height:1.7;max-width:52ch">'
    + '<b>Não consegui carregar a trilha.</b><br>'
    + 'Isto não é "campanha vazia" — o carregamento parou no meio, então nenhum '
    + 'adversário chegou a ser desenhado.<br><br>'
    + `<span style="color:var(--dim)">${String(e?.message || e).replace(/[<>]/g, '')}</span><br><br>`
    + '<span style="color:var(--dim)">Quase sempre é a conexão com o servidor de '
    + 'conteúdo. Tente de novo; se insistir, veja o console (F12).</span>'
    + '</div>';
  toast('não consegui carregar a trilha');
}

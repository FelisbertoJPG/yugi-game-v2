/**
 * Loja — boosters e Decks Estruturais comprados com DP. Os boosters aqui são os
 * que foram marcados com "inserir na Loja" no Booster Builder; os estruturais,
 * os com "na loja" no editor do Deck Estrutural.
 *
 * **Três telas, um arquivo** (11/12/2026). A Loja era uma página só, com os
 * cards grandes dos boosters e, lá embaixo, os dos estruturais. Hoje ela abre
 * na PORTA — dois botões, [Booster Packs] e [Decks Estruturais] — e cada um leva
 * à sua tela (`loja.html?secao=…`, lido por `secaoDaUrl`). As duas telas usam a
 * grade de caixas de Meus Decks (`css/vitrine.css`): tocar numa caixa abre o
 * popup, com **[ver lista de cards][abrir][abrir 10]** no booster e **[ver lista
 * de cards][comprar]** no estrutural. O que a caixa e o popup dizem (as
 * garantidas, o selo, o "faltam N DP") sai de `vitrineloja.js`, sem DOM e com
 * teste — as duas pontas leem a mesma conta.
 */
import { YgoDB } from '../../ygo-data/src/ygodb.js';
import {
  listShopBoosters, boosterSize, hydrateBoosters, rarityIndex,
  chancesDoPacote, DEFAULT_PRICE, PACK_SIZE, PITY_EVERY, UR_PITY_PACKS,
} from './boosters.js';
import { renderGavetas, fraseDaColecao } from './gavetas.js';
import { wireLongPress, injectHoldStyles, HOLD_MS } from './interact.js';
import { configureCardDetail, showCardDetail } from './carddetail.js';
import { hydrateBanlist, getBanlist } from './banlist.js';
import { selosDaBanlist, textoDaBanlist } from './selobanlist.js';
import { montarRevelacao } from './revelacao.js';
import { listCustom } from './customcards.js';
import { registrarCartasDoBuilder } from './cartasdobuilder.js';
import { ehIdDoBuilder } from './cardbuilder.js';
import {
  getDP, getPity, hydrateWallet, abrirPacote, getUrPity, ownedIds, comprarItem, comprarNaMesa,
} from './wallet.js';
import { req } from './supabase.js';
import { meusItens } from './itens.js';
import { animacaoDoItem, TITULO } from './efeitosduelo.js';
import { montarPrevia } from './previaefeito.js';
import { ligarSom, tocar } from './sons.js';
import { rasgarPacote, viradasComSom, marcarVersoRaro } from './efeitostela.js';
import { requireLogin } from './auth.js';
import {
  listarEstruturais, jaComprados, comprarEstrutural,
} from './estruturais.js';
import { deYdk, gavetasDoDeck, totalDoDeck } from './ydk.js';
import {
  secaoDaUrl, estadoDoBooster, seloDoBooster, garantiasHtml,
  estadoDoEstrutural, faltaDeDp, animacoesNaLoja,
} from './vitrineloja.js';

const priceOf = (b) => (Number.isFinite(b.price) ? b.price : DEFAULT_PRICE);
// O tamanho do pacote vem do modulo, nao de um "5" escrito na frase.
const PACK_SIZE_TXT = String(PACK_SIZE);
const pityKey = (b) => b.name;   // identidade do booster para o contador "a cada 10"

/** Qual das telas: `'boosters'`, `'estruturais'`, `'animacoes'` ou `null` (a porta). */
const SECAO = secaoDaUrl(location.search);

const $ = (id) => document.getElementById(id);

const customArt = new Map();
function ART(id, small = false) {
  const a = customArt.get(Number(id));
  if (a) return a;
  return `https://images.ygoprodeck.com/images/cards${small ? '_small' : ''}/${id}.jpg`;
}

let db = null;
const nameOf = (id) => db?.brief(id)?.name ?? String(id);

/**
 * **Segurar para ler a carta** — o mesmo gesto do Deck Builder, com o mesmo
 * anel de progresso (`wireLongPress`) e a MESMA janela (`showCardDetail`).
 *
 * Vale nos DOIS lugares onde a Loja mostra carta: o "ver lista de cards" de um
 * conteúdo e o pacote recém-aberto. É onde a informação decide a compra e a
 * miniatura não cabe: 68px de arte e o nome em 9px não dizem o que a carta
 * FAZ, e quem não a reconhece pelo desenho estava comprando às cegas.
 *
 * As duas funções vão de fora para `gavetas.js` e `revelacao.js` porque os
 * módulos são compartilhados com a Trilha e com o fim de duelo — quem carrega
 * o banco de cartas é a tela, não eles.
 */
const ampliar = (id) => showCardDetail(id);
const ligarGesto = (el, acao) => wireLongPress(el, HOLD_MS, acao);

let toastTimer;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

function renderDP() {
  $('dp').textContent = `${getDP()} DP`;
}

const contagem = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

let lastBought = null;   // último booster aberto (para "abrir outro")

/**
 * **A banlist em vigor, para o selo das cartas.**
 *
 * Ao contrário do Deck Builder — onde a banlist só vale com a Lista 1 marcada —
 * aqui ela vale SEMPRE: a lista publicada é a que `salvar_deck` usa no
 * servidor, então uma carta Limitada é limitada para quem está comprando,
 * marcada ou não.
 *
 * É `null` até a hidratação terminar, e `selobanlist.js` trata `null` como
 * "sem regra": sem rede, as cartas aparecem como apareciam antes. Prometer um
 * selo que não veio seria pior que não mostrar nenhum.
 */
let banlist = null;

// ------------------------------------------------------------ as caixas
/**
 * A arte SEM a moldura (a do ygoprodeck recortada), para o pacote da grade e o
 * alto do popup no celular (`grafite-telas.css`, que lê `--arte`). A miniatura
 * esticada ali sairia borrada. A do Card Builder só existe inteira.
 */
const ARTE_RECORTADA = (id) => customArt.get(Number(id))
  ?? `https://images.ygoprodeck.com/images/cards_cropped/${id}.jpg`;

function pintarCapa(el, capa) {
  el.classList.toggle('vazia', !capa);
  el.style.backgroundImage = capa ? `url('${ART(capa, true)}')` : '';
  el.style.setProperty('--arte', capa ? `url('${ARTE_RECORTADA(capa)}')` : 'none');
}

/** Uma caixa da grade. Nome e preço por `textContent`: nome é texto de quem publicou. */
function caixa({ capa, nome, linha, linhaClasse = '', selo = null, classe = '' }) {
  const el = document.createElement('button');
  el.className = `caixa${classe ? ` ${classe}` : ''}`;
  el.innerHTML = '<span class="capa"></span><span class="nome"></span><span class="preco"></span>'
    + (selo ? `<span class="selo ${selo.classe}"></span>` : '');
  el.querySelector('.nome').textContent = nome;
  const preco = el.querySelector('.preco');
  preco.textContent = linha;
  if (linhaClasse) preco.classList.add(linhaClasse);
  if (selo) el.querySelector('.selo').textContent = selo.texto;
  el.title = nome;
  pintarCapa(el.querySelector('.capa'), capa);
  return el;
}

function vazio(texto) {
  return Object.assign(document.createElement('div'), { className: 'vazio', innerHTML: texto });
}

/** O estado de um booster AGORA — saldo e contadores lidos na hora. */
function estadoDe(b) {
  return estadoDoBooster(b, {
    dp: getDP(),
    preco: priceOf(b),
    abertos: getPity(pityKey(b)),
    semUr: getUrPity(pityKey(b)),
    cada: PITY_EVERY,
    tetoUr: UR_PITY_PACKS,
  });
}

function renderShop() {
  const list = listShopBoosters();
  $('n-itens').textContent = contagem(list.length, 'booster', 'boosters');
  const frag = document.createDocumentFragment();
  for (const b of list) {
    const e = estadoDe(b);
    const el = caixa({ capa: b.coverId, nome: b.name, linha: `${e.preco} DP`, selo: seloDoBooster(e) });
    el.onclick = () => abrirPopup({ tipo: 'booster', b });
    frag.append(el);
  }
  if (!list.length) {
    frag.append(vazio('Nenhum booster na Loja ainda. Abra o <b>Booster Builder</b> '
      + '(Área de Teste), monte um booster e clique em <b>“inserir na Loja”</b>.'));
  }
  $('grade-boosters').replaceChildren(frag);
}

/**
 * Vitrine dos Decks Estruturais.
 *
 * Ao contrário do booster, aqui não há revelação: o servidor cobra, credita as
 * cartas na coleção, monta o deck e devolve o nome dele. O jogador sai da Loja
 * com o deck escolhível no PvP e no PvE, sem passar pelo Deck Builder.
 */
let estruturais = [];
let comprados = new Set();

async function carregarEstruturais() {
  [estruturais, comprados] = await Promise.all([
    listarEstruturais({ soLoja: true }),
    jaComprados(),
  ]);
}

function renderEstruturais() {
  $('n-itens').textContent = contagem(estruturais.length, 'deck', 'decks');
  const frag = document.createDocumentFragment();
  for (const d of estruturais) {
    const e = estadoDoEstrutural(d, { dp: getDP(), comprados });
    const el = caixa({
      capa: d.capa,
      nome: d.nome,
      linha: e.tem ? 'adquirido' : `${d.preco} DP`,
      linhaClasse: e.tem ? 'tem' : '',
      selo: e.tem ? { texto: '✓ SEU', classe: 'tem' } : null,
      classe: e.tem ? 'tem' : '',
    });
    el.onclick = () => abrirPopup({ tipo: 'estrutural', d });
    frag.append(el);
  }
  if (!estruturais.length) frag.append(vazio('Nenhum Deck Estrutural à venda ainda.'));
  $('grade-estruturais').replaceChildren(frag);
}

// ------------------------------------------------------------- as animações
let animacoes = [];
const carregarAnimacoes = async () => { animacoes = animacoesNaLoja(await meusItens(), animacaoDoItem); };
const semMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;

function renderAnimacoes() {
  $('n-itens').textContent = contagem(animacoes.length, 'animação', 'animações');
  const frag = document.createDocumentFragment(), palcos = [];
  for (const a of animacoes) {
    const tem = a.item.tenho;
    const el = caixa({
      nome: a.animacao.nome, linha: tem ? 'adquirida' : `${a.item.preco} DP`, linhaClasse: tem ? 'tem' : '',
      selo: tem ? { texto: '✓ SUA', classe: 'tem' } : null, classe: tem ? 'tem' : '',
    });
    el.title = `${TITULO[a.animacao.tipo]}: ${a.animacao.nome}`;
    palcos.push(montarPrevia(el.querySelector('.capa'), a.animacao.tipo, a.animacao.id));
    el.onclick = () => abrirPopup({ tipo: 'animacao', a });
    frag.append(el);
  }
  if (!animacoes.length) frag.append(vazio('Nenhuma animação à venda ainda.'));
  $('grade-animacoes').replaceChildren(frag);
  passear(palcos);
}

/** As caixas tocam uma de cada vez, sem som: a vitrine se mexe sem virar bagunça. */
let passeio = 0;
async function passear(palcos) {
  const eu = ++passeio;
  for (let i = 0; palcos.length && !semMovimento && eu === passeio; i = (i + 1) % palcos.length) {
    await new Promise((r) => setTimeout(r, 500));
    if (!document.hidden && !$('fundo').classList.contains('show')) await palcos[i]({ som: false });
  }
}

let tocarPrevia = () => {};
$('pp-previa').onclick = $('pp-tocar').onclick = () => tocarPrevia();
$('pp-comprar-animacao').onclick = async () => {
  if (noPopup?.tipo !== 'animacao') return;
  const { item, animacao } = noPopup.a;
  $('pp-comprar-animacao').disabled = true;
  const r = await comprarItem(item.id).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
  if (!r.ok) { toast(r.error); pintarPopup(); return; }
  toast(`"${animacao.nome}" é sua. Escolha no Deck Builder.`);
  item.tenho = true;
  renderDP();
  renderAnimacoes();
  pintarPopup();
};

// ------------------------------------------------------------- os itens da Mesa do Mestre
// Por DP, para a mochila da campanha aberta (migration 0073). Quem diz o preço e quem
// cobra é o servidor (`mesa_comprar_com_dp`, `conteudo/mesa.loja_dp`): aqui, a vitrine
// e o pedido. Sem popup: o primeiro toque escolhe, o segundo compra.
const ITENS_DA_MESA = {
  pocao: { nome: 'Poção de vida', faz: 'mais 8 de vida, no mapa ou na luta', svg: "<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><path d=\"M16 4h8v4l-1 1v5c5 2 9 6 9 12 0 7-5 11-12 11S8 33 8 26c0-6 4-10 9-12V9l-1-1z\" fill=\"#2a2e33\" stroke=\"#ece7db\" stroke-width=\"1.5\"/><path d=\"M10.2 25c.5-2.6 2.3-4.4 4.3-5h11c2 .6 3.8 2.4 4.3 5 .9 5.6-3.4 10-9.8 10s-10.7-4.4-9.8-10z\" fill=\"#c84a72\"/></svg>" },
  vigor: { nome: 'Poção de vigor', faz: 'a stamina cheia de uma vez', svg: "<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><path d=\"M16 4h8v4l-1 1v5c5 2 9 6 9 12 0 7-5 11-12 11S8 33 8 26c0-6 4-10 9-12V9l-1-1z\" fill=\"#2a2e33\" stroke=\"#ece7db\" stroke-width=\"1.5\"/><path d=\"M10.2 25c.5-2.6 2.3-4.4 4.3-5h11c2 .6 3.8 2.4 4.3 5 .9 5.6-3.4 10-9.8 10s-10.7-4.4-9.8-10z\" fill=\"#6fbf8e\"/></svg>" },
  reviver: { nome: 'Reviver', faz: 'levanta na hora um jogador caído', svg: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="11" r="6" fill="none" stroke="#e8c46a" stroke-width="3.5"/><path d="M20 17v19M12 23h16" stroke="#e8c46a" stroke-width="3.5"/></svg>' },
};
let mesa = { aberta: false, itens: {}, loja: [] }, escolhido = null;
async function carregarMesa() {
  const r = await req('rpc/mesa_estado', { method: 'POST', body: {} });
  const st = r.ok ? r.dados : null;
  mesa = { aberta: !!st?.campanha, itens: st?.campanha?.itens ?? {}, loja: Array.isArray(st?.cfg?.loja_dp) ? st.cfg.loja_dp : [] };
}
function renderMesa() {
  $('n-itens').textContent = contagem(mesa.loja.length, 'item', 'itens');
  const frag = document.createDocumentFragment();
  for (const o of mesa.loja) {
    const it = ITENS_DA_MESA[o.item] ?? { nome: o.item, faz: '', svg: '' }, vez = escolhido === o.item;
    const el = caixa({ nome: it.nome, linha: vez ? `toque de novo: ${o.preco} DP` : `${o.preco} DP · você tem ${mesa.itens[o.item] ?? 0}`,
      linhaClasse: vez ? 'confirma' : '', classe: 'item-mesa' });
    el.querySelector('.capa').innerHTML = it.svg;
    el.title = `${it.nome}: ${it.faz}`;
    el.onclick = () => comprarDaMesa(o);
    frag.append(el);
  }
  if (!mesa.loja.length) frag.append(vazio('Nenhum item da Mesa à venda ainda.'));
  $('grade-mesa').replaceChildren(frag);
  $('aviso-mesa').hidden = mesa.aberta;
}
async function comprarDaMesa(o) {
  if (!mesa.aberta) { toast('Comece a sua campanha na Mesa do Mestre primeiro.'); return; }
  if (getDP() < o.preco) { toast('DP insuficiente.'); return; }
  if (escolhido !== o.item) { escolhido = o.item; renderMesa(); return; }
  escolhido = null;
  const r = await comprarNaMesa(o.item);
  if (!r.ok) { toast(r.error); renderMesa(); return; }
  if (r.itens) mesa.itens = r.itens;
  toast(`${ITENS_DA_MESA[o.item]?.nome ?? o.item}: na mochila da Mesa.`);
  renderDP();
  renderMesa();
}

// ------------------------------------------------------------- o popup
/** O que está no popup: `{ tipo: 'booster', b }`, `{ tipo: 'estrutural', d }` ou `null`. */
let noPopup = null;

function abrirPopup(alvo) {
  noPopup = alvo;
  pintarPopup();
  $('fundo').classList.add('show');
  if (alvo.tipo === 'animacao') {
    tocarPrevia = montarPrevia($('pp-previa'), alvo.a.animacao.tipo, alvo.a.animacao.id);
    tocarPrevia();
  }
}

function fecharPopup() {
  noPopup = null;
  $('fundo').classList.remove('show');
}

/**
 * Pinta o popup com o estado de AGORA. É chamado de novo depois de toda compra
 * — a que deu certo (o saldo e as barras mudaram) e a recusada (os botões
 * foram desligados antes de pedir, e quem os religa é esta repintura; sem ela
 * o jogador ficaria olhando botões mortos com o saldo intacto).
 */
function pintarPopup() {
  if (!noPopup) return;
  const booster = noPopup.tipo === 'booster', animacao = noPopup.tipo === 'animacao';
  $('pp-booster').hidden = !booster;
  $('pp-estrutural').hidden = booster || animacao;
  $('pp-previa').hidden = $('pp-animacao').hidden = !animacao;
  $('pp-lista').hidden = $('pp-capa').hidden = animacao;

  if (animacao) {
    const { item, animacao: an } = noPopup.a;
    $('pp-nome').textContent = an.nome;
    $('pp-meta').textContent = `${TITULO[an.tipo]} · ${an.diz}`;
    const sit = $('pp-situacao');
    sit.textContent = item.tenho ? '✓ é sua: escolha no Deck Builder' : '';
    sit.className = `pp-meta${item.tenho ? ' tem' : ''}`;
    $('pp-falta').textContent = item.tenho ? '' : faltaDeDp(getDP(), item.preco);
    $('pp-garantias').innerHTML = '';
    $('pp-comprar-animacao').textContent = item.tenho ? 'adquirida' : `comprar · ${item.preco} DP`;
    $('pp-comprar-animacao').disabled = item.tenho || getDP() < item.preco;
    return;
  }

  if (booster) {
    const b = noPopup.b;
    const e = estadoDe(b);
    $('pp-nome').textContent = b.name;
    pintarCapa($('pp-capa'), b.coverId);
    $('pp-meta').textContent = `${boosterSize(b)} cartas · pacote de ${PACK_SIZE_TXT} · ${e.preco} DP`;
    $('pp-situacao').textContent = '';
    $('pp-falta').textContent = faltaDeDp(getDP(), e.preco);
    $('pp-garantias').innerHTML = garantiasHtml(e);
    $('pp-abrir').textContent = `abrir · ${e.preco} DP`;
    $('pp-abrir').disabled = !e.podeUm;
    $('pp-abrir10').textContent = `abrir 10 · ${e.preco * 10} DP`;
    $('pp-abrir10').disabled = !e.podeDez;
    return;
  }

  const d = noPopup.d;
  const e = estadoDoEstrutural(d, { dp: getDP(), comprados });
  $('pp-nome').textContent = d.nome;
  pintarCapa($('pp-capa'), d.capa);
  $('pp-meta').textContent = `deck pronto · ${totalDoDeck(deYdk(d.ydk))} cartas · ${d.preco} DP`;
  const sit = $('pp-situacao');
  sit.textContent = e.tem ? '✓ você já tem este deck — ele está em Meus Decks' : 'entra montado nos seus decks';
  sit.className = `pp-meta${e.tem ? ' tem' : ' dim'}`;
  $('pp-falta').textContent = e.tem ? '' : faltaDeDp(getDP(), d.preco);
  $('pp-garantias').innerHTML = '';
  $('pp-comprar').textContent = e.tem ? 'adquirido' : `comprar · ${d.preco} DP`;
  $('pp-comprar').disabled = !e.podeComprar;
}

$('pp-ver').onclick = () => {
  if (noPopup?.tipo === 'booster') verBooster(noPopup.b);
  else if (noPopup?.tipo === 'estrutural') verEstrutural(noPopup.d);
};

/**
 * [abrir] e [abrir 10] desligam **o par** antes de pedir: são transações de
 * verdade, e um segundo clique enquanto a primeira está no ar cobraria outro
 * lote. Deu certo? O popup fecha e a revelação toma a tela (`buy`). Deu
 * errado? O popup fica, e a repintura devolve os botões pelo saldo.
 */
async function comprarDoPopup(quantos) {
  if (noPopup?.tipo !== 'booster') return;
  const b = noPopup.b;
  $('pp-abrir').disabled = true;
  $('pp-abrir10').disabled = true;
  // O pacote que abre na tela sai da CAPA do popup (a que o jogador estava olhando).
  const capa = $('pp-capa').getBoundingClientRect();
  const comprou = await buy(b, quantos, capa.width ? capa : null).catch(() => false);
  if (!comprou) pintarPopup();
}
$('pp-abrir').onclick = () => comprarDoPopup(1);
$('pp-abrir10').onclick = () => comprarDoPopup(10);

$('pp-comprar').onclick = async () => {
  if (noPopup?.tipo !== 'estrutural') return;
  const d = noPopup.d;
  $('pp-comprar').disabled = true;
  const r = await comprarEstrutural(d.id).catch((err) => ({ ok: false, error: String(err?.message ?? err) }));
  if (!r.ok) { toast(r.error); pintarPopup(); return; }
  toast(`"${r.deck}" foi para os seus decks — já dá para jogar com ele`);
  renderDP();
  await carregarEstruturais();
  renderEstruturais();
  // O popup FICA, agora dizendo "adquirido": é a confirmação, no lugar em que
  // a pessoa está olhando, de que a compra valeu.
  if (noPopup?.tipo === 'estrutural') {
    noPopup.d = estruturais.find((x) => x.id === d.id) ?? d;
    pintarPopup();
  }
};

$('pp-fechar').onclick = fecharPopup;
$('fundo').addEventListener('click', (e) => { if (e.target === $('fundo')) fecharPopup(); });

/**
 * Compra um pacote.
 *
 * Todo o miolo saiu daqui: cobrar o preço, sortear as cartas e resolver as
 * garantias (SR a cada N pacotes, UR por DP acumulado) agora acontece no banco,
 * em `abrir_pacote()`. O que sobrou é pedir e mostrar.
 *
 * Isso não é reorganização: enquanto o sorteio rodava neste arquivo, quem
 * chamasse a API na mão podia pular o `spendDP` e creditar as cartas do mesmo
 * jeito — o cliente era a única autoridade sobre o próprio saldo.
 */
async function buy(booster, quantos = 1, de = null) {
  // **O que era NOVO tem de ser lido ANTES da compra.** `abrirPacote` já grava
  // a carteira de volta no cache, então depois dela toda carta do lote "já está
  // na Coleção" — a pergunta deixa de ter resposta. É a mesma razão pela qual o
  // drop do NPC responde isso no SERVIDOR, antes de creditar (migration 0029).
  //
  // O `?? ` mais abaixo mantém a preferência pelo servidor: no dia em que
  // `abrir_pacote()` devolver o campo `nova`, ele vence este palpite — que erra
  // só quando o cache local está atrás do banco (a compra feita em outra
  // máquina desde o boot desta tela), e erra para o lado inofensivo de um selo
  // a mais.
  const tinha = new Set(ownedIds().map(Number));
  const r = await abrirPacote(booster.name, quantos);
  if (!r.ok) {
    toast(r.error === 'DP insuficiente'
      ? 'DP insuficiente — vença Adversários para ganhar mais'
      : r.error);
    // **Devolve `false`, e isso importa.** Quem chamou desligou os botões antes
    // de comprar, e quem os religa é o `showReveal` seguinte — que não vai
    // acontecer. Sem esta resposta, uma compra recusada deixava o jogador
    // olhando dois botões mortos, com o saldo intacto.
    return false;
  }

  // QUEM DIZ o que veio por garantia é o SERVIDOR (campo `guaranteed`,
  // migration 0044). A tela ADIVINHAVA — "a primeira carta acima de comum" —,
  // e isso errava sempre que a primeira saía rara por sorte: a carta ganhava um
  // ★ que ela não merecia. Com 50 cartas de um [abrir 10] na tela, o palpite
  // erraria em quase todo lote.
  //
  // O `??` mantém o palpite antigo para um servidor sem a 0044 — ali ele é a
  // melhor resposta disponível, e some sozinho quando o campo chega.
  // As cartas do PRÓPRIO lote também contam: a segunda cópia da mesma carta
  // dentro dos dez pacotes não é nova, mesmo que a primeira tenha sido.
  const vistas = new Set();
  const pulls = r.cartas.map((c, i) => {
    const id = Number(c.id);
    const inedita = !tinha.has(id) && !vistas.has(id);
    vistas.add(id);
    return {
      id,
      rarity: c.rarity,
      pacote: c.pacote ?? 1,
      guaranteed: c.guaranteed ?? (i === 0 && (c.rarity === 'SR' || c.rarity === 'UR')),
      nova: c.nova ?? inedita,
    };
  });

  lastBought = booster;
  fecharPopup();         // a revelação toma a tela; o popup não fica atrás dela
  renderDP();
  renderShop();          // o selo das caixas acompanha o saldo e as garantidas
  showReveal(booster, pulls, de);
  return true;
}

// --------------------------------------------------- o que vem no conteúdo
/**
 * **A lista de cartas de um conteúdo da Loja, por raridade.**
 *
 * É a mesma caixa da lista de drops da Trilha de Duelos — literalmente a mesma
 * (`gavetas.js` + `web/css/gavetas.css`). A pergunta do jogador é idêntica nos
 * dois lugares: *o que vem aqui dentro, e o que disso ainda me falta?* Comprar
 * às cegas um pacote de 60 cartas das quais já se tem 55 é o tipo de coisa que
 * só dá para descobrir depois de gastar.
 *
 * A caixa não desliga por falta de DP: quem está sem saldo é justamente quem
 * mais precisa escolher onde gastar o próximo. Ela abre POR CIMA do popup, e
 * fechá-la volta a ele.
 */
function abrirConteudo(titulo, sub, pool, { chances = null, copias = null } = {}) {
  $('conteudo-titulo').textContent = titulo;
  const resumo = renderGavetas($('conteudo-corpo'), pool, {
    // O nome carrega a regra junto: aqui a miniatura é pequena e o `title` é
    // onde cabe "Limitada" por extenso, ao lado de quantas cópias já se tem.
    nomeDe: (id) => nameOf(id) + textoDaBanlist(banlist, id),
    arte: (id) => ART(id, true),
    chances,
    copias,
    // O canto direito da gaveta é do `×N` de cópias; o esquerdo, do ✔ de
    // "você tem". Os dois selos descem uma linha para não cair por cima.
    selos: (id) => selosDaBanlist(banlist, id, { hasTopLeft: true, hasTopRight: true }),
    // Segurar (ou clicar) abre a carta inteira, com texto de efeito e tudo. É
    // a resposta para *"o que é esta carta?"* no lugar exato onde a pergunta
    // aparece: antes de gastar o DP.
    aoAmpliar: ampliar,
    ligarGesto,
  });
  $('conteudo-sub').innerHTML = `${sub} `
    + '<b style="color:var(--green,#3fd68a)">✔</b> = já está na sua Coleção — '
    + fraseDaColecao(resumo);
  $('conteudo-back').classList.add('show');
}

/**
 * Booster: as gavetas já vêm prontas (`b.cards`), e a CHANCE sai de
 * `chancesDoPacote` — a conta que reproduz o sorteio do banco, cascata e tudo.
 * Escrever a porcentagem à mão aqui seria prometer o que `abrir_pacote()` não
 * cumpre.
 */
function verBooster(b) {
  abrirConteudo(
    `${b.name} — o que vem no pacote`,
    `${boosterSize(b)} cartas diferentes · cada pacote sorteia ${PACK_SIZE_TXT} delas, `
      + 'a raridade primeiro (pelas chances abaixo) e a carta depois. '
      + 'As garantias (SR e UR) entram por cima disto.',
    b.cards,
    { chances: chancesDoPacote(b.cards) },
  );
}

/**
 * Deck Estrutural: aqui não há sorteio — vem tudo, e vem repetido. As gavetas
 * são montadas do `.ydk`, e a raridade segue a MESMA ordem do servidor
 * (`raridade_da_carta`, migration 0019): **o booster vence**, o mapa do próprio
 * estrutural entra depois, e o que não está em lugar nenhum é N. Inverter essa
 * ordem faria a mesma carta aparecer UR na Loja e N no Inventário, onde ela é
 * vendida pela raridade.
 */
function verEstrutural(d) {
  const quantidades = deYdk(d.ydk);
  // O indice sai UMA vez: `rarityOf` reconstroi a varredura de todos os
  // boosters a cada chamada, e um deck de 40 cartas a chamaria 40 vezes.
  const idx = rarityIndex();
  const pool = gavetasDoDeck(quantidades, d.raridades,
                             (id) => idx.get(Number(id))?.rarity ?? null);
  abrirConteudo(
    `${d.nome} — o deck inteiro`,
    `${totalDoDeck(quantidades)} cartas no deck `
      + `(${Object.keys(quantidades).length} diferentes), `
      + 'todas creditadas na sua Coleção na compra — sem sorteio.',
    pool,
    { copias: (id) => quantidades[String(id)] ?? 1 },
  );
}

/**
 * **O pacote aberto: as cartas viradas, para virar uma a uma.**
 *
 * A cerimônia é a MESMA do drop de NPC no fim de duelo, e literalmente o mesmo
 * código (`montarRevelacao`): antes disto a Loja despejava as cartas já
 * abertas, sem virada e sem dizer quais eram inéditas, e o mesmo prêmio parecia
 * valer menos vindo do pacote.
 *
 * **[abrir outro] fica desligado enquanto sobrar carta virada**, pelo mesmo
 * motivo dos botões de saída do fim de duelo: ele redesenha esta caixa por
 * cima, e um clique apressado apagaria o pacote antes de alguém ter visto o que
 * veio nele.
 *
 * **O [fechar] também** (e o Esc, e o clique fora da caixa), desde 14/12/2026, a
 * pedido do dono: "não deixar fechar sem revelar os cards primeiro". Antes ele
 * ficava ligado porque 50 cartas de um [abrir 10] seriam 50 cliques — mas o
 * [revelar rápido] abre todas num toque, e é a saída de quem não quer a
 * cerimônia. Quem decide é `podeFecharRevelacao`, a MESMA pergunta nas três
 * portas.
 *
 * Antes da grade aparecer, o PACOTE abre na tela (`entrarComOPacote`), saindo de
 * `de` — a capa do popup, ou o [abrir outro] de onde veio o pedido.
 */
let revelacaoAtual = null;
const podeFecharRevelacao = () => !revelacaoAtual || revelacaoAtual.todasAbertas();

function showReveal(booster, pulls, de = null) {
  $('reveal-title').textContent = `${booster.name} — pacote aberto!`;
  const lotes = new Set(pulls.map((p) => p.pacote ?? 1)).size;
  const novas = pulls.filter((p) => p.nova).length;
  $('reveal-sub').innerHTML =
    `${pulls.length} cartas`
    + (lotes > 1 ? ` em ${lotes} pacotes` : '')
    // Quantas são inéditas é o que decide se valeu a pena abrir de novo — vale
    // mais que o total, e por isso vem na mesma linha.
    + (novas ? ` <b style="color:#ff8a7a">(${novas} nova(s))</b>` : '')
    + ` foram para a sua Coleção · saldo: ${getDP()} DP`
    + ' — clique para virar:';

  const price = priceOf(booster);
  const pular = $('reveal-pular');
  const dez = $('reveal-again10');
  const liberar = () => {
    pular.hidden = true;
    $('reveal-again').disabled = getDP() < price;
    dez.disabled = getDP() < price * 10;
    $('reveal-close').disabled = false;
  };
  // Toda carta que vira soa, e a rara se anuncia (`viradasComSom`, a mesma do fim
  // de duelo). `rev` ainda não existe aqui; as funções só rodam no clique.
  const raridades = pulls.map((p) => p.rarity);
  const virada = viradasComSom(camadaDoPacote(), { botoes: () => rev.botoes, raridades, aoTocar: tocar });

  // Os DOIS cantos de cima da carta revelada podem estar ocupados: a raridade
  // fica sempre à direita, e o `NEW!!` à esquerda **só quando a carta é
  // inédita**. Sem olhar o `nova`, o [L1] caía por baixo do NEW!! e a etiqueta
  // que existe para dizer o limite ficava ilegível justamente na carta que o
  // jogador acabou de ganhar.
  //
  // O `desvio` é 17 porque o NEW!! da revelação é maior que os selos da
  // miniatura do Deck Builder (vai de 3px a 16px).
  //
  // Na carta NOVA o [L1] TROCA DE LADO em vez de descer: o `NEW!!` mora no
  // canto esquerdo, e a raridade fica logo abaixo dela do outro lado. Sai de
  // graça porque o `NEW!!` só existe aqui — no Deck Builder, onde a banlist é
  // lida o tempo todo, o selo fica sempre à esquerda.
  const selos = (id, item) => selosDaBanlist(banlist, id, {
    hasTopLeft: !!item?.nova, hasTopRight: !!item?.raridade, desvio: 17,
  });

  const rev = montarRevelacao($('reveal-cards'), pulls.map((p) => ({
    id: p.id,
    raridade: p.rarity,
    nova: p.nova,
    selo: p.guaranteed ? '★' : '',
    sufixo: p.guaranteed ? ' (garantida)' : '',
  })), {
    nomeDe: nameOf,
    arte: (id) => ART(id),
    // SETE por linha. Um [abrir 10] traz 50 cartas: numa fileira que só quebra
    // quando não cabe mais, elas ficavam do tamanho de um selo.
    colunas: 7,
    selos,
    // Segurar amplia — como no drop do fim de duelo. Só DEPOIS de revelada: na
    // carta ainda virada o gesto REVELA (quem decide isso é `revelacao.js`),
    // senão o detalhe entregaria a carta e mataria a virada.
    aoAmpliar: ampliar,
    ligarGesto,
    aoAbrir: (i) => virada.aoAbrir(i),
    aoTerminar: liberar,
  });
  revelacaoAtual = rev;
  // A UR e a SR, ainda viradas, brilham pelo verso.
  rev.botoes.forEach((b, i) => marcarVersoRaro(b, raridades[i]));
  $('reveal-close').disabled = true;
  $('reveal-close').title = 'vire as cartas primeiro (o [revelar rápido] vira todas)';

  $('reveal-again').textContent = `abrir outro (${price} DP)`;
  $('reveal-again').disabled = true;
  // **[abrir +10] ao lado do [abrir outro].** Quem acabou de abrir dez quase
  // nunca quer voltar à vitrine para abrir mais dez — e o caminho até aqui era
  // fechar a caixa, achar o booster na lista e clicar de novo. Ele segue a
  // mesma regra do vizinho: desligado enquanto sobrar carta virada (ele
  // redesenha esta caixa por cima) e desligado por falta de DP.
  dez.textContent = `abrir +10 (${price * 10} DP)`;
  dez.disabled = true;
  pular.hidden = false;
  pular.onclick = () => virada.emLote(() => rev.revelarTudo());

  // **[organizar por raridade]** — com 50 cartas de um [abrir 10] espalhadas na
  // ordem do sorteio, é este botão que responde a pergunta que se faz depois de
  // abrir: *tirei alguma coisa boa?*
  //
  // Ele REVELA o que ainda estiver virado (quem organiza está pedindo para ver o
  // resultado), e é um vai-e-volta: a ordem do pacote é a única que mostra em
  // qual dos dez pacotes cada carta veio, então perdê-la para sempre num clique
  // seria uma troca ruim.
  const ordem = $('reveal-ordem');
  const pintarOrdem = () => {
    const agrupado = rev.agrupadoPorRaridade();
    ordem.textContent = agrupado ? 'ordem do pacote' : 'organizar por raridade';
    ordem.title = agrupado
      ? 'volta à ordem em que as cartas saíram'
      : 'agrupa UR → N (revela as que ainda estiverem viradas)';
  };
  ordem.onclick = () => { virada.emLote(() => rev.ordenar(!rev.agrupadoPorRaridade())); pintarOrdem(); };
  pintarOrdem();

  $('reveal-back').classList.add('show');
  entrarComOPacote(booster, rev, { de, lotes, raridades });
}

/** A camada do pacote: por cima da revelação (`.reveal-back`, z 60) e sem pegar clique. */
function camadaDoPacote() {
  let c = $('fx-pacote');
  if (!c) {
    c = document.createElement('div');
    c.id = 'fx-pacote';
    c.style.cssText = 'position:fixed;inset:0;z-index:70;pointer-events:none;overflow:hidden';
    document.body.append(c);
  }
  return c;
}

let entradas = 0;
/**
 * **O pacote abrindo** antes da revelação (`rasgarPacote`, aprovado na bancada em
 * 14/12/2026). A grade já está montada, só que INVISÍVEL: a caixa e cada carta
 * ficam transparentes e sem clique, o pacote mede as vagas e as acende quando as
 * cartas pousam. Transparente, e não `visibility: hidden`: as vagas continuam
 * pintadas e o acender é barato.
 *
 * Sem clique é a metade que não se vê: a caixa invisível continua na tela, e um
 * toque fora do pacote cairia no [organizar por raridade] (que vira tudo, às
 * escuras) ou numa carta.
 *
 * Quem pediu ao sistema menos movimento vê a grade direto. Uma revelação nova
 * por cima desta (o [abrir outro] só religa com tudo virado, mas a regra não
 * depende disso) faz a antiga parar de mexer na tela.
 */
async function entrarComOPacote(booster, rev, { de, lotes, raridades }) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const vez = ++entradas;
  const box = document.querySelector('#reveal-back .reveal');
  const pular = $('reveal-pular');
  const cartas = rev.botoes;
  const mostrar = (el, sim) => { el.style.opacity = sim ? '' : '0'; el.style.pointerEvents = sim ? '' : 'none'; };
  cartas.forEach((c) => mostrar(c, false));
  mostrar(box, false);
  pular.hidden = true;
  try {
    await rasgarPacote(camadaDoPacote(), {
      de, arte: booster.coverId ? ARTE_RECORTADA(booster.coverId) : '', nome: booster.name,
      pacotes: lotes, raridades,
      vagas: cartas.map((c) => c.getBoundingClientRect()),
      recorte: $('reveal-cards').getBoundingClientRect(),
      aoTocar: tocar,
      aoPasso: (k) => { if (k === 'voam' && vez === entradas) box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, fill: 'forwards' }); },
      aoPousar: (i) => { if (vez === entradas) mostrar(cartas[i], true); },
    });
  } catch (e) {
    console.warn('[pacote]', e);
  }
  if (vez !== entradas) return;
  // Deu certo ou não, a grade aparece inteira: nenhuma falha de animação pode
  // deixar a pessoa diante de uma caixa invisível sem saída.
  cartas.forEach((c) => mostrar(c, true));
  box.getAnimations().forEach((a) => a.cancel());
  mostrar(box, true);
  pular.hidden = rev.todasAbertas();
}

$('conteudo-fechar').onclick = () => $('conteudo-back').classList.remove('show');
$('conteudo-back').addEventListener('click', (e) => {
  if (e.target === $('conteudo-back')) $('conteudo-back').classList.remove('show');
});
$('reveal-close').onclick = () => { if (podeFecharRevelacao()) $('reveal-back').classList.remove('show'); };
$('reveal-back').addEventListener('click', (e) => {
  if (e.target === $('reveal-back') && podeFecharRevelacao()) $('reveal-back').classList.remove('show');
});
/**
 * Abrir de novo sem sair da caixa. Os dois botões desligam **o par** enquanto a
 * compra roda: são transações de verdade, e um clique no vizinho enquanto a
 * primeira está no ar cobraria outro lote. Quem os religa é o `showReveal`
 * seguinte (pelo `liberar`, quando a última carta abre) — por isso o `finally`
 * só devolve os botões quando a compra FALHA e nenhuma caixa nova é desenhada.
 */
async function abrirDeNovo(quantos) {
  if (!lastBought) return;
  const um = $('reveal-again'), dez = $('reveal-again10');
  um.disabled = true; dez.disabled = true;
  // Deu certo? O `showReveal` desenhou uma caixa nova e é ELE quem religa os
  // botões, quando a última carta abrir. Deu errado? Não veio caixa nenhuma, e
  // religar aqui é a diferença entre "tente de novo" e uma tela morta.
  // O pacote novo sai do botão que o pediu.
  const comprou = await buy(lastBought, quantos, (quantos > 1 ? dez : um).getBoundingClientRect()).catch(() => false);
  if (comprou) return;
  const price = priceOf(lastBought);
  um.disabled = getDP() < price;
  dez.disabled = getDP() < price * 10;
}
$('reveal-again').onclick = () => abrirDeNovo(1);
$('reveal-again10').onclick = () => abrirDeNovo(10);

// Esc fecha a camada de CIMA, uma por vez: a revelação, a lista, o popup. A
// revelação com carta virada não fecha — e o Esc para nela, sem fechar a de baixo.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  for (const id of ['reveal-back', 'conteudo-back']) {
    if (!$(id).classList.contains('show')) continue;
    if (id !== 'reveal-back' || podeFecharRevelacao()) $(id).classList.remove('show');
    return;
  }
  if ($('fundo').classList.contains('show')) fecharPopup();
});

// A porta volta para a home; as duas telas voltam para a porta.
$('btn-voltar').textContent = SECAO ? '← loja' : '← home';
$('btn-voltar').onclick = () => (location.href = SECAO ? 'loja.html' : 'index.html');

// ------------------------------------------------------------- a porta
/** As três cartas do leque/pilha: as capas dos primeiros da vitrine, em ciclo. */
function pintarLeque(el, capas) {
  const ids = capas.filter(Boolean);
  [...el.children].forEach((span, i) => {
    const id = ids.length ? ids[i % ids.length] : null;
    span.style.backgroundImage = id ? `url('${ART(id, true)}')` : '';
  });
}

async function mostrarPorta() {
  $('vista-porta').hidden = false;
  const boosters = listShopBoosters();
  $('sub-boosters').textContent = boosters.length
    ? contagem(boosters.length, 'booster à venda', 'boosters à venda')
    : 'nenhum à venda ainda';
  const decks = await listarEstruturais({ soLoja: true });
  $('sub-estruturais').textContent = decks.length
    ? contagem(decks.length, 'deck à venda', 'decks à venda')
    : 'nenhum à venda ainda';
  montarPrevia($('previa-porta'), 'destruicao', 'estilhaco');
  const anima = animacoesNaLoja(await meusItens(), animacaoDoItem).filter((a) => !a.item.tenho);
  $('sub-animacoes').textContent = anima.length ? contagem(anima.length, 'à venda', 'à venda') : 'nenhuma à venda';

  const capasB = boosters.slice(0, 3).map((b) => b.coverId);
  const capasE = decks.slice(0, 3).map((d) => d.capa);
  // A porta não carrega o banco de cartas — só a capa. A do Card Builder não
  // existe no ygoprodeck, então ela só busca as do banco quando alguma capa é
  // uma delas.
  if ([...capasB, ...capasE].some((id) => ehIdDoBuilder(Number(id)))) {
    await registrarCartasDoBuilder(null, { arte: customArt });
  }
  pintarLeque($('leque-boosters'), capasB);
  pintarLeque($('leque-estruturais'), capasE);
}

// ---------------------------------------------------------------- boot
const username = await requireLogin();
if (!username) throw new Error('redirecionando para login');

// Traz boosters + carteira do projeto (store/*.json) antes de desenhar.
await hydrateBoosters();
await hydrateWallet();

// As cartas customizadas do import antigo não existem no `cards.json`: quem
// sabe delas é o `localStorage` (`customcards.js`). A arte vale até na porta
// (uma capa pode ser uma delas); o NOME e o TEXTO entram no índice mais abaixo.
const customDesc = new Map();
for (const c of listCustom()) {
  if (c.art) customArt.set(c.id, c.art);
  customDesc.set(Number(c.id), c.desc || '');
}

renderDP();
// Em caixa baixa: no PC o CSS põe em caixa alta, no celular é a letra do jogo.
$('titulo').textContent = { boosters: 'Booster Packs', estruturais: 'Decks Estruturais', animacoes: 'Animações', mesa: 'Mesa do Mestre' }[SECAO] ?? 'Loja';

// A prévia das animações tem som, depois do primeiro toque; e o pacote abrindo
// já deixa os dele prontos (um som que ainda carrega quando a cena pede é calado).
ligarSom(['levantar', 'pacote-luz', 'pacote-rasga', 'comprar', 'embaralhar', 'rara-sr', 'rara-ur']);
if (!SECAO) {
  await mostrarPorta();
} else if (SECAO === 'animacoes') {
  $('vista-animacoes').hidden = false;
  await carregarAnimacoes();
  renderAnimacoes();
} else if (SECAO === 'mesa') {
  $('vista-mesa').hidden = false;
  await carregarMesa();
  renderMesa();
} else {
  // A banlist publicada, para o selo das cartas. `hydrateBanlist` é cache com
  // fallback (cópia local nunca vence a nuvem), então sem rede ela devolve o
  // último estado conhecido — e, na primeira visita de uma máquina, o padrão
  // vazio, que `selobanlist.js` desenha como nenhum selo.
  try {
    await hydrateBanlist();
    banlist = getBanlist();
  } catch { /* sem banlist a Loja fica como era antes: sem selo nenhum */ }

  try {
    db = await YgoDB.load('../ygo-data/data', { full: false });
  } catch { /* segue sem nomes; a arte ainda vem por id */ }

  // Sem o `addCustom` a miniatura seguia com o id cru no lugar do nome e o
  // detalhe abriria em "(carta não encontrada no banco)".
  for (const c of listCustom()) db?.addCustom(c);
  // E as do CARD BUILDER, que vêm do banco e podem estar num booster ou num Deck
  // Estrutural da vitrine: sem isto o pacote revela a carta em branco, com o id
  // cru no lugar do nome.
  await registrarCartasDoBuilder(db, { arte: customArt, texto: customDesc });

  // A janela de detalhes e o anel do "segurar". `configureCardDetail` vem DEPOIS
  // do `YgoDB.load` de propósito: ela guarda o índice que a tela já carregou, e
  // entregar `null` aqui faria a janela abrir só com o id no lugar do nome.
  // O texto completo da carta (o `cards.json` de 14 MB) ela busca sozinha, na
  // primeira vez que alguém abrir um detalhe — o índice enxuto basta para o
  // resto da Loja.
  configureCardDetail({
    db,
    artOf: (id) => customArt.get(Number(id)) ?? null,
    descOf: (id) => customDesc.get(Number(id)) ?? null,
  });
  injectHoldStyles(HOLD_MS);

  if (SECAO === 'boosters') {
    $('dica-tamanho').textContent = PACK_SIZE_TXT;
    $('vista-boosters').hidden = false;
    renderShop();
  } else {
    $('vista-estruturais').hidden = false;
    await carregarEstruturais();
    renderEstruturais();
  }
}

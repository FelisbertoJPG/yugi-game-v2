/**
 * **A demo do DECK INVÁLIDO**: gera `demo-deck-invalido.html` na raiz, aberta
 * com dois cliques, sem servidor, sem login e sem motor.
 *
 *     node tools/demo-deck-invalido.mjs
 *
 * As telas são as do JOGO, fatiadas como nas bancadas (regra do dono,
 * 16/12/2026: "tu tem que usar o game como base pras telas de demo"):
 *   - a TRILHA (`web/trilha.html`: o `<style>` e a marcação da `topbar` até o
 *     `#toast`, com os quadros e o popup do adversário que o `render()` e o
 *     `mostrarPainel` de `trilha.js` montam). É AQUI que o popup novo aparece,
 *     ao tocar em duelar: antes de o campo ser chamado (pedido do dono);
 *   - o DUELO em pé (`web/duel.html`: o CSS e a marcação de `<div class="topbar">`
 *     até `<div class="gv-back"`, com o campo vazio do boot e o `#acordando`
 *     de verdade), que só abre depois de escolher um deck que pode duelar;
 *   - o MEUS DECKS (`web/decks.html`: o `<style>`, `vitrine.css`, o grafite do
 *     celular, o `.fundo`/`.cartaz` e a `.grade` de `.caixa` que o `render()`
 *     dele monta), aberto como popup por cima da Trilha;
 *   - o DECK BUILDER (`web/deck.html`: o `<style>` e a marcação de
 *     `<div class="topbar">` até o fim da área de trabalho, com o DOM que o
 *     `renderDeck`/`renderPool` de `builder.js` escrevem).
 * O que é NOVO é só o pedido: o popup "Deck inválido" (classes `di-`) e o
 * destaque da carta culpada no Deck Builder (`.thumb.erro`, `.thumb.fora`).
 *
 * As frases da banlist e a linha de cada deck saem dos MESMOS módulos do jogo
 * (`validateBanlist`, `textoDoProblema`, `resumoDoDeck`, `selosDaBanlist`). A
 * lista permitida a demo confere à mão: hoje o aparelho não a confere (só o
 * servidor), e conferir aqui é justamente a mudança proposta.
 *
 * A demo não FAZ nada de verdade: os botões só trocam a tela mostrada.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ordemDasPilhas } from '../web/js/retrato.js';
import { quantosCabem } from '../web/js/serpentina.js';
import { Deck } from '../web/js/deck.js';
import { defaultBanlist, validateBanlist, textoDoProblema } from '../web/js/banlist.js';
import { resumoDoDeck } from '../web/js/meusdecks.js';
import { selosDaBanlist } from '../web/js/selobanlist.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8').replace(/\r\n/g, '\n');

/** Fatia entre dois marcadores, com erro claro quando o marcador sumiu. */
function fatiar(texto, abre, fecha, oQue, { inclusivo = false } = {}) {
  const i = texto.indexOf(abre);
  const j = texto.indexOf(fecha, i + abre.length);
  if (i < 0 || j < 0) throw new Error(`nao achei ${oQue} — o marcador "${abre}" mudou?`);
  return inclusivo ? texto.slice(i, j + fecha.length) : texto.slice(i + abre.length, j);
}
/** Troca um pedaço EXATO da marcação; sumiu, a demo quebra alto. */
function trocar(html, de, para) {
  if (!html.includes(de)) throw new Error(`a marcação mudou: não achei ${de}`);
  return html.replace(de, para);
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const PEQ = (id) => `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
const CORTE = (id) => `https://images.ygoprodeck.com/images/cards_cropped/${id}.jpg`;

// ---------------------------------------------------------------- os dados de mentira
const NOME = {
  89631139: 'Blue-Eyes White Dragon', 74677422: 'Red-Eyes Black Dragon', 28279543: 'Curse of Dragon',
  70781052: 'Summoned Skull', 91152256: 'Celtic Guardian', 6368038: 'Gaia The Fierce Knight',
  5053103: 'Battle Ox', 15025844: 'Mystical Elf', 41392891: 'Feral Imp', 13039848: 'Giant Soldier of Stone',
  40640057: 'Kuriboh', 54652250: 'Man-Eater Bug', 53129443: 'Dark Hole', 83764718: 'Monster Reborn',
  44095762: 'Mirror Force', 4206964: 'Trap Hole', 72302403: 'Swords of Revealing Light', 66788016: 'Fissure',
  18144506: "Harpie's Feather Duster", 12580477: 'Raigeki', 55144522: 'Pot of Greed', 4031928: 'Change of Heart',
  14558127: 'Ash Blossom & Joyous Spring', 23434538: 'Maxx "C"', 24224830: 'Called by the Grave',
  46986414: 'Dark Magician', 15259703: 'Toon World',
};
const nomeDe = (id) => NOME[id] ?? String(id);

const FORA_DA_LISTA = new Set([14558127, 23434538, 24224830]);
const BANLIST = {
  ...defaultBanlist(),
  cardLimits: { 55144522: 0, 4031928: 0, 12580477: 1, 53129443: 1, 83764718: 1, 44095762: 1, 18144506: 1 },
  cardPoints: { 89631139: 4, 74677422: 3, 70781052: 3, 12580477: 3, 53129443: 2, 83764718: 2 },
  pointBudget: 24,
};

const BASE = [
  89631139, 74677422, 28279543, 28279543, 70781052, 70781052, 91152256, 91152256, 91152256,
  6368038, 6368038, 5053103, 5053103, 5053103, 15025844, 15025844, 41392891, 41392891,
  13039848, 13039848, 13039848, 40640057, 40640057, 54652250, 54652250, 53129443, 83764718,
  44095762, 4206964, 4206964, 72302403, 72302403, 66788016, 66788016, 18144506, 12580477,
  4206964, 66788016, 15025844, 40640057,
];
const CASOS = {
  lista: { rot: 'fora da lista', poe: [[7, 14558127], [19, 23434538], [31, 24224830]] },
  ban: { rot: 'banida', poe: [[12, 55144522], [27, 4031928]] },
  copias: { rot: 'cópias demais', poe: [[22, 12580477]] },
  pontos: { rot: 'pontos', poe: [[3, 89631139], [8, 70781052], [15, 74677422]] },
  tudo: { rot: 'tudo junto', poe: [[5, 14558127], [14, 55144522], [22, 12580477], [33, 24224830], [3, 89631139], [8, 70781052]] },
};
const DECK_NOME = 'Dragões do Duelo';
const OUTROS = [
  { name: 'Guerreiros Clássicos', coverId: 6368038, main: BASE },
  { name: 'Insetos do Weevil', coverId: 54652250, main: BASE },
  { name: 'Toons de Teste', coverId: 15259703, main: [...BASE.slice(0, 39), 24224830] },
];
const ADVERSARIO = { nome: 'Pegasus', capa: 15259703 };

function deckDoCaso(caso) {
  const d = BASE.slice(0, 40 - CASOS[caso].poe.length);
  for (const [i, id] of CASOS[caso].poe) d.splice(i, 0, id);
  return d;
}

/**
 * Os problemas do deck, um por carta: a lista permitida (a conferência nova) e
 * a banlist pelo `validateBanlist` do jogo.
 */
function problemas(main) {
  const conta = new Map();
  for (const id of main) conta.set(id, (conta.get(id) ?? 0) + 1);
  const ps = [];
  for (const [id, n] of conta) {
    if (FORA_DA_LISTA.has(id)) ps.push({ id, n, tipo: 'lista', chip: 'fora da lista', linha: 'não está na lista permitida' });
  }
  const bl = validateBanlist({ main, extra: [] }, BANLIST);
  for (const p of bl.problems) {
    if (p.type === 'limit' && p.limit === 0) ps.push({ id: p.card, n: p.count, tipo: 'ban', chip: 'banida', linha: 'proibida no duelo' });
    else if (p.type === 'limit') ps.push({ id: p.card, n: p.count, tipo: 'copias', chip: `${p.count} de ${p.limit}`, linha: `o deck tem ${p.count}, o limite é ${p.limit}` });
    else if (p.type === 'points') ps.push({ id: null, tipo: 'pontos', chip: `${p.spent}/${p.budget} pts`, linha: `${p.spent} pontos, o orçamento é ${p.budget}` });
  }
  return { ps, bl };
}

/** A linha do `#status` do Deck Builder, na ordem do `deckStatus` de `builder.js`. */
function statusDoBuilder(main, bl) {
  const achados = [];
  const fora = [...new Set(main)].filter((id) => FORA_DA_LISTA.has(id));
  if (fora.length) achados.push(`fora da lista permitida: ${nomeDe(fora[0])}` + (fora.length > 1 ? ` (e mais ${fora.length - 1})` : ''));
  if (!bl.ok) achados.push('banlist: ' + textoDoProblema(bl.problems[0], nomeDe));
  return achados[0] ?? `deck válido — Main ${main.length}, Extra 0`;
}

function resumoDaFrase(ps) {
  const fora = ps.filter((p) => p.tipo === 'lista').length;
  const ban = ps.filter((p) => p.tipo === 'ban').length;
  const partes = [];
  if (fora) partes.push(`${fora} ${fora === 1 ? 'carta está' : 'cartas estão'} fora da lista permitida`);
  if (ban) partes.push(`${ban} ${ban === 1 ? 'carta está banida' : 'cartas estão banidas'}`);
  for (const c of ps.filter((p) => p.tipo === 'copias')) partes.push(`${nomeDe(c.id)} passou do limite de cópias`);
  if (ps.some((p) => p.tipo === 'pontos')) partes.push('o deck passou do orçamento de pontos');
  return partes.length > 1 ? partes.slice(0, -1).join(', ') + ' e ' + partes.at(-1) : partes[0];
}

// ---------------------------------------------------------------- 1. o DUELO (depois de escolher um deck bom)
const duelo = ler('web/duel.html');
const cssDuelo = fatiar(duelo, '<style>', '</style>', 'o CSS do duelo');
let telaDuelo = '<div class="topbar">' + fatiar(duelo, '<div class="topbar">', '<div class="gv-back"', 'a marcação da mesa');

// O campo do boot: as zonas vazias que o `fieldRows` desenha antes do primeiro estado.
const zona = (cls, rot) => `<div class="zone ${cls}"><span class="zl">${rot}</span></div>`;
const pilha = (rot, nome) => `<div class="pilezone" data-nome="${nome}" data-n="0"><span class="n">0</span>${rot}</div>`;
function fileiras(souEu) {
  const m = `<div class="zonerow">${[0, 1, 2, 3, 4].map((i) => zona('mz', 'M' + i)).join('')}</div>`;
  const s = `<div class="zonerow">${[0, 1, 2, 3, 4].map((i) => zona('sz', 'S' + i)).join('')}</div>`;
  const nomes = { extra: ['EXTRA', 'Extra'], banido: ['BAN', 'Ban.'], gy: ['GY', 'Cemit.'], deck: ['DECK', 'Deck'] };
  const p = `<div class="zonerow pilhas ${souEu ? 'meu' : 'dele'}">${ordemDasPilhas(souEu).map((z) => pilha(...nomes[z])).join('')}</div>`;
  return souEu ? m + s + p : p + s + m;
}
telaDuelo = trocar(telaDuelo, '<div class="rows" id="opp-field"></div>', `<div class="rows" id="opp-field">${fileiras(false)}</div>`);
telaDuelo = trocar(telaDuelo, '<div class="rows" id="you-field"></div>', `<div class="rows" id="you-field">${fileiras(true)}</div>`);
telaDuelo = trocar(telaDuelo, '<div class="hud-nome" id="hud-nome1">oponente</div>', `<div class="hud-nome" id="hud-nome1">${ADVERSARIO.nome}</div>`);
telaDuelo = trocar(telaDuelo, '<div id="acordando" role="dialog" aria-modal="true" aria-labelledby="acordando-t" hidden>',
  '<div id="acordando" role="dialog" aria-modal="true" aria-labelledby="acordando-t">');
telaDuelo = trocar(telaDuelo, '<span class="hud-icone" id="hud-rosto1"><img src="img/icone.png?v=2" alt=""></span>',
  `<span class="hud-icone carta" id="hud-rosto1"><img src="${PEQ(ADVERSARIO.capa)}" alt=""></span>`);

const ICONES = {
  xis: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M5 5l14 14M19 5 5 19' fill='none' stroke='%23ece7db' stroke-width='2.8'/%3E%3C/svg%3E\")",
  alerta: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 3 22 20H2Z' fill='%23e8472f'/%3E%3Cpath d='M12 9v5.5M12 16.6v1.6' stroke='%230c0d0f' stroke-width='2.4'/%3E%3C/svg%3E\")",
};
// O POPUP NOVO — o que o dono aprovou, com a faixa verde do "servidor" virada
// texto comum (ela parecia um botão).
const cssPopup = `
.di-camada { position: fixed; inset: 0; z-index: 95; display: flex; align-items: center; justify-content: center; padding: 14px; background: #07080ad9; }
.di-camada[hidden] { display: none; }
.di-caixa { --corte: polygon(11px 0, 100% 0, 100% calc(100% - 11px), calc(100% - 11px) 100%, 0 100%, 0 11px);
  --corte-p: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px);
  width: 100%; max-width: 384px; max-height: 100%; display: flex; flex-direction: column; overflow: hidden; color: #ece7db;
  font-family: "Barlow", sans-serif; background: linear-gradient(#2a2e33, #1c1f22); border-top: 3px solid #e8472f; clip-path: var(--corte); animation: di-entra .22s steps(3); }
.di-topo { display: flex; align-items: flex-start; gap: 12px; padding: 16px 16px 10px; }
.di-sinal { flex: none; width: 46px; height: 46px; background: #e8472f24 ${ICONES.alerta} center / 26px no-repeat; clip-path: var(--corte-p); }
.di-t { flex: 1; min-width: 0; }
.di-chamada { display: block; font: 700 15px/1 "Saira Extra Condensed", "Arial Narrow", sans-serif; letter-spacing: .08em; text-transform: uppercase; color: #e8472f; }
.di-topo h2 { margin: 3px 0 0; font: 700 38px/.92 "Saira Extra Condensed", "Arial Narrow", sans-serif; letter-spacing: 0; color: #ece7db; }
.di-xis { flex: none; width: 44px; height: 44px; margin: -4px -4px 0 0; padding: 0; border: 0; clip-path: var(--corte-p); background: #0c0d0fc7 ${ICONES.xis} center / 24px no-repeat; cursor: pointer; }
.di-corpo { padding: 0 16px 16px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #454b52 transparent; }
.di-corpo > p { margin: 0 0 10px; font-size: 16px; line-height: 1.35; color: #d5d2c8; }
.di-corpo > p b { color: #ece7db; }
.di-corpo > p.di-nota { margin: -4px 0 14px; font-size: 14px; color: #a9aeb4; }
.di-lista { margin: 0 0 14px; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.di-culpada { display: flex; align-items: center; gap: 11px; padding: 6px 10px 6px 6px; background: #ffffff0b; clip-path: var(--corte-p); border-left: 3px solid #e8472f; }
.di-culpada img, .di-pts { flex: none; width: 40px; height: 58px; object-fit: cover; background: #17191c; }
.di-pts { display: grid; place-items: center; font: 700 15px/1 "Saira Extra Condensed", "Arial Narrow", sans-serif; color: #a9aeb4; }
.di-q { flex: 1; min-width: 0; }
.di-q b { display: block; font-weight: 600; font-size: 15.5px; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.di-q small { display: block; margin-top: 3px; font-size: 13.5px; color: #c9ccce; }
.di-chip { flex: none; padding: 5px 7px 4px; background: #e8472f; color: #fff; font: 700 14px/1 "Saira Extra Condensed", "Arial Narrow", sans-serif; letter-spacing: .05em; text-transform: uppercase; clip-path: var(--corte-p); }
.di-mais { margin: -6px 0 14px; font-size: 14px; color: #a9aeb4; }
.di-botoes { display: flex; flex-direction: column; gap: 8px; }
.di-btn { display: block; width: 100%; min-height: 52px; padding: 0 14px; border: 0; clip-path: var(--corte); font: 700 24px/1 "Saira Extra Condensed", "Arial Narrow", sans-serif; letter-spacing: 0; cursor: pointer; }
.di-btn.prim { background: #ece7db; color: #0c0d0f; }
.di-btn.sec { background: #ffffff14; color: #ece7db; }
@keyframes di-entra { from { transform: translateY(-26px); opacity: 0; } }
`;
function popupDoCaso(caso) {
  const { ps } = problemas(deckDoCaso(caso));
  const VISIVEIS = 4;
  const linha = (p) => `<li class="di-culpada">`
    + (p.id !== null ? `<img src="${PEQ(p.id)}" alt="">` : '<span class="di-pts">PTS</span>')
    + `<span class="di-q"><b>${esc(p.id !== null ? nomeDe(p.id) : 'Pontos do deck')}</b><small>${esc(p.linha)}</small></span>`
    + `<span class="di-chip">${esc(p.chip)}</span></li>`;
  return `<div class="di-camada" id="di-camada" role="dialog" hidden aria-modal="true" aria-labelledby="di-tit">
  <div class="di-caixa">
    <div class="di-topo"><span class="di-sinal"></span>
      <span class="di-t"><span class="di-chamada">O duelo não começou</span><h2 id="di-tit">Deck inválido</h2></span>
      <button class="di-xis" id="di-xis" aria-label="Fechar"></button></div>
    <div class="di-corpo">
      <p>O deck <b>${esc(DECK_NOME)}</b> não pode duelar: ${esc(resumoDaFrase(ps))}.</p>
      <p class="di-nota">O servidor não foi chamado: é só o deck que precisa de ajuste.</p>
      <ul class="di-lista">${ps.slice(0, VISIVEIS).map(linha).join('')}</ul>
      ${ps.length > VISIVEIS ? `<p class="di-mais">e mais ${ps.length - VISIVEIS}, que o Deck Builder mostra marcadas.</p>` : ''}
      <div class="di-botoes">
        <button class="di-btn prim" id="di-ajustar">Ajustar no Deck Builder</button>
        <button class="di-btn sec" id="di-outro">Duelar com outro deck</button>
      </div>
    </div>
  </div>
</div>`;
}
const scriptTrilha = `<script>
const ir = (m) => parent.postMessage(m, '*');
const camada = document.getElementById('di-camada');
// A PORTA NOVA: duelar confere o deck AQUI, antes de chamar o campo.
document.getElementById('pn-duelar').onclick = () => { camada.hidden = false; };
document.getElementById('pn-fechar').onclick = () => { document.getElementById('adv-back').classList.remove('show'); };
document.querySelector('.no.aberto:not(.vencido)').onclick = () => { document.getElementById('adv-back').classList.add('show'); };
document.getElementById('di-ajustar').onclick = () => ir({ ir: 'builder' });
document.getElementById('di-outro').onclick = () => ir({ ir: 'seletor' });
document.getElementById('di-xis').onclick = () => { camada.hidden = true; };
addEventListener('message', (e) => { const m = e.data || {}; if ('popup' in m) camada.hidden = !m.popup; });
</script>`;
const TPL_DUELO = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><style>${cssDuelo}</style><link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/estilo-campo.css"></head>
<body class="retrato estilo-grafite">${telaDuelo}</body></html>`;

// ---------------------------------------------------------------- 1b. a TRILHA, com o popup do adversário
const trilha = ler('web/trilha.html');
const cssTrilha = fatiar(trilha, '<style>', '</style>', 'o CSS da Trilha');
let telaTrilha = '<div class="topbar">' + fatiar(trilha, '<div class="topbar">', '<script type="module"', 'a marcação da Trilha');
const NPCS = [
  ['Wevil', 54652250, true], ['Rex Raptor', 28279543, true], ['Mako', 13039848, true], ['Mai Valentine', 15025844, true],
  [ADVERSARIO.nome, ADVERSARIO.capa, false], ['Bandit Keith'], ['Bonz'], ['Kaiba'], ['Yugi'], ['Ishizu'],
];
// O DOM do `render()` de trilha.js. As colunas saem do `quantosCabem` do jogo,
// com a largura do celular da demo menos o recheio do palco (não medido: 28px).
const COLS = quantosCabem(412 - 28, 84, 30);
let quadros = '';
for (let inicio = 0; inicio < NPCS.length; inicio += COLS) {
  const fatia = NPCS.slice(inicio, inicio + COLS);
  quadros += `<div class="linha${(inicio / COLS) % 2 ? ' invertida' : ''}">` + fatia.map(([nome, capa, venceu], k) => {
    const i = inicio + k, aberto = !!capa;
    const liga = i < NPCS.length - 1 ? (k < fatia.length - 1 ? ' liga-lado' : ' liga-baixo') : '';
    return `<div class="no ${aberto ? (venceu ? 'aberto vencido' : 'aberto') : 'trancado'}${liga}"${aberto ? ` style="background-image:url('${CORTE(capa)}')" tabindex="0" role="button"` : ''}>`
      + (aberto ? '' : '<span class="cadeado">🔒</span>') + (venceu ? '<span class="selo">✔</span>' : '')
      + (aberto && !venceu ? '<span class="prox">Próximo</span>' : '') + `<span class="rotulo">${aberto ? esc(nome) : '???'}</span></div>`;
  }).join('') + '</div>';
}
// O DOM do `mostrarPainel` de trilha.js, para o Pegasus.
const painel = '<div class="titulo"><span class="nm">Mundo Toon</span><span class="adv">' + esc(ADVERSARIO.nome) + '</span><span class="dif">difícil</span></div>'
  + `<div class="arte" style="background-image:url('${CORTE(ADVERSARIO.capa)}')"></div>`
  + '<div class="info"><span>tema: <b>Toon</b></span><span>cartas no deck: <b>40</b></span><span>recompensa: <b>300 DP</b></span>'
  + '<span>drop: <b>2 carta(s)</b> de um pool de 24</span></div>'
  + '<div class="acoes"><button class="btn-primary" id="pn-duelar">duelar</button><button id="pn-drops">visualizar lista de drops</button><button id="pn-fechar">fechar</button></div>';
telaTrilha = trocar(telaTrilha, '<span class="dp" id="dp">— DP</span>', '<span class="dp" id="dp">1.250 DP</span>');
telaTrilha = trocar(telaTrilha, '<span class="nome" id="camp-nome">—</span>', '<span class="nome" id="camp-nome">Reino dos Duelistas</span>');
telaTrilha = trocar(telaTrilha, '<span class="conta" id="camp-conta"></span>', `<span class="conta" id="camp-conta">4 de ${NPCS.length} vencidos</span>`);
telaTrilha = trocar(telaTrilha, '<div class="campanha-bar">', `<div class="campanha-bar" style="--feito:${Math.round(400 / NPCS.length)}%">`);
telaTrilha = trocar(telaTrilha, '<div class="trilha" id="trilha"></div>', `<div class="trilha" id="trilha" style="--cols:${COLS}">${quadros}</div>`);
telaTrilha = trocar(telaTrilha, '<div class="adv-back" id="adv-back" role="dialog" aria-modal="true">', '<div class="adv-back show" id="adv-back" role="dialog" aria-modal="true">');
telaTrilha = trocar(telaTrilha, '<div class="painel" id="painel"></div>', `<div class="painel" id="painel">${painel}</div>`);
const trilhaDoCaso = (caso) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><link rel="stylesheet" href="css/gavetas.css"><style>${cssTrilha}</style>
<link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/grafite-telas.css"><style>${cssPopup}</style></head>
<body class="grafite">${telaTrilha}${popupDoCaso(caso)}${scriptTrilha}</body></html>`;

// ---------------------------------------------------------------- 2. o MEUS DECKS como seletor
const meus = ler('web/decks.html');
const cssMeus = fatiar(meus, '<style>', '</style>', 'o CSS do Meus Decks');
function caixaDeDeck(deck, ativo, listaFora) {
  const r = resumoDoDeck(new Deck(deck), { banlist: BANLIST, nomeDe, ativo });
  // A conferência nova: a lista permitida também tira o deck do elegível.
  if (r.elegivel && listaFora) { r.elegivel = false; r.curto = 'fora da lista'; }
  const capa = deck.coverId;
  return `<button class="caixa${r.ativo ? ' ativo' : ''}" data-ok="${r.elegivel ? 1 : 0}" data-nome="${esc(r.nome)}">`
    + `<span class="capa" style="background-image:url('${PEQ(capa)}');--arte:url('${CORTE(capa)}')"></span><span class="nome">${esc(r.nome)}</span>`
    + (r.ativo ? `<span class="uso">Em uso</span><span class="arte-uso"><img alt="" src="${CORTE(capa)}"></span>` : '')
    + `<span class="marca ${r.elegivel ? 'ok' : ''}">${r.elegivel ? '✓' : '!'}</span>`
    + `<span class="linha${r.elegivel ? '' : ' mal'}">${esc(r.elegivel ? `${r.total} cartas` : r.curto)}</span></button>`;
}
function seletorDoCaso(caso) {
  const main = deckDoCaso(caso);
  const caixas = [
    caixaDeDeck({ name: DECK_NOME, coverId: 89631139, main }, true, main.some((id) => FORA_DA_LISTA.has(id))),
    ...OUTROS.map((d) => caixaDeDeck(d, false, d.main.some((id) => FORA_DA_LISTA.has(id)))),
  ].join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><link rel="stylesheet" href="css/vitrine.css"><style>${cssMeus}</style>
<link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/grafite-telas.css">
<style>html, body { background: transparent !important; } .caixa[data-ok="0"] { cursor: default; }</style></head>
<body class="grafite"><div class="fundo show" id="fundo" role="dialog" aria-modal="true" aria-labelledby="sl-tit">
  <div class="cartaz"><h2 id="sl-tit">Duelar com outro deck</h2>
    <div class="grade" id="grade">${caixas}</div>
    <button class="fechar" id="sl-fechar">fechar</button></div></div>
<script>
const ir = (m) => parent.postMessage(m, '*');
document.getElementById('sl-fechar').onclick = () => ir({ ir: 'popup' });
for (const c of document.querySelectorAll('.caixa')) c.onclick = () => { if (c.dataset.ok === '1') ir({ ir: 'acordar', deck: c.dataset.nome }); };
</script></body></html>`;
}

// ---------------------------------------------------------------- 3. o DECK BUILDER com as culpadas marcadas
const builder = ler('web/deck.html');
const cssBuilder = fatiar(builder, '<style>', '</style>', 'o CSS do Deck Builder');
const telaBuilder = '<div class="topbar">' + fatiar(builder, '<div class="topbar">', '<!-- A janela de detalhes', 'a marcação do Deck Builder');
const cssDestaque = `
/* A CARTA CULPADA: cinza, com moldura vermelha por dentro e a faixa com o motivo
   no pé. A arte continua inteira (só sem cor): é por ela que se reconhece a carta. */
.thumb.erro { border-color: var(--red); box-shadow: inset 0 0 0 2px var(--red); }
.thumb.erro img { filter: grayscale(1) brightness(.72); }
.thumb.erro::after { content: attr(data-motivo); position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; padding: 3px 1px 2px;
  background: var(--red); color: #fff; font: 700 10px/1 "Saira Extra Condensed", "Arial Narrow", sans-serif; letter-spacing: .03em; text-align: center; text-transform: uppercase; }
.thumb.erro.chamando { animation: chama .9s steps(1) 3; }
@keyframes chama { 50% { box-shadow: inset 0 0 0 5px var(--ink); } }
/* no pool: a carta que deixaria o deck inválido, marcada antes de entrar */
.thumb.fora::before { content: "FORA"; position: absolute; top: 0; right: 0; z-index: 2; padding: 2px 4px 1px;
  background: #0c0d0fd9; color: var(--mal, #ff8671); font: 700 10px/1 "Saira Extra Condensed", "Arial Narrow", sans-serif; letter-spacing: .04em; }
.thumb.fora img { filter: grayscale(.75) brightness(.7); }
`;
const POOL = [...new Set([...BASE, 14558127, 23434538, 24224830, 55144522, 4031928, 46986414, 74677422, 12580477])];
const AVAIL = (id) => (BANLIST.cardLimits[id] !== undefined ? Math.max(1, BANLIST.cardLimits[id]) : 3);
function builderDoCaso(caso) {
  const main = deckDoCaso(caso);
  const { ps, bl } = problemas(main);
  const marca = new Map();
  for (const p of ps) if (p.id !== null) marca.set(p.id, p.chip);
  if (ps.some((p) => p.tipo === 'pontos')) {
    for (const id of new Set(main)) if (BANLIST.cardPoints[id] && !marca.has(id)) marca.set(id, `${BANLIST.cardPoints[id]} pts`);
  }
  const grupos = new Deck({ main }).grouped('main');
  const grid = grupos.map(({ id, count }) => `<div class="thumb${marca.has(id) ? ' erro chamando' : ''}"${marca.has(id) ? ` data-motivo="${esc(marca.get(id))}"` : ''} data-id="${id}" title="${esc(nomeDe(id))}">`
    + selosDaBanlist(BANLIST, id) + `<img loading="lazy" src="${PEQ(id)}" alt="" draggable="false">`
    + (count > 1 ? `<span class="count">×${count}</span>` : '') + '</div>').join('');
  const conta = (id) => main.filter((x) => x === id).length;
  const pool = POOL.map((id) => {
    const copias = conta(id), avail = AVAIL(id);
    return `<div class="thumb${copias >= avail ? ' full' : ''}${FORA_DA_LISTA.has(id) ? ' fora' : ''}" data-id="${id}" title="${esc(nomeDe(id))}">`
      + `<span class="avail">×${avail}</span>` + selosDaBanlist(BANLIST, id)
      + `<img loading="lazy" src="${PEQ(id)}" alt="" draggable="false">` + (copias ? `<span class="count">${copias}</span>` : '') + '</div>';
  }).join('');
  const status = statusDoBuilder(main, bl);
  let t = telaBuilder;
  t = trocar(t, '<input class="deck-name" id="deck-name" maxlength="40" placeholder="nome do deck">',
    `<input class="deck-name" id="deck-name" maxlength="40" placeholder="nome do deck" value="${esc(DECK_NOME)}">`);
  t = trocar(t, '<select id="deck-select" title="trocar de deck"></select>',
    `<select id="deck-select" title="trocar de deck">${[DECK_NOME, ...OUTROS.map((d) => d.name)].map((n) => `<option>${esc(n)}</option>`).join('')}</select>`);
  t = trocar(t, '<button id="btn-save" class="btn-primary"', `<button id="btn-save" class="btn-primary" disabled`);
  t = trocar(t, '<div class="hint" id="status">carregando banco de cartas…</div>',
    `<div class="hint" id="status" style="color:var(--red)">${esc(status)}</div>`);
  t = trocar(t, '<span class="n" id="main-count">0</span>', `<span class="n good" id="main-count">${main.length}</span>`);
  t = trocar(t, '<span class="n" id="extra-count">0</span>', '<span class="n good" id="extra-count">0</span>');
  t = trocar(t, '<div class="deck-grid" id="main-grid"></div>', `<div class="deck-grid" id="main-grid">${grid}</div>`);
  t = trocar(t, '<div class="zone-empty" id="main-empty">', '<div class="zone-empty" id="main-empty" hidden>');
  t = trocar(t, '<span id="pool-count">—</span>', `<span id="pool-count">${POOL.length} cartas</span>`);
  t = trocar(t, '<div class="pool-grid" id="pool-grid"></div>', `<div class="pool-grid" id="pool-grid">${pool}</div>`);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><link rel="stylesheet" href="css/filtro.css"><link rel="stylesheet" href="css/efeitos.css">
<style>${cssBuilder}</style><link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/grafite-telas.css"><style>${cssDestaque}</style></head>
<body class="grafite">${t}</body></html>`;
}

// ---------------------------------------------------------------- a página
const DADOS = {
  duelo: TPL_DUELO,
  casos: Object.fromEntries(Object.keys(CASOS).map((c) => [c, {
    rot: CASOS[c].rot, trilha: trilhaDoCaso(c), seletor: seletorDoCaso(c), builder: builderDoCaso(c),
  }])),
};
// `</script` e `<!--` dentro do JSON fechariam o <script> da página.
const json = JSON.stringify(DADOS).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

const pagina = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Demo — deck inválido</title>
<style>
  body { margin: 0; padding: 18px; background: #23252c; color: #ccc; font: 14px system-ui, sans-serif; display: flex; gap: 28px; align-items: flex-start; flex-wrap: wrap; }
  .celular { position: relative; width: 412px; height: 915px; border: 1px solid #555; border-radius: 8px; overflow: hidden; background: #000; flex: none; }
  .celular iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
  #por-cima { background: transparent; }
  #por-cima[hidden] { display: none; }
  aside { max-width: 380px; }
  aside h1 { margin: 0 0 6px; font-size: 18px; color: #eee; }
  aside p { margin: 0 0 12px; line-height: 1.45; }
  .casos { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 14px; }
  .casos button, .voltar { padding: 7px 11px; border: 1px solid #555; border-radius: 6px; background: #2f323a; color: #ddd; font: inherit; cursor: pointer; }
  .casos button.on { background: #ece7db; color: #111; border-color: #ece7db; }
</style></head><body>
<div class="celular"><iframe id="tela" title="a tela do jogo"></iframe><iframe id="por-cima" title="o seletor de decks" hidden></iframe></div>
<aside>
  <h1>Demo: deck inválido</h1>
  <p>As telas são as do jogo, fatiadas de <code>web/trilha.html</code>, <code>web/decks.html</code>, <code>web/duel.html</code> e <code>web/deck.html</code>.
  Só são novos o popup "Deck inválido" e o destaque das cartas no Deck Builder. Os botões só trocam de tela: nada é gravado.</p>
  <p>Toque em <b>duelar</b> no popup do Pegasus: o deck é conferido ali, antes de o campo ser chamado.</p>
  <p><b>O que está errado no deck:</b></p>
  <div class="casos" id="casos"></div>
  <button class="voltar" id="voltar">recomeçar na Trilha</button>
</aside>
<script>
const D = ${json};
const tela = document.getElementById('tela'), porCima = document.getElementById('por-cima');
let caso = 'lista';
function recomecar() {
  porCima.hidden = true;
  tela.srcdoc = D.casos[caso].trilha;
}
addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.ir === 'builder') { porCima.hidden = true; tela.srcdoc = D.casos[caso].builder; }
  if (m.ir === 'seletor') { tela.contentWindow.postMessage({ popup: false }, '*'); porCima.srcdoc = D.casos[caso].seletor; porCima.hidden = false; }
  if (m.ir === 'popup') { porCima.hidden = true; tela.contentWindow.postMessage({ popup: true }, '*'); }
  if (m.ir === 'acordar') { porCima.hidden = true; tela.srcdoc = D.duelo; }
});
const casos = document.getElementById('casos');
for (const [c, v] of Object.entries(D.casos)) {
  const b = document.createElement('button');
  b.textContent = v.rot;
  b.onclick = () => { caso = c; for (const x of casos.children) x.classList.toggle('on', x === b); recomecar(); };
  if (c === caso) b.className = 'on';
  casos.append(b);
}
document.getElementById('voltar').onclick = recomecar;
recomecar();
</script></body></html>`;

const saida = path.join(raiz, 'demo-deck-invalido.html');
fs.writeFileSync(saida, pagina);
console.log(`demo-deck-invalido.html gerado em ${saida} (${Math.round(pagina.length / 1024)} KB)`);

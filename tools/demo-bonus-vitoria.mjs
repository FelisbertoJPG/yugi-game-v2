/**
 * **A demo do BÔNUS DE PRIMEIRA VITÓRIA**: gera `demo-bonus-vitoria.html` na
 * raiz, aberta com dois cliques, sem servidor, sem login e sem motor.
 *
 *     node tools/demo-bonus-vitoria.mjs
 *
 * A tela é a do JOGO, fatiada como nas bancadas (regra do dono, 16/12/2026):
 * o duelo em pé (`web/duel.html`: o CSS e a marcação de `<div class="topbar">`
 * até `<div class="gv-back"`, com a tela de fim `#end-overlay` de verdade) e a
 * revelação das cartas pelo MESMO `web/js/revelacao.js` + `css/revelacao.css`.
 *
 * O que é NOVO é só o pedido: o popup do bônus (no molde aprovado do "Deck
 * inválido", `css/deckinvalido.css`, com o verde do prêmio no lugar do vermelho)
 * que aparece ANTES da tela de fim; confirmado, vem o drop sorteado como hoje.
 *
 * Fica de fora o VOO das cartas saindo do rosto do adversário (`chegarDrop`,
 * em `efeitostela.js`, que importa outro módulo e não abre de `file://`): as
 * cartas aparecem já nas vagas. A virada é a de verdade.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ordemDasPilhas } from '../web/js/retrato.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = (rel) => fs.readFileSync(path.join(raiz, rel), 'utf8').replace(/\r\n/g, '\n');
function fatiar(texto, abre, fecha, oQue) {
  const i = texto.indexOf(abre);
  const j = texto.indexOf(fecha, i + abre.length);
  if (i < 0 || j < 0) throw new Error(`nao achei ${oQue} — o marcador "${abre}" mudou?`);
  return texto.slice(i + abre.length, j);
}
function trocar(html, de, para) {
  if (!html.includes(de)) throw new Error(`a marcação mudou: não achei ${de}`);
  return html.replace(de, para);
}
const PEQ = (id) => `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
const CORTE = (id) => `https://images.ygoprodeck.com/images/cards_cropped/${id}.jpg`;

// ---------------------------------------------------------------- o prêmio de mentira
const ADV = { nome: 'Pegasus', deck: 'Mundo Toon', capa: 15259703 };
// O que `premiar_vitoria` devolve (migration 0050): drops com `bonus: true`
// (uma entrada por cópia) e os itens em `bonusItens`.
const BONUS = {
  cartas: [{ id: 15259703, nome: 'Toon World', qtd: 1, nova: true }, { id: 91842653, nome: 'Toon Summoned Skull', qtd: 2, nova: true }],
  itens: [{ tipo: 'icone', nome: 'Pegasus', imagem: CORTE(15259703) }],
};
const SORTEIO = [
  { id: 15025844, nome: 'Mystical Elf', raridade: 'N', nova: false },
  { id: 83764718, nome: 'Monster Reborn', raridade: 'SR', nova: true },
  { id: 40640057, nome: 'Kuriboh', raridade: 'R', nova: false },
];
const DP = 300;

// ---------------------------------------------------------------- a tela do duelo
const duelo = ler('web/duel.html');
const css = fatiar(duelo, '<style>', '</style>', 'o CSS do duelo');
let tela = '<div class="topbar">' + fatiar(duelo, '<div class="topbar">', '<div class="gv-back"', 'a marcação da mesa');
const zona = (cls, rot) => `<div class="zone ${cls}"><span class="zl">${rot}</span></div>`;
const pilha = (rot, nome, n) => `<div class="pilezone" data-nome="${nome}" data-n="${n}"><span class="n">${n}</span>${rot}</div>`;
function fileiras(souEu) {
  const m = `<div class="zonerow">${[0, 1, 2, 3, 4].map((i) => zona('mz', 'M' + i)).join('')}</div>`;
  const s = `<div class="zonerow">${[0, 1, 2, 3, 4].map((i) => zona('sz', 'S' + i)).join('')}</div>`;
  const nomes = { extra: ['EXTRA', 'Extra', 0], banido: ['BAN', 'Ban.', 0], gy: ['GY', 'Cemit.', 9], deck: ['DECK', 'Deck', 21] };
  const p = `<div class="zonerow pilhas ${souEu ? 'meu' : 'dele'}">${ordemDasPilhas(souEu).map((z) => pilha(...nomes[z])).join('')}</div>`;
  return souEu ? m + s + p : p + s + m;
}
tela = trocar(tela, '<div class="rows" id="opp-field"></div>', `<div class="rows" id="opp-field">${fileiras(false)}</div>`);
tela = trocar(tela, '<div class="rows" id="you-field"></div>', `<div class="rows" id="you-field">${fileiras(true)}</div>`);
tela = trocar(tela, '<div class="hud-nome" id="hud-nome1">oponente</div>', `<div class="hud-nome" id="hud-nome1">${ADV.nome}</div>`);
tela = trocar(tela, '<div class="hud-num" id="hud-lp0">8000</div>', '<div class="hud-num" id="hud-lp0">3200</div>');
tela = trocar(tela, '<div class="hud-num" id="hud-lp1">8000</div>', '<div class="hud-num" id="hud-lp1">0</div>');
tela = trocar(tela, '<i id="hud-bar0"></i>', '<i id="hud-bar0" style="width:40%"></i>');
tela = trocar(tela, '<i id="hud-bar1"></i>', '<i id="hud-bar1" style="width:0%"></i>');
tela = trocar(tela, '<span class="hud-icone" id="hud-rosto1"><img src="img/icone.png?v=2" alt=""></span>',
  `<span class="hud-icone carta" id="hud-rosto1"><img src="${PEQ(ADV.capa)}" alt=""></span>`);
// A tela de fim de VITÓRIA, com o texto que `mostrarFimDuelo` escreve.
const novas = SORTEIO.filter((d) => d.nova).length;
tela = trocar(tela, '<h2 id="end-title"></h2>', '<h2 id="end-title">Você venceu!</h2>');
tela = trocar(tela, '<div id="end-sub"></div>', `<div id="end-sub">LP — você 3200 · oponente 0<br><b style="color:var(--gold)">+${DP} DP</b> e <b style="color:var(--gold)">${SORTEIO.length} carta(s)</b> na Coleção`
  + (novas ? ` <b style="color:#ff8a7a">(${novas} nova(s))</b>` : '') + ' — vire para ver:</div>');

// ---------------------------------------------------------------- o popup NOVO
const cssBonus = `
/* O BÔNUS: o molde do "Deck inválido", com o verde do prêmio. */
.di-caixa.bonus { border-top-color: #8fdcb0; }
.bonus .di-chamada { color: #8fdcb0; }
.bonus .di-sinal { background: #8fdcb024 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M12 2.8l2.75 5.95 6.5.7-4.85 4.4 1.35 6.4L12 17l-5.75 3.25 1.35-6.4-4.85-4.4 6.5-.7z' fill='%238fdcb0'/%3E%3C/svg%3E") center / 28px no-repeat; }
.bonus .di-culpada { border-left-color: #8fdcb0; }
.bonus .di-culpada img.icone { width: 46px; height: 46px; margin: 6px -3px; }
.bonus .di-chip { background: #8fdcb0; color: #0c0d0f; }
.bonus .di-chip.nova { background: #ece7db; }
`;
const linha = (img, nome, sub, chips) => `<li class="di-culpada">${img}<span class="di-q"><b>${nome}</b><small>${sub}</small></span>${chips}</li>`;
const popup = `<div class="di-camada" id="bn-camada" role="dialog" aria-modal="true" aria-labelledby="bn-tit">
  <div class="di-caixa bonus">
    <div class="di-topo"><span class="di-sinal"></span>
      <span class="di-t"><span class="di-chamada">Primeira vitória contra ${ADV.nome}</span><h2 id="bn-tit">Bônus</h2></span></div>
    <div class="di-corpo">
      <p>Vencer o deck <b>${ADV.deck}</b> pela primeira vez rende estes prêmios, uma vez só. Eles já estão na sua Coleção.</p>
      <ul class="di-lista">
        ${BONUS.cartas.map((c) => linha(`<img src="${PEQ(c.id)}" alt="">`, c.nome, c.nova ? 'carta nova na Coleção' : 'mais uma cópia na Coleção',
          `${c.nova ? '<span class="di-chip nova">nova</span>' : ''}<span class="di-chip">×${c.qtd}</span>`)).join('')}
        ${BONUS.itens.map((it) => linha(`<img class="icone" src="${it.imagem}" alt="">`, it.nome, 'ícone de perfil: escolha-o no seu perfil, na home',
          '<span class="di-chip">ícone</span>')).join('')}
      </ul>
      <div class="di-botoes"><button class="di-btn prim" id="bn-receber">Receber</button></div>
    </div>
  </div>
</div>`;

const revelacaoJs = ler('web/js/revelacao.js').replace(/^export /gm, '');
const script = `<script>
${revelacaoJs}
const SORTEIO = ${JSON.stringify(SORTEIO)};
const $ = (id) => document.getElementById(id);
function liberar(pode) { $('end-home').disabled = !pode; $('end-again').disabled = !pode; }
// [Receber]: some o bônus e vem a tela de fim com o drop sorteado, como hoje.
$('bn-receber').onclick = () => {
  $('bn-camada').remove();
  $('end-overlay').hidden = false;
  $('end-overlay').animate([{ opacity: 0 }, { opacity: 1 }], 320);
  liberar(false);
  const nomes = Object.fromEntries(SORTEIO.map((d) => [d.id, d.nome]));
  const rev = montarRevelacao($('end-drops'), SORTEIO.map((d) => ({ id: d.id, raridade: d.raridade, nova: d.nova })), {
    nomeDe: (id) => nomes[id] ?? String(id),
    arte: (id) => 'https://images.ygoprodeck.com/images/cards_small/' + id + '.jpg',
    colunas: 7,
    aoTerminar: () => { $('end-pular').hidden = true; liberar(true); },
  });
  $('end-pular').hidden = false;
  $('end-pular').onclick = () => rev.revelarTudo();
};
</script>`;

const doc = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><link rel="stylesheet" href="css/revelacao.css"><style>${css}</style>
<link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/estilo-campo.css"><link rel="stylesheet" href="css/deckinvalido.css"><style>${cssBonus}</style></head>
<body class="retrato estilo-grafite">${tela}${popup}${script}</body></html>`;

const json = JSON.stringify(doc).replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const pagina = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Demo — bônus de primeira vitória</title>
<style>
  body { margin: 0; padding: 18px; background: #23252c; color: #ccc; font: 14px system-ui, sans-serif; display: flex; gap: 28px; align-items: flex-start; flex-wrap: wrap; }
  .celular { width: 412px; height: 915px; border: 1px solid #555; border-radius: 8px; overflow: hidden; background: #000; flex: none; }
  .celular iframe { width: 100%; height: 100%; border: 0; display: block; }
  aside { max-width: 380px; } aside h1 { margin: 0 0 6px; font-size: 18px; color: #eee; } aside p { margin: 0 0 12px; line-height: 1.45; }
  button { padding: 7px 11px; border: 1px solid #555; border-radius: 6px; background: #2f323a; color: #ddd; font: inherit; cursor: pointer; }
</style></head><body>
<div class="celular"><iframe id="tela" title="a tela do jogo"></iframe></div>
<aside>
  <h1>Demo: bônus de primeira vitória</h1>
  <p>A tela é a do duelo (<code>web/duel.html</code>), e a virada das cartas é a de <code>web/js/revelacao.js</code>.
  Novo é só o popup do bônus, no molde do "Deck inválido" com o verde do prêmio.</p>
  <p>Toque em <b>Receber</b>: vem a tela de vitória com o drop sorteado, como hoje. Toque nas cartas para virar.</p>
  <p>Fica de fora o voo das cartas saindo do rosto do adversário: aqui elas já aparecem nas vagas.</p>
  <button id="de-novo">recomeçar</button>
</aside>
<script>
const DOC = ${json};
const tela = document.getElementById('tela');
const abrir = () => { tela.srcdoc = DOC; };
document.getElementById('de-novo').onclick = abrir;
abrir();
</script></body></html>`;

const saida = path.join(raiz, 'demo-bonus-vitoria.html');
fs.writeFileSync(saida, pagina);
console.log(`demo-bonus-vitoria.html gerado em ${saida} (${Math.round(pagina.length / 1024)} KB)`);

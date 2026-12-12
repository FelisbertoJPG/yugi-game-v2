/**
 * **A bancada do DUELO EM PÉ**: gera `bancada-retrato.html` na raiz, com seis
 * celulares por ESTILO do campo (a sua vez, a mão de 9 com uma carta erguida, o
 * ataque, uma pergunta, e um 390×700 e um 360×640, que é o que sobra com a barra
 * do navegador) — sem servidor, sem login e sem motor.
 *
 *     node tools/bancada-retrato.mjs
 *
 * Existe pela mesma razão das outras bancadas: **layout não se prova em teste
 * de lógica**. O `retrato.test.mjs` prova a cascata, o leque dentro da tela e a
 * ordem do boot; nenhuma asserção dele olha para onde a mesa inclinada
 * aterrissa, nem se a mão cobre as pilhas.
 *
 * O CSS e a marcação fixa são **fatiados** do `web/duel.html`, nunca copiados —
 * uma cópia passaria a valer por si e daria para consertar a bancada publicando
 * o duelo quebrado. O ângulo do leque, a ordem das pilhas e o nome da fase
 * vêm do MESMO `web/js/retrato.js`, e o menu da carta erguida é posicionado pelo
 * `posicionarMenu` fatiado do jogo. O que a bancada escreve à mão é só o
 * CONTEÚDO que o motor mandaria (quais cartas, em que zona) e o DOM que o
 * `fieldRows` monta com ele — se a forma desse DOM mudar lá, mude aqui.
 *
 * A arte das cartas vem do ygoprodeck.com, como no jogo: sem internet elas
 * ficam em branco e o layout continua de pé.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { anguloDoLeque, LEQUE_DELE, ordemDasPilhas, nomeDaFase } from '../web/js/retrato.js';
import { ESTILOS } from '../web/js/estilocampo.js';
import { CORES } from '../web/js/corcampo.js';

const FLORESTA = JSON.parse(fs.readFileSync(new URL('../boards/oficial_copia.json', import.meta.url), 'utf8')).background;
import { MODOS } from '../web/js/correntes.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fonte = fs.readFileSync(path.join(raiz, 'web', 'duel.html'), 'utf8').replace(/\r\n/g, '\n');

/** Fatia entre dois marcadores, com erro claro quando o marcador sumiu. */
function fatiar(texto, abre, fecha, oQue, { inclusivo = false } = {}) {
  const i = texto.indexOf(abre);
  const j = texto.indexOf(fecha, i + abre.length);
  if (i < 0 || j < 0) throw new Error(`nao achei ${oQue} em web/duel.html — o marcador "${abre}" mudou?`);
  return inclusivo ? texto.slice(i, j + fecha.length) : texto.slice(i + abre.length, j);
}

const css = fatiar(fonte, '<style>', '</style>', 'o CSS do duelo');
// Da barra do topo até o fim da arena e do log: a marcação FIXA da tela.
const marcacao = '<div class="topbar">'
  + fatiar(fonte, '<div class="topbar">', '<div class="gv-back"', 'a marcação da mesa');
const posicionarMenu = fatiar(fonte, 'function posicionarMenu(m, ancora) {', '\n}\n', 'o posicionarMenu', { inclusivo: true });

const geometria = fs.readFileSync(path.join(raiz, 'web/js/setaataque.js'), 'utf8').replace(/^export /gm, '');
const ART = (id) => `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;

// ---------------------------------------------------------------- peças
// O mesmo DOM que `zoneEl`, `pilhaEl`, `deckEl` e `extraEl` montam.
function zona(cls, rotulo, carta = null, ancora = '') {
  let dentro = `<span class="zl">${rotulo}</span>`;
  if (carta) {
    const giro = cls === 'mz' && carta.def ? ' style="transform: rotate(90deg) scale(.82)"' : '';
    dentro += carta.virada
      ? `<div class="back" style="width:100%;height:100%${cls === 'mz' && carta.def ? ';transform:rotate(90deg) scale(.82)' : ''}"></div>`
      : `<img src="${ART(carta.id)}" alt=""${giro}>`;
    if (cls === 'mz' && !carta.virada && carta.atk != null) {
      dentro += `<span class="atk"><i>ATK </i>${carta.atk}</span><span class="def"><i>DEF </i>${carta.defv}</span>`;
    }
  }
  return `<div class="zone ${cls}${carta?.briga ? ' no-ataque' : ''}${carta?.brilho ? ` brilho-${carta.brilho}` : ''}">${dentro}</div>`;
}
const pilhaComArte = (rot, n, topo, nome) => n
  ? `<div class="pilezone has comarte" data-nome="${nome}" data-n="${n}"><img src="${ART(topo)}" alt=""><span class="rot">${rot}</span><span class="n">${n}</span></div>`
  : `<div class="pilezone" data-nome="${nome}" data-n="0"><span class="n">0</span>${rot}</div>`;
const pilhaContada = (rot, n, nome) => n
  ? `<div class="pilezone verso" data-nome="${nome}" data-n="${n}" style="border-style:solid;border-color:#6b4a1e"><span class="n">${n}</span>${rot}</div>`
  : `<div class="pilezone" data-nome="${nome}" data-n="0"><span class="n" style="color:var(--red)">0</span>${rot}</div>`;

// ---------------------------------------------------------------- o duelo de mentira
const MESA = {
  0: {
    m: [{ virada: true, def: true, brilho: 'acao' }, { id: 89631139, atk: 3000, defv: 2500 }, { id: 46986414, atk: 2500, defv: 2100 }, null, null],
    s: [{ id: 72302403 }, { virada: true, brilho: 'efeito' }, null, null, null],
    f: { id: 59197169 }, gy: [4, 55144522], ban: [0], deck: 28, extra: 3,
  },
  1: {
    m: [null, { id: 6368038, def: true, atk: 1200, defv: 2100 }, { id: 74677422, atk: 2400, defv: 2000 }, { virada: true, def: true }, null],
    s: [{ virada: true }, null, { virada: true }, null, null],
    f: null, gy: [7, 12580477], ban: [2, 4206964], deck: 30, extra: 0,
  },
};
const MAO6 = [83764718, 44095762, 40640057, 91152256, 53129443, 15025844];
const MAO9 = [...MAO6, 70781052, 5318639, 32452818];

function fileiras(p, ataque) {
  const souEu = p === 0;
  const f = { ...MESA[p] };
  // o Dragão Branco batendo no Red-Eyes
  if (ataque) f.m = f.m.map((c) => (c && [89631139, 74677422].includes(c.id) ? { ...c, briga: true } : c));
  const mrow = `<div class="zonerow">${f.m.map((c, i) => zona('mz', 'M' + i, c)).join('')}</div>`;
  const srow = `<div class="zonerow">${f.s.map((c, i) => zona('sz', 'S' + i, c)).join('')}</div>`;
  const pilha = {
    extra: () => pilhaContada('EXTRA', f.extra, 'Extra'),
    banido: () => pilhaComArte('BAN', f.ban[0], f.ban[1], 'Ban.'),
    gy: () => pilhaComArte('GY', f.gy[0], f.gy[1], 'Cemit.').replace('comarte"', souEu ? 'comarte ativavel brilho-efeito"' : 'comarte"'),
    deck: () => pilhaContada('DECK', f.deck, 'Deck'),
  };
  const prow = `<div class="zonerow pilhas ${souEu ? 'meu' : 'dele'}">${ordemDasPilhas(souEu).map((z) => pilha[z]()).join('')}</div>`;
  return `<div class="rows">${souEu ? mrow + srow + prow : prow + srow + mrow}</div>`;
}

function meio(fase, turno, turnoNo) {
  const campo = (p, cls) => zona('fz', 'F', MESA[p].f).replace('class="zone fz"', `class="zone fz ${cls}"`);
  return campo(0, 'campo-meu')
    + `<div class="fases-retrato"><span class="fr-turno">Turno ${turnoNo}</span><span class="fr-fase">${nomeDaFase(fase)}</span><div class="fr-botoes">`
    + (turno === 0 ? '<button>Batalhar</button><button>Encerrar</button>' : '<span class="fr-espera">vez do adversário</span>') + '</div></div>'
    + campo(1, 'campo-dele');
}

const maoMinha = (ids, erguida) => ids.map((id, h) =>
  `<div class="card playable${h === erguida ? ' selected' : ''}${['', '', ' brilho-acao', ' brilho-acao', ' brilho-efeito', ''][h] ?? ''}" style="--a:${anguloDoLeque(h, ids.length)}deg;--z:${h}">`
  + `<img src="${ART(id)}" alt="" draggable="false"></div>`).join('');
const maoDele = (n) => Array.from({ length: n }, (_, i) =>
  `<div class="card" style="--a:${-anguloDoLeque(i, n, LEQUE_DELE)}deg"><div class="back"></div></div>`).join('');

const correntes = `<div class="chain-mode"><b>correntes</b><div class="botoes">${
  Object.entries(MODOS).map(([m, r]) => `<button${m === 'auto' ? ' class="on"' : ''}>${r}</button>`).join('')}</div></div>`;

/** Troca um pedaço EXATO da marcação; sumiu, a bancada quebra alto. */
function trocar(html, de, para) {
  if (!html.includes(de)) throw new Error(`a marcação do duelo mudou: não achei ${de}`);
  return html.replace(de, para);
}

function tela({ mao = MAO6, erguida = -1, menu = false, estilo = 'grafite', ataque = false, pergunta = false, cor = '', fundo = '' } = {}) {
  let corpo = marcacao;
  corpo = trocar(corpo, '<div class="rows" id="opp-field"></div>', `<div class="rows" id="opp-field">${fileiras(1, ataque)}</div>`);
  corpo = trocar(corpo, '<div class="midbar" id="mid"></div>', `<div class="midbar" id="mid">${meio(ataque ? 0x8 : 0x4, pergunta ? 1 : 0, 5)}</div>`);
  corpo = trocar(corpo, '<div class="rows" id="you-field"></div>', `<div class="rows" id="you-field">${fileiras(0, ataque)}</div>`);
  corpo = trocar(corpo, '<div class="handrow" id="hand-you"></div>', `<div class="handrow" id="hand-you">${maoMinha(mao, erguida)}</div>`);
  corpo = trocar(corpo, '<div class="handrow opp" id="hand-opp"></div>', `<div class="handrow opp" id="hand-opp">${maoDele(5)}</div>`);
  corpo = trocar(corpo, '<div class="escolha so-retrato" id="estilo-campo"></div>', `<div class="escolha so-retrato" id="estilo-campo"><b>estilo do campo</b><div>${
    Object.entries(ESTILOS).map(([id, n]) => `<button${id === estilo ? ' class="on"' : ''}>${n}</button>`).join('')}</div></div>`);
  if (pergunta) {
    corpo = trocar(corpo, '<div id="chain-overlay" hidden>', '<div id="chain-overlay">');
    corpo = trocar(corpo, '<div class="sub" id="chain-sub"></div>', '<div class="sub" id="chain-sub">O adversário declarou um ataque com Red-Eyes Black Dragon.</div>');
    corpo = trocar(corpo, '<div class="chain-cards" id="chain-cards"></div>', `<div class="chain-cards" id="chain-cards"><div class="chain-opt"><img src="${ART(44095762)}" alt=""><div class="txt"><div class="nome">Mirror Force</div><div class="carta">When an opponent's monster declares an attack: Destroy all your opponent's Attack Position monsters.</div></div></div></div>`);
  }
  corpo = trocar(corpo, '<div class="correntes-retrato so-retrato" id="correntes-retrato"></div>',
    `<div class="correntes-retrato so-retrato" id="correntes-retrato">${correntes}</div>`);
  corpo = trocar(corpo, '<div class="hud-num" id="hud-lp0">8000</div>', '<div class="hud-num" id="hud-lp0">6500</div>');
  corpo = trocar(corpo, '<div class="hud-num" id="hud-lp1">8000</div>', '<div class="hud-num" id="hud-lp1">5400</div>');
  corpo = trocar(corpo, '<i id="hud-bar0"></i>', '<i id="hud-bar0" style="width:81%"></i>');
  corpo = trocar(corpo, '<i id="hud-bar1"></i>', '<i id="hud-bar1" style="width:67%"></i>');
  corpo = trocar(corpo, '<div class="hud-nome" id="hud-nome1">oponente</div>', '<div class="hud-nome" id="hud-nome1">Rex Raptor</div>');
  corpo = trocar(corpo, '<div class="hud-side you" id="hud-p0">', '<div class="hud-side you on" id="hud-p0" style="--vida:81%">');
  corpo = trocar(corpo, '<div class="hud-side opp" id="hud-p1">', '<div class="hud-side opp" id="hud-p1" style="--vida:67%">');
  // o rosto do NPC: a carta de capa do deck, recortada na janela da arte
  corpo = trocar(corpo, '<span class="hud-icone" id="hud-rosto1"><img src="img/icone.png" alt=""></span>',
    `<span class="hud-icone carta" id="hud-rosto1"><img src="${ART(74677422)}" alt=""></span>`);
  corpo = trocar(corpo, '<span class="prompt" id="prompt">—</span>',
    '<span class="prompt" id="prompt">Sua vez: toque numa carta para escolher o que fazer.</span>');
  // O menu da carta erguida: o MESMO DOM de `abrirMenuCarta`, posicionado
  // pelo `posicionarMenu` do jogo quando a página abre.
  const itens = erguida >= 0
    ? '<div class="mtitulo">Celtic Guardian</div>'
      + '<button class="mi prim"><span class="ic">⚔️</span><span>Invocar</span></button>'
      + '<button class="mi"><span class="ic">▤</span><span>Posicionar</span></button>'
      + '<button class="mi"><span class="ic">🔍</span><span>Detalhes</span></button>'
      + '<button class="mi cancelar"><span class="ic">✖</span><span>Cancelar</span></button>'
    : '';
  corpo = trocar(corpo, '<div id="cardmenu"></div>', `<div id="cardmenu"${erguida >= 0 ? ' class="show"' : ''}>${itens}</div>`);
  const script = erguida >= 0
    ? `<script>${posicionarMenu}\naddEventListener('load', () => posicionarMenu(document.getElementById('cardmenu'), document.querySelector('#hand-you .card.selected')));</script>`
    : '';
  // A seta do ataque, com a MESMA conta do jogo, entre as duas zonas acesas.
  const seta = ataque ? `<script>${geometria}
addEventListener('load', () => {
  const [b, a] = [...document.querySelectorAll('.no-ataque')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width }; });
  const g = geometriaDaSeta(a, b, a.w * .3), s = document.getElementById('atk-seta');
  s.removeAttribute('hidden'); s.classList.add('mira'); s.setAttribute('viewBox', '0 0 ' + innerWidth + ' ' + innerHeight);
  s.innerHTML = '<path class="halo" d="' + g.d + '"/><path class="corpo" d="' + g.d + '"/><polygon class="ponta" points="' + g.abas + '"/>';
});</script>` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><style>${css}</style><link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/estilo-campo.css"></head>
<body class="retrato${fundo ? ' com-fundo' : ''} estilo-${estilo}${menu ? ' menu-aberto' : ''}${ataque ? ' em-ataque' : ''}"${cor ? ` data-cor="${cor}"` : ''}${fundo ? ` style="--fundo:url(${fundo})"` : ''}>${corpo}${script}${seta}</body></html>`;
}

/** Os anéis que o `brilhar` do jogo põe em quem tem efeito. */
const comOndas = (html) => html.replace(/(<div class="[^"]*brilho-efeito[^"]*"[^>]*>)/g, '$1<i class="onda"></i><i class="onda"></i>');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const celular = (titulo, w, h, html) => `<figure><figcaption>${titulo} — ${w}×${h}</figcaption>
<iframe width="${w}" height="${h}" srcdoc="${esc(comOndas(html))}"></iframe></figure>`;

const pagina = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Bancada — duelo em pé</title>
<style>
  body { margin: 0; padding: 18px; background: #23252c; color: #ccc; font: 13px system-ui, sans-serif; }
  .fila { display: flex; gap: 22px; flex-wrap: wrap; align-items: flex-start; }
  figure { margin: 0; } figcaption { margin-bottom: 6px; }
  iframe { border: 1px solid #555; border-radius: 8px; background: #000; display: block; }
</style></head><body>
<p>O DUELO EM PÉ (web/duel.html, <code>body.retrato</code>), com um duelo de mentira. CSS e marcação fatiados do jogo.</p>
${Object.keys(ESTILOS).map((estilo) => `<h2>${ESTILOS[estilo]}</h2><div class="fila">
${celular('a sua vez', 412, 915, tela({ estilo }))}
${celular('mão de 9, uma carta erguida', 412, 915, tela({ estilo, mao: MAO9, erguida: 3 }))}
${celular('o ataque', 390, 844, tela({ estilo, ataque: true }))}
${celular('a pergunta', 390, 844, tela({ estilo, pergunta: true }))}
${celular('com a barra do navegador', 390, 700, tela({ estilo }))}
${celular('menu do ≡ aberto', 360, 640, tela({ estilo, menu: true }))}
</div><div class="fila">${celular('com imagem de campo', 390, 780, tela({ estilo, fundo: FLORESTA }))}${CORES.map((cor) => celular(cor, 390, 780, tela({ estilo, cor }))).join('')}</div>`).join('')}</body></html>`;

const saida = path.join(raiz, 'bancada-retrato.html');
fs.writeFileSync(saida, pagina);
console.log(`bancada-retrato.html gerado em ${saida}`);

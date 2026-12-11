/**
 * A TRILHA SEM O PAINEL AO LADO — `node web/js/trilhapopup.test.mjs`
 *
 * O pedido (11/12/2026): *"ajusta a trilha de duelos pra mostrar a trilha, sem
 * o quadrado de [passe o mouse por um quadro liberado da trilha para ver o
 * adversário]… vamos ter a info através de um popup após selecionar o
 * adversário. O popup pode ser exatamente o mesmo, porém diminui a carta… e faz
 * ela caber por inteiro… e claro tem que ter um botão [fechar]"*.
 *
 * Fotografado a 412px ANTES: o painel fixo de 320px comia a tela, a trilha
 * ficava numa coluna cortada na direita, e o [duelar] ficava abaixo do fim da
 * janela. O que erra CALADO, e é o que se guarda aqui:
 *
 *   • a CAMADA do popup: acima do toast, o "vença o deck anterior" do seletor
 *     some atrás do vidro; acima da lista de drops, a lista abre ESCONDIDA
 *     atrás do popup que a chamou — os dois parecem "o botão não faz nada";
 *   • a carta que encolhe: numa coluna flex de altura limitada os filhos
 *     encolhem para caber, e a carta perde altura sem erro nenhum;
 *   • a conta da serpentina no celular: as medidas moram no CSS e o JS as lê;
 *     um par `--no`/`--gap` que não deixa caber três volta aos dois por
 *     fileira, e ninguém repara que poderia ser diferente;
 *   • o redesenho (girar o celular) fechando o popup de quem está lendo.
 *
 * Layout se prova olhando: a trilha e o popup foram fotografados a 412px.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { quantosCabem } from './serpentina.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const semComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

const HTML = ler('trilha.html');
const CSS = semComentarios(HTML.slice(HTML.indexOf('<style>'), HTML.indexOf('</style>')));
const JS = ler('js/trilha.js');
/** O corpo de uma regra CSS pelo seletor exato (a primeira, fora de @media). */
const regra = (css, sel) => {
  const m = css.match(new RegExp(`(^|\\n)\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `não achei a regra ${sel}`);
  return m[2];
};
const zIndex = (corpo) => Number(corpo.match(/z-index:\s*(\d+)/)?.[1]);
const fatia = (inicio) => {
  const i = JS.indexOf(inicio);
  assert.ok(i >= 0, `não achei "${inicio}"`);
  return JS.slice(i, JS.indexOf('\n}', i));
};

// ------------------------------------------------------------- sem o painel ao lado
t('o palco é só a trilha — o quadrado do "passe o mouse" saiu', () => {
  const palco = HTML.slice(HTML.indexOf('<div class="palco"'), HTML.indexOf('</div>', HTML.indexOf('id="trilha"')));
  assert.doesNotMatch(palco, /painel/, 'o painel continua ao lado da trilha');
  // o texto VISÍVEL: os comentários contam a história e podem citar a frase
  const visivel = (s) => semComentarios(s).replace(/<!--[\s\S]*?-->/g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(visivel(HTML) + visivel(JS), /Passe o mouse/i);
  assert.doesNotMatch(JS, /onmouseenter|onmouseleave/, 'o mouse voltou a abrir/fechar o painel');
});

t('o quadro LIBERADO abre o popup no toque e no Enter; o trancado não', () => {
  const r = fatia('function render()');
  const i = r.indexOf('if (aberto) {');
  const aberto = r.slice(i, r.indexOf('} else {', i));
  assert.match(aberto, /no\.onclick = \(\) => abrirAdversario\(npc\)/);
  assert.match(aberto, /e\.key === 'Enter'[\s\S]*abrirAdversario\(npc\)/);
  assert.doesNotMatch(r.slice(r.indexOf('} else {', i)), /abrirAdversario/,
    'o quadro trancado abriria o deck e os drops de quem ainda não foi liberado');
});

// ------------------------------------------------------------- o popup
t('o popup tem [fechar], e fecha também fora dele', () => {
  const m = fatia('function mostrarPainel(npc)');
  assert.match(m, /<button id="pn-fechar">fechar<\/button>/);
  assert.match(m, /\$\('pn-fechar'\)\.onclick = fecharAdversario/);
  assert.match(JS, /\$\('adv-back'\)\.onclick = \(e\) => \{ if \(e\.target === \$\('adv-back'\)\) fecharAdversario\(\); \}/);
});

t('o Esc fecha a camada de CIMA: a lista de drops antes do popup', () => {
  const i = JS.indexOf("if (e.key !== 'Escape') return;");
  assert.ok(i > 0, 'sem Esc');
  const bloco = JS.slice(i, JS.indexOf('});', i));
  assert.ok(bloco.indexOf("'drops-back'") < bloco.indexOf('fecharAdversario()'),
    'o Esc fecharia o popup com a lista de drops aberta por cima dele');
  assert.match(bloco, /else if/, 'um Esc fecharia as duas camadas de uma vez');
});

t('a camada do popup fica ACIMA da trilha e ABAIXO do toast e da lista de drops', () => {
  const popup = zIndex(regra(CSS, '.adv-back'));
  const toast = zIndex(regra(semComentarios(ler('css/ui.css')), '.toast'));
  const drops = zIndex(regra(semComentarios(ler('css/gavetas.css')), '.gav-back'));
  assert.ok([popup, toast, drops].every(Number.isFinite), `z-index não lido: ${popup}/${toast}/${drops}`);
  assert.ok(popup > 0);
  assert.ok(popup < toast, `popup ${popup} ≥ toast ${toast}: o "vença o deck anterior" some atrás do vidro`);
  assert.ok(popup < drops, `popup ${popup} ≥ drops ${drops}: a lista de drops abriria escondida`);
});

t('a carta cabe INTEIRA: largura fixa, proporção da carta, `contain`', () => {
  const arte = regra(CSS, '.painel .arte');
  assert.match(arte, /aspect-ratio:\s*59\s*\/\s*86/);
  assert.match(arte, /center\/contain/, 'sem contain a carta é recortada');
  const largura = Number(arte.match(/(?:^|;|\n)\s*width:\s*(\d+)px/)?.[1]);
  const popup = Number(regra(CSS, '.painel').match(/width:\s*min\((\d+)px/)?.[1]);
  assert.ok(largura > 0 && popup > 0, 'larguras não lidas');
  assert.ok(largura <= popup / 2, `a carta (${largura}px) ainda ocupa o popup (${popup}px) quase inteiro`);
  assert.doesNotMatch(arte, /min-height/, 'a altura mínima antiga voltou');
});

t('nada no popup encolhe; se não couber, ele ROLA', () => {
  assert.match(CSS, /\.painel > \* \{ flex: none; \}/, 'a carta encolheria na coluna flex');
  const p = regra(CSS, '.painel');
  assert.match(p, /max-height:\s*100%/);
  assert.match(p, /overflow-y:\s*auto/);
  // CONTROLE: o painel não é mais o lateral fixo
  assert.doesNotMatch(p, /sticky/);
});

t('o redesenho (girar o celular) não fecha o popup', () => {
  assert.doesNotMatch(fatia('function render()'), /fecharAdversario|adv-back/);
  assert.doesNotMatch(fatia('function agendarRedesenho()'), /fecharAdversario|adv-back/);
  assert.ok(HTML.indexOf('id="adv-back"') > HTML.indexOf('id="trilha"'), 'o popup morando dentro da trilha seria apagado pelo replaceChildren');
});

// ------------------------------------------------------------- o celular
t('no celular cabem TRÊS por fileira até numa tela de 360px (com as medidas do PC, dois)', () => {
  const base = regra(CSS, '.trilha');
  const n = (s, v) => Number(s.match(new RegExp(`${v}:\\s*(\\d+)px`))?.[1]);
  const media = CSS.slice(CSS.indexOf('@media (max-width: 880px)'));
  assert.ok(CSS.indexOf('@media (max-width: 880px)') > CSS.indexOf('.trilha {'), 'a regra do celular vem antes da base e perde a cascata');
  const cel = media.match(/\.trilha\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(media, /\.palco\s*\{\s*padding:\s*14px 12px;/, 'o padding da conta não é o do CSS');
  const util = (tela) => tela - 2 * 12;   // o padding do palco no celular
  for (const tela of [360, 390, 412]) {
    assert.equal(quantosCabem(util(tela), n(cel, '--no'), n(cel, '--gap')), 3, `${tela}px`);
  }
  // CONTROLE: com as medidas do PC, o celular de 360px fica com dois
  assert.equal(quantosCabem(util(360), n(base, '--no'), n(base, '--gap')), 2);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

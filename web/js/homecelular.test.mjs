/**
 * A HOME NO CELULAR — `node web/js/homecelular.test.mjs`
 *
 * O pedido (11/12/2026), com o print da home numa janela de 412px: *"transformar
 * a seção Amigos em um dropdown, algo como 3 botões [Amigos][Chat global]
 * [Notificações] — remover a quantidade de Online do game geral (mantém só no
 * login de adm) e o [sair], além de remover o título do game pra celular"*.
 *
 * Layout se prova OLHANDO (`tools/bancada-home.mjs`, fotografada a 412px dentro
 * de um iframe — o Chrome sem janela não desce abaixo de ~500px). O que se
 * prova aqui é o que erra CALADO no CSS e não aparece na foto de um dia só:
 *
 *   • a CASCATA: uma regra do celular escrita ANTES da regra que ela sobrescreve,
 *     com a mesma especificidade, perde — o título continuaria no celular, sem
 *     erro nenhum;
 *   • o PC: o botão [Amigos] e o rótulo curto não podem aparecer lá, e a lista de
 *     amigos tem de continuar sempre aberta;
 *   • o contador de online: só ADMIN o vê, e o `display:flex` dele ganharia do
 *     `[hidden]` sem o guarda.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const HOME = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const CSS = HOME.slice(HOME.indexOf('<style>'), HOME.indexOf('</style>'));
const MARKUP = HOME.slice(HOME.indexOf('<body>'), HOME.indexOf('<script'));
const JS = HOME.slice(HOME.indexOf('<script type="module">'));

/** Os blocos `@media (max-width: …)` do CSS, cada um com onde começa. */
function blocosDoCelular(css) {
  const blocos = [];
  for (const m of css.matchAll(/@media \(max-width: (\d+)px\) \{/g)) {
    let prof = 1, i = m.index + m[0].length;
    while (prof > 0 && i < css.length) { if (css[i] === '{') prof++; else if (css[i] === '}') prof--; i++; }
    blocos.push({ largura: Number(m[1]), inicio: m.index, texto: css.slice(m.index, i) });
  }
  return blocos;
}

/**
 * A regra do celular para `seletor` com `decl` vem DEPOIS da regra base de
 * `base`? (Mesma especificidade: quem vem depois ganha.)
 */
function celularVenceBase(css, base, seletor, decl) {
  const iBase = css.search(new RegExp(`(^|\\n)\\s*${base.replace(/[.#[\]]/g, '\\$&')}\\s*\\{`));
  const bloco = blocosDoCelular(css).find((b) => b.texto.includes(`${seletor} {`) && b.texto.includes(decl));
  if (iBase < 0 || !bloco) return null;
  return bloco.inicio > iBase;
}

t('no celular o título e o [sair] somem — e a regra vence a base na cascata', () => {
  assert.equal(celularVenceBase(CSS, '.title', '.title', 'display: none'), true,
    'a regra do celular para .title vem antes da base — o título continuaria lá');
  // o [sair] é por id: especificidade maior, mas a regra tem de existir
  assert.ok(blocosDoCelular(CSS).some((b) => /#btn-logout \{ display: none; \}/.test(b.texto)));
  // CONTROLE: a mesma conferência com a regra posta ANTES da base diz que perde
  const torto = '@media (max-width: 880px) { .title { display: none; } }\n  .title { text-align: center; }';
  assert.equal(celularVenceBase(torto, '.title', '.title', 'display: none'), false);
});

t('no PC: sem botão [Amigos], sem rótulo curto, e a lista sempre aberta', () => {
  // `.btn-amigos` também é `.notif-btn` (display:flex): o `none` precisa vir DEPOIS
  assert.ok(CSS.indexOf('.btn-amigos { display: none; }') > CSS.indexOf('.notif-btn { display: flex;'),
    'o botão [Amigos] apareceria no PC');
  assert.ok(CSS.indexOf('.so-cel { display: none; }') >= 0);
  // a lista no PC é a classe, não um estilo inline — o inline venceria o celular
  assert.match(CSS, /\.amigos-cartao \{ display: flex; flex-direction: column; flex: 1; min-height: 0; \}/);
  assert.doesNotMatch(MARKUP, /class="cartao amigos-cartao"[^>]*style=/,
    'estilo inline na caixa de amigos: o display:none do celular nunca a fecharia');
});

t('no celular: a fileira [Amigos][Chat global][Notificações] e a lista como dropdown', () => {
  const cel = blocosDoCelular(CSS).find((b) => b.texto.includes('.amigos-aberto'));
  assert.ok(cel, 'não achei a regra do dropdown');
  assert.match(cel.texto, /\.lateral \{ display: grid; grid-template-columns: repeat\(3/);
  // a lista DESCE para depois dos três botões (no DOM ela vem antes)
  const ordem = (sel) => Number(new RegExp(`${sel.replace(/[.#>]/g, '\\$&')} \\{[^}]*order: (\\d)`).exec(cel.texto)?.[1]);
  assert.ok(ordem('.btn-amigos') < ordem('#btn-chat-global'));
  assert.ok(ordem('#btn-chat-global') < ordem('#btn-notif'));
  assert.ok(ordem('#btn-notif') < ordem('.lateral > .amigos-cartao'));
  // fechada por padrão, aberta só com a classe
  assert.match(cel.texto, /\.lateral > \.amigos-cartao \{ display: none;/);
  assert.match(cel.texto, /\.lateral\.amigos-aberto > \.amigos-cartao \{ display: flex; \}/);
  // os três rótulos: AMIGOS, CHAT GLOBAL e o curto das notificações
  assert.match(MARKUP, /id="btn-amigos"[\s\S]*?AMIGOS/);
  assert.match(MARKUP, /class="so-cel">NOTIFICAÇÕES</);
});

t('o botão [Amigos] abre e fecha — sem abrir o teclado do celular', () => {
  const ini = JS.indexOf("$('btn-amigos').onclick");
  assert.ok(ini >= 0, 'o botão [Amigos] não faz nada');
  const corpo = JS.slice(ini, JS.indexOf('};', ini));
  assert.match(corpo, /classList\.toggle\('amigos-aberto'\)/);
  assert.match(corpo, /setAttribute\('aria-expanded'/);
  assert.doesNotMatch(corpo.replace(/\/\/.*$/gm, ''), /\.focus\(/,
    'focar a busca abre o teclado por cima da lista que a pessoa pediu para ver');
  // e o número dele é o de amigos ONLINE, o mesmo da contagem da lista
  assert.match(JS, /\$\('amigos-on'\)\.textContent = String\(onlineAgora\)/);
});

// O nome da conta aparece UMA vez, no cartão do perfil. O `#user-tag` da barra
// antiga (de antes da lateral) o repetia — no celular, logo abaixo do cartão.
t('o nome da conta aparece uma vez só, no cartão do perfil', () => {
  assert.match(MARKUP, /id="eu-nome"/);
  assert.doesNotMatch(HOME, /id="user-tag"|\$\('user-tag'\)/, 'o nome repetido voltou');
});

t('o contador de online é só de ADMIN', () => {
  assert.match(MARKUP, /id="online-agora" hidden/, 'ele nasce visível — pisca para todo mundo no boot');
  assert.match(JS, /\$\('online-agora'\)\.hidden = !meuPerfilAgora\?\.admin;/);
  // o display:flex dele ganharia do [hidden] sem o guarda
  assert.match(CSS, /\.online-agora\[hidden\] \{ display: none; \}/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

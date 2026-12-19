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
const CEL = readFileSync(new URL('../css/home-celular.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/\/\*[\s\S]*?\*\//g, '');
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
  assert.ok(CSS.indexOf('.so-cel, .heroi, .ic-menu { display: none; }') >= 0);
  // a lista no PC é a classe, não um estilo inline — o inline venceria o celular
  assert.match(CSS, /\.amigos-cartao \{ display: flex; flex-direction: column; flex: 1; min-height: 0; \}/);
  assert.doesNotMatch(MARKUP, /class="cartao amigos-cartao"[^>]*style=/,
    'estilo inline na caixa de amigos: o display:none do celular nunca a fecharia');
});

/** O corpo de uma regra da folha do celular. */
const celular = (sel) => {
  const m = CEL.match(new RegExp(`(?:^|\\n|\\})\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`));
  assert.ok(m, `não achei ${sel} em home-celular.css`);
  return m[1];
};

t('no celular: a arte do deck, o [Jogar], as três portas e os amigos no pé', () => {
  const ordem = (sel) => Number(celular(sel).match(/order:\s*(-?\d+)/)?.[1]);
  assert.ok(ordem('.heroi') < ordem('.menu') && ordem('.menu') < ordem('.btn-amigos') && ordem('.btn-amigos') < ordem('.lateral > .amigos-cartao'));
  assert.equal(ordem('.menu #btn-adv'), -1, 'o [Jogar] é o primeiro');
  // o evento e o duelo são UM botão (19/12/2026), e quem os separa é a tela Jogar
  assert.match(MARKUP, /<button id="btn-adv" class="jogar">\s*<span class="evento-mesa">[\s\S]*?class="jogar-nome">Jogar</);
  assert.doesNotMatch(MARKUP, /id="evento-mesa"/, 'a faixa solta voltou: seriam duas portas');
  assert.match(JS, /\$\('btn-adv'\)\.onclick = \(\) => \(location\.href = 'modos\.html'\)/);
  // a lista de amigos nasce fechada e abre só com a classe
  assert.match(celular('.lateral > .amigos-cartao'), /display: none/);
  assert.match(celular('.lateral.amigos-aberto > .amigos-cartao'), /display: flex/);
});

t('a roupa nova vale só no celular, e entra depois do <style>', () => {
  const fora = CEL.replace(/@media \(max-width: 880px\) \{[\s\S]*\n\}/, '').trim();
  assert.equal(fora, '', 'regra fora da media query: mudaria o PC');
  assert.ok(HOME.indexOf('href="css/home-celular.css"') > HOME.indexOf('</style>'), 'perderia a cascata');
  // no PC o que é do celular não aparece
  assert.match(CSS, /\.so-cel, \.heroi, \.ic-menu \{ display: none; \}/);
});

t('o número de convites APARECE no sino do celular', () => {
  // visto na primeira foto: `#btn-notif .cont { opacity: 0 }` (id) ganhava de
  // `.notif-btn.tem .cont { opacity: 1 }` (classe), e o sino ficava mudo
  const some = CEL.match(/#btn-chat-global \.cont, #btn-notif \.cont \{[^}]*opacity: 0/);
  const volta = CEL.match(/#btn-chat-global\.tem \.cont, #btn-notif\.tem \.cont \{[^}]*opacity: 1/);
  assert.ok(some && volta && volta.index > some.index);
  assert.match(MARKUP, /id="btn-notif">[\s\S]*?NOTIFICAÇÕES/, 'o leitor de tela perdeu o nome do botão');
});

t('o destaque diz a verdade: sem deck convida, com deck incompleto avisa', () => {
  const ini = JS.indexOf('function pintarHeroi('), fim = JS.indexOf('\n}', ini) + 2;
  const els = new Map();
  const $ = (id) => {
    if (!els.has(id)) {
      const c = new Set();
      els.set(id, { c, src: '', textContent: '', getAttribute() { return this.src; },
        classList: { toggle: (k, v) => (v ? c.add(k) : c.delete(k)), remove: (k) => c.delete(k) } });
    }
    return els.get(id);
  };
  const pinta = new Function('$', 'ART_GRANDE', 'customArt', `${JS.slice(ini, fim)}; return pintarHeroi;`)($, (id) => `arte/${id}`, new Map([[950000001, 'data:x']]));
  pinta(null);
  assert.equal($('heroi-nome').textContent, 'Monte o seu primeiro deck');
  pinta({ name: 'Dragões', cover: 89631139 }, true);
  assert.equal($('heroi-arte').src, 'arte/89631139');
  assert.equal($('heroi-sub').textContent, 'deck em uso');
  pinta({ name: 'Dragões', cover: 950000001 }, false);
  assert.equal($('heroi-sub').textContent, 'deck incompleto');
  assert.ok($('heroi-sub').c.has('falta') && $('heroi-arte').c.has('inteira'), 'a carta do Card Builder sairia inteira e cortada');
  $('heroi-arte').onerror();
  assert.equal($('heroi-arte').src, 'img/icone-512.png?v=2', 'sem internet sobraria uma imagem quebrada no meio da tela');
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

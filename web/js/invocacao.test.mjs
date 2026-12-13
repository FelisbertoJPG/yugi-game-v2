/**
 * Testes da INVOCAÇÃO COM ONDA no duelo (13/12/2026, aprovada na bancada).
 *
 * O desenho é `invocarComOnda` (`efeitostela.js`) e se julga OLHANDO, na
 * `animacoes.html`. Aqui fica o que erra CALADO:
 *
 * - o PESO pelo nível (`pesoDoNivel`): até 4 leve, 5 e 6 o tremor, 7 ou mais o
 *   salto. Uma fronteira errada é um Mago Negro que entra leve ou um Celtic
 *   Guardian que levanta a mesa, e o duelo segue igual. As cartas são LIDAS do
 *   índice de verdade, nunca escritas aqui;
 * - QUEM entra com a onda (`ondaDaInvocacao`): o monstro VIRADO não, porque a
 *   cor diria o atributo e o peso, o nível — contar ao adversário o que ele não
 *   pode ver, sem erro nenhum. E o estilo COMPRADO na Loja continua o dele;
 * - QUEM salta (`cartasQueSaltam`, FATIADA do `duel.html`): as cartas das zonas,
 *   nunca a zona que recebe a carta, a zona vazia (o rótulo é filho dela), as
 *   pilhas ou a mão;
 * - e a ESPERA: o `render` que vem depois da invocação troca os elementos da
 *   mesa, e com eles as animações. A primeira versão devolvia a vez 260 ms
 *   depois do pouso — o salto era cortado no meio e parecia um tremelique, e as
 *   cartas longe nem saíam do lugar. Aqui a função roda de verdade, com um DOM
 *   de mentira, e a promessa só pode terminar quando a última carta assentou
 *   (com o par CONTROLE do `leve`, que não espera ninguém).
 *
 *   node web/js/invocacao.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ANIMACOES, pesoDoNivel, ondaDaInvocacao } from './efeitosduelo.js';

const RAIZ = new URL('../../', import.meta.url);
const le = (p) => fs.readFileSync(new URL(p, RAIZ), 'utf8').replace(/\r\n/g, '\n');
let ok = 0, falhou = 0;
const t = (nome, fn) => {
  try { fn(); ok++; console.log(`  ok    ${nome}`); } catch (e) { falhou++; console.log(`  FALHA ${nome}\n        ${e.message}`); }
};
const ta = async (nome, fn) => {
  try { await fn(); ok++; console.log(`  ok    ${nome}`); } catch (e) { falhou++; console.log(`  FALHA ${nome}\n        ${e.message}`); }
};

const indice = JSON.parse(le('ygo-data/data/cards.index.json'));
const carta = (id) => { const c = (Array.isArray(indice) ? indice : Object.values(indice)).find((x) => x.id === id); assert.ok(c, `a carta ${id} sumiu do índice`); return c; };
const CELTIC = 91152256, CAVEIRA = 70781052, MAGO = 46986414, OBELISCO = 10000000, XYZ_RANK4 = 359563;

console.log('\n— o peso pelo nível —');

t('até 4 é leve, 5 e 6 é o tremor, 7 ou mais é o salto (as fronteiras dos dois lados)', () => {
  for (const n of [1, 2, 3, 4]) assert.equal(pesoDoNivel(n), 'leve', `nível ${n}`);
  for (const n of [5, 6]) assert.equal(pesoDoNivel(n), 'tremor', `nível ${n}`);
  for (const n of [7, 8, 10, 12]) assert.equal(pesoDoNivel(n), 'pesado', `nível ${n}`);
});

t('sem nível (carta que o índice não conhece) é leve: na dúvida, nada de tremor', () => {
  for (const n of [0, undefined, null, NaN, '']) assert.equal(pesoDoNivel(n), 'leve', String(n));
});

t('as cartas de verdade: Celtic Guardian leve, Caveira Convocada tremor, Mago Negro e Obelisco pesados', () => {
  const peso = (id) => ondaDaInvocacao(carta(id), { aberta: true }).peso;
  assert.equal(peso(CELTIC), 'leve');
  assert.equal(peso(CAVEIRA), 'tremor');
  assert.equal(peso(MAGO), 'pesado');
  assert.equal(peso(OBELISCO), 'pesado');
});

t('o Xyz conta o rank (o `lv` do índice): um rank 4 entra leve', () => {
  assert.match(carta(XYZ_RANK4).tl, /Xyz/);
  assert.equal(ondaDaInvocacao(carta(XYZ_RANK4), { aberta: true }).peso, 'leve');
});

console.log('\n— quem entra com a onda —');

t('aberta: a onda dupla e os feixes, na cor do ATRIBUTO da carta', () => {
  assert.deepEqual(ondaDaInvocacao(carta(MAGO), { aberta: true }), { onda: 'dupla', feixes: true, corDaOnda: 'atributo', elemento: 'trevas', peso: 'pesado' });
  assert.equal(ondaDaInvocacao(carta(CELTIC), { aberta: true }).elemento, 'terra');
});

t('o DIVINO ganha o elemento dos Deuses (é ele que troca a onda pelo aro de símbolos)', () => {
  assert.equal(ondaDaInvocacao(carta(OBELISCO), { aberta: true }).elemento, 'divino');
});

t('VIRADO não entra com a onda: a cor e o peso contariam o que a carta é (CONTROLE: a mesma aberta entra)', () => {
  for (const id of [CELTIC, CAVEIRA, MAGO, OBELISCO]) {
    assert.equal(ondaDaInvocacao(carta(id), { aberta: false }), null, `${id} virado`);
    assert.notEqual(ondaDaInvocacao(carta(id), { aberta: true }), null, `${id} aberto (controle)`);
  }
});

t('o estilo COMPRADO na Loja continua o dele; sem estilo (adversário sem a informação) é a padrão', () => {
  const comprados = ANIMACOES.invocacao.map((a) => a.id).filter((id) => id !== 'mesa');
  assert.ok(comprados.length >= 2, 'a Pancada e a Energia sumiram do catálogo?');
  for (const estilo of comprados) assert.equal(ondaDaInvocacao(carta(MAGO), { aberta: true, estilo }), null, estilo);
  assert.notEqual(ondaDaInvocacao(carta(MAGO), { aberta: true, estilo: 'mesa' }), null);
  assert.notEqual(ondaDaInvocacao(carta(MAGO), { aberta: true, estilo: undefined }), null);
});

t('carta que o índice não conhece não derruba nada: entra leve, na luz', () => {
  assert.deepEqual(ondaDaInvocacao(null, { aberta: true }), { onda: 'dupla', feixes: true, corDaOnda: 'atributo', elemento: 'luz', peso: 'leve' });
});

console.log('\n— a cola do duel.html —');

const html = le('web/duel.html');

t('o duel.html importa as duas metades e decide pela carta que chega', () => {
  assert.match(html, /import \{[^}]*\binvocarComOnda\b[^}]*\} from '\.\/js\/efeitostela\.js'/);
  assert.match(html, /import \{[^}]*\bondaDaInvocacao\b[^}]*\} from '\.\/js\/efeitosduelo\.js'/);
  assert.match(html, /ondaDaInvocacao\(db\?\.brief\(ev\.code\), \{ aberta, estilo \}\)/);
  assert.match(html, /vizinhas: cartasQueSaltam\(locAnchor\(ev\.controller, ev\.loc, ev\.seq\)\)/);
});

// `cartasQueSaltam`, fatiada e rodando contra uma mesa de mentira
const fonte = /const cartasQueSaltam = [\s\S]*?;\n/.exec(html)?.[0];
assert.ok(fonte, 'cartasQueSaltam sumiu do duel.html');
const zona = (anchor, filho) => ({ dataset: { anchor }, querySelector: (sel) => (filho && sel.split(',').some((s) => s.trim() === `:scope > ${filho}`) ? {} : null) });
const saltam = (zonas, destino, seletor = []) => new Function('document', `${fonte}; return cartasQueSaltam;`)({
  querySelectorAll: (sel) => { seletor.push(sel); return zonas; },
})(destino);

t('saltam as cartas das zonas, abertas e viradas; nunca a zona que recebe a carta, nem a vazia', () => {
  const aberta = zona('0:4:1', 'img'), virada = zona('1:8:3', '.back'), vazia = zona('0:4:3', null), destino = zona('0:4:2', 'img');
  assert.deepEqual(saltam([aberta, virada, vazia, destino], '0:4:2'), [aberta, virada]);
});

t('a pergunta é só pelas ZONAS da mesa: pilhas (.pilezone) e mão (.card) ficam de fora', () => {
  const seletor = []; saltam([], 'x', seletor);
  assert.deepEqual(seletor, ['#mesa3d .zone']);
  // e nenhuma pilha nem carta da mão carrega a classe `zone` (senão o seletor as pegaria)
  for (const [, cls] of html.matchAll(/className = '((?:pilezone|card)[^']*)'/g)) assert.ok(!/(^|\s)zone(\s|$)/.test(cls), cls);
});

console.log('\n— a espera (efeitostela.js, com um DOM de mentira) —');

class El {
  constructor() { this.style = {}; this.kids = []; this.anims = []; this.removido = false; this.r = { left: 0, top: 0, width: 84, height: 122 }; }
  set innerHTML(h) { this._html = h; this.kids = []; if (/efx-c/.test(h)) { const c = new El(); c.kids = [new El(), new El()]; this.kids = [c]; } }
  get innerHTML() { return this._html ?? ''; }
  get firstChild() { return this.kids[0]; }
  get children() { return this.kids; }
  append(e) { this.kids.push(e); }
  insertBefore(e, antes) { this.kids = this.kids.filter((k) => k !== e); const i = this.kids.indexOf(antes); this.kids.splice(i < 0 ? this.kids.length : i, 0, e); }   // como no DOM: o que já está ali MUDA de lugar
  remove() { this.removido = true; }
  animate(q, o) { this.anims.push({ q, o }); return { finished: this.fim ?? Promise.resolve() }; }
  getBoundingClientRect() { return this.r; }
}
globalThis.document = { createElement: () => new El() };
const { invocarComOnda } = await import('./efeitostela.js');

/** Invoca com uma vizinha cuja animação só termina quando o teste manda. */
function invocaCom(peso, elemento = 'trevas') {
  let soltar; const viz = new El(); viz.r = { left: 300, top: 40, width: 84, height: 122 }; viz.fim = new Promise((r) => { soltar = r; });
  const camada = new El(), sons = [];
  let terminou = false;
  const p = invocarComOnda(camada, {
    de: { left: 0, top: 500, width: 84, height: 122 }, para: { left: 100, top: 200, width: 84, height: 122 }, arte: 'x.jpg', mesa: new El(),
    onda: 'dupla', feixes: true, corDaOnda: 'atributo', elemento, peso, vizinhas: [viz], aoTocar: (s) => sons.push(s),
  }).then(() => { terminou = true; });
  return { p, viz, camada, sons, soltar, terminou: () => terminou };
}
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));

await ta('o salto (7+): a invocação NÃO devolve a vez antes da última carta assentar', async () => {
  const x = invocaCom('pesado');
  await dorme(900);
  assert.equal(x.terminou(), false, 'devolveu a vez com a vizinha ainda no ar — o render cortaria o salto');
  assert.equal(x.viz.anims.length, 1);
  x.soltar(); await x.p;
  assert.equal(x.terminou(), true);
  assert.equal(x.camada.kids[0].removido, true, 'a carta de mentira ficou na camada');
});

await ta('o salto levanta a carta (scale) e o tremor só chacoalha (sem scale)', async () => {
  const pesado = invocaCom('pesado'); await dorme(500); pesado.soltar(); await pesado.p;
  const tremor = invocaCom('tremor'); await dorme(500); tremor.soltar(); await tremor.p;
  assert.ok(pesado.viz.anims[0].q.some((k) => k.scale !== undefined && k.scale !== '1'), 'o pesado não saltou');
  assert.ok(tremor.viz.anims[0].q.every((k) => k.scale === undefined), 'o tremor saltou');
  assert.ok(tremor.viz.anims[0].q.some((k) => k.rotate !== undefined && k.rotate !== '0deg'), 'o tremor não chacoalhou');
  assert.ok(pesado.viz.anims[0].o.duration > tremor.viz.anims[0].o.duration, 'o salto tem de durar mais que o chacoalhar');
});

await ta('CONTROLE: o leve não mexe em ninguém e devolve a vez sozinho', async () => {
  const x = invocaCom('leve');
  await dorme(900);
  assert.equal(x.viz.anims.length, 0, 'o leve mexeu numa vizinha');
  assert.equal(x.terminou(), true, 'o leve ficou esperando uma vizinha que nem se mexeu');
});

await ta('o baque: Pancada no 7+, o de sempre no resto', async () => {
  const sons = {};
  for (const peso of ['leve', 'tremor', 'pesado']) { const x = invocaCom(peso); await dorme(500); x.soltar(); await x.p; sons[peso] = x.sons; }
  assert.deepEqual(sons, { leve: ['invocacao-mesa'], tremor: ['invocacao-mesa'], pesado: ['invocacao-pancada'] });
});

await ta('os Deuses: o aro de símbolos (svg) no lugar do anel de luz; os outros, o anel', async () => {
  const deus = invocaCom('pesado', 'divino'); await dorme(500); deus.soltar(); await deus.p;
  const mago = invocaCom('pesado', 'trevas'); await dorme(500); mago.soltar(); await mago.p;
  const svg = (x) => x.camada.kids.filter((e) => /<svg/.test(e.innerHTML)).length, anel = (x) => x.camada.kids.filter((e) => /radial-gradient\(closest-side/.test(e.style.cssText ?? '') && /border-radius:50%/.test(e.style.cssText ?? '')).length;
  assert.ok(svg(deus) >= 2 && anel(deus) === 0, `Deus: ${svg(deus)} svg, ${anel(deus)} anéis`);
  assert.ok(anel(mago) === 2 && svg(mago) === 0, `Mago: ${svg(mago)} svg, ${anel(mago)} anéis`);
});

console.log(`\n${ok} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);

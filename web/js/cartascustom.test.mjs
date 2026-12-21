/**
 * A CARTA DO CARD BUILDER EM TODA TELA QUE A MOSTRA — `node web/js/cartascustom.test.mjs`
 *
 * O pedido (11/12/2026): *"eu quero poder pegar o card que eu criei e pôr num
 * booster, pôr como drop…"*. Pôr é fácil — é a carta estar no pool do Booster
 * Builder, do Deck Estrutural e da aba DROPS. O que erra CALADO é o depois: a
 * carta do Card Builder não existe no `cards.json` nem no ygoprodeck, e toda
 * tela que a mostra ao jogador precisa saber dela pelo BANCO
 * (`registrarCartasDoBuilder`, em `cartasdobuilder.js`). Sem isso a Loja revela
 * o pacote com a carta em branco e o id cru no lugar do nome, e o Inventário a
 * mostra do mesmo jeito — nenhum erro em lugar nenhum.
 *
 * E um estrago pior, no Inventário: a "limpeza de órfãs" oferece APAGAR da
 * Coleção as cartas sem raridade de booster. A carta do Card Builder ganha só
 * como drop não tem raridade de booster nenhum — e caía ali.
 *
 * As varreduras leem o código das telas; cada uma tem o caso ruim provado.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ID_MIN } from './cardbuilder.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const WEB = new URL('../', import.meta.url);
const ler = (rel) => readFileSync(new URL(rel, WEB), 'utf8');

/** Sabe das cartas do Card Builder: as busca no banco e as põe na tela. */
const conheceOBuilder = (codigo) => /\b(registrarCartasDoBuilder|carregarCartasDoBuilder)\(/.test(codigo);

/**
 * Quem monta a arte de uma carta pelo ygoprodeck e por quê pode não saber do
 * Card Builder. Toda outra tela que monta essa URL PRECISA saber — é a
 * varredura que obriga a próxima tela a decidir isso de propósito.
 */
const SEM_O_BUILDER = {
  'js/carddetail.js': 'a arte da customizada chega pelo `artOf` da tela',
  'js/gavetas.js': 'a arte chega pelo `arte` de quem chama (conferido abaixo)',
  'js/revelacao.js': 'a arte chega pelo `arte` de quem chama (conferido abaixo)',
  'js/cidade.js': 'o Mundo — fora do menu desde 08/09/2026',
  'js/mundo3d.js': 'o Mundo — fora do menu desde 08/09/2026',
  'js/adversario.js': 'capa de deck de NPC na tela antiga de adversário (a Trilha a substituiu)',
  'js/editorcampanhas.js': 'ferramenta de admin (Campanhas): mostra só a capa do NPC',
  'js/previaefeito.js': 'a prévia de uma animação, com duas cartas fixas do banco oficial',
  'npcs.html': 'ferramenta de admin: a carta de assinatura do NPC',
  'campo.html': 'ferramenta de admin: a prévia de mão do editor de tabuleiro',
  'listas.html': 'ferramenta de admin: as Listas não trazem o Card Builder no pool',
};

function telasComArte() {
  const saida = [];
  const olhar = (rel) => {
    if (/images\.ygoprodeck\.com/.test(ler(rel))) saida.push(rel);
  };
  for (const n of readdirSync(WEB)) if (n.endsWith('.html')) olhar(n);
  for (const n of readdirSync(new URL('js/', WEB))) {
    if (n.endsWith('.js')) olhar(`js/${n}`);
  }
  return saida;
}

/** As telas que mostram carta e não sabem do Card Builder, fora as justificadas. */
const semOBuilder = (telas, codigoDe) =>
  telas.filter((rel) => !(rel in SEM_O_BUILDER) && !conheceOBuilder(codigoDe(rel)));

t('toda tela que desenha carta sabe das cartas do Card Builder (ou diz por que não)', () => {
  const telas = telasComArte();
  assert.ok(telas.length >= 15, `só ${telas.length} tela(s) com arte — a varredura cegou`);
  assert.deepEqual(semOBuilder(telas, ler), [],
    'estas telas mostram a carta do Card Builder em branco, com o id no lugar do nome');
  // e a lista de exceções não guarda tela que não existe mais
  for (const rel of Object.keys(SEM_O_BUILDER)) assert.ok(telas.includes(rel), `${rel} saiu da varredura`);
});

t('CONTROLE: a varredura reconhece a tela que não sabe', () => {
  const finge = (rel) => (rel === 'js/loja.js' ? 'const ART = (id) => `https://images.ygoprodeck.com/x/${id}.jpg`;' : ler(rel));
  assert.deepEqual(semOBuilder(['js/loja.js'], finge), ['js/loja.js']);
  assert.deepEqual(semOBuilder(['js/loja.js'], ler), []);
});

t('as telas do JOGADOR que mostram o prêmio sabem do Card Builder', () => {
  // a Loja (pacote e Deck Estrutural), o Inventário (Coleção), a Trilha (o
  // drop de cada deck), o duelo (o drop revelado) e o Deck Builder
  for (const rel of ['js/loja.js', 'js/inventario.js', 'js/trilha.js', 'duel.html', 'js/builder.js']) {
    assert.ok(conheceOBuilder(ler(rel)), rel);
  }
  // e cada uma desenha a arte pelo mapa que o registro enche
  assert.match(ler('js/loja.js'), /registrarCartasDoBuilder\(db, \{ arte: customArt, texto: customDesc \}\)/);
  assert.match(ler('js/inventario.js'), /registrarCartasDoBuilder\(db, \{ arte: customArt, texto: customDesc \}\)/);
  assert.match(ler('js/trilha.js'), /registrarCartasDoBuilder\(db, \{ arte: customArt \}\)/);
  assert.match(ler('js/trilha.js'), /const ART_P = \(id\) => customArt\.get\(Number\(id\)\)/);
});

// `renderGavetas` e `montarRevelacao` têm o ygoprodeck como arte PADRÃO: quem
// chama sem `arte` desenha a carta do Card Builder em branco, calado.
t('quem abre as gavetas ou a revelação passa a arte da tela', () => {
  let chamadas = 0;
  for (const rel of ['js/loja.js', 'js/trilha.js', 'duel.html']) {
    const codigo = ler(rel);
    for (const m of codigo.matchAll(/\b(renderGavetas|montarRevelacao)\(/g)) {
      chamadas++;
      const trecho = codigo.slice(m.index, m.index + 900);
      assert.match(trecho, /\barte:\s*/, `${rel}: ${m[1]} sem \`arte\` — cai no ygoprodeck`);
    }
  }
  assert.ok(chamadas >= 4, `só ${chamadas} chamada(s) — a varredura cegou`);
});

t('a home busca a arte do Card Builder só quando o deck ativo tem uma', () => {
  const home = ler('index.html');
  const copiado = Number(/const ID_MIN_DO_BUILDER = (\d+);/.exec(home)?.[1]);
  assert.equal(copiado, ID_MIN, 'o número da home divergiu do ID_MIN do cardbuilder.js');
  // carregada SOB DEMANDA (import dinâmico), nunca no topo da home
  assert.match(home, /import\('\.\/js\/cartasdobuilder\.js'\)/);
  assert.doesNotMatch(home, /^\s*import .*cartasdobuilder\.js/m);
  // e uma vez só: sem a trava, a carta apagada do banco redesenharia para sempre
  // (a CAPA conta: no celular ela é o destaque da tela, e pode não estar entre as
  // vinte primeiras cartas que o PC mostra)
  assert.match(home, /if \(!buscouCustom && \[deck\.cover, \.\.\.mostradas\]\.some/);
  assert.match(home, /buscouCustom = true;/);
});

t('a limpeza de órfãs do Inventário nunca oferece apagar carta do Card Builder', () => {
  const inv = ler('js/inventario.js');
  const ini = inv.indexOf('function cartasOrfas()');
  assert.ok(ini >= 0, 'cartasOrfas sumiu');
  const corpo = inv.slice(ini, inv.indexOf('}', inv.indexOf('.filter(', ini)) + 1);
  // pela FAIXA, e não pela lista carregada: sem rede a lista vem vazia
  assert.match(corpo, /!ehIdDoBuilder\(id\)/, 'a carta ganha como drop seria oferecida para apagar');
});

t('o Booster Builder e o Deck Estrutural trazem o Card Builder no pool', () => {
  assert.match(ler('js/boosterbuilder.js'), /for \(const \{ entrada \} of await carregarCartasDoBuilder\(\)\) injectCustom\(entrada\)/);
  const est = ler('estrutural.html');
  // ANTES do pool: ele é `inLista1`, e a carta só passa se já estiver no índice
  const registra = est.indexOf('await registrarCartasDoBuilder(db');
  const pool = est.indexOf('pool = db.filter({}).filter(inLista1)');
  assert.ok(registra > 0 && pool > registra, 'o Deck Estrutural monta o pool antes de registrar as cartas');
  assert.match(est, /const ART = \(id\) => customArt\.get\(Number\(id\)\)/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

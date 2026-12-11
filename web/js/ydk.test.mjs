/**
 * Testes do `.ydk` e das gavetas de um deck — `node web/js/ydk.test.mjs`.
 *
 * Duas coisas que erram CALADAS:
 *
 *   • **a leitura do `.ydk`.** Um marcador tratado errado (`#extra`, `!side`,
 *     o `#created by` do topo) não gera erro: devolve um deck com cartas a
 *     menos, ou com o Extra Deck misturado no main. A Loja mostra a lista
 *     incompleta com a maior naturalidade;
 *   • **a ORDEM em que a raridade é procurada.** É a mesma do servidor
 *     (`raridade_da_carta`, migration 0019): o booster vence, o mapa do
 *     estrutural entra depois, e o resto é N. Invertê-la faria a carta
 *     aparecer UR na Loja e ser vendida como N no Inventário, cada tela
 *     "certa" pela sua conta.
 */
import { readFileSync } from 'node:fs';
import { Deck, isExtraDeck } from './deck.js';
import { paraYdk, deYdk, gavetasDoDeck, totalDoDeck, gavetasVazias, RARIDADES,
         raridadesDosEstruturais } from './ydk.js';

let ok = 0, fail = 0;
const eq = (o, e, what) => {
  const a = JSON.stringify(o), b = JSON.stringify(e);
  if (a === b) { ok++; console.log(`  OK    ${what}`); }
  else { fail++; console.error(`  FALHA ${what}\n        veio ${a}\n        esperado ${b}`); }
};
const t = (cond, what) => {
  if (cond) { ok++; console.log(`  OK    ${what}`); }
  else { fail++; console.error(`  FALHA ${what}`); }
};

console.log('=== leitura do .ydk ===');
eq(deYdk('#created by x\n#main\n100\n100\n200\n#extra\n!side\n'),
   { 100: 2, 200: 1 },
   'conta as copias do main');
eq(deYdk('#created by x\n#main\n100\n#extra\n999\n!side\n888\n'),
   { 100: 1, 999: 1 },
   'o EXTRA entra (o servidor o credita na compra); o SIDE fica de fora');
eq(deYdk('100\n100\n'), { 100: 2 },
   'sem cabecalho nenhum, assume main (e o que um .ydk cru tem)');
eq(deYdk('#main\r\n100\r\n100\r\n'), { 100: 2 },
   'aceita fim de linha do Windows (CRLF)');
eq(deYdk('#main\n\n  100  \n\n'), { 100: 1 },
   'ignora linha vazia e espaco em volta do numero');
eq(deYdk('#main\nabc\n-5\n1.5\n'), {},
   'linha que nao e um id inteiro e descartada');
eq(deYdk(''), {}, 'texto vazio da um deck vazio');
eq(deYdk(null), {}, 'sem texto nenhum, deck vazio (nao estoura)');

console.log('\n=== ida e volta ===');
const q = { 100: 3, 200: 2, 300: 1 };
const soMain = () => false;
eq(deYdk(paraYdk(q, soMain)), q, 'paraYdk -> deYdk devolve as mesmas quantidades');
t(paraYdk(q, soMain).includes('#main') && paraYdk(q, soMain).includes('!side'),
  'o texto gerado tem os marcadores que qualquer parser de ydk espera');

// O relato (11/12/2026): *"o deck que eu comprei do gaia botou uma copia da
// fusão no main deck"*. O paraYdk punha TUDO em #main, e o estrutural foi
// vendido assim. Lido pelo mesmo Deck.fromYdk que o jogador usa.
console.log('\n=== Main x Extra: a fusao do Gaia ===');
{
  const FUSAO = 66889139, CAVALEIRO = 6368038;
  const cartas = { [FUSAO]: { tl: 'Fusion Monster' }, [CAVALEIRO]: { tl: 'Normal Monster' } };
  const ehExtra = (id) => isExtraDeck(cartas[id]);
  const gaia = { [CAVALEIRO]: 3, [FUSAO]: 1 };
  const lido = Deck.fromYdk(paraYdk(gaia, ehExtra));
  eq([lido.main, lido.extra], [[CAVALEIRO, CAVALEIRO, CAVALEIRO], [FUSAO]],
     'a fusao sai em #extra, e o resto em #main');
  eq(deYdk(paraYdk(gaia, ehExtra)), gaia,
     'abrir e publicar de novo no editor nao apaga a fusao');
  eq(totalDoDeck(deYdk(paraYdk(gaia, ehExtra))), 4,
     'a Loja lista as 4 cartas, as mesmas que a compra credita');

  // CONTROLE: o que o paraYdk antigo escrevia, e que o teste tem de acusar.
  const antigo = `#created by x\n#main\n${CAVALEIRO}\n${FUSAO}\n#extra\n!side\n`;
  t(Deck.fromYdk(antigo).main.includes(FUSAO), 'CONTROLE: o texto antigo punha a fusao no Main');

  let recusou = false;
  try { paraYdk(gaia); } catch { recusou = true; }
  t(recusou, 'sem dizer quem e de Extra ele RECUSA, em vez de jogar tudo no Main');

  // A tela liga a regra de verdade, e nao uma copia.
  const tela = readFileSync(new URL('../estrutural.html', import.meta.url), 'utf8');
  t(/const ehExtra = \(id\) => isExtraDeck\(db\?\.brief\(id\)\)/.test(tela)
    && /paraYdk\(quantidades, ehExtra\)/.test(tela),
    'o editor de Deck Estrutural publica com a regra do deck.js');
  t(tela.indexOf('!db?.brief(id)') > 0 && tela.indexOf('!db?.brief(id)') < tela.indexOf('paraYdk(quantidades, ehExtra)'),
    'carta que o indice nao conhece barra a publicacao ANTES de gerar o .ydk');
  const builder = readFileSync(new URL('./builder.js', import.meta.url), 'utf8');
  t((builder.match(/consertarZonas\(\);/g) ?? []).length === 3,
    'o Deck Builder arruma as zonas nos tres jeitos de um deck chegar pronto (abrir, importar, NPC)');
}

console.log('\n=== total ===');
t(totalDoDeck(q) === 6, 'totalDoDeck soma as copias, nao as cartas distintas');
t(totalDoDeck(null) === 0, 'sem deck, zero');

console.log('\n=== gavetas: a ordem da raridade ===');
const raridades = { 100: 'N', 200: 'SR' };
const doBooster = (id) => (String(id) === '100' ? 'UR' : null);

eq(gavetasDoDeck({ 100: 1 }, raridades, doBooster),
   { UR: [100], SR: [], R: [], N: [] },
   'o BOOSTER vence o mapa do estrutural (UR, nao N)');
eq(gavetasDoDeck({ 200: 1 }, raridades, doBooster),
   { UR: [], SR: [200], R: [], N: [] },
   'sem booster, vale o mapa do proprio estrutural');
eq(gavetasDoDeck({ 300: 1 }, raridades, doBooster),
   { UR: [], SR: [], R: [], N: [300] },
   'carta que nao esta em lugar nenhum e N — o mesmo default do servidor');
eq(gavetasDoDeck({ 400: 1 }, { 400: 'LENDARIA' }),
   { UR: [], SR: [], R: [], N: [400] },
   'raridade desconhecida cai em N em vez de sumir da lista');
eq(gavetasDoDeck({}, raridades, doBooster), gavetasVazias(),
   'deck vazio devolve as quatro gavetas vazias');
eq(gavetasDoDeck(null), gavetasVazias(),
   'sem deck nenhum, gavetas vazias (nao estoura)');

console.log('\n=== nenhuma carta se perde entre o .ydk e as gavetas ===');
const grande = deYdk(paraYdk({ 100: 3, 200: 3, 300: 2, 400: 1 }, soMain));
const pool = gavetasDoDeck(grande, { 300: 'R' }, (id) => (String(id) === '100' ? 'UR' : null));
t(RARIDADES.reduce((n, r) => n + pool[r].length, 0) === Object.keys(grande).length,
  'toda carta distinta do deck aparece em exatamente uma gaveta');


// ------------------------------------------ raridade vinda dos ESTRUTURAIS
// O booster nao e' a unica fonte: um Deck Estrutural carrega o proprio mapa, e
// e' ele que da' raridade a' carta que nunca entrou em pacote nenhum. Errar
// aqui e' calado — a carta some do preenchimento automatico e do preco.
{
  const A = { nome: 'Dragoes', raridades: { 100: 'UR', 200: 'R' } };
  const B = { nome: 'Insetos', raridades: { 200: 'SR', 300: 'N' } };

  const m = raridadesDosEstruturais([A, B]);
  t(m.get(100) === 'UR', 'carta de um estrutural entra com a raridade dela');
  t(m.get(300) === 'N', '...inclusive a N, que existe de proposito');
  // A MESMA regra do rarityIndex dos boosters e do `order by` da migration
  // 0019: sem ela a carta valeria uma coisa na tela e outra na venda.
  t(m.get(200) === 'SR', 'em dois estruturais, a MAIOR raridade vence');

  t(raridadesDosEstruturais([B, A]).get(200) === 'SR',
    '...independente da ordem em que os estruturais vieram');

  t(m.get(999) === undefined, 'carta fora de todo estrutural nao entra no mapa');
  t(m.size === 3, 'o mapa tem so as cartas que algum estrutural lista');

  t(raridadesDosEstruturais([]).size === 0, 'lista vazia da mapa vazio');
  for (const lixo of [null, undefined, 'x', 42, [null], [{}], [{ raridades: null }]])
    t(raridadesDosEstruturais(lixo).size === 0, `lixo (${JSON.stringify(lixo)}) nao derruba nada`);

  // Uma raridade que as gavetas nao conhecem e' o mesmo que nao ter raridade:
  // o pool de drop e o preco leem a GAVETA, e 'UT' nao existe em nenhum dos
  // dois. Aceita-la poria a carta num quadro que ninguem sorteia.
  const torto = raridadesDosEstruturais([{ raridades: { 10: 'UT', 11: '', 12: 'SR', x: 'UR', 0: 'UR' } }]);
  t(torto.size === 1, 'raridade fora das quatro (e id invalido) sao ignorados');
  t(torto.get(12) === 'SR', '...e a carta boa do mesmo deck continua entrando');
}

console.log(`\n=== ${ok} passaram, ${fail} falharam ===`);
process.exit(fail === 0 ? 0 : 1);

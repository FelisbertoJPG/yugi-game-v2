/**
 * Testes da CONFIGURACAO de drop por NPC.
 *   node web/js/drops.test.mjs
 *
 * O sorteio em si NAO esta' aqui: quem sorteia e' o servidor
 * (`premiar_vitoria`), porque o duelo roda na maquina do jogador e sortear no
 * navegador seria deixar escolher o proprio premio. O que se prova aqui e' o
 * que a TELA depende: que a configuracao aguenta ser editada por gente, e que a
 * porcentagem mostrada e' a mesma conta que o servidor faz.
 */
import {
  normalizarDrops, dropsDoNpc, dropsDoDeck, chancesDe, totalDoPool, poolVazio,
  MAX_DROPS, DROP_ODDS, RARIDADES, planoRapido, chanceDoIcone,
  normalizarBonus, bonusVazio, TIPOS_DE_ITEM, MAX_COPIAS_BONUS,
} from './drops.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const cfg1 = (pool, quantidade = 3) => normalizarDrops({ yugi: { quantidade, pool } }).yugi;

// ------------------------------------------------------------- normalizacao

t('o caso normal passa inteiro, com as quatro gavetas', () => {
  const c = cfg1({ UR: [1], SR: [2], R: [3], N: [4, 5] });
  assert.deepEqual(c, { quantidade: 3, pool: { UR: [1], SR: [2], R: [3], N: [4, 5] } });
});

t('a MESMA carta em duas raridades fica so na primeira (viciaria a chance)', () => {
  const c = cfg1({ UR: [7], SR: [7], N: [7, 8] });
  assert.deepEqual(c.pool.UR, [7]);
  assert.deepEqual(c.pool.SR, []);
  assert.deepEqual(c.pool.N, [8]);
});

t('id repetido, texto, zero e negativo caem fora', () => {
  const c = cfg1({ N: [5, 5, '6', 'abc', 0, -1, null] });
  assert.deepEqual(c.pool.N, [5, 6]);
});

t('o formato ANTIGO (lista simples) vira a gaveta N', () => {
  // E' onde o servidor ja' colocava quem nao esta' em booster nenhum.
  const c = cfg1([10, 20, 20]);
  assert.deepEqual(c.pool.N, [10, 20]);
  assert.equal(totalDoPool(c.pool), 2);
});

t(`quantidade e cortada em ${MAX_DROPS} e nao aceita quebrada`, () => {
  assert.equal(cfg1({ N: [1] }, 999).quantidade, MAX_DROPS);
  assert.equal(cfg1({ N: [1] }, 2.7).quantidade, 2);
});

t('pool vazio ou quantidade 0 SOME da configuracao', () => {
  // Sumir e' o certo: no servidor "sem configuracao" cai no comportamento
  // antigo (a carta de assinatura), e um registro pela metade viraria vitoria
  // sem premio nenhum.
  assert.deepEqual(normalizarDrops({ a: { quantidade: 3, pool: poolVazio() } }), {});
  assert.deepEqual(normalizarDrops({ b: { quantidade: 0, pool: { N: [1] } } }), {});
});

t('lixo no lugar do objeto nao explode', () => {
  assert.deepEqual(normalizarDrops(null), {});
  assert.deepEqual(normalizarDrops({ a: null, b: 'x', c: 42 }), {});
});

t('normalizar duas vezes da o mesmo (a operacao e estavel)', () => {
  const uma = normalizarDrops({ y: { quantidade: 99, pool: { UR: [5, 5], N: ['6'] } } });
  assert.deepEqual(normalizarDrops(uma), uma);
});

t('dropsDoNpc devolve so o do npc pedido', () => {
  const bruto = { yugi: { quantidade: 2, pool: { N: [1] } }, kaiba: { quantidade: 1, pool: { UR: [9] } } };
  assert.deepEqual(dropsDoNpc(bruto, 'yugi').pool.N, [1]);
  assert.equal(dropsDoNpc(bruto, 'joey'), null);
});

// ------------------------------------------------------------ as chances (%)

t('com as quatro raridades, a soma das chances e 100%', () => {
  const ch = chancesDe({ UR: [1], SR: [2], R: [3], N: [4] });
  assert.equal(Math.round(ch.UR + ch.SR + ch.R + ch.N), 100);
  assert.ok(ch.UR < ch.SR && ch.SR < ch.R && ch.R < ch.N, 'a ordem das raridades tem de valer');
});

t('raridade SEM carta vale 0% (nao se promete UR num pool sem UR)', () => {
  const ch = chancesDe({ UR: [], SR: [], R: [1], N: [2] });
  assert.equal(ch.UR, 0);
  assert.equal(ch.SR, 0);
  assert.equal(Math.round(ch.R + ch.N), 100);
});

t('pool de UMA raridade so da 100% para ela', () => {
  // Sem renormalizar, um pool so de N daria 52% e 48% de "nada".
  const ch = chancesDe({ UR: [], SR: [], R: [], N: [1, 2] });
  assert.equal(ch.N, 100);
});

t('pool vazio nao da chance nenhuma (e nao divide por zero)', () => {
  assert.deepEqual(chancesDe(poolVazio()), { UR: 0, SR: 0, R: 0, N: 0 });
  assert.deepEqual(chancesDe(null), { UR: 0, SR: 0, R: 0, N: 0 });
});

t('as chances saem dos PESOS, nao de numero escrito na tela', () => {
  // Se alguem mexer em DROP_ODDS, a tela acompanha sozinha — e este teste
  // continua valendo, porque ele compara com a fonte.
  const ch = chancesDe({ UR: [1], N: [2] });
  const esperado = Math.round((DROP_ODDS.UR / (DROP_ODDS.UR + DROP_ODDS.N)) * 1000) / 10;
  assert.equal(ch.UR, esperado);
});

t('RARIDADES esta na ordem da mais alta para a mais baixa', () => {
  assert.deepEqual(RARIDADES, ['UR', 'SR', 'R', 'N']);
});

// ---------------------------------------------------------------------------
// O POOL QUE SOME QUANDO A QUANTIDADE E' ZERO
//
// Relato: "configurei a pool pro wevil e nao subiu". A gravacao SUBIU — o que
// nao foi junto era o wevil, descartado aqui antes de sair da tela. A regra
// esta' certa (0 carta por vitoria e' o mesmo que nao ter drop), o erro era o
// silencio: o editor apagava a configuracao sem dizer nada.
//
// Estes testes fixam a regra, para o dia em que alguem "consertar" o descarte
// no lugar errado — a correcao e' na TELA (ligar a quantidade na primeira carta
// e avisar quando ela estiver zerada), nao aqui.
{
  const comCartas = { wevil: { quantidade: 0, pool: { UR: [1], SR: [], R: [], N: [2, 3] } } };
  t('pool com carta e quantidade 0 e descartado (e o mesmo que nao ter drop)',
    () => assert.equal(Object.keys(normalizarDrops(comCartas)).length, 0));

  const completo = { wevil: { quantidade: 1, pool: { UR: [1], SR: [], R: [], N: [2, 3] } } };
  t('...e com quantidade 1 ele fica',
    () => assert.equal(normalizarDrops(completo).wevil?.quantidade, 1));

  t('quantidade sem pool nenhum tambem e descartada',
    () => assert.equal(Object.keys(normalizarDrops({ wevil: { quantidade: 3, pool: {} } })).length, 0));

  // O outro NPC nao pode ser levado junto: salvar o wevil errado nao pode
  // apagar a pool do para_dox, que ja' estava publicada.
  const dois = {
    para_dox: { quantidade: 3, pool: { UR: [9], SR: [], R: [], N: [] } },
    wevil: { quantidade: 0, pool: { UR: [1], SR: [], R: [], N: [] } },
  };
  const saida = normalizarDrops(dois);
  t('descartar um NPC nao derruba os outros', () => {
    assert.equal(saida.para_dox?.quantidade, 3);
    assert.ok(!saida.wevil);
  });
}

// ------------------------------------------------------- o pool por DECK
//
// O pool passou a ser por DECK, e nao mais por adversario. E' o que da' sentido
// a destrancar o deck dificil: se o premio fosse o mesmo, escolher o caminho
// mais duro nao teria motivo.
//
// O pool do NPC continua existindo como RESERVA — quem montou um antes disto
// nao perde nada, e um deck novo ja' nasce dropando.
{
  const p = (id) => ({ UR: [], SR: [], R: [], N: [id] });
  const cfg = {
    para_dox: {
      quantidade: 1, pool: p(111),                       // a reserva do NPC
      decks: {
        'Bem-vindo ao Labirinto': { quantidade: 2, pool: p(222) },
        'Guardiao do Portao':     { quantidade: 5, pool: p(333) },
      },
    },
    wevil: { quantidade: 3, pool: p(444) },              // so' o formato antigo
  };

  t('o deck com pool proprio usa o DELE, nao o do NPC', () => {
    assert.deepEqual(dropsDoDeck(cfg, 'para_dox', 'Guardiao do Portao'),
      { quantidade: 5, pool: p(333) });
  });

  t('cada deck tem o seu, sem um vazar no outro', () => {
    assert.deepEqual(dropsDoDeck(cfg, 'para_dox', 'Bem-vindo ao Labirinto'),
      { quantidade: 2, pool: p(222) });
  });

  t('deck SEM pool proprio cai na reserva do NPC', () => {
    assert.deepEqual(dropsDoDeck(cfg, 'para_dox', 'Um Deck Novo'),
      { quantidade: 1, pool: p(111) });
  });

  t('config so no formato antigo vale para qualquer deck', () => {
    assert.deepEqual(dropsDoDeck(cfg, 'wevil', 'Furia dos Insetos'),
      { quantidade: 3, pool: p(444) });
  });

  t('NPC sem configuracao nenhuma continua sem drop', () => {
    assert.equal(dropsDoDeck(cfg, 'kaiba', 'Legend of Blue-Eyes'), null);
  });

  t('sem o nome do deck, vale a reserva do NPC', () => {
    assert.deepEqual(dropsDoDeck(cfg, 'para_dox', ''), { quantidade: 1, pool: p(111) });
  });

  // Um NPC pode ter SO' pools por deck, sem reserva nenhuma. Nesse caso o deck
  // configurado dropa e o que nao esta' na lista nao dropa — e' o unico jeito
  // de dizer "so' o deck dificil da' premio".
  const soDeck = {
    para_dox: { decks: { 'Guardiao do Portao': { quantidade: 4, pool: p(555) } } },
  };
  t('NPC so com pool por deck: o configurado dropa', () => {
    assert.deepEqual(dropsDoDeck(soDeck, 'para_dox', 'Guardiao do Portao'),
      { quantidade: 4, pool: p(555) });
  });
  t('...e o deck de fora dele nao dropa', () => {
    assert.equal(dropsDoDeck(soDeck, 'para_dox', 'Bem-vindo ao Labirinto'), null);
  });
  t('...e o NPC nao some da configuracao por nao ter reserva', () => {
    assert.ok(normalizarDrops(soDeck).para_dox);
  });

  // As mesmas travas do pool do NPC valem dentro de cada deck: um deck com
  // carta e quantidade 0 e' o mesmo que nao ter drop.
  t('deck com quantidade 0 e descartado, como o do NPC', () => {
    const zerado = { para_dox: { decks: { 'X': { quantidade: 0, pool: p(1) } } } };
    assert.ok(!normalizarDrops(zerado).para_dox);
  });

  t('normalizar duas vezes da o mesmo, tambem com decks', () => {
    const uma = normalizarDrops(cfg);
    assert.deepEqual(normalizarDrops(uma), uma);
  });

  // `dropsDoNpc` continua existindo e continua devolvendo a RESERVA — as telas
  // que ainda nao sabem de deck nenhum seguem funcionando.
  t('dropsDoNpc devolve a reserva, sem o mapa de decks dentro', () => {
    assert.deepEqual(dropsDoNpc(cfg, 'para_dox'), { quantidade: 1, pool: p(111) });
  });
}


// ------------------------------------------------------ definir rapido
// O botao [definir rapido] da aba DROPS: pega as cartas do DECK que ja' tem
// raridade e as poe na gaveta de cada uma. O que ele erra, erra CALADO — um
// pool cheio parece certo, e ninguem confere carta por carta o que entrou.
{
  // Raridade de mentira, no lugar do `rarityOf` dos boosters (que fala com o
  // localStorage e nao roda aqui). Quem nao esta' no mapa nao tem raridade,
  // que e' exatamente o caso da carta que nao esta' em booster nenhum.
  const mapa = { 10: 'UR', 11: 'UR', 20: 'SR', 21: 'SR', 30: 'R', 40: 'N' };
  const rar = (id) => mapa[id] ?? null;

  t('pega as cartas com raridade e as separa por gaveta', () => {
    const r = planoRapido([10, 20, 30, 40], poolVazio(), rar);
    assert.deepEqual(r.novas, { UR: [10], SR: [20], R: [30], N: [40] });
    assert.equal(r.total, 4);
  });

  t('carta sem raridade fica de FORA — nao cai em N', () => {
    const r = planoRapido([10, 999, 998], poolVazio(), rar);
    assert.deepEqual(r.novas.N, []);
    assert.deepEqual(r.semRaridade, [999, 998]);
    assert.equal(r.total, 1);
  });

  t('tres copias da mesma carta viram UMA entrada', () => {
    const r = planoRapido([10, 10, 10, 20], poolVazio(), rar);
    assert.deepEqual(r.novas.UR, [10]);
    assert.equal(r.total, 2);
  });

  // Sem isto, o botao desfaz a decisao de quem pos a carta na mao numa gaveta
  // diferente da do booster — que e' justamente o que deixa um adversario
  // largar uma Normal como premio raro.
  t('carta que JA esta no pool nao e mexida, nem para a gaveta do booster', () => {
    const pool = { UR: [], SR: [], R: [], N: [10] };   // a UR posta a mao em N
    const r = planoRapido([10, 20], pool, rar);
    assert.deepEqual(r.novas.UR, []);
    assert.deepEqual(r.jaNoPool, [10]);
    assert.deepEqual(r.novas.SR, [20]);
  });

  t('o deck inteiro ja no pool nao adiciona nada', () => {
    const pool = { UR: [10], SR: [20], R: [], N: [] };
    const r = planoRapido([10, 20], pool, rar);
    assert.equal(r.total, 0);
    assert.deepEqual(r.jaNoPool, [10, 20]);
  });

  t('deck vazio, lixo e id invalido nao derrubam nada', () => {
    for (const entrada of [[], null, undefined, ['x', 0, -1, NaN, null]]) {
      const r = planoRapido(entrada, poolVazio(), rar);
      assert.equal(r.total, 0);
    }
  });

  t('sem funcao de raridade, nada entra (em vez de tudo cair em N)', () => {
    const r = planoRapido([10, 20], poolVazio(), null);
    assert.equal(r.total, 0);
    assert.deepEqual(r.semRaridade, [10, 20]);
  });

  // Uma raridade que o pool nao conhece e' o mesmo que nao ter raridade: o
  // servidor le' a GAVETA gravada, e uma gaveta 'UT' nao existe la'.
  t('raridade fora das quatro gavetas conta como sem raridade', () => {
    const r = planoRapido([10, 20], poolVazio(), (id) => (id === 10 ? 'UT' : 'SR'));
    assert.deepEqual(r.semRaridade, [10]);
    assert.deepEqual(r.novas.SR, [20]);
  });

  // O resultado tem de poder ser gravado direto: e' um pool de verdade, com as
  // quatro gavetas, e nao um objeto so' com as raridades que apareceram.
  t('o resultado e um pool completo, aceito pelo normalizarDrops', () => {
    const r = planoRapido([10, 20], poolVazio(), rar);
    assert.deepEqual(Object.keys(r.novas), RARIDADES);
    const c = normalizarDrops({ yugi: { quantidade: 2, pool: r.novas } }).yugi;
    assert.deepEqual(c.pool, { UR: [10], SR: [20], R: [], N: [] });
  });

  t('a ordem do deck e preservada dentro da gaveta', () => {
    const r = planoRapido([11, 10], poolVazio(), rar);
    assert.deepEqual(r.novas.UR, [11, 10]);
  });
}


// ------------------------------------------------- icone como premio
// O icone e um premio A PARTE do pool de cartas: carta repete e icone nao, e
// as gavetas ja significam a % que a tela promete. Quem sorteia e o servidor
// (`premiar_vitoria`, 0038) — o que se prova aqui e que a CONFIGURACAO
// aguenta ser editada por gente sem virar uma promessa que o banco recusa.
{
  const cfgIcone = (extra) => normalizarDrops({ yugi: { quantidade: 3, pool: { UR: [1] }, ...extra } }).yugi;

  t('a lista de icones e a chance passam inteiras', () => {
    const c = cfgIcone({ icones: ['dourado', 'dragao-azul'], chanceIcone: 5 });
    assert.deepEqual(c.icones, ['dourado', 'dragao-azul']);
    assert.equal(c.chanceIcone, 5);
  });

  t('id repetido entra UMA vez', () => {
    const c = cfgIcone({ icones: ['a', 'a', 'a'], chanceIcone: 5 });
    assert.deepEqual(c.icones, ['a']);
  });

  // O mesmo formato do `check` da coluna `icones.id`: guardar um id que o
  // banco recusaria e guardar configuracao que parece boa e nao e.
  t('id fora do formato de slug e descartado', () => {
    const c = cfgIcone({ icones: ['MAIUSCULO', 'com espaco', 'acentuação', '-comeca-com-traco',
                                  'a'.repeat(40), '', 'valido-1'], chanceIcone: 5 });
    assert.deepEqual(c.icones, ['valido-1']);
  });

  t('lixo no lugar da lista nao derruba nada', () => {
    for (const lixo of [null, undefined, 42, 'x', {}, [null, 0, false]]) {
      const c = cfgIcone({ icones: lixo, chanceIcone: 5 });
      assert.ok(!c.icones, JSON.stringify(lixo));
    }
  });

  // Chance 0 com lista cheia e o mesmo que nao ter icone — e o contrario
  // tambem: uma chance de 5% sobre uma lista vazia nunca daria nada.
  t('chance 0 (ou lista vazia) tira o icone da configuracao', () => {
    assert.ok(!cfgIcone({ icones: ['a'], chanceIcone: 0 }).icones);
    assert.ok(!cfgIcone({ icones: [], chanceIcone: 50 }).icones);
  });

  t('a chance e presa entre 0 e 100, sempre inteira', () => {
    assert.equal(chanceDoIcone(-5), 0);
    assert.equal(chanceDoIcone(999), 100);
    assert.equal(chanceDoIcone(7.9), 7);
    assert.equal(chanceDoIcone(100), 100);
  });

  t('chance invalida vira 0, e nao NaN', () => {
    for (const lixo of [NaN, null, undefined, 'x', {}, Infinity]) {
      assert.equal(chanceDoIcone(lixo), 0, String(lixo));
    }
  });

  // Um deck que so da ICONE e uma configuracao legitima: nem todo adversario
  // precisa largar carta. Antes disto, quantidade 0 fazia a configuracao
  // inteira ser descartada e o icone ia junto, calado.
  t('so icone, sem carta nenhuma, continua sendo configuracao valida', () => {
    const c = normalizarDrops({ yugi: { quantidade: 0, pool: {}, icones: ['a'], chanceIcone: 10 } }).yugi;
    assert.ok(c);
    assert.equal(c.quantidade, 0);
    assert.deepEqual(c.icones, ['a']);
  });

  t('sem carta E sem icone continua sumindo da configuracao', () => {
    assert.ok(!normalizarDrops({ yugi: { quantidade: 0, pool: {}, icones: [], chanceIcone: 0 } }).yugi);
  });

  t('normalizar duas vezes da o mesmo, tambem com icone', () => {
    const uma = normalizarDrops({ yugi: { quantidade: 2, pool: { UR: [1] }, icones: ['a'], chanceIcone: 5 } });
    assert.deepEqual(normalizarDrops(uma), uma);
  });

  // O icone e configurado POR DECK, como o pool: e o que faz o deck dificil
  // valer a pena.
  //
  // Esta asserticao era `assert.ok(d)` — ela so' conferia que a funcao devolveu
  // ALGUMA coisa, e passava com o icone ficando pelo caminho. Foi assim que o
  // bug abaixo viveu: um teste com o nome certo, cobrindo metade do que promete.
  t('o icone tambem vale por deck', () => {
    const cfg = { para_dox: { decks: { 'Labirinto': { quantidade: 0, pool: {}, icones: ['x'], chanceIcone: 3 } } } };
    const d = dropsDoDeck(normalizarDrops(cfg), 'para_dox', 'Labirinto');
    assert.deepEqual(normalizarDrops(cfg).para_dox.decks['Labirinto'].icones, ['x']);
    assert.deepEqual(d.icones, ['x'], 'o icone tem de CHEGAR em quem pediu a configuracao');
    assert.equal(d.chanceIcone, 3);
  });

  // O CICLO COMPLETO, que e' onde o defeito morava: o que o editor salva tem de
  // voltar igual quando ele reabre o deck.
  //
  // O relato: *"tive que salvar 2x; voltei ao deck e o icone nao estava
  // selecionado com a taxa dele"*. A causa era o `dropsDoDeck` remontar a
  // configuracao campo a campo (`{ quantidade, pool }`), deixando o icone para
  // tras — e o objeto continuava parecendo certo. O estrago nao parava em
  // "nao mostrou": a aba DROPS carrega dali, entao o icone voltava como
  // "nenhum selecionado" e o SALVAMENTO SEGUINTE apagava do banco o que estava
  // gravado.
  t('o que o editor salva volta INTEIRO quando ele reabre o deck', () => {
    // exatamente o objeto que `builder.js` grava
    const salvo = {
      panik: {
        decks: {
          'Dark Illusions': {
            quantidade: 2,
            pool: { UR: [1], SR: [], R: [], N: [2, 3] },
            icones: ['panik-sombra'],
            chanceIcone: 5,
          },
        },
      },
    };

    const lido = dropsDoDeck(normalizarDrops(salvo), 'panik', 'Dark Illusions');
    assert.equal(lido.quantidade, 2);
    assert.deepEqual(lido.pool.N, [2, 3]);
    assert.deepEqual(lido.icones, ['panik-sombra'], 'o icone voltou vazio — o editor o apagaria no proximo salvamento');
    assert.equal(lido.chanceIcone, 5, 'a taxa voltou zerada — idem');
  });

  // A reserva por NPC segue a mesma regra: quem configurou o icone no NPC (e nao
  // num deck) tem de ve-lo de volta igual.
  t('a reserva por NPC tambem devolve o icone', () => {
    const cfg = { panik: { quantidade: 1, pool: { N: [9] }, icones: ['a', 'b'], chanceIcone: 7 } };
    const lido = dropsDoDeck(normalizarDrops(cfg), 'panik', 'um deck sem pool proprio');
    assert.deepEqual(lido.icones, ['a', 'b']);
    assert.equal(lido.chanceIcone, 7);
  });

  // PAR CONTROLE: quem NAO tem icone nao pode ganhar os campos do nada. Sem esta
  // metade, um `dropsDoDeck` que devolvesse `icones: []` sempre passaria em tudo
  // acima — e o editor mostraria "0 icones a 0%" onde nao ha' configuracao
  // nenhuma.
  t('par CONTROLE: sem icone configurado, os campos nao aparecem', () => {
    const cfg = { panik: { decks: { 'So Carta': { quantidade: 1, pool: { N: [5] } } } } };
    const lido = dropsDoDeck(normalizarDrops(cfg), 'panik', 'So Carta');
    assert.equal('icones' in lido, false);
    assert.equal('chanceIcone' in lido, false);
  });

  // E a lista dos OUTROS decks nao pode vazar para dentro da configuracao de um:
  // ela nao e' prêmio, e o editor a gravaria de volta aninhada em si mesma.
  t('a lista dos outros decks nao entra na configuracao devolvida', () => {
    const cfg = { panik: { quantidade: 1, pool: { N: [5] }, decks: { X: { quantidade: 1, pool: { N: [6] } } } } };
    const reserva = dropsDoDeck(normalizarDrops(cfg), 'panik', 'deck sem pool');
    assert.equal('decks' in reserva, false);
  });
}
// ------------------------------------------- o quadro do icone e' VISIVEL

/**
 * A escolha de icones e' desenhada dentro de `#icone-escolha`, que mora num
 * `.quadro-corpo` — e o CSS do Deck Builder tem
 * `.quadro:not(.aberto) .quadro-corpo { display: none }`.
 *
 * Os quadros de RARIDADE sao gerados pelo `renderDropPool` e ganham/perdem o
 * `aberto` sozinhos (um por vez). O do icone NAO e' uma gaveta: e' markup fixo,
 * com o cabecalho sem onclick. Sem a classe `aberto` escrita ali, ele nunca a
 * recebe de ninguem — e o `renderIcones` roda certo, enche o DOM, e a tela
 * mostra so' o cabecalho. Foi exatamente o que aconteceu: "nao ta' deixando
 * escolher entre os icones", sem um erro no console.
 *
 * A regra vale para QUALQUER `.quadro-corpo` escrito a mao no HTML, e nao so'
 * para este: markup fixo nao passa pelo codigo que abre e fecha.
 */
{
  const html = readFileSync(new URL('../deck.html', import.meta.url), 'utf8');

  // Compara por TOKEN da lista de classes, e nao por /\bquadro\b/: em JS o
  // traco conta como fronteira de palavra, entao aquele regex casaria tambem
  // com `quadro-head` e `quadro-corpo` — e o teste acusaria o cabecalho, que
  // nao tem corpo nenhum para esconder.
  const quadros = [...html.matchAll(/<(?:section|div)\b[^>]*class="([^"]*)"[^>]*>/g)]
    .map((m) => [m[0], m[1].trim().split(/\s+/)])
    .filter(([, classes]) => classes.includes('quadro'));

  t('o HTML ainda tem o quadro fixo do icone', () => {
    assert.ok(quadros.length >= 1, 'nenhum .quadro escrito a mao no deck.html');
    assert.ok(html.includes('id="icone-escolha"'), 'o container da escolha sumiu do HTML');
  });

  t('todo .quadro escrito a mao nasce ABERTO (senao o corpo fica display:none)', () => {
    for (const [tag, classes] of quadros) {
      assert.ok(classes.includes('aberto'),
        'quadro fixo sem a classe `aberto` — o .quadro-corpo dele fica invisivel:\n        ' + tag);
    }
  });

  t('a regra que esconde continua existindo (o teste morre junto com ela)', () => {
    // Se um dia o CSS deixar de esconder, este teste passa a nao provar nada —
    // melhor falhar e ser reescrito do que virar enfeite verde.
    assert.match(html, /\.quadro:not\(\.aberto\)\s*\.quadro-corpo\s*\{[^}]*display:\s*none/);
  });
}

// ------------------------------- o ARRASTO entre quadros chega a SOLTAR
//
// O relato: "quero poder arrastar o drop entre categorias, mover do R->UR ou
// vice-versa". O codigo para isso existia (`setupQuadroZone` + `porNoQuadro`),
// a ajuda da tela dizia que funcionava — e nunca funcionou.
//
// Arrastar tem DUAS metades que o navegador cruza: a ORIGEM diz o que permite
// (`effectAllowed`, no dragstart) e o ALVO diz o que quer (`dropEffect`, no
// dragover). A combinacao que a tabela da especificacao HTML nao preve vira
// operacao NENHUMA, e com operacao nenhuma o `drop` nem e' disparado: a carta
// volta para o lugar, sem erro e sem console. A origem saia com
// `from === 'pool' ? 'copy' : 'move'` e o quadro pedia `copy` — entao so' o pool
// da direita funcionava; de um quadro para outro, do deck para um quadro, de um
// quadro para o bonus e o reordenar do deck morriam calados.
//
// Le as duas pontas do FONTE, sem copiar valor nenhum: um alvo novo que peca um
// efeito que as origens nao permitem cai aqui.
{
  const src = readFileSync(new URL('./builder.js', import.meta.url), 'utf8');

  // A tabela do "drag-and-drop processing model" da especificacao HTML: a
  // operacao que vale depois do dragover.
  const PERMITE = {
    copy: ['uninitialized', 'copy', 'copyLink', 'copyMove', 'all'],
    link: ['uninitialized', 'link', 'copyLink', 'linkMove', 'all'],
    move: ['uninitialized', 'move', 'copyMove', 'linkMove', 'all'],
  };
  const operacao = (effectAllowed, dropEffect) =>
    (PERMITE[dropEffect] ?? []).includes(effectAllowed) ? dropEffect : 'none';

  // Toda string literal da expressao atribuida que SEJA nome de efeito:
  // `a ? 'copy' : 'move'` da' as duas, e o `'pool'` de `zone === 'pool' ? …`
  // (uma comparacao na mesma expressao) fica de fora.
  const EFEITOS = new Set(['none', 'copy', 'link', 'move', 'copyLink', 'copyMove', 'linkMove', 'all',
                           'uninitialized']);
  const literais = (expr) => [...expr.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1])
    .filter((v) => EFEITOS.has(v));
  const valores = (campo) => [...new Set([...src.matchAll(new RegExp(`${campo}\\s*=\\s*([^;]+);`, 'g'))]
    .flatMap((m) => literais(m[1])))];
  const origens = valores('effectAllowed');
  const pedidos = valores('dropEffect').filter((d) => d !== 'none');   // 'none' e' recusa de proposito

  t('o teste enxerga as origens e os alvos do builder (senao nao provaria nada)', () => {
    assert.ok(origens.length >= 1, 'nenhum effectAllowed achado em builder.js');
    assert.ok(pedidos.includes('copy') && pedidos.includes('move'),
      `dropEffect achados: ${pedidos.join(', ') || '(nenhum)'}`);
  });

  t('toda ORIGEM de arrasto aceita o que todo ALVO pede (senao o drop nem dispara)', () => {
    for (const a of origens) for (const d of pedidos) {
      assert.notEqual(operacao(a, d), 'none',
        `origem effectAllowed='${a}' x alvo dropEffect='${d}' = operacao nenhuma — o drop nao dispara`);
    }
  });

  t('o caso que matava o R -> UR e reconhecido como ruim (par CONTROLE)', () => {
    // A carta de um quadro saia com `move` e o quadro de destino pedia `copy`.
    assert.equal(operacao('move', 'copy'), 'none');
    // E o pool da direita, que sempre funcionou, saia com `copy`.
    assert.equal(operacao('copy', 'copy'), 'copy');
  });
}

// ----------------------------- SEGURAR amplia a carta que esta' num quadro
//
// No deck e no pool da direita, segurar a carta abre o detalhe. Nos quadros do
// drop (e no bonus) nao abria — so' o botao direito, que ninguem descobre. E
// la' o clique TIRA a carta: sem consultar o `segurou()`, soltar o botao depois
// de ler a carta a apagaria do pool.
{
  const src = readFileSync(new URL('./builder.js', import.meta.url), 'utf8');
  const corpoDe = (nome) => {
    const i = src.indexOf(`function ${nome}(`);
    if (i < 0) return '';
    const fim = src.indexOf('\nfunction ', i + 1);
    return src.slice(i, fim < 0 ? undefined : fim);
  };
  const SEGURA = /wireLongPress\(el,\s*HOLD_MS,\s*\(\)\s*=>\s*showDetail\(id\)\)/;
  const GUARDA = /el\.onclick\s*=\s*\(\)\s*=>\s*\{\s*if\s*\(segurou\(\)\)\s*return;/;

  for (const nome of ['renderDropPool', 'renderBonus']) {
    t(`${nome}: segurar a carta abre o detalhe`, () => {
      const f = corpoDe(nome);
      assert.ok(f, `function ${nome} sumiu de builder.js`);
      assert.match(f, SEGURA);
    });
    t(`${nome}: soltar depois de segurar NAO tira a carta`, () => {
      assert.match(corpoDe(nome), GUARDA);
    });
  }

  t('a guarda reconhece o clique SEM a consulta (par CONTROLE)', () => {
    const semGuarda = corpoDe('renderDropPool').replace(/if\s*\(segurou\(\)\)\s*return;/, '');
    assert.doesNotMatch(semGuarda, GUARDA);
  });
}

// ---------------------------------------------- BONUS DE PRIMEIRA VITORIA
//
// O pool das gavetas e' a economia CONTINUA: sorteio, repeticao, e e' ela que
// faz valer a pena duelar de novo. O bonus e' o contrario — fixo, garantido e
// uma vez so'. Por isso ele nao reaproveita a estrutura por raridade: raridade
// ali existe para PESAR o sorteio, e aqui nao ha' sorteio nenhum.

t('a carta do bonus tem QUANTIDADE propria, presa em 1..3', () => {
  const b = normalizarBonus({ cartas: [{ id: 25833572, qtd: 2 }, { id: 53194323, qtd: 99 },
                                       { id: 41142615, qtd: 0 }] });
  assert.deepEqual(b.cartas, [
    { id: 25833572, qtd: 2 },
    { id: 53194323, qtd: MAX_COPIAS_BONUS },   // o teto e' o mesmo 3 da construcao
    { id: 41142615, qtd: 1 },                  // quantidade torta vira uma copia
  ]);
});

t('id solto (sem objeto) vale UMA copia — o que uma mao escreveria', () => {
  assert.deepEqual(normalizarBonus({ cartas: [25833572] }).cartas, [{ id: 25833572, qtd: 1 }]);
});

t('carta repetida entra UMA vez: quem repete quer quantidade, e ela ja existe', () => {
  const b = normalizarBonus({ cartas: [{ id: 7, qtd: 1 }, { id: 7, qtd: 3 }] });
  assert.equal(b.cartas.length, 1);
});

t('lixo no lugar do id nao entra', () => {
  assert.equal(normalizarBonus({ cartas: ['abc', null, -3, 0, {}] }), null);
});

t('o item e um PAR {tipo, id}, e o tipo desconhecido cai fora', () => {
  const b = normalizarBonus({ itens: [
    { tipo: 'icone', id: 'guardiao' },
    { tipo: 'estrutural', id: 'labirinto' },
    { tipo: 'nave-espacial', id: 'x' },        // tipo que ninguem sabe pagar
    { tipo: 'icone', id: 'MAIUSCULA' },        // fora do formato de slug do banco
    { tipo: 'icone', id: 'guardiao' },         // repetido
  ] });
  assert.deepEqual(b.itens, [
    { tipo: 'icone', id: 'guardiao' },
    { tipo: 'estrutural', id: 'labirinto' },
  ]);
});

t('o MESMO id em tipos diferentes sao itens diferentes', () => {
  // Icone e estrutural tem o mesmo formato de slug — a chave e' o PAR.
  const b = normalizarBonus({ itens: [{ tipo: 'icone', id: 'labirinto' },
                                      { tipo: 'estrutural', id: 'labirinto' }] });
  assert.equal(b.itens.length, 2);
});

t('os tipos de hoje estao declarados, e a lista e aberta', () => {
  // receita e pacote entraram em 21/12/2026 sem migration — e' o que a lista aberta permite
  assert.deepEqual(TIPOS_DE_ITEM, ['icone', 'estrutural', 'receita', 'pacote']);
  assert.deepEqual(bonusVazio(), { cartas: [], itens: [] });
});

t('o PACOTE leva o NOME do booster (que nao tem slug); a receita, um slug', () => {
  const b = normalizarBonus({ itens: [
    { tipo: 'pacote', id: 'Mestre da Fusão I' }, { tipo: 'receita', id: 'deck-do-wevil' },
    { tipo: 'receita', id: 'Com Espaco' }, { tipo: 'pacote', id: '' },
  ] });
  assert.deepEqual(b.itens, [{ tipo: 'pacote', id: 'Mestre da Fusão I' }, { tipo: 'receita', id: 'deck-do-wevil' }]);
});

t('bonus vazio vira null — nao grava objeto vazio em todo deck do jogo', () => {
  assert.equal(normalizarBonus({ cartas: [], itens: [] }), null);
  assert.equal(normalizarBonus(null), null);
  assert.equal(normalizarBonus('nao sou objeto'), null);
});

t('um deck que SO tem bonus continua existindo na configuracao', () => {
  // Sem esta metade, o `normalizarUm` descartaria o deck inteiro (sem pool e
  // sem icone) e o bonus sumiria na gravacao seguinte, calado.
  const cfg = normalizarDrops({ para_dox: { decks: { guardiao: {
    bonus: { cartas: [{ id: 25833572, qtd: 1 }] },
  } } } });
  const d = dropsDoDeck(cfg, 'para_dox', 'guardiao');
  assert.ok(d, 'o deck sumiu da configuracao');
  assert.deepEqual(d.bonus.cartas, [{ id: 25833572, qtd: 1 }]);
});

t('o bonus viaja no dropsDoDeck junto com o resto (o erro do icone, de novo)', () => {
  const cfg = normalizarDrops({ para_dox: { decks: { guardiao: {
    quantidade: 2, pool: { N: [7] },
    icones: ['guardiao'], chanceIcone: 10,
    bonus: { cartas: [{ id: 9, qtd: 3 }], itens: [{ tipo: 'icone', id: 'x' }] },
  } } } });
  const d = dropsDoDeck(cfg, 'para_dox', 'guardiao');
  assert.equal(d.quantidade, 2);
  assert.equal(d.chanceIcone, 10);
  assert.deepEqual(d.bonus.cartas, [{ id: 9, qtd: 3 }]);
  assert.deepEqual(d.bonus.itens, [{ tipo: 'icone', id: 'x' }]);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

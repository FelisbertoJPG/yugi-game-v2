/**
 * O FILTRO DETALHADO das telas de montar — `node web/js/filtrocartas.test.mjs`
 *
 * O pedido (09/12/2026): *"checkbox que possam 'combar' (marcar mais de uma pro
 * filtro pegar quem compartilha das duas características), manter os filtros
 * rápidos, remover o [+ carta], uma lupa que aumenta e reduz em níveis (nunca
 * menor que hoje) — e precisamos dos filtros de 'compra', 'destruição'…"*. E,
 * aprovada a prévia: *"nos cards tem que poder clicar pra desmarcar, e vir por
 * padrão desmarcado, porque aí mostra todos; vale pra qualquer builder que
 * tenha cards, inclui o de NPC e o da loja"* e *"quando clicar em [Monstro] é
 * apenas monstro de main deck — por isso tem a opção de extra deck"*.
 *
 * Erra CALADO de três jeitos, e cada um tem a sua parte aqui:
 *
 * - **a regra** — filtro errado não dá erro: a lista aparece, plausível, só
 *   que a errada. "Pêndulo + Efeito" virando "Pêndulo OU Efeito" mostra
 *   milhares de cartas e parece que funcionou;
 * - **os bits do "Efeito do card"** — a coluna `category` do cards.cdb chega
 *   com NOMES trocados (`build.py` usa as CATEGORY_* do Lua: o Monster Reborn
 *   sai como RECOVER). Cada bit da tela tem aqui uma carta conhecida que o
 *   PROVA, lida do índice de verdade; e o índice tem de trazer o `c`, senão o
 *   filtro de efeito devolve zero para tudo, sem erro nenhum;
 * - **as cinco telas** — a regra estava copiada quatro vezes
 *   (`activeTypeFilter`/`matchesSub`) e uma tela nova pode voltar a ter a sua.
 *   A varredura lê as telas do disco e prova que reconhece o caso ruim.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  estadoVazio, alternar, desmarcarDetalhado, limparTudo, contarDetalhado, contarAba,
  casa, filtrar, buscar, presentes, etiquetas, familiaDe,
  EFEITOS, FAMILIAS, GRUPOS, ABAS, NIVEIS_ZOOM, larguraDoZoom, nivelValido,
} from './filtrocartas.js';
import { ehIdDoBuilder, ID_MIN, ID_MAX } from './cardbuilder.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const RAIZ = new URL('../../', import.meta.url);
const WEB = new URL('../', import.meta.url);
const ler = (rel, base = WEB) => readFileSync(new URL(rel, base), 'utf8');

const INDICE = JSON.parse(ler('ygo-data/data/cards.index.json', RAIZ)).filter((c) => !c.alt);
const POR_ID = new Map(INDICE.map((c) => [c.id, c]));
const carta = (id) => {
  const c = POR_ID.get(id);
  if (!c) throw new Error(`a carta ${id} sumiu do índice`);
  return c;
};
const ids = (lista) => lista.map((c) => c.id);
const comEstado = (fn) => { const e = estadoVazio(); fn(e); return e; };

// cartas de exemplo, do índice de verdade
const POTE = 55144522;          // Pot of Greed — Normal Spell, compra
const OCEANO = 295517;          // A Legendary Ocean — Field Spell
const SOLEMN = 41420027;        // Solemn Judgment — Counter Trap
const ESPELHO = 44095762;       // Mirror Force — Normal Trap, category 0 no banco
const OLHOS_AZUIS = 89631139;   // Blue-Eyes White Dragon — Normal, LUZ, Dragão
const JINZO = 77585513;         // Jinzo — Effect Monster, TREVAS
const STARDUST = 44508094;      // Stardust Dragon — Synchro/Effect, VENTO
const FORMULA = 50091196;       // Formula Synchron — Synchro/Tuner/Effect, LUZ
const POLIMERIZACAO = 24094653; // Polymerization
const MODULACAO = 61850482;     // Level Modulation — compra + Invocação-Especial
const REBORN = 83764718;        // Monster Reborn — só Invocação-Especial
const SUMMONER_MONK = 423585;   // Summoner Monk — invoca do Deck
const INSTANT_FUSION = 1845204; // Instant Fusion — invoca do Deck ADICIONAL

// ------------------------------------------------- 1. o "Efeito do card"

/**
 * Uma carta conhecida por bit. Se o banco for regenerado e um bit mudar de
 * sentido (ou o `c` sumir do índice), a prova quebra AQUI — e não no filtro de
 * quem procura "Compra" e recebe as cartas de "Banir".
 */
const PROVAS = {
  0x1: [12580477, 'Raigeki'],
  0x2: [5318639, 'Mystical Space Typhoon'],
  0x4: [81843628, 'Needle Worm'],
  0x8: [74519184, 'Hand Destruction'],
  0x20: [32807846, 'Reinforcement of the Army'],
  0x40: [47453433, 'Back to Square One'],
  0x80: [70342110, 'Dimensional Prison'],
  0x100: [POTE, 'Pot of Greed'],
  0x200: [32807846, 'Reinforcement of the Army'],
  0x400: [OCEANO, 'A Legendary Ocean'],
  0x800: [OCEANO, 'A Legendary Ocean'],
  0x1000: [14087893, 'Book of Moon'],
  0x2000: [61127349, 'Big Bang Shot'],
  0x4000: [91842653, 'Toon Summoned Skull'],
  0x8000: [2134346, 'Asura Priest'],
  0x10000: [77414722, 'Magic Jammer'],
  // Jinzo também tem este bit, e é coerente: ele NEGA o efeito das armadilhas.
  0x20000: [97268402, 'Effect Veiler'],
  0x40000: [46130346, 'Hinotama'],
  0x80000: [84257639, 'Dian Keto the Cure Master'],
  0x100000: [REBORN, 'Monster Reborn'],
  0x200000: [20065549, 'Non-Spellcasting Area'],
  0x400000: [24874630, "Fiend's Sanctuary"],
  0x800000: [POLIMERIZACAO, 'Polymerization'],
  0x1000000: [46052429, 'Advanced Ritual Art'],
  0x2000000: [FORMULA, 'Formula Synchron'],
  0x4000000: [26708437, 'Xyz Reborn'],
  0x8000000: [7925734, 'Link Apple'],
  0x10000000: [70791313, 'Royal Magical Library'],
  0x20000000: [71625222, 'Time Wizard'],
  0x40000000: [4031928, 'Change of Heart'],
  // estes três vêm do `m` do índice (lido do texto), não da `category`
  cemiterio: [REBORN, 'Monster Reborn'],
  banimento: [27174286, 'Return from the Different Dimension'],
  deck: [SUMMONER_MONK, 'Summoner Monk'],
  // e estes quatro também (21/12/2026): o SUPORTE da habilidade, que o "Gêmeo"
  // da aba Monstros não acha. A Toon World entra pelo arquétipo: o texto dela
  // não diz "Toon".
  gemeo: [95750695, 'Supervise'],
  toon: [15259703, 'Toon World'],
  uniao: [66399653, 'Union Hangar'],
  espirito: [74115234, 'Orb of Yasaka'],
};

t('o índice traz o `c` (a coluna category) em TODA entrada', () => {
  const sem = INDICE.filter((c) => typeof c.c !== 'number');
  assert.equal(sem.length, 0, `${sem.length} entradas sem \`c\` — o filtro de efeito devolveria zero`);
  assert.ok(INDICE.filter((c) => c.c).length > 9000, 'quase ninguém com marca: o `c` veio zerado');
});

t('cada opção do "Efeito do card" tem uma carta que a PROVA', () => {
  const semProva = EFEITOS.filter((ef) => !PROVAS[ef.k]).map((ef) => ef.rotulo);
  assert.deepEqual(semProva, [], 'opção sem carta-prova');
  assert.equal(EFEITOS.length, 37);
  assert.equal(new Set(EFEITOS.map((ef) => ef.k)).size, 37, 'bit repetido');
});

t('"<habilidade> e afins": o monstro E o suporte, e não quem só tem a palavra no NOME', () => {
  const de = (k) => comEstado((e) => alternar(e, 'efeitos', k));
  // o próprio monstro da habilidade também conta
  assert.ok(casa(carta(69884162), de('gemeo')), 'o Elemental HERO Neos Alius (Gêmeo) ficou de fora');
  assert.ok(casa(carta(91842653), de('toon')), 'o Toon Summoned Skull ficou de fora');
  assert.ok(casa(carta(65622692), de('uniao')), 'a Y-Dragon Head (União) ficou de fora');
  assert.ok(casa(carta(76862289), de('espirito')), 'o Yamata Dragon (Espírito) ficou de fora');
  // CONTROLE: a palavra no nome não é suporte
  assert.ok(!casa(carta(69140098), de('gemeo')), 'o Gemini Elf é monstro Normal, não Gêmeo');
  assert.ok(!casa(carta(23205979), de('espirito')), 'o Spirit Reaper não é Espírito');
  assert.ok(!casa(carta(60399954), de('uniao')), 'a Union Attack não mexe com monstro de União');
  // as quatro não se confundem entre si nem com os "de onde para o campo"
  assert.ok(!casa(carta(15259703), de('gemeo')) && !casa(carta(95750695), de('toon')), 'Toon e Gêmeo misturados');
  const n = INDICE.filter((c) => casa(c, de('gemeo'))).length;
  assert.ok(n > 40 && n < 150, `Gêmeo e afins: ${n} — índice sem o bit daria 0`);
});

t('CONTROLE: "do cemitério", "do banimento" e "do deck" não se confundem', () => {
  const cem = comEstado((e) => alternar(e, 'efeitos', 'cemiterio'));
  const ban = comEstado((e) => alternar(e, 'efeitos', 'banimento'));
  const dk = comEstado((e) => alternar(e, 'efeitos', 'deck'));
  assert.ok(!casa(carta(REBORN), ban) && !casa(carta(REBORN), dk), 'o Monster Reborn só tira do cemitério');
  assert.ok(!casa(carta(27174286), cem), 'a Return from the Different Dimension não tira do cemitério');
  assert.ok(!casa(carta(SUMMONER_MONK), cem) && !casa(carta(SUMMONER_MONK), ban), 'o Summoner Monk só tira do deck');
  assert.ok(!casa(carta(INSTANT_FUSION), dk), 'a Instant Fusion tira do Deck ADICIONAL, que não conta');
  assert.ok(!casa(carta(POTE), cem) && !casa(carta(POTE), ban) && !casa(carta(POTE), dk), 'o Pote não traz nada');
  // o filtro novo é 1/8 do banco, não o banco inteiro — índice sem o `m` daria 0
  const n = INDICE.filter((c) => casa(c, cem)).length;
  assert.ok(n > 1000 && n < 3000, `do cemitério: ${n}`);
});

for (const ef of EFEITOS) {
  const [id, nome] = PROVAS[ef.k] ?? [];
  if (!id) continue;
  t(`"${ef.rotulo}" acha a ${nome}`, () => {
    const c = carta(id);
    assert.equal(c.name, nome);
    assert.ok(casa(c, comEstado((e) => alternar(e, 'efeitos', ef.k))),
      `${nome} tem c=0x${(c.c >>> 0).toString(16)}, sem o bit 0x${ef.k.toString(16)}`);
  });
}

// O bug de 20/12/2026: a `category` do cards.cdb é marcada à mão e falta muito
// — o "Monstro normal e afins" estava em 30 cartas, e o dono não achou a Heart
// of the Underdog nem a Two-Man Cell Battle. Hoje o `build.py` soma ao `c` o que
// o TEXTO da carta diz (`BITS_PELO_TEXTO`). Se alguém regenerar o índice sem
// essa soma, é aqui que quebra.
const pelaTexto = {
  'Monstro normal e afins': [[35762283, 'Heart of the Underdog'], [25578802, 'Two-Man Cell Battle']],
  'Destruir monstros': [[ESPELHO, 'Mirror Force']],
};
for (const [rotulo, cartas] of Object.entries(pelaTexto)) {
  const ef = EFEITOS.find((x) => x.rotulo === rotulo);
  for (const [id, nome] of cartas) {
    t(`"${rotulo}" acha a ${nome} (sem marca no banco, lido do texto)`, () => {
      const c = carta(id);
      assert.equal(c.name, nome);
      assert.ok(casa(c, comEstado((e) => alternar(e, 'efeitos', ef.k))),
        `${nome} tem c=0x${(c.c >>> 0).toString(16)} — o índice veio sem a leitura do texto`);
    });
  }
}

t('o "Monstro normal e afins" passa de 200 cartas (eram 30 só com o banco)', () => {
  const ef = EFEITOS.find((x) => x.rotulo === 'Monstro normal e afins');
  const n = INDICE.filter((c) => ((c.c >>> 0) & ef.k) === ef.k).length;
  assert.ok(n > 200, `só ${n}`);
});

t('CONTROLE: o texto de AMBIENTAÇÃO não vira efeito (Blue-Eyes White Dragon)', () => {
  const be = carta(OLHOS_AZUIS);
  assert.equal(be.c, 0);
  for (const ef of EFEITOS) {
    assert.ok(!casa(be, comEstado((e) => alternar(e, 'efeitos', ef.k))), ef.rotulo);
  }
  // e sem nada marcado ela aparece — o limite é do filtro de efeito, não da tela
  assert.ok(casa(be, estadoVazio()));
});

t('CONTROLE: a prova recusa o bit ERRADO (o Pote não "destrói monstros")', () => {
  assert.ok(!casa(carta(POTE), comEstado((e) => alternar(e, 'efeitos', 0x1))));
});

// ------------------------------------------------- 2. nada marcado = tudo

t('tudo nasce DESMARCADO e mostra todas as cartas', () => {
  const e = estadoVazio();
  assert.equal(contarDetalhado(e), 0);
  assert.equal(e.familias.size, 0);
  assert.equal(filtrar(INDICE, e).length, INDICE.length);
});

t('clicar de novo DESMARCA', () => {
  const e = estadoVazio();
  assert.equal(alternar(e, 'atributos', 'LIGHT'), true);
  assert.equal(alternar(e, 'atributos', 'LIGHT'), false);
  assert.equal(e.atributos.size, 0);
  assert.equal(alternar(e, 'familias', 'M'), true);
  assert.equal(alternar(e, 'familias', 'M'), false);
  assert.equal(filtrar(INDICE, e).length, INDICE.length);
});

t('grupo desconhecido é erro, não filtro mudo', () => {
  assert.throws(() => alternar(estadoVazio(), 'raca', 'Dragon'));
});

// ------------------------------------------------- 3. as famílias

t('[Monstros] é só o Deck PRINCIPAL; [Deck Adicional] é só o Extra', () => {
  const m = comEstado((e) => alternar(e, 'familias', 'M'));
  const x = comEstado((e) => alternar(e, 'familias', 'X'));
  assert.ok(casa(carta(JINZO), m) && !casa(carta(JINZO), x));
  assert.ok(casa(carta(STARDUST), x) && !casa(carta(STARDUST), m));
  assert.equal(familiaDe(carta(FORMULA)), 'X', 'Sincro Regulador continua sendo do Extra');
});

t('as famílias não se sobrepõem, e Monstros + Deck Adicional = todos os monstros', () => {
  const m = new Set(ids(filtrar(INDICE, comEstado((e) => alternar(e, 'familias', 'M')))));
  const x = new Set(ids(filtrar(INDICE, comEstado((e) => alternar(e, 'familias', 'X')))));
  const ambos = filtrar(INDICE, comEstado((e) => { alternar(e, 'familias', 'M'); alternar(e, 'familias', 'X'); }));
  assert.equal([...m].filter((id) => x.has(id)).length, 0);
  assert.deepEqual(new Set(ids(ambos)), new Set(ids(INDICE.filter((c) => c.t === 'M'))));
});

t('Magias + Armadilhas somam (OU), e esconde os monstros', () => {
  const e = comEstado((e) => { alternar(e, 'familias', 'S'); alternar(e, 'familias', 'T'); });
  assert.ok(casa(carta(POTE), e) && casa(carta(SOLEMN), e));
  assert.ok(!casa(carta(JINZO), e));
});

// ------------------------------------------------- 4. combinar (E / OU)

t('Tipo de card "precisa de TODOS": Sincro + Efeito = Sincro de efeito', () => {
  const e = comEstado((e) => { alternar(e, 'tipos', 'Synchro'); alternar(e, 'tipos', 'Effect'); });
  assert.ok(casa(carta(STARDUST), e));
  assert.ok(!casa(carta(JINZO), e), 'efeito sem ser Sincro entrou: virou OU');
});

t('CONTROLE: o mesmo par em "serve QUALQUER um" traz os dois', () => {
  const e = comEstado((e) => {
    alternar(e, 'tipos', 'Synchro'); alternar(e, 'tipos', 'Effect'); e.modo.tipos = 'qualquer';
  });
  assert.ok(casa(carta(STARDUST), e) && casa(carta(JINZO), e));
  assert.ok(!casa(carta(OLHOS_AZUIS), e), 'Normal não é Sincro nem Efeito');
});

t('Tipo + Habilidade + Atributo combinam entre si: Sincro, Regulador, LUZ', () => {
  const e = comEstado((e) => {
    alternar(e, 'tipos', 'Synchro'); alternar(e, 'habilidades', 'Tuner'); alternar(e, 'atributos', 'LIGHT');
  });
  assert.ok(casa(carta(FORMULA), e));
  assert.ok(!casa(carta(STARDUST), e), 'Stardust não é Regulador');
});

t('Atributo marca vários como OU — a carta tem um só', () => {
  const e = comEstado((e) => { alternar(e, 'atributos', 'LIGHT'); alternar(e, 'atributos', 'WIND'); });
  assert.ok(casa(carta(OLHOS_AZUIS), e) && casa(carta(STARDUST), e));
  assert.ok(!casa(carta(JINZO), e));
  assert.equal(GRUPOS.atributos.combina, false, 'atributo não pode ter a chave TODOS — devolveria sempre zero');
  assert.equal(GRUPOS.racas.combina, false);
});

t('marcar um grupo de MONSTRO esconde magia e armadilha', () => {
  const e = comEstado((e) => alternar(e, 'racas', 'Dragon'));
  assert.ok(casa(carta(OLHOS_AZUIS), e));
  assert.ok(!casa(carta(POTE), e) && !casa(carta(SOLEMN), e));
});

t('Magia e Armadilha são UM grupo: Campo + Contra-Armadilha traz as duas', () => {
  const so = comEstado((e) => alternar(e, 'magias', 'Field'));
  assert.ok(casa(carta(OCEANO), so));
  assert.ok(!casa(carta(SOLEMN), so) && !casa(carta(POTE), so) && !casa(carta(JINZO), so));
  const as2 = comEstado((e) => { alternar(e, 'magias', 'Field'); alternar(e, 'armadilhas', 'Counter'); });
  assert.ok(casa(carta(OCEANO), as2) && casa(carta(SOLEMN), as2));
});

t('CONTROLE: "Normal" de magia não pega monstro Normal nem armadilha Normal', () => {
  const e = comEstado((e) => alternar(e, 'magias', 'Normal'));
  assert.ok(casa(carta(POTE), e));
  assert.ok(!casa(carta(OLHOS_AZUIS), e) && !casa(carta(ESPELHO), e));
});

t('Efeito "precisa de TODOS": Compra + Invocação-Especial', () => {
  const todos = comEstado((e) => { alternar(e, 'efeitos', 0x100); alternar(e, 'efeitos', 0x100000); });
  assert.ok(casa(carta(MODULACAO), todos));
  assert.ok(!casa(carta(POTE), todos) && !casa(carta(REBORN), todos));
  todos.modo.efeitos = 'qualquer';
  assert.ok(casa(carta(POTE), todos) && casa(carta(REBORN), todos) && casa(carta(MODULACAO), todos));
});

t('o efeito vale para as três famílias (monstro, magia e armadilha)', () => {
  const e = comEstado((e) => alternar(e, 'efeitos', 0x1));
  assert.ok(casa(carta(12580477), e));          // Raigeki, magia
  assert.ok(casa(carta(4206964), e));           // Trap Hole, armadilha
  assert.ok(casa(carta(STARDUST), e));          // Stardust, monstro
});

t('Arquétipo: pedaço do nome, sem diferença de maiúscula', () => {
  const e = comEstado((e) => { e.arquetipo = 'stardust'; });
  assert.ok(casa(carta(STARDUST), e));
  assert.ok(!casa(carta(JINZO), e));
});

// ------------------------------------------------- 5. limpar, contar, etiquetas

t('desmarcar o detalhado mantém as famílias; limpar tudo volta os modos', () => {
  const e = comEstado((e) => {
    alternar(e, 'familias', 'M'); alternar(e, 'tipos', 'Effect'); alternar(e, 'efeitos', 0x100);
    e.modo.tipos = 'qualquer'; e.arquetipo = 'Blue-Eyes';
  });
  assert.equal(contarDetalhado(e), 3);
  assert.equal(contarAba(e, 'monstros'), 1);
  assert.equal(contarAba(e, 'efeitos'), 1);
  desmarcarDetalhado(e);
  assert.equal(contarDetalhado(e), 0);
  assert.equal(e.familias.size, 1);
  limparTudo(e);
  assert.equal(e.familias.size, 0);
  assert.equal(e.modo.tipos, 'todos');
});

t('as etiquetas dizem o E: só quando há 2+ marcados num grupo em TODOS', () => {
  const e = comEstado((e) => {
    alternar(e, 'tipos', 'Effect'); alternar(e, 'tipos', 'Pendulum'); alternar(e, 'atributos', 'LIGHT');
    alternar(e, 'atributos', 'DARK');
  });
  const et = etiquetas(e);
  assert.deepEqual(et.map((x) => x.rotulo), ['Efeito', 'Pêndulo', 'LUZ', 'TREVAS'], 'na ordem do painel');
  assert.deepEqual(et.map((x) => x.todos), [true, true, false, false], 'atributo é OU: nunca leva o E');
  e.modo.tipos = 'qualquer';
  assert.ok(etiquetas(e).every((x) => !x.todos));
});

t('as abas cobrem todos os grupos, uma vez cada', () => {
  const nas = ABAS.flatMap((a) => a.grupos);
  assert.deepEqual([...nas].sort(), Object.keys(GRUPOS).sort());
  assert.deepEqual(FAMILIAS.map((f) => f.k), ['M', 'S', 'T', 'X']);
});

// ------------------------------------------------- 6. a busca

t('a busca traz o NOME antes do TEXTO', () => {
  // o Jinzo vem PRIMEIRO na lista, mas só cita dragão no texto
  const lista = [carta(JINZO), carta(OLHOS_AZUIS), carta(STARDUST), carta(POTE)];
  const texto = new Map([[JINZO, 'destroys a dragon'], [POTE, 'draw 2 cards.']]);
  const r = buscar(lista, 'Dragon', (id) => texto.get(id));
  assert.deepEqual(ids(r), [OLHOS_AZUIS, STARDUST, JINZO]);
});

t('sem o texto carregado, a busca é só pelo nome (o que ela era antes)', () => {
  const lista = [carta(JINZO), carta(POTE)];
  assert.deepEqual(ids(buscar(lista, 'draw')), []);
  const texto = (id) => (id === POTE ? 'draw 2 cards.' : '');
  assert.deepEqual(ids(buscar(lista, 'DRAW', texto)), [POTE]);
});

t('busca vazia devolve a lista inteira, na mesma ordem', () => {
  const lista = [carta(STARDUST), carta(POTE)];
  assert.equal(buscar(lista, '   '), lista);
});

// ------------------------------------------------- 7. o painel apaga o que não existe

t('as opções sem carta no pool da tela ficam de fora', () => {
  const p = presentes([carta(OLHOS_AZUIS), carta(POTE)]);
  assert.ok(p.has('racas:Dragon') && p.has('atributos:LIGHT') && p.has('tipos:Normal'));
  assert.ok(p.has('magias:Normal') && p.has('efeitos:256'));
  assert.ok(!p.has('racas:Cyberse') && !p.has('armadilhas:Counter') && !p.has('familias:X'));
});

// ------------------------------------------------- 8. a lupa

t('o 1º nível da lupa é o tamanho de HOJE — nunca menor', () => {
  for (const base of [72, 76, 84]) {
    assert.equal(larguraDoZoom(base, 0), base);
    const larguras = NIVEIS_ZOOM.map((_, i) => larguraDoZoom(base, i));
    assert.ok(larguras.every((w, i) => i === 0 || w > larguras[i - 1]), `não cresce: ${larguras}`);
    assert.ok(Math.min(...larguras) === base);
  }
  assert.equal(NIVEIS_ZOOM[0], 1);
});

t('nível fora da escala é preso a ela (lixo do localStorage vira o de hoje)', () => {
  assert.equal(nivelValido(-3), 0);
  assert.equal(nivelValido(99), NIVEIS_ZOOM.length - 1);
  assert.equal(nivelValido('abc'), 0);
  assert.equal(nivelValido(null), 0);
  assert.equal(larguraDoZoom(76, -1), 76);
});

// ------------------------------------------------- 9. a varredura das telas

/**
 * As cinco telas, e onde mora o código de cada uma. O pedido foi "vale pra
 * qualquer builder que tenha cards" — uma que fique com a barra antiga não dá
 * erro nenhum, só fica sem o filtro novo.
 */
const TELAS = {
  'deck.html': { codigo: 'js/builder.js', base: 76 },
  'booster.html': { codigo: 'js/boosterbuilder.js', base: 76 },
  'estrutural.html': { codigo: null, base: 84 },
  'banlist.html': { codigo: null, base: 72 },
  'listas.html': { codigo: null, base: 72 },
};

/** O que uma tela NÃO pode ter: a regra antiga, copiada. Devolve os achados. */
function copiasDaRegra(texto) {
  const achados = [];
  for (const id of ['f-mon', 'f-spell', 'f-trap', 'f-attr', 'f-race', 'f-arch']) {
    if (texto.includes(`id="${id}"`) || texto.includes(`'${id}'`)) achados.push(id);
  }
  for (const fn of ['activeTypeFilter', 'matchesSub', 'tipoAtivo', 'casaSub']) {
    if (new RegExp(`function\\s+${fn}\\s*\\(`).test(texto)) achados.push(fn);
  }
  return achados;
}

t('a varredura RECONHECE a regra antiga (o código que estava nas telas)', () => {
  const antigo = `<select id="f-mon"><option value="">monstro…</option></select>
    function activeTypeFilter() { const mon = $('f-mon').value; }
    function matchesSub(c, cardType, sub) { return tl.startsWith(sub); }`;
  assert.deepEqual(copiasDaRegra(antigo), ['f-mon', 'activeTypeFilter', 'matchesSub']);
});

for (const [tela, { codigo, base }] of Object.entries(TELAS)) {
  t(`${tela}: usa a barra única, sem cópia da regra`, () => {
    const html = ler(tela);
    const js = codigo ? ler(codigo) : html;
    assert.deepEqual(copiasDaRegra(html + js), [], 'a regra antiga voltou');
    assert.ok(/montarFiltro\(\{/.test(js), 'não monta o painel');
    // `./filtropainel.js` de um módulo, `./js/filtropainel.js` de uma página
    assert.ok(/from '\.\/(js\/)?filtropainel\.js'/.test(js), 'não importa o painel');
    assert.ok(html.includes('href="css/filtro.css"'), 'sem a folha da barra');
    // o contrato com o painel: a busca é a PRIMEIRA coisa da 1ª linha
    assert.ok(/class="fb-barra" id="filtros">\s*<div class="fb-linha">\s*<input type="text" id="f-name"/.test(html),
      'a barra não começa pela busca na 1ª linha');
    // a ordem continua sendo da tela (poolordem.test.mjs cobra a raridade nela)
    assert.ok(html.includes('id="f-sort"'), 'perdeu a ordem');
  });

  t(`${tela}: a lupa parte do tamanho de hoje (${base}px)`, () => {
    const html = ler(tela);
    const js = codigo ? ler(codigo) : html;
    assert.ok(html.includes(`minmax(var(--carta-min, ${base}px), 1fr)`), 'a grade não lê --carta-min com o piso de hoje');
    assert.ok(new RegExp(`base:\\s*${base}\\b`).test(js), `o painel não recebe base: ${base}`);
  });
}

t('o Deck Builder não tem mais o [+ carta] nem o modal de importar', () => {
  const html = ler('deck.html');
  const js = ler('js/builder.js');
  for (const resto of ['f-import', 'import-back', 'im-save', '＋ carta</button>']) {
    assert.ok(!html.includes(resto) && !js.includes(`'${resto}'`), `sobrou ${resto}`);
  }
});

t('os FILTROS RÁPIDOS de cada tela continuam lá', () => {
  const rapidos = {
    'deck.html': ['f-tag', 'f-rar', 'f-banlist', 'f-sort', 'f-lvmin', 'f-lvmax', 'f-atk', 'f-def', 'f-lista1', 'f-custom'],
    'booster.html': ['f-tag', 'f-sort', 'f-lvmin', 'f-lvmax', 'f-atk', 'f-def', 'f-lista1'],
    'estrutural.html': ['f-tag', 'f-sort', 'f-lvmin', 'f-lvmax', 'f-atk', 'f-def'],
    'banlist.html': ['f-tag', 'f-rar', 'f-banlist-filter', 'f-sort', 'f-lvmin', 'f-lvmax', 'f-atk', 'f-def', 'f-custom'],
    'listas.html': ['f-tag', 'f-rar', 'f-banlist', 'f-pert', 'f-sort', 'f-lvmin', 'f-lvmax', 'f-atk', 'f-def'],
  };
  for (const [tela, lista] of Object.entries(rapidos)) {
    const html = ler(tela);
    const faltando = lista.filter((id) => !html.includes(`id="${id}"`));
    assert.deepEqual(faltando, [], `${tela} perdeu filtros rápidos`);
  }
});

t('o build.py escreve o `c` no índice (o próximo data:build não o apaga)', () => {
  const py = ler('ygo-data/tools/build.py', RAIZ);
  // `"c": ((c["categoryRaw"] or 0) | bits_pelo_texto(c))` — a coluna OU o texto
  assert.ok(/"c":\s*\(*c\["categoryRaw"\]/.test(py), 'build.py não escreve "c"');
  assert.ok(/bits_pelo_texto\(c\)/.test(py), 'build.py não soma o texto ao "c"');
  assert.ok(/e\["m"\] = m/.test(py), 'build.py não escreve o "m" (de onde para o campo)');
  const db = ler('ygo-data/src/ygodb.js', RAIZ);
  assert.ok(/c:\s*c\.categoryRaw/.test(db), 'o YgoDB montado do cards.json não traz o `c`');
});

// ------------------------------------------------------------ [custom cards]
//
// O pedido (11/12/2026): *"os custom cards tenham um filtro específico pra
// eles (filtro rápido) chamado [custom cards], e traga meus custom que eu criei
// e já estão registrados"*. "Registrados" é o banco: as cartas do Card Builder
// só entram no índice vindas de `cartas_custom` (`carregarCartasDoBuilder`),
// então a faixa de id da CHECK da 0058 (`ehIdDoBuilder`) É "está registrada".
// As do import antigo (900000000+, só daquele navegador, `sem-efeito`) ficam
// de fora de propósito.

/** O código de cada tela de montar: o HTML e o módulo onde a lógica dela mora. */
const TELAS_DE_MONTAR = {
  'deck.html': ['deck.html', 'js/builder.js'],
  'booster.html': ['booster.html', 'js/boosterbuilder.js'],
  'estrutural.html': ['estrutural.html'],
  'banlist.html': ['banlist.html'],
  'listas.html': ['listas.html'],
};

t('[custom cards] reconhece só as cartas do Card Builder', () => {
  assert.equal(ehIdDoBuilder(ID_MIN), true);
  assert.equal(ehIdDoBuilder(950000008), true);    // a Evil Dragon do usuário
  assert.equal(ehIdDoBuilder(ID_MAX), true);
  // CONTROLE: o import antigo, uma carta de verdade e as bordas de fora
  assert.equal(ehIdDoBuilder(900000001), false);
  assert.equal(ehIdDoBuilder(5053103), false);
  assert.equal(ehIdDoBuilder(ID_MIN - 1), false);
  assert.equal(ehIdDoBuilder(ID_MAX + 1), false);
  // o índice de verdade não tem nenhuma: o filtro sobre o banco puro é vazio
  assert.equal(INDICE.filter((c) => ehIdDoBuilder(c.id)).length, 0);
});

// Uma tela que carrega as cartas do Card Builder no pool e não tem o filtro
// obriga a caçá-las no meio de 13 mil; uma que TEM o filtro sem carregá-las
// oferece um botão que sempre devolve zero — e zero parece "não tenho nenhuma".
t('[custom cards] em toda tela de montar que carrega o Card Builder, e só nelas', () => {
  const comCartas = [];
  for (const [tela, arquivos] of Object.entries(TELAS_DE_MONTAR)) {
    const html = ler(tela);
    const codigo = arquivos.map((a) => ler(a)).join('\n');
    const carrega = /carregarCartasDoBuilder\(\)|registrarCartasDoBuilder\(/.test(codigo);
    const tem = html.includes('id="f-custom"');
    assert.equal(tem, carrega, carrega
      ? `${tela} carrega as cartas do Card Builder e não tem o [custom cards]`
      : `${tela} tem o [custom cards] e não carrega carta nenhuma do Card Builder — ele sempre daria zero`);
    if (!carrega) continue;
    comCartas.push(tela);
    assert.match(codigo, /\$\('f-custom'\)\.checked\)\s*(\w+) = \1\.filter\(\(c\) => ehIdDoBuilder\(c\.id\)\)/,
      `${tela}: o filtro não usa ehIdDoBuilder`);
    assert.match(codigo, /'f-custom'\]\)\s*\$\(id\)\.addEventListener\('input', \w+\)/,
      `${tela}: marcar o [custom cards] não refiltra`);
    assert.match(codigo, /\$\('f-custom'\)\.checked = false/, `${tela}: o 🗑 não desmarca o [custom cards]`);
  }
  // hoje são quatro (as Listas não trazem o Card Builder); zero seria a varredura cega
  assert.deepEqual(comCartas.sort(), ['banlist.html', 'booster.html', 'deck.html', 'estrutural.html']);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

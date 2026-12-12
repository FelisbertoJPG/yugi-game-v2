/**
 * O DUELO EM PÉ (celular na vertical) — `node web/js/retrato.test.mjs`
 *
 * O pedido (11/12/2026): *"imagina o campo de duelo na versão vertical, de forma
 * que caiba o campo, as mãos e os LP na tela"* — LP dele no canto superior
 * esquerdo, os meus no inferior direito, a mão em leque — e depois *"aquele
 * espaço entre os campos com os turnos? põe as cartas de campo ali"*.
 *
 * O que erra CALADO, e é o que se guarda aqui:
 *
 *   • a ALTURA: a zona cresce até cinco caberem na largura; numa tela baixa a
 *     mesa passa da altura e a mão cobre a minha fileira de pilhas (foi assim
 *     na primeira foto a 390×700). A conta é refeita com os números do CSS;
 *   • o LEQUE saindo da tela, que some com a primeira carta da mão;
 *   • uma regra do celular sem `body.retrato` mudando o PC, ou escrita antes da
 *     regra que sobrepõe e perdendo a cascata;
 *   • o tabuleiro do editor (deitado, em pixel) reposicionando as zonas por cima
 *     do layout em pé;
 *   • um botão `fixed` dentro da mesa inclinada: `transform` vira o referencial
 *     dele e ele sai voando junto.
 *
 * Aparência se prova olhando: `node tools/bancada-retrato.mjs`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  anguloDoLeque, LEQUE_DELE, ordemDasPilhas, FASES_RETRATO, nomeDaFase,
  CONSULTA_RETRATO, LARGURA_CELULAR,
} from './retrato.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const HTML = ler('duel.html');
const semComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const JS = HTML.slice(HTML.indexOf('<script type="module">'));
const ESTILO = HTML.slice(HTML.indexOf('<style>') + 7, HTML.indexOf('</style>'));
const INI = ESTILO.indexOf('[retrato] --- inicio ---'), FIM = ESTILO.indexOf('[retrato] --- fim ---');
const BLOCO = semComentarios('/*' + ESTILO.slice(INI, FIM) + '*/');
const ANTES = semComentarios(ESTILO.slice(0, ESTILO.lastIndexOf('/*', INI)));

/** O corpo de uma regra pelo seletor exato. */
const regra = (css, sel) => {
  const m = css.match(new RegExp(`(?:^|\\n|\\})\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `não achei a regra ${sel}`);
  return m[1];
};
const num = (s, re, oQue) => {
  const m = s.match(re);
  assert.ok(m, `não li ${oQue} do CSS`);
  return Number(m[1]);
};
const fatia = (inicio) => {
  const i = JS.indexOf(inicio);
  assert.ok(i >= 0, `não achei "${inicio}"`);
  return JS.slice(i, JS.indexOf('\n}', i));
};

// ---------------------------------------------------------------- o leque
t('o leque é simétrico, e uma carta sozinha fica reta', () => {
  assert.equal(anguloDoLeque(0, 1), 0);
  assert.equal(anguloDoLeque(0, 0), 0);
  for (let n = 2; n <= 20; n++) for (let i = 0; i < n; i++) {
    const a = anguloDoLeque(i, n);
    assert.ok(Number.isFinite(a));
    assert.ok(Math.abs(a + anguloDoLeque(n - 1 - i, n)) < 1e-9, `${i} de ${n}`);
  }
});

t('mão cheia APERTA em vez de abrir: nove cartas no mesmo arco de seis', () => {
  const arco = (n, o) => anguloDoLeque(n - 1, n, o) - anguloDoLeque(0, n, o);
  assert.ok(Math.abs(arco(9) - arco(6)) < 1e-9);
  for (let n = 2; n <= 20; n++) assert.ok(arco(n) <= 23 + 1e-9, `${n} cartas abrem ${arco(n)}°`);
  assert.ok(arco(2) < 10, 'duas cartas escancaradas parecem erro');
  for (let n = 2; n <= 20; n++) assert.ok(arco(n, LEQUE_DELE) <= LEQUE_DELE.abertura + 1e-9);
  // CONTROLE: sem o teto de abertura, nove cartas passariam dele
  assert.ok(arco(9, { passoMax: 6, abertura: Infinity }) > 23);
});

// ---------------------------------------------------------------- as medidas, lidas do CSS
const raizCss = regra(BLOCO, 'body.retrato');
const arena = regra(BLOCO, 'body.retrato .arena');
const mesa = regra(BLOCO, 'body.retrato .mesa3d');
const zw = arena.match(/--zw:\s*min\(calc\(\(100cqw - (\d+)px\) \/ (\d+)\), calc\(\(100cqh - (\d+)px\) \/ ([\d.]+)\)\)/);
const vezes = (v) => num(arena, new RegExp(`--${v}:\\s*calc\\(var\\(--zw\\) \\* ([\\d.]+)\\)`), `--${v}`);
const ALTO_CARTA = 86 / 59;   // a proporção da carta (.zone, .pilezone e .card)
const medidas = (w, h, divisor = Number(zw[4])) => {
  const z = Math.min((w - Number(zw[1])) / Number(zw[2]), (h - Number(zw[3])) / divisor);
  return { z, p: z * vezes('pw'), campo: z * vezes('campo'), mao: z * vezes('mao'), dele: z * vezes('mao-dele') };
};
const CELULARES = [[360, 600], [360, 640], [375, 667], [390, 700], [390, 780], [412, 780], [412, 915], [430, 932]];
const rosto = raizCss.match(/--rosto:\s*min\((\d+)px, ([\d.]+)vw, ([\d.]+)dvh\)/);
const doRosto = (w, h) => Math.min(Number(rosto[1]), w * rosto[2] / 100, h * rosto[3] / 100);

t('as duas mãos e a mesa inteira cabem na altura, do celular baixo ao alto', () => {
  assert.ok(zw && rosto, 'as medidas mudaram de forma');
  const alturaDaMesa = mesa.match(/height:\s*calc\(\(100cqh - var\(--mao\) - (\d+)px\) \/ ([\d.]+)\)/);
  assert.ok(alturaDaMesa, 'não li a altura da mesa');
  const gMesa = num(mesa, /gap:\s*(\d+)px/, 'o vão da mesa');
  const gRows = num(regra(BLOCO, 'body.retrato .rows'), /gap:\s*(\d+)px/, 'o vão das fileiras');
  const mMeio = num(regra(BLOCO, 'body.retrato .midbar'), /margin:\s*(\d+)px 0/, 'a margem do meio');
  const sobra = ([w, h], divisor) => {
    const m = medidas(w, h, divisor);
    const conteudo = (4 * m.z + 2 * m.p + m.campo) * ALTO_CARTA + 4 * gRows + 2 * gMesa + 2 * mMeio;
    return (h - m.mao - Number(alturaDaMesa[1])) / Number(alturaDaMesa[2]) - conteudo;
  };
  for (const c of CELULARES) assert.ok(sobra(c) >= 0, `${c.join('×')}: falta ${(-sobra(c)).toFixed(1)}px e a mão cobre as pilhas`);
  assert.ok(sobra([390, 700], 8.6) < 0, 'CONTROLE: a conta não reconhece o caso ruim');
});

t('a mesa inclinada não sobe por cima da mão dele nem da moldura', () => {
  const [, px, graus] = mesa.match(/perspective\((\d+)px\) rotateX\((\d+)deg\)/).map(Number);
  const alturaDaMesa = mesa.match(/- (\d+)px\) \/ ([\d.]+)\)/).map(Number);
  const folga = num(mesa, /bottom:\s*calc\(var\(--mao\) \+ (\d+)px\)/, 'a base da mesa');
  const rad = graus * Math.PI / 180;
  for (const [w, h] of CELULARES) {
    const m = medidas(w, h);
    const inteira = (h - m.mao - alturaDaMesa[1]) / alturaDaMesa[2];
    const vista = inteira * Math.cos(rad) * px / (px + inteira * Math.sin(rad));   // projetada
    const topo = h - m.mao - folga - vista;
    const maoDele = m.dele * (ALTO_CARTA - .48);
    assert.ok(topo >= maoDele - 2, `${w}×${h}: as pilhas dele (${topo.toFixed(0)}) começam atrás da mão dele (${maoDele.toFixed(0)})`);
  }
});

t('a mão em leque não sai da tela nem cobre o meu rosto', () => {
  const c = regra(BLOCO, 'body.retrato #hand-you .card');
  const centro = num(c, /left:\s*calc\(([\d.]+)% - var\(--mao\) \/ 2\)/, 'o centro da mão') / 100;
  const pivo = num(c, /transform-origin:\s*50% (\d+)%/, 'o pivô do leque') / 100;
  const extremos = (w, h, abertura = 23) => {
    const { mao } = medidas(w, h), rad = (abertura / 2) * Math.PI / 180;
    const x = (mao / 2) * Math.cos(rad) + pivo * mao * ALTO_CARTA * Math.sin(rad);
    return [w * centro - x, w * centro + x];
  };
  for (const [w, h] of CELULARES) {
    const [esq, dir] = extremos(w, h);
    // um canto de carta para fora ainda se lê e se toca; mais que isso, não
    assert.ok(esq >= -6, `${w}×${h}: a primeira carta sai ${(-esq).toFixed(1)}px da tela`);
    assert.ok(dir <= w - 8 - doRosto(w, h) + 10, `${w}×${h}: a última carta cobre o rosto (${dir.toFixed(0)} de ${w})`);
  }
  assert.ok(extremos(390, 844, 60)[0] < -6, 'CONTROLE: um leque escancarado tem de acusar');
});

t('o degrau da moldura é uma diagonal de 45° e cabe no celular estreito', () => {
  assert.match(raizCss, /--passo:\s*calc\(var\(--alto\) - var\(--baixo\)\)/);
  for (const lado of ['cima', 'baixo']) for (const p of ['before', 'after']) {
    assert.match(regra(BLOCO, `body.retrato .moldura.${lado}::${p}`), /clip-path:\s*polygon\(/, `${lado}::${p}`);
  }
  for (const [w, h] of CELULARES) {
    const r = doRosto(w, h), baixo = num(raizCss, /--baixo:\s*(\d+)px/, 'o lado baixo');
    assert.ok(r + 12 > baixo, `${w}×${h}: sem degrau`);
    assert.ok(r + 34 + (r + 12 - baixo) < w * .62, `${w}×${h}: o degrau invade a mão dele`);
  }
});

// ---------------------------------------------------------------- as pilhas e as fases
t('toda pilha tem quem a desenhe, e a mesa dele é a minha ao contrário', () => {
  const minhas = ordemDasPilhas(true);
  assert.deepEqual(ordemDasPilhas(false), [...minhas].reverse());
  assert.equal(minhas.at(-1), 'deck', 'o meu Deck fica à direita, como numa mesa');
  const f = fatia('function fieldRows(player, isYou)');
  const pilha = f.slice(f.indexOf('const pilha = {'), f.indexOf('};', f.indexOf('const pilha = {')));
  for (const z of minhas) assert.match(pilha, new RegExp(`\\b${z}: \\(\\) =>`), `sem construtor para ${z}: a mesa não abriria`);
});

t('as duas zonas de CAMPO ficam na faixa do meio, e o PC não perde a dele', () => {
  assert.match(fatia('function render()'), /if \(retrato\) \{\s*desenharMeio\(\);/);
  const r = fatia('function desenharMeio()');
  assert.match(r, /\$\('mid'\)\.replaceChildren\(meu, fasesEmPe\(\), dele\)/);
  assert.match(r, /const meu = zonaDeCampo\(0, true\)/);
  assert.match(r, /const dele = zonaDeCampo\(1, false\)/);
  const f = fatia('function fieldRows(player, isYou)');
  const emPe = f.slice(f.indexOf('if (retrato) {'), f.indexOf('return wrap;'));
  assert.ok(emPe.length > 100);
  assert.doesNotMatch(emPe, /zonaDeCampo/, 'o Campo apareceria duas vezes, com a mesma âncora');
  assert.match(f.slice(f.indexOf('return wrap;')), /mrow\.append\(zonaDeCampo\(player, isYou\)\)/);
});

t('toda fase que o motor manda tem UM nome', () => {
  const nomes = JS.slice(JS.indexOf('const PHASE_NOME = {'), JS.indexOf('};', JS.indexOf('const PHASE_NOME = {')));
  const fases = [...nomes.matchAll(/(0x[\da-f]+|\d+):\s*'([^']+)'/gi)].map((m) => [Number(m[1]), m[2]]);
  assert.ok(fases.length >= 10, 'não li o PHASE_NOME');
  const esperada = { 'Draw Phase': 'Compra', 'Standby Phase': 'Apoio', 'Main Phase 1': 'Principal', 'Main Phase 2': 'Principal 2', 'End Phase': 'Fim' };
  for (const [bit, nome] of fases) {
    assert.equal(nomeDaFase(bit), esperada[nome] ?? 'Batalha', nome);
    assert.equal(FASES_RETRATO.filter((f) => f.bits & bit).length, 1, `${nome} tem mais de um nome`);
  }
  for (const nada of [0, undefined, null, 0x400]) assert.equal(nomeDaFase(nada), 'Duelo', 'antes do 1º turno não há fase');
});

t('no ataque ficam acesos os dois que brigam, e a mesa volta quando acaba', () => {
  const classes = new Set(), zonas = ['0:4:1', '0:4:2', '1:4:2', '0:8:1'].map((ancora) => {
    const z = { dataset: { anchor: ancora }, acesa: false };
    z.classList = { toggle: (_, v) => { z.acesa = v; } };
    return z;
  });
  const roda = (pendente, atual, etapa) => {
    new Function('ataquePendente', 'ataqueAtual', 'etapaDaBatalha', 'document', '$', `${fatia('function marcarAtaque()')}\n} marcarAtaque();`)(
      pendente, atual, etapa, { body: { classList: { toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)) } } },
      () => ({ querySelectorAll: () => zonas }));
    return zonas.filter((z) => z.acesa).map((z) => z.dataset.anchor).join(' ');
  };
  const a = { atkCtrl: 0, atkSeq: 1, defCtrl: 1, defSeq: 2, direct: false };
  assert.equal(roda(a, a, 'declaracao'), '0:4:1 1:4:2');
  assert.ok(classes.has('em-ataque'));
  assert.equal(roda({ ...a, direct: true }, a, 'declaracao'), '0:4:1', 'ataque direto não tem alvo');
  assert.equal(roda(null, a, 'calculo'), '0:4:1 1:4:2', 'na conta do dano eles continuam acesos');
  // o defeito visto no Chrome: `ataqueAtual` sobrevive, e a mesa ficava apagada
  assert.equal(roda(null, a, null), '');
  assert.ok(!classes.has('em-ataque'), 'a batalha acabou e a mesa continuou apagada');
});

// ---------------------------------------------------------------- a cascata
const seletoresSoltos = (css) => [...css.matchAll(/(?:^|\})\s*([^{}]+)\{/g)]
  .flatMap((m) => m[1].split(',')).map((s) => s.trim())
  .filter((s) => s && !/^body\.retrato\b/.test(s));

t('toda regra do bloco começa por body.retrato: o PC não muda', () => {
  assert.ok(INI > 0 && FIM > INI, 'sem os marcadores do bloco');
  assert.deepEqual(seletoresSoltos(BLOCO), []);
  assert.deepEqual(seletoresSoltos('body.retrato .a { x: 1 } .zone { width: 9px }'), ['.zone'], 'CONTROLE');
});

t('o bloco vem DEPOIS de tudo que ele sobrepõe', () => {
  for (const s of ['.arena', '.zone', '.pilezone', '.handrow', '.card', '.midbar', '.hud-side', '.log', '.raiox', '.so-retrato', '.mesa3d']) {
    regra(ANTES, s);
  }
  assert.match(regra(ANTES, '.mesa3d'), /display:\s*contents/, 'no PC a mesa inclinada tem de ser neutra');
  assert.match(regra(ANTES, '.so-retrato'), /display:\s*none/, 'o ≡ apareceria no PC');
  assert.equal(semComentarios('/*' + ESTILO.slice(FIM)).trim(), '', 'há regra depois do bloco');
});

// ---------------------------------------------------------------- uma pergunta só
t('"estou em pé?" é UMA consulta, com a largura de celular do resto do jogo', () => {
  assert.match(CONSULTA_RETRATO, /orientation: portrait/);
  assert.match(CONSULTA_RETRATO, new RegExp(`max-width: ${LARGURA_CELULAR}px`));
  assert.match(ler('js/builder.js'), new RegExp(`max-width: ${LARGURA_CELULAR}px`));
  assert.doesNotMatch(semComentarios(ESTILO), /@media[^{]*orientation/, 'uma segunda consulta no CSS envelheceria diferente');
});

t('a classe entra antes do primeiro await, e o giro só é ouvido no fim do boot', () => {
  const liga = JS.indexOf("document.body.classList.toggle('retrato', retrato)");
  assert.ok(liga > 0 && liga < JS.indexOf('await requireLogin()'), 'a tela piscaria no layout do PC');
  const ouve = JS.indexOf("RETRATO.addEventListener('change'");
  assert.ok(ouve > JS.indexOf('await loadActiveBoard();'));
  assert.ok(ouve > JS.indexOf('let SELECIONAVEIS'), 'o render leria uma variável que ainda não existe');
});

t('em pé o tabuleiro deitado não posiciona nada', () => {
  for (const f of ['applyZonePosition(el, zoneid)', 'scaleCard(el, player)', 'updateBoardScale()', 'positionHandRows()']) {
    const primeira = fatia(`function ${f}`).split('\n')[1];
    assert.match(primeira, /^\s*if \(.*\bretrato\b.*\) return;/, f);
  }
});

t('nada fixo mora dentro da mesa inclinada', () => {
  const mesa = HTML.slice(HTML.indexOf('<div class="mesa3d"'), HTML.indexOf('id="hand-you"'));
  for (const id of ['correntes-retrato', 'estilo-campo', 'btn-menu', 'btn-desistir', 'hud-p0']) {
    assert.ok(HTML.includes(`id="${id}"`), `sumiu o #${id}`);
    assert.ok(!mesa.includes(`id="${id}"`), `#${id} andaria junto com a mesa`);
  }
  const f = fatia('function fieldRows(player, isYou)');
  const emPe = f.slice(f.indexOf('if (retrato) {'), f.indexOf('return wrap;'));
  assert.doesNotMatch(emPe, /phaseActsEl|chainModeEl/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

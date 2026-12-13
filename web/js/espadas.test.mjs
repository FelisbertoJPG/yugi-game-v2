/**
 * As ESPADAS DA LUZ REVELADORA no duelo (13/12/2026, aprovadas na bancada).
 *
 *     node web/js/espadas.test.mjs
 *
 * O desenho (`espadasDaLuz`) se julga OLHANDO, na bancada `animacoes.html`. O
 * que se prova aqui é o QUANDO, que erra calado nos dois sentidos:
 *
 * - a espada que cai antes de a corrente resolver aparece numa carta que pode
 *   ser negada logo em seguida (e no multiplayer a pergunta da corrente do
 *   adversário chega para mim como `null`, o mesmo `null` de "acabou");
 * - a contagem que anda no turno errado racha as espadas no turno de quem as pôs,
 *   e a que conta duas vezes o mesmo fim de turno as parte um turno antes do Lua.
 *
 * O motor não manda o contador da carta: a tela conta o que o Lua conta. Por isso
 * o teste LÊ o script da carta e o `constant.lua` do MOTOR, e cobra os números
 * (a fase, o "turno dele" e o três), em vez de copiá-los.
 *
 * A cola do `duel.html` roda FATIADA (do `let espadasNaFila` até o `erguer`),
 * com o desenho de mentira, como em `mao.test.mjs`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ESPADAS, TURNOS, FASE_BATALHA, FASE_FIM,
  ativacaoDasEspadas, correnteResolvida, passoDasEspadas, saiuDaZona, faltamDepoisDoFim, viradaDasEspadas,
} from './espadas.js';
import * as regra from './espadas.js';

const RAIZ = new URL('../../', import.meta.url);
const le = (p) => fs.readFileSync(new URL(p, RAIZ), 'utf8').replace(/\r\n/g, '\n');
let ok = 0, falhou = 0;
const t = (nome, fn) => {
  try { fn(); ok++; console.log(`  ok    ${nome}`); } catch (e) { falhou++; console.log(`  FALHA ${nome}\n        ${e.message}`); }
};
const ta = async (nome, fn) => {
  try { await fn(); ok++; console.log(`  ok    ${nome}`); } catch (e) { falhou++; console.log(`  FALHA ${nome}\n        ${e.message}`); }
};

const ativ = (controller, seq = 2) => ({ type: 'chaining', code: ESPADAS, controller, loc: 0x8, seq });
const fase = (phase) => ({ type: 'phase', phase });
const sai = (dono, seq, motivo) => ({ type: 'move', code: ESPADAS, fromCtrl: dono, fromLoc: 0x8, fromSeq: seq, controller: dono, loc: 0x10, seq: 0, motivo });

console.log('\n— a regra (espadas.js) —');

t('a ativação delas diz de quem são e em que zona; outra carta não', () => {
  assert.deepEqual(ativacaoDasEspadas(ativ(0, 3)), { dono: 0, seq: 3, fins: 0 });
  assert.equal(ativacaoDasEspadas({ ...ativ(0), code: 83764718 }), null);       // Monster Reborn
  assert.equal(ativacaoDasEspadas({ ...ativ(0), loc: 0x2 }), null);             // fora da zona de magia
  assert.equal(ativacaoDasEspadas({ ...ativ(0), controller: -1 }), null);       // sem dono: não há de que lado cair
  assert.equal(ativacaoDasEspadas({ type: 'move', code: ESPADAS }), null);
});

t('a corrente ainda aberta segura a queda, de quem quer que sejam', () => {
  for (const dono of [0, 1]) for (const player of [0, 1])
    assert.equal(correnteResolvida({ kind: 'chain', player }, dono), false, `dono ${dono}, corrente do ${player}`);
});

t('as MINHAS só caem quando a decisão volta para mim (o null do multiplayer não é "acabou")', () => {
  assert.equal(correnteResolvida(null, 0), false);
  assert.equal(correnteResolvida({ kind: 'idle', player: 1 }, 0), false);
  assert.equal(correnteResolvida({ kind: 'idle', player: 0 }, 0), true);
  assert.equal(correnteResolvida({ kind: 'selectcard', player: 0 }, 0), true);
});

t('as DELE caem quando ninguém me pergunta uma corrente', () => {
  assert.equal(correnteResolvida(null, 1), true);
  assert.equal(correnteResolvida({ kind: 'idle', player: 0 }, 1), true);
});

t('o fim e a Batalha contam só no turno do ADVERSÁRIO de quem as ativou (par CONTROLE: o turno do dono)', () => {
  const e = { dono: 0, seq: 2, fins: 0 };
  assert.equal(passoDasEspadas(fase(FASE_FIM), e, 1), 'fim');
  assert.equal(passoDasEspadas(fase(FASE_BATALHA), e, 1), 'batalha');
  assert.equal(passoDasEspadas(fase(FASE_FIM), e, 0), null);
  assert.equal(passoDasEspadas(fase(FASE_BATALHA), e, 0), null);
  assert.equal(passoDasEspadas(fase(0x4), e, 1), null);   // Main Phase 1
  const dele = { dono: 1, seq: 0, fins: 0 };
  assert.equal(passoDasEspadas(fase(FASE_FIM), dele, 0), 'fim');
  assert.equal(passoDasEspadas(fase(FASE_FIM), dele, 1), null);
});

t('destruída, elas se partem; devolvida ou banida, somem; outra carta saindo não mexe nelas', () => {
  const e = { dono: 0, seq: 2, fins: 0 };
  assert.equal(passoDasEspadas(sai(0, 2, 0x401), e, 1), 'quebrar');   // o terceiro fim: DESTROY|RULE
  assert.equal(passoDasEspadas(sai(0, 2, 0x41), e, 1), 'quebrar');    // destruída por efeito
  assert.equal(passoDasEspadas({ ...sai(0, 2, 0x40), loc: 0x2 }, e, 1), 'apagar');   // de volta à mão
  assert.equal(passoDasEspadas(sai(0, 3, 0x41), e, 1), null);         // outra zona
  assert.equal(passoDasEspadas(sai(1, 2, 0x41), e, 1), null);         // a zona dele
  assert.equal(saiuDaZona({ ...sai(0, 2, 0x41), fromLoc: 0x4 }, e), false);
});

t('a contagem: dois avisos (as duas rachaduras) e o terceiro é do Lua', () => {
  assert.deepEqual([1, 2, 3].map((fins) => faltamDepoisDoFim({ fins })), [2, 1, 0]);
});

t('o papel na virada é só a dos monstros DELE enquanto a corrente delas resolve', () => {
  const pend = { dono: 0, seq: 2 };
  const pos = { type: 'pos', loc: 0x4, controller: 1, seq: 0 };
  assert.equal(viradaDasEspadas(pos, pend), true);
  assert.equal(viradaDasEspadas({ ...pos, controller: 0 }, pend), false);
  assert.equal(viradaDasEspadas(pos, null), false);   // sem as Espadas na fila, a virada continua muda
});

console.log('\n— o que a tela conta é o que o Lua conta —');

const LUA = le('duel_academy/Assets/StreamingAssets/YGODemo/script/official/c72302403.lua');
const CONSTANT = le('duel_academy/Assets/StreamingAssets/YGODemo/script/constant.lua');
const constante = (nome) => Number(CONSTANT.match(new RegExp(`^${nome}\\s*=\\s*(0x[0-9a-f]+|\\d+)`, 'mi'))[1]);

t('a carta conta no fim de turno (PHASE_END), e o número da tela é o do motor', () => {
  assert.match(LUA, /SetCode\(EVENT_PHASE\+PHASE_END\)/);
  assert.equal(FASE_FIM, constante('PHASE_END'));
  assert.equal(FASE_BATALHA, constante('PHASE_BATTLE_START'));
});

t('conta só o turno do adversário de quem a ativou', () => {
  assert.match(LUA, /function s\.descon[\s\S]*?Duel\.IsTurnPlayer\(1-tp\)/);
});

t(`e no ${TURNOS}º ela é destruída pela regra (DESTROY|RULE tem o bit de destruída)`, () => {
  assert.equal(Number(LUA.match(/if ct==(\d+) then\s*Duel\.Destroy\(c,REASON_RULE\)/)[1]), TURNOS);
  assert.equal(constante('REASON_DESTROY'), 0x1);
  assert.notEqual(constante('REASON_RULE') & 0x1, 0x1);   // a RULE sozinha não é destruída: o motor soma as duas
});

t('o id é o da carta', () => {
  assert.match(LUA, /--Swords of Revealing Light/);
  assert.equal(ESPADAS, 72302403);
});

console.log('\n— os sons e a ligação —');

const DUEL = le('web/duel.html');
const EFEITOS = le('web/js/efeitostela.js');
// O bloco vai do título dele até o da seção seguinte (o alvo, aprovado depois): os
// sons das outras animações não são das Espadas.
const iEsp = EFEITOS.indexOf('ESPADAS DA LUZ REVELADORA (72302403)'), fimEsp = EFEITOS.indexOf('// O ALVO —', iEsp);
const blocoEspadas = EFEITOS.slice(iEsp, fimEsp > 0 ? fimEsp : undefined);
const SONS = [...new Set([...blocoEspadas.matchAll(/aoTocar\('([a-z-]+)'\)/g)].map((m) => m[1]))].sort();

t('cada som que o desenho toca existe em web/sons e o duelo o deixa pronto', () => {
  assert.deepEqual(SONS, ['espada-crava', 'espadas-lembram', 'espadas-quebram', 'espadas-racham', 'espadas-surgem']);
  const ligar = DUEL.match(/ligarSom\(\[([\s\S]*?)\]\)/)[1];
  for (const s of SONS) {
    assert.ok(fs.existsSync(new URL(`web/sons/${s}.mp3`, RAIZ)), `falta web/sons/${s}.mp3`);
    assert.ok(ligar.includes(`'${s}'`), `o ligarSom do duelo não carrega ${s}`);
  }
});

t('os sons das Espadas são refeitos por tools/sons-sintetizados.mjs', () => {
  const sint = le('tools/sons-sintetizados.mjs');
  for (const s of SONS) assert.match(sint, new RegExp(`arquivo: '${s}'`));
});

t('o duelo importa ESTA regra e o desenho da bancada', () => {
  assert.match(DUEL, /import \{[^}]*\bespadasDaLuz\b[^}]*\} from '\.\/js\/efeitostela\.js'/);
  assert.match(DUEL, /from '\.\/js\/espadas\.js'/);
  for (const nome of Object.keys(regra)) if (typeof regra[nome] === 'function')
    assert.ok(DUEL.includes(`${nome}(`), `o duelo importa mas não usa ${nome}`);
});

t('a queda é decidida DEPOIS de a pergunta nova chegar (antes, ela leria a pergunta velha)', () => {
  const apply = DUEL.slice(DUEL.indexOf('async function apply(j) {'));
  const pergunta = apply.indexOf('question = j.question || null;'), queda = apply.indexOf('await cairEspadas()');
  assert.ok(pergunta > 0 && queda > pergunta, 'cairEspadas antes de a pergunta ser lida');
  const laco = apply.slice(0, pergunta);
  assert.ok(laco.indexOf('await handle(ev)') < laco.indexOf('acompanharEspadas(ev)'), 'a fase tem de estar aplicada antes de contar');
});

t('a carta saindo da zona parte as espadas ANTES da animação dela (e antes do ramo da destruição)', () => {
  const anima = DUEL.slice(DUEL.indexOf('async function animateEvent('));
  const solta = anima.indexOf('soltarEspadasDaCarta(ev)'), destruida = anima.indexOf("ev.type === 'move' && foiDestruida(ev)");
  assert.ok(solta > 0 && solta < destruida);
});

t('duelo novo zera as Espadas nos dois começos (local e multiplayer)', () => {
  assert.equal((DUEL.match(/\$\('fx'\)\.replaceChildren\(\);[^\n]*\n\s*espadasNaFila = null; espadasNaMesa = \[\];/g) || []).length, 2);
});

t('a bancada roda a função do JOGO, e não uma cópia', () => {
  assert.match(le('tools/bancada-animacoes.mjs'), /modulo\('web\/js\/efeitostela\.js', '[^']*\bespadasDaLuz\b/);
  assert.doesNotMatch(le('tools/animacoes-em-andamento.js'), /function espadasDaLuz/);
});

console.log('\n— a cola do duel.html, fatiada —');

const INICIO = 'let espadasNaFila = null;', FIM = 'function erguer(ancora) {';
const fatia = DUEL.slice(DUEL.indexOf(INICIO), DUEL.indexOf(FIM));
assert.ok(fatia.length > 200, 'os marcadores da fatia sumiram do duel.html');

/** A cola com o desenho de mentira e uma mesa que o teste controla. */
function montar({ quietas = true } = {}) {
  const chamadas = [], mesa = new Map();
  const zona = (lado, i) => ({ left: lado === 1 ? (4 - i) * 100 : i * 100, top: lado === 1 ? 100 : 400, width: 84, height: 120, i });
  const dep = {
    ...regra,
    anchorRect: (a) => { const [lado, , i] = a.split(':').map(Number); return zona(lado, i); },
    elDaAncora: (a) => ({ anchor: a }),
    cartaNaZona: (p, loc, seq) => mesa.get(`${p}:${loc}:${seq}`) ?? null,
    estaVirada: (pos) => (pos & 0xA) !== 0,
    $: (id) => ({ id }),
    tocar: (s) => chamadas.push(`som ${s}`),
    sleep: async () => {},
    espadasDaLuz: async (camada, o) => {
      chamadas.push(`caem ${o.zonas.map((z) => z.i).join('')}`);
      return {
        contar: async (n) => chamadas.push(`contar ${n}`),
        lembrar: async () => chamadas.push('lembrar'),
        quebrar: async () => chamadas.push('quebrar'),
        apagar: () => chamadas.push('apagar'),
        recolocar: (zs) => chamadas.push(`recolocar ${zs.length}`),
      };
    },
  };
  const fn = new Function('dep', `
    const { anchorRect, elDaAncora, cartaNaZona, estaVirada, $, tocar, sleep, espadasDaLuz, ESPADAS,
            ativacaoDasEspadas, correnteResolvida, passoDasEspadas, saiuDaZona, faltamDepoisDoFim } = dep;
    const prefersReduced = ${quietas};
    let question = null, ended = false, turn = 0, turnNo = 1;
    ${fatia}
    return { cairEspadas, acompanharEspadas, soltarEspadasDaCarta, recolocarEspadas,
      def(o) { if ('question' in o) question = o.question; if ('turn' in o) turn = o.turn; if ('turnNo' in o) turnNo = o.turnNo; if ('ended' in o) ended = o.ended; },
      estado: () => ({ fila: espadasNaFila, mesa: espadasNaMesa }) };`);
  const cola = fn(dep);
  const turno = (n, vez) => { cola.def({ turnNo: n, turn: vez }); chamadas.push(`turno ${n}`); };
  return { cola, chamadas, mesa, turno };
}

await ta('as minhas: a corrente aberta segura, a pergunta minha solta, e caem UMA vez no campo dele, da esquerda para a direita', async () => {
  const { cola, chamadas, mesa } = montar();
  mesa.set('0:8:2', { code: ESPADAS, pos: 0x1 });
  await cola.acompanharEspadas(ativ(0, 2));
  cola.def({ question: { kind: 'chain', player: 0 } }); await cola.cairEspadas();
  assert.deepEqual(chamadas, []);
  cola.def({ question: { kind: 'idle', player: 0 } }); await cola.cairEspadas(); await cola.cairEspadas();
  assert.deepEqual(chamadas, ['caem 43210']);   // as zonas dele são espelhadas na tela: a 4 está à esquerda
});

await ta('no multiplayer, a pergunta do adversário (null para mim) não solta as minhas', async () => {
  const { cola, chamadas, mesa } = montar();
  mesa.set('0:8:0', { code: ESPADAS, pos: 0x1 });
  await cola.acompanharEspadas(ativ(0, 0));
  cola.def({ question: null }); await cola.cairEspadas();
  assert.deepEqual(chamadas, []);
  cola.def({ question: { kind: 'idle', player: 0 } }); await cola.cairEspadas();
  assert.deepEqual(chamadas, ['caem 43210']);
});

await ta('as dele caem no MEU campo assim que a corrente não pergunta mais nada', async () => {
  const { cola, chamadas, mesa } = montar();
  mesa.set('1:8:1', { code: ESPADAS, pos: 0x1 });
  await cola.acompanharEspadas(ativ(1, 1));
  cola.def({ question: null }); await cola.cairEspadas();
  assert.deepEqual(chamadas, ['caem 01234']);
});

await ta('negada (a carta saiu antes de resolver) ou virada de costas: nada cai', async () => {
  const a = montar();
  await a.cola.acompanharEspadas(ativ(0, 2));
  await a.cola.soltarEspadasDaCarta(sai(0, 2, 0x41));
  a.cola.def({ question: { kind: 'idle', player: 0 } }); await a.cola.cairEspadas();
  assert.deepEqual(a.chamadas, []);
  assert.equal(a.cola.estado().fila, null);
  const b = montar();
  b.mesa.set('0:8:2', { code: ESPADAS, pos: 0xA });
  await b.cola.acompanharEspadas(ativ(0, 2));
  b.cola.def({ question: { kind: 'idle', player: 0 } }); await b.cola.cairEspadas();
  assert.deepEqual(b.chamadas, []);
});

await ta('três turnos dele: vibram na Batalha, racham UMA vez por turno dele, e se partem quando o Lua as destrói', async () => {
  const { cola, chamadas, mesa, turno } = montar();
  mesa.set('0:8:2', { code: ESPADAS, pos: 0x1 });
  await cola.acompanharEspadas(ativ(0, 2));
  cola.def({ question: { kind: 'idle', player: 0 } }); await cola.cairEspadas();
  await cola.acompanharEspadas(fase(FASE_FIM));              // o fim do MEU turno: não conta
  turno(2, 1);
  await cola.acompanharEspadas(fase(FASE_BATALHA));
  await cola.acompanharEspadas(fase(FASE_FIM));
  await cola.acompanharEspadas(fase(FASE_FIM));              // o motor repetindo a fase no mesmo turno
  turno(3, 0); await cola.acompanharEspadas(fase(FASE_FIM));
  turno(4, 1); await cola.acompanharEspadas(fase(FASE_FIM));
  turno(5, 0); turno(6, 1); await cola.acompanharEspadas(fase(FASE_FIM));
  await cola.soltarEspadasDaCarta(sai(0, 2, 0x401));
  // Em QUE turno cada uma acontece é o que importa: contar duas vezes o mesmo
  // fim racha a segunda já no turno 2, e a lista sem os marcos sairia igual.
  assert.deepEqual(chamadas, ['caem 43210', 'turno 2', 'lembrar', 'contar 2', 'turno 3', 'turno 4', 'contar 1', 'turno 5', 'turno 6', 'quebrar']);
  assert.deepEqual(cola.estado().mesa, []);
});

await ta('devolvida à mão, elas somem sem se partir', async () => {
  const { cola, chamadas, mesa } = montar();
  mesa.set('0:8:2', { code: ESPADAS, pos: 0x1 });
  await cola.acompanharEspadas(ativ(0, 2));
  cola.def({ question: { kind: 'idle', player: 0 } }); await cola.cairEspadas();
  await cola.soltarEspadasDaCarta({ ...sai(0, 2, 0x40), loc: 0x2 });
  assert.deepEqual(chamadas, ['caem 43210', 'apagar']);
});

await ta('o redesenho recoloca as que estão na mesa', async () => {
  const { cola, chamadas, mesa } = montar();
  cola.recolocarEspadas();
  assert.deepEqual(chamadas, []);
  mesa.set('0:8:2', { code: ESPADAS, pos: 0x1 });
  await cola.acompanharEspadas(ativ(0, 2));
  cola.def({ question: { kind: 'idle', player: 0 } }); await cola.cairEspadas();
  cola.recolocarEspadas();
  assert.deepEqual(chamadas, ['caem 43210', 'recolocar 5']);
});

await ta('com o duelo acabado, nada cai', async () => {
  const { cola, chamadas, mesa } = montar();
  mesa.set('0:8:2', { code: ESPADAS, pos: 0x1 });
  await cola.acompanharEspadas(ativ(0, 2));
  cola.def({ question: { kind: 'idle', player: 0 }, ended: true }); await cola.cairEspadas();
  assert.deepEqual(chamadas, []);
});

console.log(`\n${ok} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);

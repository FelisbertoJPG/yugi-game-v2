// node web/js/continuas.test.mjs — A CARTA CONTÍNUA QUE AGE SEM ATIVAR (13/12/2026).
//
// O relato: a Bad Reaction to Simochi *"ficou só lá parada"*. O motor manda só a
// perda de vida, e a tela deduz quem a causou (`quemInverteuACura`). Erra CALADO
// dos dois lados: acender a Simochi num dano de batalha mente sobre o que
// aconteceu, e uma carta que inverte a cura faltando na lista é o relato de novo.
// Por isso a lista é conferida contra os SCRIPTS do jogo, e cada caso tem CONTROLE.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INVERTEM_A_CURA, quemInverteuACura, GANHA_PV, DANO_DE_EFEITO } from './continuas.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let ok = 0, mal = 0;
const diz = (cond, nome, extra = '') => { if (cond) ok++; else mal++; console.log(`${cond ? '  OK  ' : '  FALHA'} ${nome}${extra ? `  [${extra}]` : ''}`); };

// ---------------------------------------------------------------- a lista vem dos scripts
// Toda carta cujo script põe EFFECT_REVERSE_RECOVER num efeito com SetRange (fica
// em campo agindo), com o alcance do SetTargetRange. As que só o registram no
// jogador durante a resolução (sem SetRange) são ATIVADAS, e já se mostram.
const indice = JSON.parse(fs.readFileSync(path.join(raiz, 'ygo-data/data/cards.index.json'), 'utf8'));
const existe = new Set((Array.isArray(indice) ? indice : indice.cards).map((c) => c.id));
const pasta = path.join(raiz, 'ygo-data/data/scripts/official');
const achadas = {};
for (const arq of fs.readdirSync(pasta)) {
  const m = /^c(\d+)\.lua$/.exec(arq);
  if (!m) continue;
  const lua = fs.readFileSync(path.join(pasta, arq), 'utf8');
  if (!lua.includes('EFFECT_REVERSE_RECOVER')) continue;
  for (const [, v] of lua.matchAll(/(\w+):SetCode\(EFFECT_REVERSE_RECOVER\)/g)) {
    const ini = lua.search(new RegExp(`local ${v}\\s*=\\s*Effect\\.CreateEffect`));
    const bloco = lua.slice(ini, lua.indexOf('Effect.CreateEffect', ini + 10) > 0 ? lua.indexOf('Effect.CreateEffect', ini + 10) : undefined);
    const r = new RegExp(`${v}:SetTargetRange\\((\\d),(\\d)\\)`).exec(bloco);
    if (ini < 0 || !bloco.includes(`${v}:SetRange(`) || !r) continue;
    const [eu, ele] = [r[1] !== '0', r[2] !== '0'];
    if (existe.has(Number(m[1]))) achadas[m[1]] = eu && ele ? 'ambos' : ele ? 'outro' : 'dono';
  }
}
const lista = Object.fromEntries(Object.entries(INVERTEM_A_CURA).map(([k, v]) => [String(k), v]));
diz(JSON.stringify(Object.entries(achadas).sort()) === JSON.stringify(Object.entries(lista).sort()),
  'a lista é a dos scripts (carta, e quem ela alcança)', `scripts ${JSON.stringify(achadas)} x lista ${JSON.stringify(lista)}`);
diz(achadas[40633297] === 'outro', 'a Simochi alcança o ADVERSÁRIO de quem a controla');

// ---------------------------------------------------------------- a dedução
const RAIN = 66719324, SIMOCHI = 40633297, HINOTAMA = 46130346, VENENO = 99999;
const CAT = { [RAIN]: GANHA_PV, [HINOTAMA]: DANO_DE_EFEITO, [VENENO]: GANHA_PV | DANO_DE_EFEITO };
const categoriaDe = (c) => CAT[c] ?? 0;
const minha = [{ code: SIMOCHI, controller: 0, loc: 8, seq: 3 }], dele = [{ code: SIMOCHI, controller: 1, loc: 8, seq: 1 }];
const lp = (o) => ({ type: 'lp', player: 1, delta: -1000, como: 'dano', por: RAIN, ...o });

diz(quemInverteuACura(lp(), { abertas: minha, categoriaDe })?.seq === 3, 'a Rain of Mercy com a MINHA Simochi: o dano dele foi ela');
diz(quemInverteuACura(lp({ player: 0 }), { abertas: dele, categoriaDe })?.controller === 1, 'a Simochi DELE: o meu dano foi ela');
diz(quemInverteuACura(lp(), { abertas: [], categoriaDe }) === null, 'CONTROLE: sem Simochi aberta, ninguém acende');
diz(quemInverteuACura(lp(), { abertas: dele, categoriaDe }) === null, 'CONTROLE: a Simochi DELE não inverte a cura dele');
diz(quemInverteuACura(lp({ por: HINOTAMA }), { abertas: minha, categoriaDe }) === null, 'CONTROLE: dano de uma carta de dano (Hinotama) não é ela');
diz(quemInverteuACura(lp({ por: VENENO }), { abertas: minha, categoriaDe }) === null, 'na dúvida (a carta cura E causa dano), a tela fica como era');
diz(quemInverteuACura(lp({ por: 0 }), { abertas: minha, categoriaDe }) === null, 'CONTROLE: fora de corrente (batalha) não é ela');
diz(quemInverteuACura(lp({ como: 'custo' }), { abertas: minha, categoriaDe }) === null, 'CONTROLE: pagar LP não é ela');
diz(quemInverteuACura(lp({ delta: 1000, como: 'cura' }), { abertas: minha, categoriaDe }) === null, 'CONTROLE: a cura que passou não é ela');
diz(quemInverteuACura({ type: 'lp', player: 1, delta: -1000 }, { abertas: minha, categoriaDe }) === null, 'motor antigo (sem como/por): a tela fica como era');

// ---------------------------------------------------------------- o duelo usa ISTO
const duelo = fs.readFileSync(path.join(raiz, 'web/duel.html'), 'utf8');
diz(/import \{ quemInverteuACura \} from '\.\/js\/continuas\.js'/.test(duelo) && /quemInverteuACura\(ev, \{ abertas: abertasNoCampo\(\)/.test(duelo), 'o duel.html pergunta a ESTA regra no `lp`');
diz(/ev\.type === 'alvo'\) \{ await mirarAlvos\(ev\)/.test(duelo) && /ev\.type === 'fimcorrente'/.test(duelo), 'o duel.html mira no `alvo` e solta no `fimcorrente`');
diz(/await reviverAlvo\(\$\('fx'\)/.test(duelo) && /ev\.fromLoc === 0x10 && foiInvocado\(ev\)/.test(duelo), 'quem volta do Cemitério renasce (`reviverAlvo`)');
const cs = fs.readFileSync(path.join(raiz, 'duel-server/src/InteractiveDuel.cs'), 'utf8');
diz(/type = "alvo", alvos/.test(cs) && /type = "fimcorrente"/.test(cs) && /como, por = _resolvendo/.test(cs), 'o motor manda `alvo`, `fimcorrente` e o `como`/`por` do `lp` com estes nomes');

console.log(`\n${ok} passaram, ${mal} falharam`);
process.exit(mal ? 1 : 0);

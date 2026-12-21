/**
 * `niveis.js` — a curva de XP, o doc do admin e os trechos da animação da barra.
 *
 * A curva existe DUAS vezes: aqui (`custoDoNivel`, para desenhar) e no banco
 * (`xp_para_subir`, migration 0091, para subir de verdade). O último teste lê a
 * migration e confere que a fórmula e os padrões são os mesmos — divergir faria a
 * barra encher num número e o servidor subir noutro, sem erro nenhum.
 *
 *     node web/js/niveis.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizarNiveis, custoDoNivel, xpAteONivel, progresso, passosDoGanho, niveisCruzados,
  boostersPorNivel, resumoDaRecompensa, XP_BASE_PADRAO, XP_PASSO_PADRAO,
} from './niveis.js';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); pass++; console.log(`  ok  ${nome}`); }
  catch (e) { fail++; console.log(`  FALHOU  ${nome}\n        ${e.message}`); }
};

t('sem doc: base 100, passo 50, ninguém ganha XP', () => {
  const c = normalizarNiveis(null);
  assert.deepEqual(c, { xpPadrao: 0, xpBase: XP_BASE_PADRAO, xpPasso: XP_PASSO_PADRAO, recompensas: {} });
  assert.equal(custoDoNivel(c, 1), 100);
  assert.equal(custoDoNivel(c, 2), 150);
  assert.equal(custoDoNivel(c, 10), 550);
});

t('o custo nunca é zero (base 0, passo 0 ainda pede 1 XP)', () => {
  assert.equal(custoDoNivel(normalizarNiveis({ xpBase: 0, xpPasso: 0 }), 5), 1);
});

t('normaliza o doc: texto vira número, fora de faixa é cortado', () => {
  const c = normalizarNiveis({ xpPadrao: '40', xpBase: -5, xpPasso: 'x', recompensas: {} });
  assert.equal(c.xpPadrao, 40);
  assert.equal(c.xpBase, 0);
  assert.equal(c.xpPasso, XP_PASSO_PADRAO);
});

t('recompensa: nível 1 e vazia somem; receita e pacote não entram', () => {
  const c = normalizarNiveis({ recompensas: {
    1: { dp: 100 },
    2: { dp: 300, cartas: [{ id: 46986414, qtd: 9 }], itens: [{ tipo: 'pacote', id: 'Power of Normal' }, { tipo: 'icone', id: 'kuriboh' }] },
    3: { dp: 0 },
    4: { itens: [{ tipo: 'receita', id: 'deck-do-yugi' }] },
  } });
  assert.deepEqual(Object.keys(c.recompensas), ['2']);
  assert.deepEqual(c.recompensas[2], { dp: 300, cartas: [{ id: 46986414, qtd: 3 }], itens: [{ tipo: 'icone', id: 'kuriboh' }] });
});

t('XP até o nível: a soma dos degraus', () => {
  const c = normalizarNiveis(null);
  assert.equal(xpAteONivel(c, 1), 0);
  assert.equal(xpAteONivel(c, 2), 100);
  assert.equal(xpAteONivel(c, 4), 100 + 150 + 200);
});

t('progresso: fração, o que falta e o teto', () => {
  const c = normalizarNiveis(null);
  assert.deepEqual(progresso({ nivel: 2, xp: 75 }, c), { nivel: 2, xp: 75, custo: 150, maximo: false, fracao: 0.5, falta: 75 });
  const teto = progresso({ nivel: 999, xp: 40 }, c);
  assert.equal(teto.maximo, true);
  assert.equal(teto.fracao, 1);
});

t('passos: dentro do mesmo nível é um trecho só', () => {
  const custo = (n) => custoDoNivel(normalizarNiveis(null), n);
  assert.deepEqual(passosDoGanho(custo, { nivel: 1, xp: 20 }, { nivel: 1, xp: 70 }),
    [{ nivel: 1, de: 0.2, ate: 0.7, subiu: false }]);
});

t('passos: o ensaio da 0091 (1/0 + 260 XP = 3/10) enche dois níveis', () => {
  const custo = (n) => custoDoNivel(normalizarNiveis(null), n);
  assert.deepEqual(passosDoGanho(custo, { nivel: 1, xp: 0 }, { nivel: 3, xp: 10 }), [
    { nivel: 1, de: 0, ate: 1, subiu: true },
    { nivel: 2, de: 0, ate: 1, subiu: true },
    { nivel: 3, de: 0, ate: 0.05, subiu: false },
  ]);
  assert.deepEqual(niveisCruzados({ nivel: 1 }, { nivel: 3 }), [2, 3]);
});

t('passos: andar para trás não anima', () => {
  const custo = () => 100;
  assert.deepEqual(passosDoGanho(custo, { nivel: 5, xp: 10 }, { nivel: 2, xp: 30 }),
    [{ nivel: 2, de: 0.3, ate: 0.3, subiu: false }]);
});

t('boosters por nível: o 1 é de todos e não aparece', () => {
  const m = boostersPorNivel([{ name: 'Power of Normal', nivel: 1 }, { name: 'LOB', nivel: 2 }, { name: 'MRD', nivel: 2 }, { name: 'X' }]);
  assert.deepEqual([...m.entries()], [[2, ['LOB', 'MRD']]]);
});

t('resumo da recompensa', () => {
  assert.equal(resumoDaRecompensa({ dp: 300, cartas: [{ id: 1, qtd: 2 }], itens: [{ tipo: 'icone', id: 'a' }] }),
    '300 DP · 2 cartas · 1 ícone');
  assert.equal(resumoDaRecompensa(null), '');
});

t('a curva do JS é a da migration 0091 (fórmula e padrões)', () => {
  const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const sql = readFileSync(join(RAIZ, 'supabase/migrations/0091_xp_e_recompensas_de_nivel.sql'), 'utf8');
  const corpo = sql.slice(sql.indexOf('function public.xp_para_subir'), sql.indexOf('function public.entregar_recompensa_de_nivel'));
  assert.match(corpo, /greatest\(1,/);
  assert.match(corpo, new RegExp(`'xpBase'\\)::int end, ${XP_BASE_PADRAO}\\)`));
  assert.match(corpo, new RegExp(`'xpPasso'\\)::int end, ${XP_PASSO_PADRAO}\\)`));
  assert.match(corpo, /\* greatest\(coalesce\(p_nivel, 1\) - 1, 0\)/);
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

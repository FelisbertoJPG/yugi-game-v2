/**
 * A VERSÃO DO SITE, na URL (`versaosite.js` + `marcarVersao` em
 * `tools/pages/montar-site.mjs`) — `node web/js/versaosite.test.mjs`.
 *
 * O caso real (21/12/2026): dois pushes seguidos e o dono, na URL, sem ver nenhum
 * dos dois. O Pages publicou os dois; o navegador dele devolvia as cópias
 * guardadas por 10 minutos, e a tela abria velha SEM erro (o `bootguard.js` só
 * refazia a que quebrava). Isto prova as decisões que erram caladas:
 *
 *   • a impressão do montador e a do navegador têm de ser a MESMA conta, senão
 *     toda tela se acha velha e recarrega a cada deploy, ou nenhuma se acha;
 *   • fora da janela não se confere nada (é o custo de toda tela, todo dia);
 *   • a tela que não pode recarregar não recarrega (o duelo seria aberto duas vezes).
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { webcrypto } from 'node:crypto';
import { impressaoDe, marcarVersao } from '../../tools/pages/montar-site.mjs';
import { JANELA, idadeDoSite, velhos, podeRecarregar, impressao } from './versaosite.js';

let pass = 0, fail = 0;
const t = async (nome, fn) => {
  try { await fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

await t('a impressão do navegador é a mesma do montador', async () => {
  for (const texto of ['', 'export const a = 1;\n', 'ação — ✓ 🃏\r\n']) {
    const bytes = Buffer.from(texto, 'utf8');
    assert.equal(await impressao(bytes, webcrypto), impressaoDe(bytes), JSON.stringify(texto));
  }
  assert.match(impressaoDe(Buffer.from('x')), /^[0-9a-f]{12}$/);
});

await t('a idade sai do relógio do SERVIDOR, não do aparelho', () => {
  const em = Date.parse('2026-12-21T03:18:00Z');
  // o aparelho está um dia adiantado: o cabeçalho Date manda
  assert.equal(idadeDoSite(em, 'Mon, 21 Dec 2026 03:20:00 GMT', em + 86400000), 2 * 60 * 1000);
  // sem cabeçalho, o relógio do aparelho
  assert.equal(idadeDoSite(em, null, em + 5000), 5000);
  // sem a hora do deploy, nunca dentro da janela
  assert.equal(idadeDoSite(undefined, null, em), Infinity);
  assert.ok(!(idadeDoSite(null, null, em) < JANELA));
});

await t('acha a página velha e o arquivo velho, e só eles', () => {
  const arquivos = { 'web/deck.html': 'aaa', 'web/js/builder.js': 'bbb', 'web/js/deck.js': 'ccc' };
  assert.deepEqual(velhos({
    arquivos, caminho: 'web/deck.html', minhaImpressao: 'velha',
    carregados: [
      { caminho: 'web/js/builder.js', impressao: 'antiga' },   // velho
      { caminho: 'web/js/deck.js', impressao: 'ccc' },         // em dia
      { caminho: 'web/js/outro.js', impressao: 'zzz' },        // o json não conhece: não conta
      { caminho: 'web/js/deck.js', impressao: '' },            // não deu para ler: não conta
    ],
  }), ['web/deck.html', 'web/js/builder.js']);
  // página em dia e sem meta (página de antes deste mecanismo): nada
  assert.deepEqual(velhos({ arquivos, caminho: 'web/deck.html', minhaImpressao: 'aaa' }), []);
  assert.deepEqual(velhos({ arquivos, caminho: 'web/deck.html', minhaImpressao: '' }), []);
});

await t('não recarrega no duelo, na casca, depois de um toque nem com âncora', () => {
  assert.equal(podeRecarregar({ caminho: 'web/deck.html' }), true);
  for (const tela of ['duel', 'mesa', 'multiplayer', 'jogar', 'login', 'recuperar', 'atualizando']) {
    assert.equal(podeRecarregar({ caminho: `web/${tela}.html` }), false, tela);
  }
  assert.equal(podeRecarregar({ caminho: 'web/deck.html', mexeu: true }), false);
  assert.equal(podeRecarregar({ caminho: 'web/index.html', ancora: '#access_token=x&type=recovery' }), false);
  assert.equal(podeRecarregar({ caminho: 'web/index.html', ancora: '#' }), true);
  assert.equal(podeRecarregar({ caminho: 'web/deck.html', jaRecarregou: true }), false);
});

await t('o montador grava a versão e marca cada página com a impressão DELA', () => {
  const site = mkdtempSync(join(tmpdir(), 'classicduels-versao-'));
  try {
    mkdirSync(join(site, 'web', 'js'), { recursive: true });
    const pagina = '<!doctype html>\n<html><head lang="pt">\n<title>x</title></head><body></body></html>\n';
    writeFileSync(join(site, 'web', 'deck.html'), pagina);
    writeFileSync(join(site, 'web', 'semhead.html'), '<p>sem cabeçalho</p>');
    writeFileSync(join(site, 'web', 'js', 'a.js'), 'export const a = 1;\n');
    writeFileSync(join(site, 'web', 'arte.png'), 'png');

    const r = marcarVersao(site, 1234);
    const v = JSON.parse(readFileSync(join(site, 'web', 'versao-site.json'), 'utf8'));
    assert.equal(v.em, 1234);
    assert.equal(v.versao, r.versao);
    assert.deepEqual(Object.keys(v.arquivos), ['web/deck.html', 'web/js/a.js', 'web/semhead.html']);
    assert.equal(v.arquivos['web/js/a.js'], impressaoDe(Buffer.from('export const a = 1;\n')));

    // a meta leva a impressão da página de ANTES dela entrar, logo depois do <head>
    const marcada = readFileSync(join(site, 'web', 'deck.html'), 'utf8');
    assert.equal(v.arquivos['web/deck.html'], impressaoDe(Buffer.from(pagina)));
    assert.ok(marcada.includes(`<head lang="pt">\n<meta name="versao-site" content="${v.arquivos['web/deck.html']}">`));
    assert.equal(readFileSync(join(site, 'web', 'semhead.html'), 'utf8'), '<p>sem cabeçalho</p>');
  } finally {
    rmSync(site, { recursive: true, force: true });
  }
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail ? 1 : 0);

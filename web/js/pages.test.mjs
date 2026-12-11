/**
 * O SITE DA URL — `node web/js/pages.test.mjs`
 *
 * Na URL o jogo é o GitHub Pages servindo uma CÓPIA de parte do repositório,
 * montada por `tools/pages/montar-site.mjs` e publicada pela Action
 * `.github/workflows/pages.yml` (SAIR-DO-EXE.md, F2). Tudo aqui erra CALADO, e
 * só na URL — no `.exe` o repositório inteiro está atrás da página:
 *
 *   • um arquivo que o front usa e o montador não copia vira 404, e um import
 *     que dá 404 mata o `<script type="module">` inteiro: a tela abre em branco;
 *   • um caminho que o montador copia e a Action não observa (`paths:`) faz a
 *     mudança ali não republicar — o site fica velho, sem erro nenhum;
 *   • a página publicada numa origem que a ARENA não libera (CORS) deixa o
 *     duelo sem resposta, e o sintoma é "sem conexão", não um erro;
 *   • e o avesso: o site levando o que não deve (os 27 MB de Lua do motor, um
 *     `.ydk`, um segredo de `duel-server/`) num repositório que é público.
 *
 * A conferência que vale é a do PRÓPRIO montador (`conferir`) — é ela que a
 * Action roda antes de publicar. Aqui ela roda contra um site de verdade, e
 * cada recusa tem o caso ruim provado: sem ele, uma conferência que nunca
 * achasse nada passaria em tudo.
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { RAIZ, PUBLICADO, montar, conferir, arquivosDoYgoDB } from '../../tools/pages/montar-site.mjs';

let pass = 0, fail = 0;
const t = (nome, fn) => {
  try { fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};
const ler = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');

const TMP = mkdtempSync(join(tmpdir(), 'classicduels-site-'));
const SITE = join(TMP, 'site');
const problemas = () => conferir(SITE).problemas;
const acusa = (trecho) => {
  const p = problemas();
  assert.ok(p.some((x) => x.includes(trecho)), `a conferência não acusou "${trecho}" (acusou: ${p.join(' | ') || 'nada'})`);
};

try {
  // ------------------------------------------------------------- o site certo
  let montado;
  t('o site monta e passa na conferência que a Action roda', () => {
    montado = montar(SITE);
    const { problemas: p, conferidos } = conferir(SITE);
    assert.deepEqual(p, []);
    // zero conferidos seria a varredura cega passando por tudo
    assert.ok(conferidos >= 25, `só ${conferidos} caminho(s) saindo de web/ — a varredura cegou`);
    console.log(`        (${montado.arquivos} arquivos, ${(montado.bytes / 1048576).toFixed(1)} MB, ${conferidos} caminhos conferidos)`);
  });

  t('o site não leva o motor: nem os scripts Lua, nem o cards.cdb', () => {
    assert.equal(existsSync(join(SITE, 'ygo-data', 'data', 'scripts')), false);
    assert.equal(existsSync(join(SITE, 'ygo-data', 'data', 'cards.cdb')), false);
    assert.equal(existsSync(join(SITE, 'duel_academy')), false);
    // e cabe folgado: com os scripts seriam ~27 MB a mais
    assert.ok(montado.bytes < 80 * 1048576, `${(montado.bytes / 1048576).toFixed(1)} MB`);
  });

  t('a lista do YgoDB.load é LIDA do ygodb.js, e está toda no site', () => {
    const lista = arquivosDoYgoDB();
    assert.ok(lista.includes('cards.index.json') && lista.includes('meta.json'), lista.join(', '));
    for (const f of lista) assert.ok(existsSync(join(SITE, 'ygo-data', 'data', f)), f);
  });

  // ------------------------------------------------- cada recusa, provada
  t('CONTROLE: sem ygo-data/src no site, o import do ygodb.js é acusado', () => {
    const src = join(SITE, 'ygo-data', 'src');
    rmSync(src, { recursive: true });
    try { acusa('ygodb.js'); }
    finally { cpSync(join(RAIZ, 'ygo-data', 'src'), src, { recursive: true }); }
    assert.deepEqual(problemas(), []);
  });

  t('CONTROLE: um arquivo que o YgoDB.load busca faltando é acusado', () => {
    const f = join(SITE, 'ygo-data', 'data', 'scripts.index.json');
    renameSync(f, f + '.fora');
    try { acusa('busca scripts.index.json'); }
    finally { renameSync(f + '.fora', f); }
  });

  t('CONTROLE: o que não pode ir para o site é acusado', () => {
    const extras = [
      [join(SITE, 'ygo-data', 'data', 'scripts', 'c5053103.lua'), 'c5053103.lua'],
      [join(SITE, 'web', 'token.txt'), 'token.txt'],
      [join(SITE, 'web', 'js', 'deck.test.mjs'), 'deck.test.mjs'],
      [join(SITE, 'store', 'npcs.json'), 'store na raiz'],
    ];
    for (const [p, trecho] of extras) {
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, 'x');
      try { acusa(trecho); }
      finally { rmSync(p); }
    }
    rmSync(join(SITE, 'ygo-data', 'data', 'scripts'), { recursive: true });
    rmSync(join(SITE, 'store'), { recursive: true });
    assert.deepEqual(problemas(), []);
  });

  t('CONTROLE: a raiz do site sem o redirecionamento para o jogo é acusada', () => {
    const entrada = join(SITE, 'index.html');
    const antes = readFileSync(entrada, 'utf8');
    writeFileSync(entrada, '<!DOCTYPE html><p>oi</p>');
    try { acusa('web/index.html'); }
    finally { writeFileSync(entrada, antes); }
  });

  // ------------------------------------------------- o montador apaga com cuidado
  t('o montador só apaga a pasta que ele mesmo montou', () => {
    const alheia = join(TMP, 'alheia');
    mkdirSync(alheia);
    writeFileSync(join(alheia, 'trabalho.txt'), 'nao apague');
    assert.throws(() => montar(alheia), /não fui eu/);
    assert.equal(readFileSync(join(alheia, 'trabalho.txt'), 'utf8'), 'nao apague');
    assert.throws(() => montar(RAIZ), /repositório/);
    assert.throws(() => montar(dirname(RAIZ)), /repositório/);
    // CONTROLE: remontar por cima do próprio site funciona
    assert.doesNotThrow(() => montar(SITE));
  });

  // ------------------------------------------------- a Action
  const ACAO = ler('.github', 'workflows', 'pages.yml');

  /** Os itens de uma lista do YAML que começa na chave `chave:` (só a forma usada ali). */
  const itensDe = (chave) => {
    const linhas = ACAO.split('\n');
    const i = linhas.findIndex((l) => l.trim() === `${chave}:`);
    assert.ok(i >= 0, `a Action não tem ${chave}:`);
    const itens = [];
    for (const l of linhas.slice(i + 1)) {
      const m = /^\s*-\s*'([^']+)'\s*$/.exec(l);
      if (!m) break;
      itens.push(m[1]);
    }
    return itens;
  };
  const casaGlob = (glob, caminho) => new RegExp('^' + glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*') + '$').test(caminho);

  t('a Action monta com o montador e sobe a MESMA pasta', () => {
    assert.match(ACAO, /run:\s*node tools\/pages\/montar-site\.mjs _site\s*$/m);
    assert.match(ACAO, /upload-pages-artifact@v\d+\s*\n\s*with:\s*\n\s*path:\s*_site\s*$/m);
    assert.match(ACAO, /actions\/deploy-pages@v\d+/);
  });

  t('o `paths:` da Action cobre tudo que o montador copia', () => {
    const globs = itensDe('paths');
    const exemplos = PUBLICADO.map(({ caminho }) =>
      existsSync(join(RAIZ, caminho)) && !caminho.includes('.') ? `${caminho}/sub/arquivo.js` : caminho);
    for (const e of [...exemplos, 'tools/pages/montar-site.mjs', '.github/workflows/pages.yml']) {
      assert.ok(globs.some((g) => casaGlob(g, e)), `${e} muda sem republicar o site`);
    }
    // CONTROLE: o casamento sabe dizer não — senão "cobre tudo" não provaria nada
    assert.equal(globs.some((g) => casaGlob(g, 'boards/oficial.json')), false);
    assert.equal(globs.some((g) => casaGlob(g, 'ygo-data/data/scripts/c1.lua')), false);
  });

  t('o checkout esparso da Action traz tudo que o montador copia', () => {
    const bloco = /sparse-checkout:\s*\|\s*\n((?:\s{12,}\S.*\n)+)/.exec(ACAO);
    assert.ok(bloco, 'a Action não tem sparse-checkout');
    const pastas = bloco[1].split('\n').map((l) => l.trim()).filter(Boolean);
    for (const { caminho } of PUBLICADO) {
      assert.ok(pastas.some((p) => caminho === p || caminho.startsWith(p + '/')), `${caminho} não vem no checkout`);
    }
    assert.ok(pastas.includes('tools/pages'), 'o próprio montador não vem no checkout');
  });

  // ------------------------------------------------- as pontas que se encontram
  t('a página publicada tem a origem que a ARENA libera (CORS)', () => {
    const url = /https:\/\/[a-z0-9-]+\.github\.io\/\S+/.exec(ACAO)?.[0];
    assert.ok(url, 'a Action não diz o endereço do site');
    const origem = new URL(url).origin;
    const cs = ler('duel-server', 'src', 'arena', 'WebServer.Arena.cs');
    const lista = /ORIGENS_PADRAO\s*=\s*\{([^}]*)\}/.exec(cs)?.[1];
    assert.ok(lista, 'não achei ORIGENS_PADRAO no WebServer.Arena.cs');
    const liberadas = [...lista.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(liberadas.includes(origem), `${origem} não está em ${liberadas.join(', ')}`);
    // e o SAIR-DO-EXE.md fala do mesmo endereço
    assert.ok(ler('SAIR-DO-EXE.md').includes(url), `o SAIR-DO-EXE.md não cita ${url}`);
  });

  t('o front procura a arena pelo nome do serviço do render.yaml', () => {
    const arena = /ARENA_PADRAO\s*=\s*'([^']+)'/.exec(ler('web', 'js', 'hospedagem.js'))?.[1];
    const nome = /^\s*name:\s*(\S+)\s*$/m.exec(ler('render.yaml'))?.[1];
    assert.ok(arena && nome, `ARENA_PADRAO=${arena} name=${nome}`);
    assert.equal(new URL(arena).host, `${nome}.onrender.com`);
  });
} finally {
  rmSync(TMP, { recursive: true, force: true });
}

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

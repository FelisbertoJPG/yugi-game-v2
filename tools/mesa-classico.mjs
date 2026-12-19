/**
 * As regras da luta da Mesa (`web/js/mesa/batalha.js` + `chefes.js` + `luta.js`) para quem NÃO
 * importa módulo ESM, gerado daqui, nunca escrito à mão (MESA-ONLINE.md §2.4):
 *
 *   1. `tools/prototipo-mesa-batalha.js`: script CLÁSSICO (`window.BATALHA`, como
 *      sempre foi, e `window.MESA_LUTA`). O protótipo e o `mapa-batalha.html` abrem
 *      por file://, e ali o navegador não importa módulo de outro arquivo;
 *   2. `supabase/functions/_shared/mesa/`: a cópia que a Edge Function `mesa-luta`
 *      importa. O empacotador do Supabase só leva o que está dentro de
 *      `supabase/functions/` (o `_shared/` é o lugar documentado de código comum),
 *      então o import direto de `web/js/mesa/` não é garantido no deploy. A cópia
 *      fica no `.gitignore` e se refaz antes de cada deploy;
 *   3. `REGRAS_VERSAO`: o hash das três fontes (com as quebras de linha
 *      normalizadas), embutido nos dois e gravado em cada luta (`mesa_lutas`).
 *
 *     node tools/mesa-classico.mjs              # gera os dois
 *     node tools/mesa-classico.mjs --conferir   # só diz se estão em dia (sai 1 se não)
 *
 * A demo de um arquivo só (`montar-demo-mesa.mjs`) chama `montarClassico()` direto,
 * então ela nunca leva uma versão velha.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url)), raiz = path.resolve(aqui, '..');
const FONTE = path.join(raiz, 'web', 'js', 'mesa');
const CLASSICO = path.join(aqui, 'prototipo-mesa-batalha.js');
const EDGE = path.join(raiz, 'supabase', 'functions', '_shared', 'mesa');
const lf = (s) => s.replace(/\r\n/g, '\n');
const le = (arq) => lf(fs.readFileSync(path.join(FONTE, arq), 'utf8'));

/** O hash das regras: o mesmo para a Edge, o protótipo e o conferidor. */
export function regrasVersao() {
  return crypto.createHash('sha256').update(le('batalha.js')).update('\n--\n').update(le('chefes.js')).update('\n--\n').update(le('luta.js')).digest('hex').slice(0, 16);
}

/** Tira `import`/`export` de um módulo e devolve o corpo e os nomes exportados. */
function semModulo(src, arq) {
  const nomes = [];
  const corpo = src
    .replace(/^import[\s\S]*?from\s+'[^']+';\n/gm, '')
    .replace(/^export (const|function|let) ([A-Za-z_$][\w$]*)/gm, (_, k, nome) => { nomes.push(nome); return `${k} ${nome}`; });
  if (/^\s*(import|export)\b/m.test(corpo)) throw new Error(`mesa-classico: sobrou import/export em ${arq}`);
  return { corpo, nomes };
}

export function montarClassico() {
  const b = semModulo(le('batalha.js'), 'batalha.js'), c = semModulo(le('chefes.js'), 'chefes.js'), l = semModulo(le('luta.js'), 'luta.js');
  const versao = regrasVersao();
  return `// GERADO por \`node tools/mesa-classico.mjs\` a partir de web/js/mesa/batalha.js, chefes.js e luta.js.
// NÃO EDITE: mude o módulo e gere de novo. regras_versao ${versao}
//
// \`window.BATALHA\` é o de sempre (o protótipo e o mapa da batalha o leem), com a
// vida e as raridades do CFG_DO_PROTOTIPO; \`window.MESA_LUTA\` são as regras da luta.
(() => {
${b.corpo}
${c.corpo}
${l.corpo}
  const RARIDADES = CFG_DO_PROTOTIPO.raridades.map((r) => ({ ...r, serve: (m) => serveRaridade(r, m) }));
  window.BATALHA = { dadosDe, vida: (nv) => vida(nv, CFG_DO_PROTOTIPO), recargaDe, RARIDADES, ATRIBUTOS, TIPOS, PARENTE, tipoDe };
  window.MESA_LUTA = { ${[...b.nomes, ...c.nomes, ...l.nomes].join(', ')}, REGRAS_VERSAO: '${versao}' };
})();
`;
}

function copiaDaEdge() {
  const versao = regrasVersao();
  const aviso = (arq) => `// GERADO por \`node tools/mesa-classico.mjs\`: cópia de web/js/mesa/${arq}. NÃO EDITE.\n`;
  return {
    'batalha.js': aviso('batalha.js') + le('batalha.js'),
    'chefes.js': aviso('chefes.js') + le('chefes.js'),
    'luta.js': aviso('luta.js') + le('luta.js'),
    'versao.js': `// GERADO por \`node tools/mesa-classico.mjs\`. NÃO EDITE.\nexport const REGRAS_VERSAO = '${versao}';\n`,
  };
}

/** O que está no disco bate com o que as fontes geram? Devolve a lista do que não bate. */
export function conferir() {
  const fora = [];
  const ler = (p) => (fs.existsSync(p) ? lf(fs.readFileSync(p, 'utf8')) : null);
  if (ler(CLASSICO) !== montarClassico()) fora.push(path.relative(raiz, CLASSICO));
  for (const [arq, txt] of Object.entries(copiaDaEdge())) if (ler(path.join(EDGE, arq)) !== txt) fora.push(path.relative(raiz, path.join(EDGE, arq)));
  return fora;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--conferir')) {
    const fora = conferir();
    if (fora.length) { console.error(`fora de dia (rode node tools/mesa-classico.mjs): ${fora.join(', ')}`); process.exit(1); }
    console.log(`em dia, regras_versao ${regrasVersao()}`);
  } else {
    fs.writeFileSync(CLASSICO, montarClassico());
    fs.mkdirSync(EDGE, { recursive: true });
    for (const [arq, txt] of Object.entries(copiaDaEdge())) fs.writeFileSync(path.join(EDGE, arq), txt);
    console.log(`gerados ${path.relative(raiz, CLASSICO)} e ${path.relative(raiz, EDGE)}/, regras_versao ${regrasVersao()}`);
  }
}

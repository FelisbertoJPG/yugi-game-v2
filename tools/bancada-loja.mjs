/**
 * BANCADA DA LOJA — `node tools/bancada-loja.mjs` gera `bancada-loja.html`.
 *
 * Dois cliques no arquivo e o medidor das garantidas aparece em todos os estados
 * que importam, com dados de mentira: sem servidor, sem login, sem DP.
 *
 * POR QUE ELA EXISTE. Mudança visual não se prova em teste de lógica. A seta de
 * ataque foi publicada INVISÍVEL com treze testes de geometria passando, e a
 * lateral social saiu flutuando no meio da tela com os vinte e um de notificação
 * verdes. Uma barra de progresso tem exatamente o mesmo risco: `width: NaN%` não
 * desenha nada, não dá erro e não aparece no console — e o jeito de descobrir
 * seria um jogador dizendo "sumiu".
 *
 * Desde 11/12/2026 o medidor mora no POPUP do booster (a Loja virou vitrine de
 * caixas). O CSS é FATIADO de `web/loja.html` e o markup sai da MESMA função que
 * a Loja chama (`garantiasHtml`, em `web/js/vitrineloja.js`), com o estado montado
 * pela mesma `estadoDoBooster`. Nada aqui é cópia: uma cópia passaria a valer por
 * si e daria para "consertar a bancada" publicando a Loja quebrada.
 */
import fs from 'node:fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(RAIZ, 'web', 'loja.html'), 'utf8');
const { estadoDoBooster, garantiasHtml } = await import(
  pathToFileURL(path.join(RAIZ, 'web', 'js', 'vitrineloja.js')).href);

/** Fatia o CSS entre dois marcadores do arquivo real. */
function fatiar(de, ate) {
  const i = html.indexOf(de);
  const j = html.indexOf(ate, i);
  if (i < 0 || j < 0) {
    console.error(`nao achei o trecho de CSS ("${de.slice(0, 40)}…").\n`
      + 'A bancada FATIA o loja.html — se o CSS mudou de forma, conserte AQUI\n'
      + 'em vez de copiar o estilo para dentro dela.');
    process.exit(1);
  }
  return html.slice(i, j);
}

const css = fatiar('  .pity {', '  /* ---------------------------------------------- fim do medidor */');

// ---------------------------------------------------------------- os estados
// Cada linha é um caso que o jogador vive: [rótulo, abertos, semUr]. Os dois
// últimos são os que erram calado — o contador que passou do teto e o NaN.
const CADA = 10, TETO_UR = 30;
const CASOS = [
  ['nunca abriu',            0,   0],
  ['no meio da volta',       7,  12],
  ['SR no próximo',         19,  18],
  ['acabou de ganhar a SR', 20,  20],
  ['muitas voltas (273)',  273,  29],
  ['UR passou do teto',      5,  44],
  ['contador torto (NaN)',  NaN, NaN],
];
const BOOSTER = { cards: { UR: [1], SR: [2], R: [3], N: [4] } };

const caixa = ([rot, abertos, semUr]) => {
  const e = estadoDoBooster(BOOSTER, { dp: 0, preco: 100, abertos, semUr, cada: CADA, tetoUr: TETO_UR });
  return `
  <div class="popup">
    <div class="rot">${rot}</div>
    <div class="garantias">${garantiasHtml(e)}</div>
  </div>`;
};

const pagina = `<!doctype html>
<meta charset="utf-8">
<title>bancada — medidor das garantidas</title>
<style>
  :root {
    --bg:#0b0b10; --panel:#141420; --panel2:#1b1b2a; --line:#2a2a3d;
    --ink:#e8e8f0; --dim:#8a8aa0; --gold:#e5c46a; --red:#d05a5a; --green:#3fd68a;
  }
  body { background:var(--bg); color:var(--ink); font:13px/1.5 monospace; padding:24px; }
  h1 { color:var(--gold); font-size:15px; letter-spacing:2px; font-weight:normal; }
  p.nota { color:var(--dim); max-width:70ch; }
  .grade { display:flex; flex-wrap:wrap; gap:14px; margin-top:18px; }
  /* a largura de dentro do popup no celular (420px - bordas e respiro) */
  .popup { width: 330px; background:var(--panel); border:2px solid var(--gold); padding:16px; }
  .popup .rot { font-size:11px; color:var(--dim); margin-bottom:10px; }
  .garantias { display:flex; flex-direction:column; gap:8px; }
${css}
</style>
<h1>MEDIDOR DAS GARANTIDAS</h1>
<p class="nota">
  Os estados que o jogador vive, com dados de mentira. O CSS vem FATIADO de
  <code>web/loja.html</code> e o markup da MESMA função que a Loja chama — se algo
  aqui estiver torto, está torto no jogo. O estado <b>pronta</b> pulsa sozinho.
</p>
<div class="grade">${CASOS.map(caixa).join('')}</div>
`;

const saida = path.join(RAIZ, 'bancada-loja.html');
fs.writeFileSync(saida, pagina);
console.log(`  bancada-loja.html gerado (${(pagina.length / 1024).toFixed(1)} KB)`);
console.log('  dois cliques no arquivo — sem servidor, sem login.');

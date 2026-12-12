/**
 * **A bancada das ANIMAÇÕES**: gera `animacoes.html` na raiz, com os sete ataques
 * (um por elemento), as seis destruições e as ativações, com som e câmera lenta.
 * E, no alto, um TURNO COMPLETO na mesa do celular (`bancada-turno.js`), da compra
 * até a batalha. Sem servidor e sem login: dois cliques no arquivo.
 *
 *     node tools/bancada-animacoes.mjs [musica.mp3 inicio fim]
 *
 * A música é opcional e só para ouvir os sons por cima dela: entra no arquivo
 * gerado, que fica fora do git.
 *
 * O desenho, o CSS e os sons são LIDOS do jogo (`web/js/efeitostela.js`,
 * `elementos.js`, `css/efeitos.css`, `web/sons`), nunca copiados. Animação e som
 * se julgam olhando e ouvindo: nenhum teste diz se um golpe tem peso.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const le = (p) => fs.readFileSync(path.join(raiz, p), 'utf8').replace(/\r\n/g, '\n');
// Cada módulo fica na sua função: os dois têm ajudantes com o mesmo nome.
const modulo = (p, nomes) => `const {${nomes}}=(()=>{${le(p).replace(/^export /gm, '').replace(/^import .*$/gm, '').replace("'assets/back_card.png'", "'web/assets/back_card.png'")}\nreturn {${nomes}};})();`;
const sons = Object.fromEntries(fs.readdirSync(path.join(raiz, 'web/sons')).filter((f) => f.endsWith('.mp3'))
  .map((f) => [f.slice(0, -4), fs.readFileSync(path.join(raiz, 'web/sons', f)).toString('base64')]));

const modulos = `${modulo('web/js/elementos.js', 'acender,CORES')}\n${modulo('web/js/efeitostela.js', 'golpear,ativar,destruir,invocar,comprar')}`;

// A mesa do celular: o CSS e a marcação FATIADOS do duelo, como na bancada do retrato.
const duelo = le('web/duel.html');
const fatia = (a, b) => { const i = duelo.indexOf(a), j = duelo.indexOf(b, i + a.length); if (i < 0 || j < 0) throw new Error(`bancada-animacoes: não achei ${a}`); return duelo.slice(i + a.length, j); };
const tela = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><style>${fatia('<style>', '</style>')}</style><link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/estilo-campo.css"><link rel="stylesheet" href="css/efeitos.css"></head>
<body class="retrato estilo-grafite"><div class="topbar">${fatia('<div class="topbar">', '<div class="gv-back"').replace('id="prompt">—', 'id="prompt">')}
<script>${modulos.replaceAll("'web/assets/", "'assets/")}\n${le('web/js/retrato.js').replace(/^export /gm, '')}\n${le('tools/bancada-turno.js')}</script></body></html>`;
const [, , mp3, de, ate] = process.argv;
const musica = mp3 ? { b64: fs.readFileSync(mp3).toString('base64'), de: Number(de) || 0, ate: Number(ate) || 0 } : null;

let html = le('tools/bancada-animacoes.html');
for (const [marca, texto] of [
  ['/*CSS*/', le('web/css/efeitos.css')],
  ['/*MODULOS*/', modulos],
  ["/*TELA*/''", JSON.stringify(tela).replace(/<\//g, '<\\/')],
  ['/*MUSICA*/null', JSON.stringify(musica)],
  ['/*SONS*/{}', JSON.stringify(sons)],
]) {
  if (html.split(marca).length !== 2) throw new Error(`bancada-animacoes: o marcador ${marca} sumiu`);
  html = html.replace(marca, () => texto);
}
fs.writeFileSync(path.join(raiz, 'animacoes.html'), html);
console.log(`animacoes.html gerado em ${path.join(raiz, 'animacoes.html')}`);

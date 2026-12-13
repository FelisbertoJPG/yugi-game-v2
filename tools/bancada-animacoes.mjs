/**
 * **A bancada das ANIMAÇÕES**: gera `animacoes.html` na raiz, o ÚNICO arquivo
 * desta parte (13/12/2026, pedido do dono: antes eram três, `brilhos.html`,
 * `sons.html` e este). Duas partes:
 *
 * - **Em andamento**: as propostas para decidir, que NÃO estão no jogo. O código
 *   delas mora em `tools/animacoes-em-andamento.js` (fora do Release) e roda na
 *   mesa do celular, ao lado das aprovadas.
 * - **Aprovado**: o que já está no jogo — o turno completo, comprar, invocar,
 *   atacar, destruir, ativar e o brilho de efeito, com o registro do que foi
 *   decidido e onde mora.
 *
 *     node tools/bancada-animacoes.mjs [musica.mp3 inicio fim]
 *
 * A música é opcional e só para ouvir os sons por cima dela: entra no arquivo
 * gerado, que fica fora do git. Sem servidor e sem login: dois cliques no arquivo.
 *
 * O desenho, o CSS, os sons e as listas são LIDOS do jogo (`web/js/efeitostela.js`,
 * `elementos.js`, `efeitosduelo.js`, `css/efeitos.css`, o CSS do `duel.html`,
 * `web/sons`), nunca copiados. Animação e som se julgam olhando e ouvindo:
 * nenhum teste diz se um golpe tem peso.
 *
 * Aprovar uma proposta: a função sai de `animacoes-em-andamento.js` para
 * `web/js/efeitostela.js` (o CSS dela para `css/efeitos.css`), o `duel.html`
 * passa a chamá-la, e a cena dela aqui passa para a parte "Aprovado", com uma
 * linha no registro.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const le = (p) => fs.readFileSync(path.join(raiz, p), 'utf8').replace(/\r\n/g, '\n');
const falha = (msg) => { throw new Error(`bancada-animacoes: ${msg}`); };
// Cada módulo fica na sua função: os dois têm ajudantes com o mesmo nome.
const modulo = (p, nomes) => `const {${nomes}}=(()=>{${le(p).replace(/^export /gm, '').replace(/^import .*$/gm, '').replace("'assets/back_card.png'", "'web/assets/back_card.png'")}\nreturn {${nomes}};})();`;
const mp3s = (pasta) => fs.readdirSync(path.join(raiz, pasta)).filter((f) => f.endsWith('.mp3')).map((f) => [f.slice(0, -4), fs.readFileSync(path.join(raiz, pasta, f)).toString('base64')]);
// Os do jogo e os PROPOSTOS (`tools/sons-propostos/`, fora do Release até a escolha), tocados pelo mesmo nome.
const sons = Object.fromEntries(mp3s('web/sons'));
for (const [nome, b64] of mp3s('tools/sons-propostos')) { if (sons[nome]) falha(`tools/sons-propostos/${nome}.mp3 tem o nome de um som do jogo`); sons[nome] = b64; }

// As listas: o que existe de invocação e de destruição (o jogo).
const { ANIMACOES } = await import(pathToFileURL(path.join(raiz, 'web/js/efeitosduelo.js')));

const aprovadas = `${modulo('web/js/elementos.js', 'acender,CORES')}\n${modulo('web/js/efeitostela.js', 'golpear,ativar,destruir,invocar,invocarComOnda,pousar,batida,PESOS,mirar,reviverAlvo,numeroQueVira,comprar,entrarNaMao,embaralharMao,espadasDaLuz')}`;
// As propostas de `tools/animacoes-em-andamento.js`, pelo nome. Vazio quando não há nenhuma.
const EM_ANDAMENTO = '';
const emAndamento = EM_ANDAMENTO ? modulo('tools/animacoes-em-andamento.js', EM_ANDAMENTO) : '';

// A mesa do celular: o CSS e a marcação FATIADOS do duelo, como na bancada do retrato.
const duelo = le('web/duel.html');
const fatia = (a, b) => { const i = duelo.indexOf(a), j = duelo.indexOf(b, i + a.length); if (i < 0 || j < 0) falha(`não achei ${a}`); return duelo.slice(i + a.length, j); };
// O CSS entre `/* [animacoes:x] --- inicio --- */` e `/* [animacoes:x] --- fim --- */`.
const marcado = (nome) => {
  const i = duelo.indexOf(`/* [animacoes:${nome}] --- inicio ---`), j = duelo.indexOf(`/* [animacoes:${nome}] --- fim ---`);
  if (i < 0 || j < i) falha(`os marcadores [animacoes:${nome}] sumiram do duel.html`);
  return duelo.slice(duelo.indexOf('*/', i) + 2, j);
};
// O número de vida do duelo (`voarNumeroLp`, `pulsarLp`), FATIADO, com o `$` por id, o `sleep` e o `nextFrame` de lá.
const vidaJs = `const {voarNumeroLp,pulsarLp}=(()=>{const $=(id)=>document.getElementById(id),sleep=(ms)=>new Promise((r)=>setTimeout(r,ms)),nextFrame=()=>new Promise((r)=>requestAnimationFrame(()=>requestAnimationFrame(r))),prefersReduced=false;\nasync function voarNumeroLp(${fatia('async function voarNumeroLp(', '\n\nfunction flashZone(')}\nfunction pulsarLp(${fatia('function pulsarLp(', '\n\nfunction render() {')}\nreturn {voarNumeroLp,pulsarLp};})();`;
const telaJs = `${aprovadas.replaceAll("'web/assets/", "'assets/")}\n${modulo('web/js/mao.js', 'entraNaMao,ordemNova,reordenar,vagaDaMao')}\n${vidaJs}\n${emAndamento}\n${le('web/js/retrato.js').replace(/^export /gm, '')}\n${le('tools/bancada-turno.js')}`;
const tela = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><base href="web/">
<link rel="stylesheet" href="css/ui.css"><style>${fatia('<style>', '</style>')}</style><link rel="stylesheet" href="css/fontes.css"><link rel="stylesheet" href="css/estilo-campo.css"><link rel="stylesheet" href="css/efeitos.css"></head>
<body class="retrato estilo-grafite"><div class="topbar">${fatia('<div class="topbar">', '<div class="gv-back"').replace('id="prompt">—', 'id="prompt">')}
<script>${telaJs}</script></body></html>`;
const [, , mp3, de, ate] = process.argv;
const musica = mp3 ? { b64: fs.readFileSync(mp3).toString('base64'), de: Number(de) || 0, ate: Number(ate) || 0 } : null;

let html = le('tools/bancada-animacoes.html');
for (const [marca, texto] of [
  ['/*CSS*/', le('web/css/efeitos.css')],
  ['/*BRILHOS*/', marcado('brilhos')],
  // As propostas entram também na página: os quadros dela rodam ali, fora do celular.
  ['/*MODULOS*/', `${aprovadas}\n${emAndamento}`],
  ["/*TELA*/''", JSON.stringify(tela).replace(/<\//g, '<\\/')],
  ['/*MUSICA*/null', JSON.stringify(musica)],
  ['/*SONS*/{}', JSON.stringify(sons)],
  ['/*CATALOGO*/{}', JSON.stringify(ANIMACOES)],
]) {
  if (html.split(marca).length !== 2) falha(`o marcador ${marca} sumiu`);
  html = html.replace(marca, () => texto);
}

// Um nome repetido entre os módulos colados (dois `const` iguais no mesmo script)
// abre a página PRETA e muda. Compilar sem rodar pega isso aqui, e não no olho.
const scripts = [['a mesa do celular', telaJs], ...[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m, i) => [`o script ${i + 1} da página`, m[1]])];
for (const [onde, js] of scripts) {
  try { new vm.Script(js); } catch (e) { falha(`${onde} não compila: ${e.message}`); }
}

fs.writeFileSync(path.join(raiz, 'animacoes.html'), html);
console.log(`animacoes.html gerado em ${path.join(raiz, 'animacoes.html')} (${(html.length / 1048576).toFixed(1)} MB)`);

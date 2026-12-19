/**
 * A PRÉVIA do Bosque (o deck, a expulsão pelo chefe e o descanso na fogueira): `demo-mesa-deck.html`, na raiz.
 *
 *     node tools/demo-mesa-deck.mjs
 *
 * É o `web/mesa.html` DE VERDADE (a página inteira, sem redesenhar nada), com só o
 * servidor trocado por um de mentira: um bosque pequeno, o chefe três casas à frente e o
 * deck base da 0084. Abre direto do disco (file://): os módulos vão dentro, como `data:`.
 * Nada é gravado em lugar nenhum.
 *
 *   #fogueira  pisa sozinho na fogueira, ao lado do começo
 *   #deck   abre já com a folha do deck na tela
 *   #chefe  anda sozinho até a casa do chefe (`#chefe2` para no conselho do Mestre)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const le = (p) => fs.readFileSync(path.join(raiz, p), 'utf8');
let html = le('web/mesa.html');
const troca = (a, b) => { if (html.split(a).length !== 2) throw new Error(`demo-mesa-deck: não achei ${a}`); html = html.replace(a, () => b); };
const comoUrl = (js) => `data:text/javascript;base64,${Buffer.from(js).toString('base64')}`;

// as regras da luta, as de verdade
const bat = comoUrl(le('web/js/mesa/batalha.js'));
const luta = comoUrl(le('web/js/mesa/luta.js').replace(/(['"])\.\/batalha\.js\1/g, `'${bat}'`));
troca("from './js/mesa/batalha.js'", `from '${bat}'`);
troca("from './js/mesa/luta.js'", `from '${luta}'`);
troca("from './js/auth.js'", `from '${comoUrl('export const requireLogin = async () => true;')}'`);
troca("from './js/eventos.js'", `from '${comoUrl('export const lerEventos = async () => ({ alcancou: true, dados: {} }); export const ligado = () => true;')}'`);

// os stats dos monstros (o dado publicado pela 0066) e o deck base
const monstros = JSON.parse(le('supabase/migrations/0066_mesa_monstros.sql').match(/\$mesa\$(\{"monstros"[\s\S]*?)\$mesa\$/)[1]);
troca("from './js/supabase.js'", `from '${comoUrl(`export const req = async () => ({ ok: true, dados: [{ dados: ${JSON.stringify(monstros)} }] });`)}'`);
const base = le('decks/npc/mesa_decks/base.ydk').split(/\r?\n/).filter((l) => /^\d+$/.test(l)).map(Number);
const [id, nome, raca, attr, nv, atk, def] = monstros.monstros.find((m) => m[1] === 'Zombino');
const motivos = le('web/js/mesa/servidor.js').match(/export const MOTIVOS = \{[\s\S]*?\n\};/)[0];

// o servidor de mentira: uma trilha reta na mata, e o chefe da Clareira no fim dela
const servidor = `${motivos}
export const motivo = (r) => MOTIVOS[r?.motivo] ?? 'A mesa tropeçou. Tente de novo.';
const LARG = 9, ALT = 13, INICIO = 9 * 8 + 4, CHEFE = 9 * 5 + 4, FOGO = INICIO + 1;
const casas = Array.from({ length: LARG * ALT }, (_, i) => { const x = i % LARG, y = Math.floor(i / LARG);
  return i === CHEFE ? ['trilha', 'chefe', 52584282] : i === INICIO ? ['trilha', 'inicio', null] : i === FOGO ? ['trilha', 'descanso', null]
    : (x === 4 && y >= 5 && y <= 10) || (y === 8 && x >= 2 && x <= 6) ? ['trilha', 'vazia', null] : ['mata', 'bloqueio', null]; });
let pos = INICIO, anterior = INICIO, seq = 1, stamina = 18;
const heroi = ${JSON.stringify({ id, nome, raca, attr, nv, atk, def, rar: 'R', max: nv * 5 })};
const FERIDO = Math.ceil(heroi.max * 0.3);
let hp = FERIDO;
const foto = () => ({ seq,
  cfg: { stamina: { max: 30, passo: 1, ligada: true }, pocao_cura: 8, vida_por_nivel: 5 },
  campanha: { id: 'demo', heroi, hp, max: heroi.max, stamina, stamina_max: 30, fichas: 12, itens: { pocao: 1, reviver: 1 }, decks: { base: 1 },
    deck: [heroi.id, heroi.id, heroi.id, ...${JSON.stringify(base)}], area: 0, liberadas: 1 },
  area: { n: 0, larg: LARG, alt: ALT, relevo: casas.map((c) => c[0]), casas: casas.map((c, i) => [i, ...c, false]), pos, anterior, fogueira: FOGO, saida: CHEFE },
  chefe: pos === CHEFE ? { npc: 'mesa_chefe_1', carta: 52584282 } : null, outros: { jogadores: [], corpos: [], total: 1 } });
export const estado = async () => foto();
// SÓ NA PRÉVIA: ao sair da fogueira a vida cai de novo, para dar para repetir a animação
export const andar = async (_s, casa) => { anterior = pos; pos = casa; seq++; stamina = Math.max(5, stamina - 1);
  if (casa === FOGO) { hp = heroi.max; stamina++; } else hp = FERIDO;
  return { ok: true, casa: { tipo: casas[casa][1], ...(casa === FOGO ? { stamina: 1 } : {}) }, estado: foto() }; };
export const chefeRecuar = async () => { pos = anterior; seq++; return { ok: true, estado: foto() }; };
export const outros = async () => ({ jogadores: [], corpos: [], total: 1 });
const nada = async () => ({ ok: false, motivo: 'sem_rede' });
export { nada as comecar, nada as resortear, nada as trocarArea, nada as beber, nada as trocar, nada as resgatar, nada as largarCorpo, nada as chefeIniciar, nada as luta };`;
troca("from './js/mesa/servidor.js'", `from '${comoUrl(servidor)}'`);

// a página está em web/, e a prévia na raiz: os caminhos relativos ganham a pasta
html = html.replace(/(href=")(css|img)\//g, '$1web/$2/').replace(/(['"`(])(mesa|sons|img)\/(?=[\w$-])/g, '$1web/$2/');
// o que só faz sentido no jogo publicado (as chamadas de versão e de presença)
html = html.replace(/<script type="module" src="js\/bootguard\.js"><\/script>\n/, '').replace(/<script type="module">import \{ (manterVivo|exigirVersao) \}.*?<\/script>\n/g, '');
// a história já contada, para cair direto na mesa; e o piloto do #deck / #chefe
troca('<script type="module">\nimport * as BAT', `<script>localStorage.setItem('mesa:historia', JSON.stringify({ abertura: true, area0: true, chefe0: true, luta: true }));</script>\n<script type="module">\nimport * as BAT`);
const fim = html.lastIndexOf('</script>\n</body>');
if (fim < 0) throw new Error('demo-mesa-deck: não achei o fim do módulo');
html = `${html.slice(0, fim)}
if (location.hash) (async () => {
  while (!document.querySelector('[data-c=seguir]')) await espera(50);
  document.querySelector('[data-c=seguir]').click();
  await espera(500);
  if (location.hash === '#deck') { $('b-deck').click(); return; }
  if (location.hash === '#fogueira') { await espera(700); await tocarCasa(77); return; }
  (async () => { for (const casa of [67, 58, 49]) { while (ocupado) await espera(50); await tocarCasa(casa); } })();
  if (location.hash !== '#chefe2') return;
  while (!document.querySelector('.fala.chefe.pronta')) await espera(50);
  $('falas').click();
})();
${html.slice(fim)}`;

// import novo no mesa.html sem troca aqui em cima = prévia presa no "Abrindo a mesa…", sem erro à vista (19/12/2026)
const sobra = html.match(/(?:from|import)\s*\(?\s*['"]\.\/[^'"]+['"]/);
if (sobra) throw new Error(`demo-mesa-deck: sobrou um módulo de fora: ${sobra[0]}`);

fs.writeFileSync(path.join(raiz, 'demo-mesa-deck.html'), html);
console.log(`demo-mesa-deck.html: ${(html.length / 1024).toFixed(0)} KB`);

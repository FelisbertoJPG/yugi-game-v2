/**
 * A PRÉVIA do Bosque Sombrio: `demo-mesa-deck.html`, na raiz.
 *
 *     node tools/demo-mesa-deck.mjs
 *
 * É o `web/mesa.html` DE VERDADE (a página inteira, sem redesenhar nada), com só o servidor
 * trocado por um de mentira: um pedaço de bosque com fogueira, três inimigos e o chefe da
 * Clareira. As lutas rodam o MESMO módulo do jogo (`web/js/mesa/luta.js`). Abre direto do disco
 * (file://): os módulos vão dentro, como `data:`. Nada é gravado; recarregar começa de novo.
 *
 * O chefe nos dados está LIGADO aqui e desligado no jogo (`conteudo/mesa`, chefe_dados.ligado).
 *
 *   #chefe     anda sozinho até a casa do Hércules
 *   #moldura   anda até um inimigo fraco: vença e desenhe
 *   #desenho   mostra só o desenho na moldura
 *   #fogueira  pisa na fogueira
 *   #deck      abre já com a folha do deck na tela
 *   ?gm=<id>       outro Game Master (o padrão é o Celtic Guardian, nível 4)
 *   ?pocoes=<n>    quantas poções na mochila
 *   ?empurra       o chefe como está no jogo hoje: ele só te empurra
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
const comBat = (js) => js.replace(/(['"])\.\/batalha\.js\1/g, `'${bat}'`);
const chefes = comoUrl(comBat(le('web/js/mesa/chefes.js')));
const luta = comoUrl(comBat(le('web/js/mesa/luta.js')).replace(/(['"])\.\/chefes\.js\1/g, `'${chefes}'`));
troca("from './js/mesa/batalha.js'", `from '${bat}'`);
troca("from './js/mesa/luta.js'", `from '${luta}'`);
troca("from './js/mesa/chefes.js'", `from '${chefes}'`);
troca("from './js/auth.js'", `from '${comoUrl('export const requireLogin = async () => true;')}'`);
troca("from './js/eventos.js'", `from '${comoUrl('export const lerEventos = async () => ({ alcancou: true, dados: {} }); export const ligado = () => true;')}'`);

// os stats dos monstros (o dado publicado pela 0066) e o deck base
const monstros = JSON.parse(le('supabase/migrations/0066_mesa_monstros.sql').match(/\$mesa\$(\{"monstros"[\s\S]*?)\$mesa\$/)[1]);
const banco = comoUrl(`export const req = async () => ({ ok: true, dados: [{ dados: ${JSON.stringify(monstros)} }] });`);
troca("from './js/supabase.js'", `from '${banco}'`);
const base = le('decks/npc/mesa_decks/base.ydk').split(/\r?\n/).filter((l) => /^\d+$/.test(l)).map(Number);
const motivos = le('web/js/mesa/servidor.js').match(/export const MOTIVOS = \{[\s\S]*?\n\};/)[0];

// o servidor de mentira: uma trilha na mata, os inimigos nos lados, o chefe no fim
const servidor = `import { novaLuta, aplicar } from '${luta}';
import { req } from '${banco}';
${motivos}
Object.assign(MOTIVOS, { so_na_previa: 'Na prévia só existe a Clareira.' });
export const motivo = (r) => MOTIVOS[r?.motivo] ?? 'A mesa tropeçou. Tente de novo.';
const M = (await req()).dados[0].dados.monstros;
const ficha = (id) => { const m = M.find((x) => x[0] === id); return m && { id: m[0], nome: m[1], raca: m[2], attr: m[3], nv: m[4], atk: m[5], def: m[6] }; };
const q = new URLSearchParams(location.search), LARG = 9, ALT = 13, INICIO = 9 * 8 + 4, CHEFE = 9 * 5 + 4, FOGO = INICIO + 1;
const INIMIGOS = { [INICIO - 1]: 58192742, [INICIO - 2]: 89091579, [9 * 9 + 4]: 60802233 };
const casas = Array.from({ length: LARG * ALT }, (_, i) => { const x = i % LARG, y = Math.floor(i / LARG);
  return i === CHEFE ? ['trilha', 'chefe', 52584282] : i === INICIO ? ['trilha', 'inicio', null] : i === FOGO ? ['trilha', 'descanso', null] : INIMIGOS[i] ? ['trilha', 'monstro', INIMIGOS[i]]
    : (x === 4 && y >= 5 && y <= 10) || (y === 8 && x >= 2 && x <= 6) ? ['trilha', 'vazia', null] : ['mata', 'bloqueio', null]; });
const gm = ficha(Number(q.get('gm'))) ?? ficha(91152256), heroi = { ...gm, rar: 'R', max: gm.nv * 5 };
const CFG = { stamina: { max: 30, passo: 1, ligada: true }, pocao_cura: 8, vida_por_nivel: 5, chefe_dados: { ligado: !q.has('empurra'), areas: { 0: 'hercules' } },
  troca_PROVISORIO: [{ item: 'pocao', preco: 10 }, { item: 'reviver', preco: 25 }, { item: 'recarga', preco: 15, stamina: 10 }] };
const itens = { pocao: q.has('pocoes') ? Number(q.get('pocoes')) || 0 : 2, vigor: 1, reviver: 1, moldura: 2 };
const deck = [heroi.id, heroi.id, heroi.id, ...${JSON.stringify(base)}], desenhos = [], limpas = new Set();
let pos = INICIO, anterior = INICIO, seq = 1, stamina = 30, fichas = 40, hp = heroi.max, aberta = null, vencido = null;
const foto = () => ({ seq, cfg: CFG,
  campanha: { id: 'demo', heroi, hp, max: heroi.max, stamina, stamina_max: 30, fichas, itens: { ...itens }, decks: { base: 1 }, deck: [...desenhos, ...deck], desenhos: [...desenhos], area: 0, liberadas: limpas.has(CHEFE) ? 2 : 1 },
  area: { n: 0, larg: LARG, alt: ALT, relevo: casas.map((c) => c[0]), casas: casas.map((c, i) => [i, ...c, limpas.has(i)]), pos, anterior, fogueira: FOGO, saida: CHEFE },
  chefe: null, outros: { jogadores: [], corpos: [], total: 1 } });
const sim = (mais = {}) => { seq++; return { ok: true, seq, ...mais, estado: foto() }; };
const nao = (motivo_) => ({ ok: false, motivo: motivo_ });
const abre = (id, chefe = null) => { aberta = { casa: pos, chefe, estado: novaLuta({ heroi: { ...heroi, hp }, monstro: { ...ficha(id), chefe }, cfg: CFG }) }; };
export const estado = async () => foto();
export const andar = async (_s, casa) => {
  if (stamina < 1) return nao('sem_stamina');
  anterior = pos; pos = casa; stamina--;
  const tipo = casas[casa][1], r = { tipo };
  if (tipo === 'descanso') { hp = heroi.max; stamina++; r.stamina = 1; }
  if (limpas.has(casa)) r.limpa = true;
  else if (tipo === 'monstro') { abre(casas[casa][2]); r.luta = true; }
  return sim({ casa: r });
};
export const chefeRecuar = async () => { pos = anterior; return sim(); };
export const chefeDados = async () => { abre(52584282, 'hercules'); return sim(); };
const rng = { d6: () => 1 + Math.floor(Math.random() * 6), sorte: Math.random };
export const luta = async (_s, comandos) => {
  if (!aberta) return nao('sem_luta');
  const r = aplicar({ ...aberta.estado, pocoes: itens.pocao, fuga: stamina >= 2 }, comandos, rng);
  if (!r.ok) return { ok: false, motivo: r.motivo, estado: r.estado, pode: r.pode };
  aberta.estado = r.estado; itens.pocao -= r.consumo.pocao; hp = Math.max(0, r.estado.eu.hp); seq++;
  const sai = { ok: true, seq, turnos: r.turnos, estado: r.estado, pode: r.pode, desfecho: r.desfecho };
  if (!r.desfecho) return sai;
  const { casa, chefe } = aberta;
  aberta = null;
  if (r.desfecho === 'vitoria') {
    const ganho = chefe ? 12 : 1 + Math.floor(Math.random() * 3);
    limpas.add(casa); fichas += ganho; hp = Math.max(1, hp); vencido = r.estado.ele.id;
    if (chefe) itens.moldura++;
    sai.premio = { fichas: ganho, dp: chefe ? 25 : 5, ...(chefe ? { itens: { moldura: 1 } } : {}) };
  } else if (r.desfecho === 'fuga') { stamina = Math.max(0, stamina - 2); pos = anterior; }
  else { hp = heroi.max; pos = anterior = FOGO; }   // SÓ NA PRÉVIA: quem cai já acorda na fogueira
  return { ...sai, mesa: foto() };
};
// a moldura: gasta 1 e põe 1 cópia do último vencido no deck (uma vez por vitória)
export const desenhar = async () => {
  if (!itens.moldura) return nao('sem_moldura');
  if (!vencido) return nao('nada_a_desenhar');
  if ([...deck, ...desenhos].filter((id) => id === vencido).length >= 3) return nao('tres_copias');
  itens.moldura--; desenhos.push(vencido); vencido = null;
  return sim();
};
export const beber = async (_s, item) => { if (!(itens[item] > 0)) return nao('erro'); itens[item]--; if (item === 'vigor') stamina = 30; else hp = Math.min(heroi.max, hp + 8); return sim(); };
export const trocar = async (_s, item) => { const t = CFG.troca_PROVISORIO.find((x) => x.item === item); if (!t || fichas < t.preco) return nao('sem_fichas'); fichas -= t.preco; if (item === 'recarga') stamina += t.stamina; else itens[item]++; return sim(); };
export const trocarArea = async () => nao('so_na_previa');
export const outros = async () => ({ jogadores: [], corpos: [], total: 1 });
const nada = async () => nao('sem_rede');
export { nada as comecar, nada as resortear, nada as resgatar, nada as largarCorpo, nada as chefeIniciar };`;
troca("from './js/mesa/servidor.js'", `from '${comoUrl(servidor)}'`);

// a página está em web/, e a prévia na raiz: os caminhos relativos ganham a pasta
html = html.replace(/(href=")(css|img)\//g, '$1web/$2/').replace(/(['"`(])(mesa|sons|img)\/(?=[\w$-])/g, '$1web/$2/');
// o que só faz sentido no jogo publicado (as chamadas de versão e de presença)
html = html.replace(/<script type="module" src="js\/bootguard\.js"><\/script>\n/, '').replace(/<script type="module">import \{ (manterVivo|exigirVersao) \}.*?<\/script>\n/g, '');
// a história já contada, para cair direto na mesa; e o piloto dos atalhos
troca('<script type="module">\nimport * as BAT', `<script>localStorage.setItem('mesa:historia', JSON.stringify({ abertura: true, area0: true, chefe0: true, luta: true }));</script>\n<script type="module">\nimport * as BAT`);
const fim = html.lastIndexOf('</script>\n</body>');
if (fim < 0) throw new Error('demo-mesa-deck: não achei o fim do módulo');
html = `${html.slice(0, fim)}
if (location.hash) (async () => {
  while (!document.querySelector('[data-c=seguir]')) await espera(50);
  document.querySelector('[data-c=seguir]').click();
  await espera(700);
  const rota = { '#fogueira': [77], '#moldura': [75], '#chefe': [67, 58, 49] }[location.hash];
  if (location.hash === '#deck') $('b-deck').click();
  else if (location.hash === '#desenho') desenharNaMoldura({ id: 60802233, nome: nome(60802233) }, E.deck.length + 1);
  else for (const casa of rota ?? []) { while (ocupado) await espera(50); await tocarCasa(casa); }
})();
${html.slice(fim)}`;

// import novo no mesa.html sem troca aqui em cima = prévia presa no "Abrindo a mesa…", sem erro à vista (19/12/2026)
const sobra = html.match(/(?:from|import)\s*\(?\s*['"]\.\/[^'"]+['"]/);
if (sobra) throw new Error(`demo-mesa-deck: sobrou um módulo de fora: ${sobra[0]}`);

fs.writeFileSync(path.join(raiz, 'demo-mesa-deck.html'), html);
console.log(`demo-mesa-deck.html: ${(html.length / 1024).toFixed(0)} KB`);

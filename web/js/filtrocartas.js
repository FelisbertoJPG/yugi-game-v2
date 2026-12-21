/**
 * O FILTRO DETALHADO das cartas — a regra, sem DOM.
 *
 * Uma regra só para as cinco telas que montam coisa com carta (Deck Builder do
 * jogador e do NPC, Booster Builder, Deck Estrutural, Banlist e Listas). Antes
 * cada uma tinha a sua cópia de `activeTypeFilter`/`matchesSub` — quatro delas
 * — e cópia de filtro diverge calada: a tela mostra uma lista plausível, só que
 * a errada. A tela (`filtropainel.js`) desenha; quem decide se a carta passa é
 * daqui, e é isto que `filtrocartas.test.mjs` cobra.
 *
 * COMO OS GRUPOS SE COMBINAM (pedido do dono: "checkbox que possam combar —
 * marcar mais de uma pro filtro pegar quem compartilha as duas"):
 *
 * - **ENTRE grupos é sempre E**: Efeito + LUZ + Compra = carta de efeito, de LUZ,
 *   que compra.
 * - **DENTRO** de "Tipo de card", "Habilidade" e "Efeito do card" o padrão é
 *   *precisa de TODOS* (Pêndulo + Efeito = monstro Pêndulo de efeito), com a
 *   chave para *serve QUALQUER um*.
 * - **Atributo, Tipo (raça) e o subtipo de Magia/Armadilha são sempre OU**: a
 *   carta tem UM só, então "TODOS" devolveria sempre zero. Não há chave ali de
 *   propósito — oferecer a opção que nunca acha nada é pior que não oferecer.
 * - **As famílias** (os botões do topo) são OU e **não se sobrepõem**: o
 *   [Monstros] é só monstro do Deck PRINCIPAL e o [Deck Adicional] é só o do
 *   Extra (pedido do dono, 09/12/2026 — "é por isso que tem a opção de monstro
 *   de extra deck"). Marcar os dois é todos os monstros.
 * - **Nada marcado = todas as cartas.** Tudo nasce desmarcado.
 *
 * O "Efeito do card" lê o `c` do `cards.index.json`: a coluna `category` do
 * `cards.cdb` SOMADA ao que o texto da carta diz (`BITS_PELO_TEXTO` em
 * `ygo-data/tools/build.py`). A coluna sozinha falhava demais — marcada à mão,
 * 2.993 cartas com 0 (a Mirror Force era uma) e o "Monstro normal e afins" em
 * 30 cartas, sem a Heart of the Underdog nem a Two-Man Cell Battle (20/12/2026).
 * Os bits foram conferidos carta a carta (`EFEITOS` abaixo) — e não são os
 * `CATEGORY_*` do Lua, que o `build.py` usa para dar nome a eles: ali os nomes
 * estão trocados. A leitura do texto é por palavra e erra para o lado de
 * mostrar a mais (o "banish" de custo conta como Banir); a carta do Card
 * Builder não tem `c`.
 */
import { isExtraDeck } from './deck.js';

// ---------------------------------------------------------------- catálogos

/** Os botões do topo. `icone` é a classe do ícone desenhado no painel. */
export const FAMILIAS = [
  { k: 'M', rotulo: 'Monstros', icone: 'efeito', dica: 'monstros do Deck Principal' },
  { k: 'S', rotulo: 'Magias', icone: 'magia', dica: 'cartas de magia' },
  { k: 'T', rotulo: 'Armadilhas', icone: 'armadilha', dica: 'cartas de armadilha' },
  { k: 'X', rotulo: 'Deck Adicional', icone: 'extra', dica: 'Fusão, Sincro, Xyz e Link' },
];

/** A MOLDURA da carta — cada uma com o seu ícone. Palavra do `tl` → rótulo. */
export const TIPOS_CARD = [
  { k: 'Normal', rotulo: 'Normal', icone: 'normal' },
  { k: 'Effect', rotulo: 'Efeito', icone: 'efeito' },
  { k: 'Ritual', rotulo: 'Ritual', icone: 'ritual' },
  { k: 'Fusion', rotulo: 'Fusão', icone: 'fusao' },
  { k: 'Synchro', rotulo: 'Sincro', icone: 'sincro' },
  { k: 'Xyz', rotulo: 'Xyz', icone: 'xyz' },
  { k: 'Link', rotulo: 'Link', icone: 'link' },
  { k: 'Pendulum', rotulo: 'Pêndulo', icone: 'pendulo' },
];

/**
 * O que NÃO tem moldura própria. Separado dos tipos: misturar os dois na mesma
 * grade deixava metade das linhas com ícone e metade sem.
 */
export const HABILIDADES = [
  { k: 'Tuner', rotulo: 'Regulador' }, { k: 'Flip', rotulo: 'Virar' },
  { k: 'Toon', rotulo: 'Toon' }, { k: 'Union', rotulo: 'União' },
  { k: 'Gemini', rotulo: 'Gêmeo' }, { k: 'Spirit', rotulo: 'Espírito' },
];

export const ATRIBUTOS = [
  { k: 'LIGHT', rotulo: 'LUZ', kanji: '光' }, { k: 'DARK', rotulo: 'TREVAS', kanji: '闇' },
  { k: 'WATER', rotulo: 'ÁGUA', kanji: '水' }, { k: 'FIRE', rotulo: 'FOGO', kanji: '炎' },
  { k: 'EARTH', rotulo: 'TERRA', kanji: '地' }, { k: 'WIND', rotulo: 'VENTO', kanji: '風' },
  { k: 'DIVINE', rotulo: 'DIVINO', kanji: '神' },
];

/** A raça (o "Tipo" do monstro). O valor é o do índice, em inglês. */
export const RACAS = [
  ['Dragon', 'Dragão'], ['Zombie', 'Zumbi'], ['Fiend', 'Demônio'], ['Pyro', 'Piro'],
  ['Sea Serpent', 'Serpente Marinha'], ['Rock', 'Rocha'], ['Machine', 'Máquina'], ['Fish', 'Peixe'],
  ['Dinosaur', 'Dinossauro'], ['Insect', 'Inseto'], ['Beast', 'Besta'], ['Beast-Warrior', 'Besta-Guerreira'],
  ['Plant', 'Planta'], ['Aqua', 'Aqua'], ['Warrior', 'Guerreiro'], ['Winged Beast', 'Besta Alada'],
  ['Fairy', 'Fada'], ['Spellcaster', 'Mago'], ['Thunder', 'Trovão'], ['Reptile', 'Réptil'],
  ['Psychic', 'Psíquico'], ['Wyrm', 'Wyrm'], ['Cyberse', 'Ciberso'], ['Illusion', 'Ilusão'],
  ['Divine-Beast', 'Besta Divina'], ['Creator God', 'Deus Criador'],
].map(([k, rotulo]) => ({ k, rotulo }));

/** Subtipo de Magia: o `tl` é "<subtipo> Spell" ("Quick-Play Spell"). */
export const MAGIAS = [
  { k: 'Normal', rotulo: 'Normal' }, { k: 'Continuous', rotulo: 'Contínua' },
  { k: 'Equip', rotulo: 'Equipamento' }, { k: 'Field', rotulo: 'Campo' },
  { k: 'Quick-Play', rotulo: 'Rápida' }, { k: 'Ritual', rotulo: 'Ritual' },
];

/** Subtipo de Armadilha: "<subtipo> Trap" ("Counter Trap"). */
export const ARMADILHAS = [
  { k: 'Normal', rotulo: 'Normal' }, { k: 'Continuous', rotulo: 'Contínua' },
  { k: 'Counter', rotulo: 'Contra-Armadilha' },
];

/**
 * Os bits da coluna `category` do `cards.cdb`, CONFERIDOS carta a carta (o
 * teste cobra cada um com uma carta conhecida). A ordem é a da tela.
 */
export const EFEITOS = [
  [0x80000, 'Ganhar PV'], [0x40000, 'Dano de efeito'], [0x100, 'Compra'],
  [0x200, 'Busca no deck'], [0x400, 'Aumentar/Diminuir ATK/DEF'], [0x4, 'Destruição do deck'],
  [0x2, 'Destruir magias/armadilhas'], [0x1, 'Destruir monstros'], [0x1000, 'Mudar posição de batalha'],
  [0x20, 'Adicionar à mão'], [0x80, 'Banir'], [0x40, 'Devolver ao deck'],
  [0x8, 'Descarte da mão'], [0x100000, 'Invocação-Especial'],
  // Estes três não são bits da `category` (os 32 já têm dono): vêm do `m` do
  // índice, lido do texto pelo `build.py` (MOVIMENTOS_PELO_TEXTO). Pedido do
  // dono, 20/12/2026: "assim vou conseguir ver cards que na teoria rebornam".
  // O deck é o PRINCIPAL: tirar do Deck Adicional não conta.
  ['cemiterio', 'Do cemitério para o campo', 0x1], ['banimento', 'Do banimento para o campo', 0x2],
  ['deck', 'Do deck para o campo', 0x4],
  [0x400000, 'Fichas'],
  [0x10000, 'Negar ativação'], [0x20000, 'Negar efeito'], [0x2000, 'Dano perfurante'],
  [0x8000, 'Ataques múltiplos'], [0x4000, 'Ataque direto'], [0x800, 'Mudar nível'],
  [0x40000000, 'Tomar controle'], [0x10000000, 'Marcadores'], [0x20000000, 'Sorte (moeda/dado)'],
  [0x200000, 'Monstro normal e afins'], [0x800000, 'Fusão e afins'], [0x1000000, 'Ritual e afins'],
  [0x2000000, 'Sincro e afins'], [0x4000000, 'Xyz e afins'], [0x8000000, 'Link e afins'],
  // Também do `m` (21/12/2026, "a busca por gemini e afins"): o monstro da
  // habilidade E o suporte dela — o Supervise, a Toon World, a Union Hangar. O
  // "Gêmeo" da aba Monstros só acha o próprio monstro. O Regulador já está no
  // "Sincro e afins".
  ['gemeo', 'Gêmeo e afins', 0x8], ['toon', 'Toon e afins', 0x10],
  ['uniao', 'União e afins', 0x20], ['espirito', 'Espírito e afins', 0x40],
].map(([k, rotulo, m]) => (m ? { k, rotulo, m } : { k, rotulo }));

/** Os grupos de opção do painel, com o modo de cada um. */
export const GRUPOS = {
  tipos:       { titulo: 'Tipo', catalogo: TIPOS_CARD, combina: true },
  habilidades: { titulo: 'Habilidade', catalogo: HABILIDADES, combina: true },
  atributos:   { titulo: 'Atributo', catalogo: ATRIBUTOS, combina: false },
  racas:       { titulo: 'Tipo', catalogo: RACAS, combina: false },
  magias:      { titulo: 'Magia', catalogo: MAGIAS, combina: false },
  armadilhas:  { titulo: 'Armadilha', catalogo: ARMADILHAS, combina: false },
  efeitos:     { titulo: 'Efeito', catalogo: EFEITOS, combina: true },
};

/** As três abas do painel e os grupos de cada uma. */
export const ABAS = [
  { k: 'monstros', rotulo: 'Monstros', grupos: ['tipos', 'habilidades', 'atributos', 'racas'] },
  { k: 'magias', rotulo: 'Magias/Armadilhas', grupos: ['magias', 'armadilhas'] },
  { k: 'efeitos', rotulo: 'Efeito do card', grupos: ['efeitos'] },
];

// ---------------------------------------------------------------- estado

/** Tudo desmarcado — o estado de quem abre a tela: todas as cartas. */
export function estadoVazio() {
  const e = { familias: new Set(), arquetipo: '', modo: {} };
  for (const [g, def] of Object.entries(GRUPOS)) {
    e[g] = new Set();
    if (def.combina) e.modo[g] = 'todos';
  }
  return e;
}

/** Marca/desmarca. Clicar de novo no que já está marcado DESMARCA. */
export function alternar(e, grupo, k) {
  const s = e[grupo];
  if (!(s instanceof Set)) throw new Error(`grupo desconhecido: ${grupo}`);
  if (s.has(k)) s.delete(k); else s.add(k);
  return s.has(k);
}

/** Desmarca o painel detalhado inteiro (as famílias do topo ficam). */
export function desmarcarDetalhado(e) {
  for (const g of Object.keys(GRUPOS)) e[g].clear();
  e.arquetipo = '';
}

/** Desmarca tudo, inclusive as famílias. Os modos voltam ao padrão. */
export function limparTudo(e) {
  desmarcarDetalhado(e);
  e.familias.clear();
  for (const g of Object.keys(e.modo)) e.modo[g] = 'todos';
}

/** Quantas opções do painel detalhado estão marcadas (o número do botão). */
export function contarDetalhado(e) {
  let n = e.arquetipo.trim() ? 1 : 0;
  for (const g of Object.keys(GRUPOS)) n += e[g].size;
  return n;
}

/** Quantas estão marcadas numa aba (o número de cada aba do painel). */
export function contarAba(e, aba) {
  const a = ABAS.find((x) => x.k === aba);
  return a ? a.grupos.reduce((n, g) => n + e[g].size, 0) : 0;
}

// ---------------------------------------------------------------- a carta

const MOLDURAS = new Set(TIPOS_CARD.map((t) => t.k));
const HABS = new Set(HABILIDADES.map((h) => h.k));

/** As palavras do `tl` ("Synchro/Tuner/Effect Monster" → Synchro, Tuner, Effect…). */
export function palavrasDe(c) {
  return new Set(String(c?.tl ?? '').split(/[\s/]+/).filter(Boolean));
}

/** M (monstro do Deck Principal), X (do Deck Adicional), S ou T. */
export function familiaDe(c) {
  if (c?.t === 'M') return isExtraDeck(c) ? 'X' : 'M';
  return c?.t === 'S' || c?.t === 'T' ? c.t : null;
}

/** O subtipo de Magia/Armadilha: a primeira palavra do `tl` ("Quick-Play"). */
export function subtipoDe(c) {
  return String(c?.tl ?? '').split(' ')[0] || null;
}

const bitsDe = (c) => (Number(c?.c) || 0) >>> 0;
const POR_EFEITO = new Map(EFEITOS.map((ef) => [ef.k, ef]));

/** A carta tem este efeito? Os de `m` (de onde para o campo, "<habilidade> e afins") leem o `m` do índice. */
export function temEfeito(c, k) {
  const ef = POR_EFEITO.get(k);
  if (!ef) return false;
  if (ef.m) return (((Number(c?.m) || 0) & ef.m) >>> 0) === ef.m;
  return ((bitsDe(c) & k) >>> 0) === k;
}

/** Um grupo que combina: TODOS os marcados (padrão) ou QUALQUER um. */
function casaGrupo(marcados, modo, tem) {
  if (!marcados.size) return true;
  const lista = [...marcados];
  return modo === 'qualquer' ? lista.some(tem) : lista.every(tem);
}

/**
 * A carta passa no filtro? Nada marcado = passa. Os grupos de MONSTRO recusam
 * magia/armadilha quando há algo marcado neles — marcar LUZ é pedir monstro de
 * LUZ, e uma Magia não é de LUZ.
 */
export function casa(c, e) {
  const fam = familiaDe(c);
  if (e.familias.size && !e.familias.has(fam)) return false;

  const monstro = c?.t === 'M';
  const p = palavrasDe(c);
  for (const g of ['tipos', 'habilidades']) {
    if (!e[g].size) continue;
    if (!monstro || !casaGrupo(e[g], e.modo[g], (k) => p.has(k))) return false;
  }
  if (e.atributos.size && !(monstro && e.atributos.has(c.at))) return false;
  if (e.racas.size && !(monstro && e.racas.has(c.r))) return false;

  // Magia e Armadilha são UM grupo: marcar "Campo" e "Contra-Armadilha" traz as
  // duas coisas, e marcar só "Campo" esconde as armadilhas (e os monstros).
  if (e.magias.size || e.armadilhas.size) {
    const sub = subtipoDe(c);
    const ok = (c?.t === 'S' && e.magias.has(sub)) || (c?.t === 'T' && e.armadilhas.has(sub));
    if (!ok) return false;
  }

  if (e.efeitos.size && !casaGrupo(e.efeitos, e.modo.efeitos, (k) => temEfeito(c, k))) return false;

  const arq = e.arquetipo.trim().toLowerCase();
  if (arq && !(c?.a ?? []).some((a) => String(a ?? '').toLowerCase().includes(arq))) return false;
  return true;
}

// ---------------------------------------------------------------- busca

/**
 * A busca da barra: NOME primeiro, TEXTO do efeito depois. A ordem importa — no
 * "ordem: padrão" quem digitou "dragon" espera os Dragões antes das cartas que
 * só citam dragão no texto. `textoDe(id)` devolve o texto em minúsculas, ou
 * nada (o texto ainda não chegou, ou a carta não tem): aí a busca fica só no
 * nome, que é o que ela era antes.
 */
export function buscar(lista, termo, textoDe = null) {
  const q = String(termo ?? '').trim().toLowerCase();
  if (!q) return lista;
  const nome = [], texto = [];
  for (const c of lista) {
    if (String(c?.name ?? '').toLowerCase().includes(q)) nome.push(c);
    else if (textoDe && String(textoDe(c.id) ?? '').includes(q)) texto.push(c);
  }
  return nome.concat(texto);
}

/** Busca + filtro detalhado, na ordem em que a tela os aplica. */
export function filtrar(lista, e, { termo = '', textoDe = null } = {}) {
  return buscar(lista, termo, textoDe).filter((c) => casa(c, e));
}

// ---------------------------------------------------------------- o painel

/**
 * Que opções têm ALGUMA carta nesta lista — o painel apaga as outras. Um pool
 * restrito (o Deck Estrutural só vê a Lista 1) oferecendo "Ciberso" cria um
 * filtro que sempre devolve zero, sem explicar por quê.
 */
export function presentes(lista) {
  const s = new Set();
  for (const c of lista) {
    s.add(`familias:${familiaDe(c)}`);
    if (c?.t === 'M') {
      for (const w of palavrasDe(c)) {
        if (MOLDURAS.has(w)) s.add(`tipos:${w}`);
        if (HABS.has(w)) s.add(`habilidades:${w}`);
      }
      if (c.at) s.add(`atributos:${c.at}`);
      if (c.r) s.add(`racas:${c.r}`);
    } else if (c?.t === 'S') s.add(`magias:${subtipoDe(c)}`);
    else if (c?.t === 'T') s.add(`armadilhas:${subtipoDe(c)}`);
    if (c?.c || c?.m) for (const ef of EFEITOS) if (temEfeito(c, ef.k)) s.add(`efeitos:${ef.k}`);
  }
  return s;
}

/**
 * As etiquetas da linha de "filtros ativos", uma por opção marcada, na ordem
 * do painel. `todos` diz se ela conta como "precisa de TODOS" com outra — é o
 * que a etiqueta mostra, para o E não ficar escondido dentro do painel.
 */
export function etiquetas(e) {
  const out = [];
  for (const [g, def] of Object.entries(GRUPOS)) {
    const varias = def.combina && e[g].size > 1 && e.modo[g] !== 'qualquer';
    for (const op of def.catalogo) {
      if (e[g].has(op.k)) out.push({ grupo: g, k: op.k, titulo: def.titulo, rotulo: op.rotulo, todos: varias });
    }
  }
  if (e.arquetipo.trim()) {
    out.push({ grupo: 'arquetipo', k: e.arquetipo.trim(), titulo: 'Arquétipo', rotulo: e.arquetipo.trim(), todos: false });
  }
  return out;
}

// ---------------------------------------------------------------- a lupa

/**
 * Os degraus da lupa, como fator sobre o tamanho de HOJE de cada tela. O
 * primeiro é 1 de propósito: "não pode deixar menor do que é hoje" — e cada
 * tela tem o seu hoje (76 px no Deck Builder, 72 na Banlist, 84 no Estrutural).
 */
export const NIVEIS_ZOOM = [1, 1.2, 1.45, 1.8, 2.2];

/** O nível dentro da escala (lixo vira 0, o tamanho de hoje). */
export function nivelValido(n) {
  const v = Math.trunc(Number(n));
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(NIVEIS_ZOOM.length - 1, v));
}

/** A largura mínima da carta, em px, num nível. */
export function larguraDoZoom(base, nivel) {
  return Math.round(base * NIVEIS_ZOOM[nivelValido(nivel)]);
}

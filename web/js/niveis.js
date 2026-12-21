/**
 * **NÍVEL e XP** (21/12/2026, pedido do dono): barra de XP, animação de level up,
 * o menu "Recompensas de nível" no painel do admin, a tela de progressão do
 * jogador e o nível dos outros à vista.
 *
 * O XP vem de VENCER NPC: cada deck diz quanto dá (o `#xp` do .ydk, editado no
 * Deck Builder do NPC); sem ele vale o `xpPadrao` daqui; sem os dois, nada. Quem
 * soma, sobe de nível e ENTREGA a recompensa é o servidor (`ganhar_xp`, migration
 * 0091), na mesma transação do prêmio da vitória. Esta folha só LÊ e desenha.
 *
 *     conteudo/niveis  { xpPadrao: 0,      XP da vitória quando o deck não tem `#xp`
 *                        xpBase: 100,      XP para ir do nível 1 ao 2
 *                        xpPasso: 50,      quanto cada nível seguinte pede a mais
 *                        recompensas: { "2": { dp, cartas: [{id,qtd}], itens: [{tipo,id}] } } }
 *
 * `perfis.xp` é o XP DENTRO do nível (não o total da vida): mudar a curva vale do
 * ponto em que cada um está, sem rebaixar ninguém.
 *
 * Sem DOM: é o que `niveis.test.mjs` prova.
 */
import { pullFileEx } from './projectstore.js';
import { publicarConteudo } from './gravarconteudo.js';
import { normalizarBonus } from './drops.js';
import { NIVEL_MAXIMO, nivelDoBooster } from './boosters.js';
import { req, contaAtual } from './supabase.js';

export const CHAVE_NIVEIS = 'niveis';
export const XP_BASE_PADRAO = 100;
export const XP_PASSO_PADRAO = 50;
/** Seis dígitos por termo: é o que o banco aceita (`xp_para_subir`) sem estourar int. */
export const MAX_TERMO = 999999;
export const MAX_XP_DA_VITORIA = 100000;
export const MAX_DP_DO_NIVEL = 100000;
/**
 * O que a recompensa de nível pode trazer além de DP e cartas: só o que o
 * servidor já ENTREGA (`entregar_item_bonus`). Receita e pacote ficam de fora até
 * a etapa da entrega deles — oferecer aqui seria prometer o que não chega.
 */
export const TIPOS_NA_RECOMPENSA = ['icone', 'estrutural'];

const inteiro = (v, min, max, padrao) => {
  if (v == null || v === '') return padrao;
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : padrao;
};

/** Põe o doc em forma. Recompensa vazia some; nível fora de 2..999 some. */
export function normalizarNiveis(bruto) {
  const b = typeof bruto === 'object' && bruto != null ? bruto : {};
  const recompensas = {};
  const fonte = typeof b.recompensas === 'object' && b.recompensas != null ? b.recompensas : {};
  for (const [k, r] of Object.entries(fonte)) {
    const n = Number(k);
    if (!Number.isInteger(n) || n < 2 || n > NIVEL_MAXIMO || typeof r !== 'object' || r == null) continue;
    const dp = inteiro(r.dp, 0, MAX_DP_DO_NIVEL, 0);
    const bonus = normalizarBonus(r) ?? { cartas: [], itens: [] };
    const itens = bonus.itens.filter((it) => TIPOS_NA_RECOMPENSA.includes(it.tipo));
    if (!dp && !bonus.cartas.length && !itens.length) continue;
    recompensas[n] = { dp, cartas: bonus.cartas, itens };
  }
  return {
    xpPadrao: inteiro(b.xpPadrao, 0, MAX_XP_DA_VITORIA, 0),
    xpBase: inteiro(b.xpBase, 0, MAX_TERMO, XP_BASE_PADRAO),
    xpPasso: inteiro(b.xpPasso, 0, MAX_TERMO, XP_PASSO_PADRAO),
    recompensas,
  };
}

/**
 * XP para ir do nível `n` ao `n+1`. A MESMA conta de `xp_para_subir` (0091):
 * `max(1, base + passo × (n − 1))`. Divergir faria a barra encher num número e
 * o servidor subir noutro.
 */
export function custoDoNivel(cfg, n) {
  const c = cfg ?? normalizarNiveis(null);
  return Math.max(1, c.xpBase + c.xpPasso * Math.max(Math.trunc(Number(n) || 1) - 1, 0));
}

/** XP somado do nível 1 até CHEGAR ao nível `n` (o "total" da tabela). */
export function xpAteONivel(cfg, n) {
  let total = 0;
  for (let k = 1; k < Math.min(n, NIVEL_MAXIMO); k++) total += custoDoNivel(cfg, k);
  return total;
}

/** O estado `{nivel, xp}` com o que a barra precisa: custo, fração, se é o teto. */
export function progresso(estado, cfg) {
  const nivel = inteiro(estado?.nivel, 1, NIVEL_MAXIMO, 1);
  const maximo = nivel >= NIVEL_MAXIMO;
  const custo = custoDoNivel(cfg, nivel);
  const xp = maximo ? 0 : inteiro(estado?.xp, 0, custo, 0);
  return { nivel, xp, custo, maximo, fracao: maximo ? 1 : Math.min(1, xp / custo), falta: maximo ? 0 : custo - xp };
}

/**
 * Os TRECHOS da animação de `de` até `para` (dois `{nivel, xp}`): cada nível
 * cruzado é um trecho que enche até o fim (`subiu: true`), e o último vai até o
 * XP de chegada. `custoDe(n)` diz o tamanho de cada nível — na tela de fim de
 * duelo ele vem do SERVIDOR (o `custo` de `antes`/`depois`), nas outras, da curva.
 *
 * Voltar para trás (o admin mexeu no nível de alguém) não anima: um trecho só,
 * parado no ponto de chegada.
 */
export function passosDoGanho(custoDe, de, para) {
  const fr = (xp, n) => (n >= NIVEL_MAXIMO ? 1 : Math.max(0, Math.min(1, xp / Math.max(1, custoDe(n)))));
  const a = { nivel: inteiro(de?.nivel, 1, NIVEL_MAXIMO, 1), xp: Math.max(0, Number(de?.xp) || 0) };
  const b = { nivel: inteiro(para?.nivel, 1, NIVEL_MAXIMO, 1), xp: Math.max(0, Number(para?.xp) || 0) };
  if (b.nivel < a.nivel || (b.nivel === a.nivel && b.xp <= a.xp)) {
    return [{ nivel: b.nivel, de: fr(b.xp, b.nivel), ate: fr(b.xp, b.nivel), subiu: false }];
  }
  const passos = [];
  let n = a.nivel, xp = a.xp;
  while (n < b.nivel) {
    passos.push({ nivel: n, de: fr(xp, n), ate: 1, subiu: true });
    n += 1;
    xp = 0;
  }
  passos.push({ nivel: n, de: fr(xp, n), ate: fr(b.xp, n), subiu: false });
  return passos;
}

/** Os níveis cruzados entre dois estados: `[2, 3]` de 1 → 3. */
export function niveisCruzados(de, para) {
  const out = [];
  for (let n = (Number(de?.nivel) || 1) + 1; n <= (Number(para?.nivel) || 1) && n <= NIVEL_MAXIMO; n++) out.push(n);
  return out;
}

/** `Map(nivel → [nome do booster])` dos boosters da LOJA que destrancam acima do 1. */
export function boostersPorNivel(boosters) {
  const m = new Map();
  for (const b of boosters ?? []) {
    const n = nivelDoBooster(b);
    if (n <= 1) continue;
    if (!m.has(n)) m.set(n, []);
    m.get(n).push(b.name);
  }
  return m;
}

/** A recompensa de um nível em uma linha: "300 DP · 2 cartas · 1 ícone". */
export function resumoDaRecompensa(r) {
  if (!r) return '';
  const partes = [];
  if (r.dp) partes.push(`${r.dp} DP`);
  const cartas = (r.cartas ?? []).reduce((n, c) => n + (c.qtd ?? 1), 0);
  if (cartas) partes.push(cartas === 1 ? '1 carta' : `${cartas} cartas`);
  const icones = (r.itens ?? []).filter((i) => i.tipo === 'icone').length;
  const decks = (r.itens ?? []).filter((i) => i.tipo === 'estrutural').length;
  if (icones) partes.push(icones === 1 ? '1 ícone' : `${icones} ícones`);
  if (decks) partes.push(decks === 1 ? '1 deck estrutural' : `${decks} decks estruturais`);
  return partes.join(' · ');
}

// ------------------------------------------------------------------ rede

export async function carregarNiveis() {
  const r = await pullFileEx(CHAVE_NIVEIS);
  return { alcancou: r.alcancou, cfg: normalizarNiveis(r.data) };
}
export const publicarNiveis = (doc) => publicarConteudo(CHAVE_NIVEIS, doc);

/**
 * O meu `{nivel, xp}`, ou null sem conta/rede. Sem a coluna `xp` (banco antes da
 * 0091) a leitura cai para só o nível, com XP 0 — a barra aparece vazia em vez de
 * sumir.
 */
export async function meuProgresso() {
  const conta = await contaAtual().catch(() => null);
  if (!conta?.id) return null;
  const id = encodeURIComponent(conta.id);
  let r = await req(`perfis?select=nivel,xp&id=eq.${id}`).catch(() => ({ ok: false }));
  if (!r.ok) r = await req(`perfis?select=nivel&id=eq.${id}`).catch(() => ({ ok: false }));
  const p = r.ok ? r.dados?.[0] : null;
  if (!p) return null;
  return { id: conta.id, nivel: inteiro(p.nivel, 1, NIVEL_MAXIMO, 1), xp: Math.max(0, Number(p.xp) || 0) };
}

// ------------------------------------------------------------------ o "último visto"
// Toda tela que mostra a barra a anima do último estado VISTO por este navegador
// até o atual (pedido do dono: "sempre que ganhar XP, animação da barra
// crescendo"). Quem viu a animação no fim do duelo não a vê de novo na home.
const chaveVisto = (uid) => `classic-xp-visto:${uid}`;

export function ultimoVisto(uid) {
  try {
    const v = JSON.parse(localStorage.getItem(chaveVisto(uid)) ?? 'null');
    return v && Number.isFinite(v.nivel) && Number.isFinite(v.xp) ? v : null;
  } catch { return null; }
}
export function marcarVisto(uid, estado) {
  if (!uid || !estado) return;
  try { localStorage.setItem(chaveVisto(uid), JSON.stringify({ nivel: estado.nivel, xp: estado.xp })); } catch { /* sem armazenamento, anima de novo da próxima vez */ }
}

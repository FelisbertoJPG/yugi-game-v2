/**
 * **CAMPANHAS e o DROP DE CAMPANHA** (21/12/2026, pedido do dono): *"crio os NPC e
 * agora crio a campanha, e então dentro da campanha ponho os NPC já criados, defino
 * a ordem e o drop ao terminar a campanha (podendo ser todos os drops que definimos
 * até agora)"*. Exemplo dele: vencer todo o Reino dos Duelistas dá um pacote
 * específico para abrir na Loja.
 *
 * O menu de Campanhas SUBSTITUI o campo "campanha" do cadastro do NPC e o "Ordenar
 * Trilha" (decisão do dono) — como EDITOR. O que o jogo lê não muda: quem está numa
 * campanha continua sendo o `campaign` de cada NPC (`conteudo/npcs`), e a ordem
 * continua em `conteudo/npc-trilha`. Assim a Trilha, a tela Jogar e o servidor
 * seguem iguais, e a única coisa nova é o que não existia:
 *
 *     conteudo/campanhas       { "Reino dos Duelistas": { drop: "reino-completo" } }
 *     conteudo/drops-campanha  { "reino-completo": { nome, dp, cartas: [{id,qtd}],
 *                                                    itens: [{tipo,id}] } }
 *
 * Uma campanha nova, ainda sem NPC, existe só em `campanhas` — é o que a deixa
 * aparecer no editor antes de ganhar o primeiro adversário.
 *
 * O drop usa o MESMO formato do bônus de primeira vitória do NPC (`normalizarBonus`
 * em `drops.js`: cartas com quantidade e itens `{tipo, id}` — ícone, deck
 * estrutural, receita, pacote), mais DP. Um formato só para "o que se ganha" é o
 * que deixa a entrega, na etapa seguinte, ser uma função só no servidor.
 */
import { pullFileEx } from './projectstore.js';
import { publicarConteudo } from './gravarconteudo.js';
import { normalizarBonus } from './drops.js';

export const CHAVE_CAMPANHAS = 'campanhas';
export const CHAVE_DROPS_CAMPANHA = 'drops-campanha';
export const MAX_DP_DO_DROP = 100000;

/** `{ [nome]: { drop } }` — o drop é o id de um pacote de `drops-campanha`, ou null. */
export function normalizarCampanhas(bruto) {
  const out = {};
  if (typeof bruto !== 'object' || bruto == null) return out;
  for (const [nome, c] of Object.entries(bruto)) {
    const n = String(nome).trim();
    if (!n || n.length > 40) continue;
    const drop = typeof c?.drop === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(c.drop) ? c.drop : null;
    out[n] = { drop };
  }
  return out;
}

/** `{ [id]: { nome, dp, cartas, itens } }`. Drop sem nada dentro some. */
export function normalizarDropsDeCampanha(bruto) {
  const out = {};
  if (typeof bruto !== 'object' || bruto == null) return out;
  for (const [id, d] of Object.entries(bruto)) {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(id) || typeof d !== 'object' || d == null) continue;
    let dp = Math.trunc(Number(d.dp));
    dp = Number.isFinite(dp) ? Math.max(0, Math.min(MAX_DP_DO_DROP, dp)) : 0;
    const bonus = normalizarBonus(d) ?? { cartas: [], itens: [] };
    if (!dp && !bonus.cartas.length && !bonus.itens.length) continue;
    out[id] = { nome: String(d.nome ?? id).trim().slice(0, 60) || id, dp, ...bonus };
  }
  return out;
}

/** O resumo de um drop numa linha: "500 DP · 3 cartas · 1 pacote · 1 receita". */
export function resumoDoDrop(d) {
  if (!d) return 'nada';
  const partes = [];
  if (d.dp) partes.push(`${d.dp} DP`);
  const cartas = (d.cartas ?? []).reduce((n, c) => n + c.qtd, 0);
  if (cartas) partes.push(`${cartas} carta(s)`);
  const conta = {};
  for (const it of d.itens ?? []) conta[it.tipo] = (conta[it.tipo] ?? 0) + 1;
  const ROTULO = { pacote: 'pacote(s)', receita: 'receita(s)', icone: 'ícone(s)', estrutural: 'deck(s) estrutural(is)' };
  for (const [t, n] of Object.entries(conta)) partes.push(`${n} ${ROTULO[t] ?? t}`);
  return partes.join(' · ') || 'nada';
}

/**
 * Os nomes de campanha do editor: as que têm adversário, na ordem em que aparecem
 * nos NPCs (a mesma da tela Jogar), e depois as que só existem em `campanhas`.
 */
export function nomesDeCampanha(npcs, doc) {
  const vistos = new Set();
  const out = [];
  for (const n of npcs) if (n.campaign && !vistos.has(n.campaign)) { vistos.add(n.campaign); out.push(n.campaign); }
  for (const nome of Object.keys(doc ?? {})) if (!vistos.has(nome)) { vistos.add(nome); out.push(nome); }
  return out;
}

export async function carregarCampanhas() {
  const r = await pullFileEx(CHAVE_CAMPANHAS);
  return { alcancou: r.alcancou, campanhas: normalizarCampanhas(r.data) };
}
export async function carregarDropsDeCampanha() {
  const r = await pullFileEx(CHAVE_DROPS_CAMPANHA);
  return { alcancou: r.alcancou, drops: normalizarDropsDeCampanha(r.data) };
}
export const publicarCampanhas = (doc) => publicarConteudo(CHAVE_CAMPANHAS, doc);
export const publicarDropsDeCampanha = (doc) => publicarConteudo(CHAVE_DROPS_CAMPANHA, doc);

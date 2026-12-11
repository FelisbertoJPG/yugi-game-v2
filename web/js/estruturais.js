/**
 * Decks Estruturais — decks prontos vendidos na Loja.
 *
 * Diferença para o booster: o booster dá cartas soltas e o jogador monta; o
 * estrutural entra direto em `decks_jogador`, montado, pronto para escolher no
 * PvP ou no PvE.
 *
 * O DADO VIVE NO SUPABASE, não em `store/*.json`. É a regra de toda ferramenta
 * nova da Área de Teste: salvo em disco, o que se cria lá nunca chegaria em
 * quem joga — dependeria de publicar um Release. Pelo banco, o admin publica e
 * todo mundo recebe no próximo boot.
 *
 * Quem escreve é só admin (RLS `eh_admin()`); a leitura é aberta, inclusive
 * anônima, porque a vitrine da Loja carrega antes do login.
 */

import { req, sessao } from './supabase.js';
// O formato `.ydk` mora em `ydk.js`: sem `supabase.js` por perto ele é
// importável no Node e tem teste (`ydk.test.mjs`). Reexportado aqui para
// quem já pedia `paraYdk`/`deYdk` a este módulo continuar funcionando.
export { paraYdk, deYdk, porZona, gavetasDoDeck, totalDoDeck } from './ydk.js';

/**
 * O mesmo que {@link listarEstruturais}, mas dizendo se a leitura
 * ALCANÇOU o banco: `{ok, decks, erro}`.
 *
 * A diferença importa para quem usa os estruturais como FONTE DE RARIDADE (o
 * [definir rápido] do pool de drop): `listarEstruturais` devolve `[]` tanto
 * quando não há estrutural nenhum quanto quando a rede caiu, e as duas coisas
 * não são a mesma. Tratar a falha como "nenhum" faria a carta que só existe em
 * estrutural sumir do preenchimento em silêncio — e um pool cheio parece certo.
 *
 * É a mesma distinção que `pullFileEx` já faz (o `alcancou`): cópia local nunca
 * vence a nuvem, e "não sei" nunca vira "não tem".
 */
export async function listarEstruturaisEx({ soLoja = false } = {}) {
  const filtro = soLoja ? '&na_loja=eq.true' : '';
  const r = await req(`decks_estruturais?select=*${filtro}&order=ordem,nome`);
  if (r.ok && Array.isArray(r.dados)) return { ok: true, decks: r.dados, erro: null };
  return { ok: false, decks: [], erro: r.error ?? 'sem conexao' };
}

/** `[{id, nome, preco, capa, ydk, na_loja, ordem}]`, na ordem da vitrine. */
export async function listarEstruturais({ soLoja = false } = {}) {
  return (await listarEstruturaisEx({ soLoja })).decks;
}

/** Ids dos estruturais que ESTA conta já comprou (a Loja marca "adquirido"). */
export async function jaComprados() {
  if (!sessao()) return new Set();
  const r = await req('compras_estruturais?select=deck_id');
  return new Set(r.ok && Array.isArray(r.dados) ? r.dados.map((c) => c.deck_id) : []);
}

/**
 * Compra. O servidor cobra o DP, credita as cartas na coleção, grava o deck e
 * registra a compra — tudo na mesma transação.
 *
 * Creditar as cartas não é detalhe: `salvar_deck` confere posse carta a carta,
 * então sem isso o jogador receberia um deck que não consegue reeditar.
 */
export async function comprarEstrutural(id) {
  const r = await req('rpc/comprar_deck_estrutural', {
    method: 'POST',
    body: { p_id: id },
  });
  if (r.ok) return { ok: true, deck: r.dados?.deck, preco: r.dados?.preco };

  const m = r.error ?? '';
  if (/ja tem este deck/i.test(m)) return { ok: false, error: 'você já tem este deck' };
  if (/DP insuficiente/i.test(m)) return { ok: false, error: 'DP insuficiente' };
  if (/sem conexao/i.test(m))     return { ok: false, error: 'sem conexão' };
  return { ok: false, error: m || 'não consegui comprar' };
}

/**
 * Quantas contas já compraram este estrutural — ou seja, quantas vão receber a
 * atualização junto com a publicação (ver `sincronizar_estrutural`, migration
 * 0025). A RLS de `compras_estruturais` só deixa cada um ver as PRÓPRIAS
 * compras, então isto vem por função `security definer` fechada em admin.
 *
 * Devolve 0 quando não dá para saber (deck novo, sem sessão, erro): é um aviso
 * de tela, não pode ser o que impede uma publicação de acontecer.
 */
export async function compradoresDoEstrutural(id) {
  if (!id || !sessao()) return 0;
  const r = await req('rpc/compradores_do_estrutural', {
    method: 'POST',
    body: { p_id: id },
  });
  return r.ok ? Number(r.dados) || 0 : 0;
}

/**
 * Grava (cria ou atualiza) um estrutural. Só admin — a RLS recusa o resto.
 *
 * **Atualizar alcança quem já comprou.** Um gatilho no banco
 * (`decks_estruturais_sincroniza`) credita na Coleção dele as cartas que
 * entraram na versão nova e troca a cópia do deck — a não ser que ele tenha
 * customizado, caso em que só as cartas vão. É gatilho, e não um passo daqui,
 * porque este `salvarEstrutural` é um upsert direto na tabela: regra no botão
 * valeria só para este caminho, e um UPDATE por SQL passaria por fora.
 *
 * Devolve `compradores` só para a tela poder dizer quantas contas foram
 * alcançadas — quem faz o trabalho é o banco.
 */
export async function salvarEstrutural(deck) {
  const compradores = await compradoresDoEstrutural(deck.id);
  const r = await req('decks_estruturais?on_conflict=id', {
    method: 'POST',
    body: {
      id: deck.id,
      nome: deck.nome,
      preco: Number(deck.preco) || 0,
      capa: deck.capa ? Number(deck.capa) : null,
      ydk: deck.ydk,
      // `{id: 'UR'|...}`. Alimenta o preço de venda, como os boosters: sem isto
      // uma carta que só exista em estrutural venderia como N.
      raridades: deck.raridades ?? {},
      na_loja: deck.na_loja !== false,
      ordem: Number(deck.ordem) || 0,
    },
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  if (r.ok) return { ok: true, compradores };
  return {
    ok: false,
    error: /row-level security/i.test(r.error ?? '')
      ? 'só um admin pode publicar deck estrutural'
      : (r.error || 'não consegui salvar'),
  };
}

export async function apagarEstrutural(id) {
  const r = await req(`decks_estruturais?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
  return { ok: r.ok, error: r.error };
}

/**
 * Confere tamanho e cópias PELO SERVIDOR, com a mesma função que a compra usa.
 *
 * Validar só no navegador deixaria o servidor e a tela discordando na hora que
 * mais importa — a publicação. Devolve `{ok, main, extra, side, problemas[]}`.
 */
export async function validarYdk(ydk) {
  const r = await req('rpc/validar_deck_estrutural', {
    method: 'POST',
    body: { p_ydk: ydk },
  });
  return r.ok ? r.dados : { ok: false, problemas: [r.error ?? 'sem conexão'] };
}

/**
 * Em qual raridade a carta JÁ está travada por um booster publicado (ou null).
 *
 * A regra vem do Booster Builder: **a raridade é da carta, não do pacote**. Um
 * reprint entra na raridade que a carta já tem. Sem isto, a mesma carta seria
 * UR num booster e N num estrutural — e o preço de venda dela dependeria de
 * onde o servidor olhasse primeiro.
 */
export function travadaPorBooster(id, boosters) {
  const lista = Array.isArray(boosters) ? boosters : Object.values(boosters ?? {});
  for (const r of ['UR', 'SR', 'R', 'N'])
    for (const b of lista)
      if ((b?.cards?.[r] ?? []).map(Number).includes(Number(id)))
        return { rarity: r, booster: b.name };
  return null;
}

// `paraYdk` e `deYdk` estão em `ydk.js` e são reexportados no topo deste
// arquivo — junto com `gavetasDoDeck`, que é a raridade carta a carta na
// MESMA ordem do servidor (booster primeiro; ver `raridade_da_carta`).

-- 0083 — A RARIDADE VEM DE TODA FONTE, e carta sem raridade é UR (17/12/2026).
--
-- O furo, relatado pelo dono: um jogador ganhou 1 Cards of Consonance de
-- presente e salvou um deck com 3. A Consonance entrou na Lista 1 sem estar em
-- booster nenhum, e `raridade_das_cartas` (0015) só lia os BOOSTERS — carta
-- fora deles caía no `coalesce(..., 'N')` de `copias_disponiveis`, e N é livre:
-- 3 cópias para qualquer conta, possuindo ou não.
--
-- Duas decisões do dono, as duas aqui:
--   1. "todo card de drop e de estrutural tem raridade igual os cards de
--      booster". A raridade passa a vir de TRÊS fontes — booster
--      (`conteudo/boosters`), Deck Estrutural (`decks_estruturais.raridades`,
--      0019) e drop de NPC (`conteudo/npc-drops`, o pool do NPC e o de cada
--      deck) — e a MAIOR vence, a mesma regra do reprint ("a raridade é da
--      carta, não do pacote"). O N passa a ser gravado no mapa: antes, ausente e
--      N eram a mesma coisa.
--   2. "todo card que não tenha raridade definida dentro da lista 1 seja UR".
--      Ausente do mapa = UR: só entra no deck o que a conta POSSUI.
--
-- Medido no banco antes de escrever (17/12/2026): das 1.663 cartas da lista
-- ativa, 164 são N, 606 têm R/SR/UR, e 893 não tinham raridade em lugar
-- nenhum — elas passam a exigir posse, e 147 ganham a raridade do drop ou do
-- estrutural. Dos 16 decks salvos de jogadores (fora admin), 2 deixariam de
-- passar no `salvar_deck`; a posse só é conferida ao SALVAR, então eles seguem
-- duelando até serem gravados de novo.
--
-- O front lê o MESMO mapa (`rpc/raridade_das_cartas`, liberada aqui para
-- `authenticated` — só lê conteúdo publicado): o selo do Deck Builder e da
-- Coleção e a conta de cópias da tela saem daqui, e não de uma cópia em JS que
-- divergiria calada.
--
-- Fora daqui, de propósito: `raridade_da_carta` (0019, o PREÇO de venda) segue
-- booster + estrutural com N no ausente. A venda está desligada (commit
-- 0150f95); alinhar o preço ao drop é para o dia em que ela voltar.

create or replace function public.raridade_das_cartas()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare mapa jsonb;
begin
  with fontes as (
    -- BOOSTER: [{ cards: { N:[…], R:[…], SR:[…], UR:[…] } }]
    select (e)::text as id, r.raridade as rar
      from public.conteudo c
      cross join lateral jsonb_array_elements(case when jsonb_typeof(c.dados) = 'array' then c.dados else '[]'::jsonb end) b
      cross join lateral jsonb_each(case when jsonb_typeof(b->'cards') = 'object' then b->'cards' else '{}'::jsonb end) r(raridade, ids)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(ids) = 'array' then ids else '[]'::jsonb end) e
     where c.chave = 'boosters' and jsonb_typeof(e) = 'number'

    union all

    -- DECK ESTRUTURAL: { "<id>": "<raridade>" } (0019)
    select x.id, x.rar
      from public.decks_estruturais d
      cross join lateral jsonb_each_text(case when jsonb_typeof(d.raridades) = 'object' then d.raridades else '{}'::jsonb end) x(id, rar)

    union all

    -- DROP DE NPC: o pool do NPC e o pool de cada deck dele, por raridade.
    select (e)::text, r.raridade
      from public.conteudo c
      cross join lateral jsonb_each(case when jsonb_typeof(c.dados) = 'object' then c.dados else '{}'::jsonb end) npc(nome, cfg)
      cross join lateral (
        select cfg->'pool' as p
        union all
        select dv.value->'pool'
          from jsonb_each(case when jsonb_typeof(cfg->'decks') = 'object' then cfg->'decks' else '{}'::jsonb end) dv
      ) pools
      cross join lateral jsonb_each(case when jsonb_typeof(pools.p) = 'object' then pools.p else '{}'::jsonb end) r(raridade, ids)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(ids) = 'array' then ids else '[]'::jsonb end) e
     where c.chave = 'npc-drops' and jsonb_typeof(e) = 'number'
  )
  select coalesce(jsonb_object_agg(id, rar), '{}'::jsonb) into mapa
    from (select distinct on (id) id, rar
            from fontes
           where rar in ('N', 'R', 'SR', 'UR') and id ~ '^[0-9]+$'
           order by id, case rar when 'UR' then 4 when 'SR' then 3 when 'R' then 2 else 1 end desc) x;
  return mapa;
end;
$$;

-- N é livre (3 cópias para qualquer conta); R, SR, UR — e a carta SEM
-- raridade, que agora vale como UR — só o que a conta possui, no teto de 3.
create or replace function public.copias_disponiveis(p_id text, p_col jsonb, p_rar jsonb)
returns int
language sql
immutable
as $$
  select case
           when p_rar->>p_id = 'N' then 3
           else least(3, coalesce((p_col->>p_id)::int, 0))
         end;
$$;

revoke all on function public.raridade_das_cartas() from public, anon;
grant execute on function public.raridade_das_cartas() to authenticated;
revoke all on function public.copias_disponiveis(text, jsonb, jsonb) from public, anon, authenticated;

-- Conferir depois de aplicar:
--   select public.raridade_das_cartas()->>'39701395';                       -- null (sem raridade = UR)
--   select count(*) from jsonb_object_keys(public.raridade_das_cartas());   -- ~ 900 (com os N)

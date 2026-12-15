-- 0069: os nomes da Mesa do Mestre seguem o SLUG do jogo (sublinhado, nunca hífen).
--
-- O bug (15/12/2026, o primeiro chefe criado pelo dono): o caminho de um deck de NPC
-- passa o id do NPC e o nome do deck por `slugify` (web/js/projectdecks.js,
-- `npcDeckPath`), que troca tudo o que não é letra nem número por `_`. Todo NPC do
-- jogo tem id assim (`rex_raptor`, `mai_valentine`). A 0065/0066 inventaram ids com
-- hífen (`mesa-chefe-1`, `mesa-decks`) e o nível do deck do evento com hífen
-- (`insetos-2`): o editor criou o NPC `mesa-chefe-1`, mas o deck dele foi gravado em
-- `decks_npc` como `mesa_chefe_1`, e o editor não o achava mais.
--
-- Daqui em diante: `mesa_chefe_1` a `mesa_chefe_10`, `mesa_decks`, e o nível pelo
-- sufixo `_N` (`insetos_2`), que é o que o Deck Builder grava para "Insetos 2".
--
-- Aplicar à mão no SQL Editor, depois da 0068. Se algum trecho não bater, ela falha
-- inteira e nada muda.

create or replace function pg_temp.remenda(p_funcao text, p_velho text, p_novo text) returns void
language plpgsql as $$
declare fonte text; n int;
begin
  select replace(pg_get_functiondef(p.oid), E'\r\n', E'\n') into fonte
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.proname = p_funcao;
  if fonte is null then raise exception 'remenda: a funcao % nao existe', p_funcao; end if;
  n := (length(fonte) - length(replace(fonte, p_velho, ''))) / length(p_velho);
  if n <> 1 then raise exception 'remenda: achei % vez(es) o trecho em % — a funcao mudou; refaca a mao', n, p_funcao; end if;
  execute replace(fonte, p_velho, p_novo);
end $$;

-- o baú grande: o nível seguinte do deck do evento
select pg_temp.remenda('mesa_resolver_casa',
  E'public.ydk_do_deck_npc(''mesa-decks'', deck || ''-'' || (nv + 1))',
  E'public.ydk_do_deck_npc(''mesa_decks'', deck || ''_'' || (nv + 1))');

-- o chefe: o nome do deck pelo nível, e o deck montado
select pg_temp.remenda('mesa_chefe_iniciar',
  E'nome := case when nv > 1 then p_deck || ''-'' || nv else p_deck end;',
  E'nome := case when nv > 1 then p_deck || ''_'' || nv else p_deck end;');
select pg_temp.remenda('mesa_chefe_iniciar',
  E'public.ydk_do_deck_npc(''mesa-decks'', nome)',
  E'public.ydk_do_deck_npc(''mesa_decks'', nome)');

-- a arena: o deck do jogador no duelo do chefe, e o nível pelo sufixo
select pg_temp.remenda('arena_montar_duelo',
  E'regexp_replace(d.deck, ''-[0-9]+$'', '''')',
  E'regexp_replace(d.deck, ''_[0-9]+$'', '''')');
select pg_temp.remenda('arena_montar_duelo',
  E'substring(d.deck from ''-([0-9]+)$'')',
  E'substring(d.deck from ''_([0-9]+)$'')');
select pg_temp.remenda('arena_montar_duelo',
  E'public.ydk_do_deck_npc(''mesa-decks'', d.deck)',
  E'public.ydk_do_deck_npc(''mesa_decks'', d.deck)');

-- a configuração: quem guarda cada saída
update public.conteudo
   set dados = jsonb_set(dados, '{areas}', (
         select coalesce(jsonb_agg(case when a #>> '{chefe,npc}' like 'mesa-%'
                                         then jsonb_set(a, '{chefe,npc}', to_jsonb(replace(a #>> '{chefe,npc}', '-', '_')))
                                         else a end order by o), '[]'::jsonb)
           from jsonb_array_elements(dados -> 'areas') with ordinality t(a, o))),
       atualizado_em = now()
 where chave = 'mesa' and jsonb_typeof(dados -> 'areas') = 'array';

-- os NPCs já criados com hífen (o primeiro chefe do dono) ganham o id certo
update public.conteudo
   set dados = (select jsonb_agg(case when v ->> 'id' like 'mesa-%'
                                      then jsonb_set(v, '{id}', to_jsonb(replace(v ->> 'id', '-', '_')))
                                      else v end order by o)
                  from jsonb_array_elements(dados) with ordinality t(v, o)),
       atualizado_em = now()
 where chave = 'npcs' and jsonb_typeof(dados) = 'array'
   and exists (select 1 from jsonb_array_elements(dados) v where v ->> 'id' like 'mesa-%');

-- e o que é guardado pelo id do NPC (o deck ativo, os drops) acompanha
update public.conteudo
   set dados = (select jsonb_object_agg(case when k like 'mesa-%' then replace(k, '-', '_') else k end, v)
                  from jsonb_each(dados) e(k, v)),
       atualizado_em = now()
 where chave in ('npc-deck-ativo', 'npc-drops') and jsonb_typeof(dados) = 'object'
   and exists (select 1 from jsonb_object_keys(dados) k where k like 'mesa-%');

-- a prova: nada da Mesa ficou com hífen
do $$
declare resto int;
begin
  select count(*) into resto from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
   where ns.nspname = 'public' and p.prokind in ('f', 'p') and pg_get_functiondef(p.oid) like '%''mesa-decks''%';
  if resto > 0 then raise exception 'FALHOU: % funcao(oes) ainda leem mesa-decks', resto; end if;
  if exists (select 1 from public.conteudo c, jsonb_array_elements(c.dados -> 'areas') a
              where c.chave = 'mesa' and a #>> '{chefe,npc}' like 'mesa-%') then
    raise exception 'FALHOU: a configuracao ainda tem chefe com hifen';
  end if;
  if exists (select 1 from public.conteudo c, jsonb_array_elements(c.dados) v
              where c.chave = 'npcs' and jsonb_typeof(c.dados) = 'array' and v ->> 'id' like 'mesa-%') then
    raise exception 'FALHOU: ainda ha NPC da Mesa com hifen';
  end if;
end $$;

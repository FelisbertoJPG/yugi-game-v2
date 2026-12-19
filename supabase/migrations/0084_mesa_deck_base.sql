-- 0084: o DECK BASE do Bosque Sombrio (o dono, 18/12/2026). Aplicar à mão no SQL Editor.
--
-- Toda campanha da Mesa tem o mesmo deck base: as 23 cartas abaixo (magias e armadilhas
-- de apoio a Monstro Normal) mais 3 cópias do GAME MASTER da conta. As outras cartas, que
-- o jogador vai achar pelo bosque, o dono ainda vai definir: não há nada delas aqui.
--
-- - O deck mora onde os decks do evento sempre moraram: `decks_npc`, no NPC `mesa_decks`,
--   com o nome `base`. Editar no Deck Builder muda para todo mundo, sem migration.
-- - As 3 cópias do Game Master NÃO estão no .ydk (cada conta tem o seu): quem as põe é
--   `mesa_ydk_do_deck`, e é dela que leem os DOIS lados, a tela (mesa_estado_de) e a
--   arena (arena_montar_duelo). Uma conta só: o deck que se vê é o deck que duela.
-- - O duelo do chefe continua desligado (`chefe_duelo.ligado`, 0070).
-- Se algum trecho remendado não bater, ela falha inteira.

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

-- ============================================================== o deck
insert into public.decks_npc (npc, nome, ydk) values ('mesa_decks', 'base', $ydk$#created by yugi-game-v2
#name base
#npc mesa_decks
#main
18756904
18756904
18756904
1033312
1033312
33904024
33904024
42534368
96765646
74519184
35762283
78986941
33622465
33622465
33622465
62271284
62271284
62271284
35539880
40465719
73872164
92924317
96765646
#extra
!side
$ydk$)
on conflict (npc, nome) do update set ydk = excluded.ydk;

-- O NPC dos decks do evento tinha voltado ao id com hífen (`mesa-decks`), e com ele o
-- Deck Builder não acha os decks de `mesa_decks` (o motivo da 0069).
update public.conteudo
   set dados = (select jsonb_agg(case when v ->> 'id' = 'mesa-decks' then jsonb_set(v, '{id}', '"mesa_decks"') else v end order by o)
                  from jsonb_array_elements(dados) with ordinality t(v, o)),
       atualizado_em = now()
 where chave = 'npcs' and jsonb_typeof(dados) = 'array'
   and exists (select 1 from jsonb_array_elements(dados) v where v ->> 'id' = 'mesa-decks')
   and not exists (select 1 from jsonb_array_elements(dados) v where v ->> 'id' = 'mesa_decks');

-- ============================================================== o deck de UMA campanha
-- O .ydk de um deck do evento para esta campanha. No `base` entram as 3 cópias do Game
-- Master, na frente; os outros saem como foram montados. Nulo = não foi montado.
create or replace function public.mesa_ydk_do_deck(p_camp uuid, p_deck text) returns text
language plpgsql stable security definer set search_path = public as $$
declare fonte text := public.ydk_do_deck_npc('mesa_decks', p_deck); mestre bigint;
begin
  if fonte is null or p_deck is distinct from 'base' then return fonte; end if;
  select (heroi ->> 'id')::bigint into mestre from public.mesa_campanhas where id = p_camp;
  if mestre is null then raise exception 'a campanha % nao tem Game Master', p_camp; end if;
  return regexp_replace(fonte, '#main[ \t]*\r?\n', E'#main\n' || repeat(mestre || E'\n', 3));
end $$;
revoke all on function public.mesa_ydk_do_deck(uuid, text) from public, anon, authenticated;

-- toda campanha já nasce com ele, e as abertas ganham agora
alter table public.mesa_campanhas alter column decks set default '{"base": 1}'::jsonb;
update public.mesa_campanhas set decks = '{"base": 1}'::jsonb || decks where encerrada_em is null;

-- a tela: as cartas do deck base (com repetição), na ordem em que foram montadas
select pg_temp.remenda('mesa_estado_de',
  E'''decks'', c.decks, ''area'', c.area,',
  E'''decks'', c.decks, ''area'', c.area,\n'
  || E'       ''deck'', (select coalesce(jsonb_agg(y.id order by y.ordinality), ''[]''::jsonb)\n'
  || E'                  from public.ydk_por_secao(public.mesa_ydk_do_deck(c.id, ''base'')) with ordinality y\n'
  || E'                 where y.secao = ''main''),');

-- a arena: o mesmo deck, montado pela mesma função
select pg_temp.remenda('arena_montar_duelo',
  E'public.ydk_do_deck_npc(''mesa_decks'', d.deck)',
  E'public.mesa_ydk_do_deck(d.mesa_campanha, d.deck)');

-- ============================================================== a prova
do $$
declare c record; tot int; gm int;
begin
  if (select count(*) from public.ydk_por_secao(public.ydk_do_deck_npc('mesa_decks', 'base')) where secao = 'main') <> 23 then
    raise exception 'FALHOU: o deck base nao tem 23 cartas';
  end if;
  for c in select id, heroi from public.mesa_campanhas where encerrada_em is null loop
    select count(*), count(*) filter (where v::text = c.heroi ->> 'id') into tot, gm
      from jsonb_array_elements(public.mesa_estado_de(c.id) #> '{campanha,deck}') v;
    if tot <> 26 or gm <> 3 then raise exception 'FALHOU: a campanha % tem % cartas e % do Game Master (esperado 26 e 3)', c.id, tot, gm; end if;
  end loop;
end $$;

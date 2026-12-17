-- 0080 — AS CARTAS DO CARD BUILDER NO DUELO ENTRE JOGADORES (17/12/2026)
--
-- O relato: num PVP pela URL, a Battletested Curse of Dragon (950000014, do
-- Card Builder, no Deck Estrutural) só podia ser BAIXADA como se fosse
-- Magia/Armadilha, e nenhum efeito dela aparecia.
--
-- A carta do builder não mora no `cards.cdb` da arena: o motor só a conhece se
-- o `/start` trouxer os dados (`motor`) e o Lua. O duelo contra NPC já fazia
-- isso (`arena_montar_duelo`, 0063, devolve `cartas`); o `arena_montar_partida`
-- da 0077 esqueceu. Sem os dados, o motor a trata como carta sem tipo: não é
-- monstro, então não se invoca, e sem script não há efeito.
--
-- Agora a partida devolve `cartas` com a MESMA regra da 0063: as cartas do
-- builder dos DOIS decks congelados (main e Extra; o side não vai ao duelo), e
-- a recusa quando falta `motor` — melhor dizer qual carta salvar de novo que
-- abrir um duelo em que ela fica muda.
--
-- A ordem de subir não importa: a arena antiga ignora `cartas`, e a nova, com o
-- banco antigo, lê uma lista vazia (o comportamento de hoje).

create or replace function public.arena_montar_partida(p_partida uuid, p_usuario uuid)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  m record;
  ids bigint[]; faltam bigint[]; cartas jsonb;
begin
  select * into m from public.partidas where id = p_partida;
  if m is null then raise exception 'partida nao encontrada'; end if;
  if m.jogador_a <> p_usuario and m.jogador_b is distinct from p_usuario then
    raise exception 'esta partida e de outra conta';
  end if;
  if m.modo <> 'arena' then raise exception 'esta partida nao e da arena'; end if;
  if m.estado <> 'em_andamento' or m.jogador_b is null then
    raise exception 'esta partida nao esta em andamento';
  end if;

  select array_agg(distinct y.id) into ids
    from (select * from public.ydk_por_secao(m.ydk_a)
          union all
          select * from public.ydk_por_secao(m.ydk_b)) y
   where y.secao <> 'side' and y.id between 950000000 and 999999999;

  if ids is not null then
    select array_agg(x order by x) into faltam
      from unnest(ids) x
     where not exists (select 1 from public.cartas_custom c where c.id = x and c.motor is not null);
    if faltam is not null then
      raise exception 'carta(s) do Card Builder sem os dados do motor: % — abra e salve de novo no Card Builder',
                      array_to_string(faltam, ', ');
    end if;

    select jsonb_agg(c.motor || jsonb_build_object('id', c.id, 'nome', c.nome, 'lua', c.lua) order by c.id)
      into cartas
      from public.cartas_custom c where c.id = any(ids);
  end if;

  return jsonb_build_object(
    'jogador_a', m.jogador_a, 'jogador_b', m.jogador_b,
    'deck_a', m.ydk_a, 'deck_b', m.ydk_b, 'seed', m.seed,
    'assento', case when m.jogador_a = p_usuario then 0 else 1 end,
    'cartas', coalesce(cartas, '[]'::jsonb));
end;
$$;

-- `create or replace` mantém os privilégios, mas repetir custa nada e deixa o
-- arquivo valendo sozinho (0013, 0056: fecha primeiro, depois abre).
revoke execute on function public.arena_montar_partida(uuid, uuid) from public, anon, authenticated;
grant execute on function public.arena_montar_partida(uuid, uuid)  to service_role;

-- Conferir depois de aplicar:
--   select prosrc like '%cartas%' from pg_proc where proname = 'arena_montar_partida';   -- t
--   select has_function_privilege('authenticated', 'public.arena_montar_partida(uuid,uuid)', 'execute');  -- f

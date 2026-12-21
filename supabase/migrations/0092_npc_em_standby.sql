-- 0092 — NPC em STANDBY não se enfrenta (21/12/2026).
--
-- Pedido do dono: "ou tem campanha definida pra duelar ou fica só de standby".
-- O front já tirou o NPC sem campanha da Trilha e da tela Jogar (commit 29bfed7),
-- mas tela não é trava: um link direto (`duel.html?npc=yusei`) ainda abria o
-- duelo, e `premiar_vitoria` pagava. A porta de verdade é `iniciar_duelo` — sem
-- a linha em `duelos` não há prêmio, nem pelo Game Local nem pela arena (que monta
-- o duelo lendo essa linha).
--
-- STANDBY = está no cadastro (`conteudo/npcs`) sem `campaign` e não é adversário
-- de evento (esse tem a trava própria, logo acima, com o recado dele). NPC que não
-- está no cadastro segue como antes: esta migration não muda nada além do standby.
--
-- ADMIN passa, como nas outras travas da porta: é ele quem testa o NPC antes de
-- pôr numa campanha.
--
-- Aplicar depois da 0091.

create or replace function public.npc_em_standby(p_npc text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select nullif(btrim(coalesce(n->>'campaign', '')), '') is null
      from public.conteudo c,
           lateral (
             select v as n
               from jsonb_array_elements(case when jsonb_typeof(c.dados) = 'array'
                                              then c.dados else '[]'::jsonb end) v
              where v->>'id' = p_npc
             union all
             select c.dados -> p_npc
              where jsonb_typeof(c.dados) = 'object' and c.dados ? p_npc
             limit 1
           ) achado
     where c.chave = 'npcs'
  ), false)
  and public.npc_do_evento(p_npc) is null;
$$;

revoke all on function public.npc_em_standby(text) from public, anon, authenticated;
grant execute on function public.npc_em_standby(text) to service_role;

-- O corpo de produção (lido com pg_get_functiondef em 21/12/2026) + a trava do
-- standby, marcada com [0092]. Nada mais mudou.
create or replace function public.iniciar_duelo(p_npc text, p_deck text default null::text, p_deck_npc text default null::text, p_game text default ''::text, p_exe text default ''::text, p_cartas bigint[] default null::bigint[])
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  novo uuid;
  abertos int;
  v public.versao_minima%rowtype;
  probs text[] := '{}';
  salvo text;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  -- Adversario de EVENTO (a Mesa do Mestre, 0065) so se enfrenta no evento.
  if not public.eh_admin() and public.npc_do_evento(p_npc) is not null then
    raise exception 'este adversario so se enfrenta no evento';
  end if;
  -- [0092] NPC sem campanha esta em STANDBY: guardado, fora do jogo.
  if not public.eh_admin() and public.npc_em_standby(p_npc) then
    raise exception 'este adversario ainda nao esta em nenhuma campanha';
  end if;

  -- AS TRAVAS vem ANTES de qualquer escrita.
  select * into v from public.versao_minima where id = 1;
  if found and v.modo = 'bloquear' and not public.eh_admin()
     and not (public.versao_alcanca(p_game, v.game) and public.versao_alcanca(p_exe, v.exe)) then
    raise exception '%', v.recado;
  end if;

  -- A BANLIST. Admin passa: ele edita a lista, e o `p_livre` (0024) existe para
  -- gravar deck que a quebra de proposito. A tela avisa dos dois lados.
  if not public.eh_admin() then
    if p_cartas is not null then
      probs := public.problemas_de_banlist(p_cartas);
    else
      select ydk into salvo from public.decks_jogador
       where usuario_id = uid and nome = p_deck;
      if salvo is not null then probs := public.problemas_do_ydk(salvo); end if;
    end if;
    if array_length(probs, 1) > 0 then
      raise exception 'este deck nao pode duelar: %; ajuste-o no Deck Builder',
                      array_to_string(probs[1:5], '; ');
    end if;
  end if;

  -- O abandono do aberto e o teto por hora moram numa funcao so (0065): o chefe da Mesa usa a mesma.
  perform public.duelos_antes_de_abrir(uid);

  insert into public.duelos (usuario_id, npc, deck, deck_npc)
  values (uid, p_npc, p_deck, nullif(btrim(coalesce(p_deck_npc, '')), ''))
  returning id into novo;
  return novo;
end;
$function$;

-- 0078 — A PARTIDA PARADA SE FECHA SOZINHA (16/12/2026).
--
-- O relato que criou isto foi uma pergunta de prevenção: se a arena reinicia no
-- meio de um duelo (um deploy no Render), a sala some com o processo e a linha da
-- partida fica `em_andamento` para sempre — e toda porta de entrada recusa quem
-- "ja esta numa partida". A saída era um botão, o "estou preso" do Multiplayer
-- (`sair_de_tudo`), que encerrava TUDO, vivo ou morto. O dono pediu: "remove o
-- estou preso, vamos lidar com isso dentro do código".
--
-- A regra agora é do banco, e é objetiva — só fecha o que provadamente morreu:
--
--   * em_andamento: sem SINAL DE VIDA (`pulso_em`) há mais que o prazo do modo.
--     Na ARENA o servidor bate o pulso a cada minuto para cada sala viva
--     (`arena_pulso`), então 3 min sem pulso é a arena que não tem mais a sala.
--     Na PONTE o pulso é cada lance (o anfitrião publica a cada jogada): 5 min sem
--     lance nenhum é o .exe de alguém que fechou.
--   * aguardando, desafio dirigido: o convite (30 s, `prazo_convite`) passou.
--   * aguardando, sala por link: quem abriu saiu do jogo (`visto_em`).
--
-- Quem roda a regra: TODA porta de entrada, antes de conferir "ja esta numa
-- partida" (`recolher_partidas_paradas`), a tela que lê a própria partida, a
-- ponte esperando um anfitrião que sumiu, e a arena. A arena, além disso, fecha
-- no BOOT as partidas que eram dela (`arena_recolher_orfas`, por `servidor`): um
-- processo que acabou de nascer não tem sala nenhuma, então tudo o que estava
-- marcado com o nome dele morreu com o processo anterior.
--
-- Partida fechada assim vai para `abandonada` SEM vencedor: não dá para saber de
-- quem foi a culpa, e PVP não dá prêmio.

-- ------------------------------------------------------------ o sinal de vida
alter table public.partidas add column if not exists pulso_em timestamptz;

-- As que estão de pé agora ganham o último lance (ou o início) como pulso: sem
-- isto a primeira varredura mataria um duelo de ponte vivo que começou há mais
-- de 5 min.
update public.partidas m
   set pulso_em = coalesce((select max(l.criado_em) from public.lances l where l.partida = m.id), m.criado_em)
 where m.estado = 'em_andamento' and m.pulso_em is null;

create index if not exists partidas_de_pe
  on public.partidas (estado) where estado in ('aguardando', 'em_andamento');

-- Entrar em andamento É um sinal de vida: sem ele, uma sala por link aberta há
-- horas morreria no mesmo instante em que o convidado entrasse (o `criado_em`
-- dela é velho).
create or replace function public.partidas_carimba_pulso() returns trigger
language plpgsql as $$
begin
  if new.estado = 'em_andamento'
     and (tg_op = 'INSERT' or old.estado is distinct from 'em_andamento') then
    new.pulso_em := now();
  end if;
  return new;
end;
$$;

drop trigger if exists partidas_carimba_pulso on public.partidas;
create trigger partidas_carimba_pulso
  before insert or update of estado on public.partidas
  for each row execute function public.partidas_carimba_pulso();

-- Cada lance da ponte é pulso. No máximo uma escrita a cada 10 s por partida:
-- uma corrente longa gera vários lances seguidos, e cada um reescrever a linha
-- seria trabalho à toa.
create or replace function public.lances_dao_pulso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.partidas set pulso_em = now()
   where id = new.partida and estado = 'em_andamento'
     and (pulso_em is null or pulso_em < now() - interval '10 seconds');
  return null;
end;
$$;

drop trigger if exists lances_dao_pulso on public.lances;
create trigger lances_dao_pulso
  after insert on public.lances
  for each row execute function public.lances_dao_pulso();

-- ------------------------------------------------------------ a regra
create or replace function public.prazo_sem_sinal(p_modo text) returns interval
language sql immutable as $$
  select case when p_modo = 'arena' then interval '3 minutes' else interval '5 minutes' end
$$;

/** A partida morreu? Pura leitura — quem fecha é `recolher_partidas_paradas`. */
create or replace function public.partida_parada(m public.partidas) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when m.estado = 'em_andamento' then
      coalesce(m.pulso_em, m.criado_em) < now() - public.prazo_sem_sinal(m.modo)
    when m.estado = 'aguardando' and m.convidado is not null then
      m.criado_em < now() - public.prazo_convite() - interval '5 seconds'
    when m.estado = 'aguardando' then
      not exists (select 1 from public.perfis p
                   where p.id = m.jogador_a and p.visto_em > now() - public.janela_online())
    else false
  end
$$;

/**
 * Fecha TODAS as partidas paradas (de qualquer conta) e devolve quantas. Pode ser
 * chamada por qualquer um: só fecha o que a regra prova morto, e nunca escolhe
 * vencedor. `skip locked`: a linha que outra transação está mexendo (o aceite
 * dela, o fim gravado pela arena) fica para a próxima varredura.
 */
create or replace function public.recolher_partidas_paradas() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with mortas as (
    select m.id from public.partidas m
     where m.estado in ('aguardando', 'em_andamento') and public.partida_parada(m)
     for update skip locked
  )
  update public.partidas p set estado = 'abandonada', encerrada_em = now()
    from mortas where p.id = mortas.id;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ------------------------------------------------------------ a arena
/** A arena diz "estas salas estão vivas aqui" — o pulso, e o nome de quem as tem. */
create or replace function public.arena_pulso(p_servidor text, p_partidas uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.partidas
     set pulso_em = now(),
         servidor = coalesce(nullif(btrim(coalesce(p_servidor, '')), ''), servidor)
   where id = any(coalesce(p_partidas, '{}'::uuid[]))
     and modo = 'arena' and estado = 'em_andamento';
  get diagnostics n = row_count;
  return n;
end;
$$;

/**
 * A arena ACABOU DE NASCER: tudo o que estava em andamento com o nome dela era do
 * processo anterior e morreu com ele. Chamada uma vez no boot.
 */
create or replace function public.arena_recolher_orfas(p_servidor text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if nullif(btrim(coalesce(p_servidor, '')), '') is null then
    raise exception 'diga o nome do servidor';
  end if;
  update public.partidas set estado = 'abandonada', encerrada_em = now()
   where modo = 'arena' and estado = 'em_andamento' and servidor = p_servidor;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ------------------------------------------------------------ as portas de entrada
-- As mesmas funções de antes (lidas do banco em 16/12/2026), com UMA linha nova:
-- `perform public.recolher_partidas_paradas()` antes da trava de "ja esta numa
-- partida". E o "em duelo" do alvo deixa de ser "começou há menos de 3 h" — que
-- trancava 3 h quem tinha uma partida morta — e passa a ser "não está parada".

create or replace function public.criar_sala(p_deck text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid(); meu_ydk text; codigo text; nova uuid; probs text[];
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  select ydk into meu_ydk from public.decks_jogador
   where usuario_id = uid and nome = p_deck;
  if meu_ydk is null then raise exception 'deck "%" nao existe', p_deck; end if;

  probs := public.problemas_do_ydk(meu_ydk);
  if array_length(probs, 1) > 0 then
    raise exception 'este deck nao pode duelar: %; ajuste-o no Deck Builder',
                    array_to_string(probs[1:5], '; ');
  end if;

  perform public.recolher_partidas_paradas();
  if exists (select 1 from public.partidas
              where (jogador_a = uid or jogador_b = uid)
                and estado in ('aguardando','em_andamento')) then
    raise exception 'voce ja esta numa partida';
  end if;

  codigo := substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);

  insert into public.partidas (jogador_a, deck_a, ydk_a, seed, modo, host, convite)
  values (uid, p_deck, meu_ydk, (random() * 9223372036854775807)::bigint,
          'ponte', uid, codigo)
  returning id into nova;

  return jsonb_build_object('partida', nova, 'convite', codigo);
end;
$function$;

create or replace function public.desafiar_amigo(p_amigo uuid, p_deck text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); meu_ydk text; nova uuid; probs text[];
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  if not exists (select 1 from public.amizades
                  where de = uid and para = p_amigo and estado = 'aceito') then
    raise exception 'voce so pode desafiar quem esta na sua lista de amigos';
  end if;

  select ydk into meu_ydk from public.decks_jogador
   where usuario_id = uid and nome = p_deck;
  if meu_ydk is null then raise exception 'deck "%" nao existe', p_deck; end if;

  probs := public.problemas_do_ydk(meu_ydk);
  if array_length(probs, 1) > 0 then
    raise exception 'este deck nao pode duelar: %; ajuste-o no Deck Builder',
                    array_to_string(probs[1:5], '; ');
  end if;

  perform public.recolher_partidas_paradas();
  if exists (select 1 from public.partidas
              where (jogador_a = uid or jogador_b = uid)
                and estado in ('aguardando','em_andamento')) then
    raise exception 'voce ja esta numa partida';
  end if;

  update public.partidas set estado = 'abandonada', encerrada_em = now()
   where jogador_a = uid and convidado = p_amigo and estado = 'aguardando';

  insert into public.partidas (jogador_a, deck_a, ydk_a, seed, modo, host, convidado)
  values (uid, p_deck, meu_ydk, (random() * 9223372036854775807)::bigint,
          'ponte', uid, p_amigo)
  returning id into nova;

  return jsonb_build_object('partida', nova);
end;
$function$;

create or replace function public.entrar_na_sala(p_convite text, p_deck text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid(); meu_ydk text; sala record; probs text[];
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  select ydk into meu_ydk from public.decks_jogador
   where usuario_id = uid and nome = p_deck;
  if meu_ydk is null then raise exception 'deck "%" nao existe', p_deck; end if;

  probs := public.problemas_do_ydk(meu_ydk);
  if array_length(probs, 1) > 0 then
    raise exception 'este deck nao pode duelar: %; ajuste-o no Deck Builder',
                    array_to_string(probs[1:5], '; ');
  end if;

  -- Uma sala cujo dono saiu do jogo fecha aqui, e o convite dela passa a ser
  -- "invalido" — entrar nela seria sentar diante de um anfitrião que não vem.
  perform public.recolher_partidas_paradas();

  select * into sala from public.partidas
   where convite = p_convite and estado = 'aguardando'
   for update;

  if sala is null then raise exception 'convite invalido ou ja usado'; end if;
  if sala.jogador_b is not null then raise exception 'esta sala ja esta cheia'; end if;
  if sala.jogador_a = uid then raise exception 'voce nao pode duelar contra si mesmo'; end if;

  update public.partidas
     set jogador_b = uid, deck_b = p_deck, ydk_b = meu_ydk,
         convite = null,
         estado = 'em_andamento'
   where id = sala.id;

  return jsonb_build_object('partida', sala.id);
end;
$function$;

create or replace function public.aceitar_desafio(p_partida uuid, p_deck text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); meu_ydk text; sala record; probs text[];
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  select ydk into meu_ydk from public.decks_jogador
   where usuario_id = uid and nome = p_deck;
  if meu_ydk is null then raise exception 'deck "%" nao existe', p_deck; end if;

  probs := public.problemas_do_ydk(meu_ydk);
  if array_length(probs, 1) > 0 then
    raise exception 'este deck nao pode duelar: %; ajuste-o no Deck Builder',
                    array_to_string(probs[1:5], '; ');
  end if;

  select * into sala from public.partidas
   where id = p_partida and convidado = uid and estado = 'aguardando'
   for update;
  if sala is null then raise exception 'desafio nao encontrado ou ja respondido'; end if;
  if sala.jogador_b is not null then raise exception 'esta sala ja esta cheia'; end if;
  if sala.criado_em < now() - public.prazo_convite() - interval '5 seconds' then
    raise exception 'esse desafio expirou';
  end if;

  -- Depois da conferência do prazo, de propósito: a regra do desafio parado é a
  -- MESMA conta (`prazo_convite` + 5 s), então o convite que passou ali não é
  -- fechado aqui. (O `skip locked` não o protegeria: ele não pula linha travada
  -- pela própria transação.)
  perform public.recolher_partidas_paradas();
  if exists (select 1 from public.partidas
              where (jogador_a = uid or jogador_b = uid)
                and estado = 'em_andamento' and jogador_b is not null) then
    raise exception 'voce ja esta numa partida';
  end if;

  update public.partidas set estado = 'abandonada', encerrada_em = now()
   where jogador_a = uid and convidado is not null and estado = 'aguardando'
     and id <> sala.id;

  update public.partidas
     set jogador_b = uid, deck_b = p_deck, ydk_b = meu_ydk,
         convite = null, estado = 'em_andamento'
   where id = sala.id;

  return jsonb_build_object('partida', sala.id);
end;
$function$;

create or replace function public.desafiar_jogador(p_alvo uuid, p_deck text, p_modo text default 'ponte')
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_ydk   text;
  v_nova  uuid;
  v_probs text[];
begin
  if v_uid is null then raise exception 'nao autenticado'; end if;
  if coalesce(p_modo, '') not in ('ponte', 'arena') then raise exception 'modo desconhecido: %', p_modo; end if;
  if p_alvo is null or p_alvo = v_uid then raise exception 'escolha outro jogador para desafiar'; end if;

  if not exists (select 1 from public.perfis
                  where id = p_alvo and visto_em > now() - public.janela_online()) then
    raise exception 'esse jogador nao esta no jogo agora';
  end if;

  -- Antes das duas travas (a do alvo e a minha): uma partida morta de qualquer
  -- um dos dois não pode impedir o desafio.
  perform public.recolher_partidas_paradas();
  if exists (select 1 from public.partidas m
              where (m.jogador_a = p_alvo or m.jogador_b = p_alvo)
                and m.estado = 'em_andamento' and m.jogador_b is not null
                and not public.partida_parada(m)) then
    raise exception 'esse jogador acabou de entrar em outro duelo';
  end if;

  if (select count(*) from public.partidas
       where jogador_a = v_uid and convidado is not null
         and criado_em > now() - interval '1 minute') >= 6 then
    raise exception 'muitos desafios em pouco tempo; espere um minuto';
  end if;

  select ydk into v_ydk from public.decks_jogador
   where usuario_id = v_uid and nome = p_deck;
  if v_ydk is null then raise exception 'deck "%" nao existe', p_deck; end if;

  v_probs := public.problemas_do_ydk(v_ydk);
  if array_length(v_probs, 1) > 0 then
    raise exception 'este deck nao pode duelar: %; ajuste-o no Deck Builder',
                    array_to_string(v_probs[1:5], '; ');
  end if;

  update public.partidas set estado = 'abandonada', encerrada_em = now()
   where jogador_a = v_uid and convidado is not null and estado = 'aguardando';

  if exists (select 1 from public.partidas
              where (jogador_a = v_uid or jogador_b = v_uid)
                and estado in ('aguardando', 'em_andamento')) then
    raise exception 'voce ja esta numa partida';
  end if;

  -- Na arena não há anfitrião: o motor é do servidor (`host` nulo).
  insert into public.partidas (jogador_a, deck_a, ydk_a, seed, modo, host, convidado)
  values (v_uid, p_deck, v_ydk, (random() * 9223372036854775807)::bigint,
          p_modo, case when p_modo = 'ponte' then v_uid end, p_alvo)
  returning id into v_nova;

  return jsonb_build_object(
    'partida', v_nova, 'modo', p_modo,
    'restam_ms', (extract(epoch from public.prazo_convite()) * 1000)::bigint);
end;
$function$;

-- O painel Duelistas: "em duelo" é quem está numa partida que NÃO parou. É
-- leitura (`stable`): ela não fecha nada, só deixa de mostrar o morto como vivo.
create or replace function public.duelistas_online(p_filtro text default 'livre', p_busca text default null,
                                                   p_limite integer default 5, p_offset integer default 0)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_lim   int  := least(greatest(coalesce(p_limite, 5), 1), 50);
  v_off   int  := least(greatest(coalesce(p_offset, 0), 0), 1000000);
  v_busca text := nullif(btrim(coalesce(p_busca, '')), '');
  v_tag   int;
  v_res   jsonb;
begin
  if v_uid is null then raise exception 'nao autenticado'; end if;
  if coalesce(p_filtro, '') not in ('livre', 'duelo', 'todos', 'amigos') then
    raise exception 'filtro desconhecido: %', p_filtro;
  end if;
  if v_busca ~ '^#?[0-9]{1,9}$' then v_tag := ltrim(v_busca, '#')::int; end if;
  v_busca := lower(v_busca);

  with
  em_jogo as (
    select m.jogador_a as quem, m.jogador_b as outro, m.criado_em as desde
      from public.partidas m
     where m.estado = 'em_andamento' and m.jogador_b is not null
       and not public.partida_parada(m)
    union all
    select m.jogador_b, m.jogador_a, m.criado_em
      from public.partidas m
     where m.estado = 'em_andamento' and m.jogador_b is not null
       and not public.partida_parada(m)
  ),
  amigos_ids as (
    select a.para as id from public.amizades a where a.de = v_uid and a.estado = 'aceito'
  ),
  base as (
    select p.id, p.usuario, p.etiqueta, p.icone_id, p.visto_em,
           coalesce(p.visto_em > now() - public.janela_online(), false) as no_jogo,
           exists (select 1 from amigos_ids f where f.id = p.id) as amigo,
           ej.outro, ej.desde
      from public.perfis p
      left join lateral (
        select e.outro, e.desde from em_jogo e where e.quem = p.id order by e.desde desc limit 1
      ) ej on true
     where p.id <> v_uid
       and case when p_filtro = 'amigos' then exists (select 1 from amigos_ids f where f.id = p.id)
                else p.visto_em > now() - public.janela_online() end
  ),
  com_estado as (
    select b.*,
           case when not b.no_jogo then 'offline'
                when b.outro is not null then 'duelo'
                else 'livre' end as situacao
      from base b
  ),
  filtrado as (
    select c.*,
           row_number() over (order by
             case when p_filtro = 'amigos'
                  then case c.situacao when 'livre' then 0 when 'duelo' then 1 else 2 end
                  else 0 end,
             c.amigo desc,
             case when c.situacao = 'offline' then c.visto_em end desc nulls last,
             lower(c.usuario), c.id) as ordem
      from com_estado c
     where (p_filtro in ('todos', 'amigos') or c.situacao = p_filtro)
       and (v_busca is null or strpos(lower(c.usuario), v_busca) > 0 or c.etiqueta = v_tag)
  ),
  pagina as (
    select * from filtrado where ordem > v_off order by ordem limit v_lim
  ),
  contagem as (
    select count(*) as online,
           count(*) filter (where not exists (select 1 from em_jogo e where e.quem = p.id)) as livres
      from public.perfis p
     where p.id <> v_uid and p.visto_em > now() - public.janela_online()
  )
  select jsonb_build_object(
    'itens', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'usuario', g.usuario, 'etiqueta', g.etiqueta, 'icone_id', g.icone_id,
               'estado', g.situacao, 'amigo', g.amigo, 'desde', g.desde,
               'contra', (select o.usuario from public.perfis o where o.id = g.outro),
               -- o instante cru continua sendo só de AMIGO (0049)
               'visto_em', case when g.amigo then g.visto_em end,
               'vitorias', (select count(*) from public.partidas m
                             where m.estado = 'encerrada' and m.vencedor = g.id),
               'derrotas', (select count(*) from public.partidas m
                             where m.estado = 'encerrada' and m.vencedor is not null
                               and m.vencedor <> g.id
                               and (m.jogador_a = g.id or m.jogador_b = g.id)))
             order by g.ordem)
        from pagina g), '[]'::jsonb),
    'total', (select count(*) from filtrado),
    'online', k.online,
    'livres', k.livres,
    'em_duelo', k.online - k.livres,
    'amigos', (select count(*) from amigos_ids),
    'amigos_no_jogo', (select count(*) from amigos_ids f join public.perfis p on p.id = f.id
                        where p.visto_em > now() - public.janela_online()))
    into v_res
    from contagem k;

  return v_res;
end;
$function$;

-- ------------------------------------------------------------ quem pode chamar
revoke all on function public.prazo_sem_sinal(text) from public, anon;
revoke all on function public.partida_parada(public.partidas) from public, anon, authenticated;
revoke all on function public.recolher_partidas_paradas() from public, anon;
revoke all on function public.arena_pulso(text, uuid[]) from public, anon, authenticated;
revoke all on function public.arena_recolher_orfas(text) from public, anon, authenticated;
revoke all on function public.partidas_carimba_pulso() from public, anon, authenticated;
revoke all on function public.lances_dao_pulso() from public, anon, authenticated;

grant execute on function public.recolher_partidas_paradas() to authenticated, service_role;
grant execute on function public.arena_pulso(text, uuid[]) to service_role;
grant execute on function public.arena_recolher_orfas(text) to service_role;
grant execute on function public.partida_parada(public.partidas) to service_role;

-- `sair_de_tudo` (o "estou preso") fica no banco para um .exe antigo que ainda o
-- chame, mas nenhuma tela o usa mais.

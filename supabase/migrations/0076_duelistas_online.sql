-- 0076 — DUELISTAS ONLINE: a lista paginada da home e o desafio a qualquer um
--                                                                  (16/12/2026)
--
-- A home ganhou o painel DUELISTAS (demo aprovada em tools/prototipo-pvp.html):
-- as abas [Online] e [Amigos], uma PRÉVIA de 5 na home e o [Ver todos] paginado,
-- 20 por vez. O dono pediu explicitamente que a home não carregue todo mundo
-- ("pra n carregar 2000 players"), então quem pagina, filtra, busca e CONTA é o
-- banco; o navegador nunca recebe a lista inteira.
--
-- O que isto ALARGA, de propósito (decisão do dono, a lista mostra todos os
-- online): até aqui a presença só saía para AMIGOS (`meus_amigos`, 0034/0049).
-- Agora qualquer conta autenticada sabe QUEM está no jogo neste momento, se está
-- em duelo e contra quem, e o placar de partidas. O `visto_em` cru continua só
-- para amigos, e a policy de `perfis` segue fechada: tudo sai por esta função.
--
-- E o convite passa a valer 30 SEGUNDOS (era 10 minutos): ele chega como janela
-- por cima da tela, na hora, e não mais como um item esperando no sino.

-- ------------------------------------------------- 1. O PRAZO DO CONVITE
-- Uma verdade só: `meus_desafios`, `aceitar_desafio` e `desafiar_jogador` leem
-- daqui. O cliente NÃO conta o prazo pelo relógio dele: recebe `restam_ms`, que
-- o banco calcula, e só faz a contagem regressiva a partir disso.
create or replace function public.prazo_convite()
returns interval language sql immutable as $$ select interval '30 seconds' $$;

comment on function public.prazo_convite() is
  'Quanto vale um desafio dirigido. O cliente recebe restam_ms, nunca o calcula.';

-- O placar de cada jogador conta as partidas encerradas com vencedor. Sem índice,
-- cada linha da página varreria `partidas` inteira.
create index if not exists partidas_vencedor
  on public.partidas (vencedor) where estado = 'encerrada';

-- ------------------------------------------------- 2. A LISTA
/**
 * Os duelistas, uma página por vez.
 *
 *   p_filtro  'livre' | 'duelo' | 'todos'  → quem está ONLINE agora
 *             'amigos'                     → os seus amigos, online ou não
 *   p_busca   começo/pedaço do nome, ou a etiqueta (com ou sem #)
 *   p_limite  1..50 (a home pede 5, o "ver todos" pede 20)
 *   p_offset  onde a página começa
 *
 * Devolve { itens, total, online, livres, em_duelo, amigos, amigos_no_jogo }:
 * `total` é o do filtro+busca (para o "página 3 de 87"); os outros números são
 * os das abas e do resumo, contados na mesma ida.
 *
 * A ORDEM é estável (amigo antes, depois o nome, depois o id): com uma ordem que
 * muda sozinha, a página 3 de agora não seria a página 3 de daqui a pouco.
 *
 * "Em duelo" ignora partida aberta há mais de 3 horas: uma aba fechada no meio
 * do duelo da ponte deixa a linha `em_andamento` para sempre (ver 0056), e sem
 * o corte o jogador apareceria em duelo eternamente para todo mundo.
 */
create or replace function public.duelistas_online(
  p_filtro text default 'livre',
  p_busca  text default null,
  p_limite int  default 5,
  p_offset int  default 0)
returns jsonb language plpgsql stable security definer
set search_path = public as $$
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
       and m.criado_em > now() - interval '3 hours'
    union all
    select m.jogador_b, m.jogador_a, m.criado_em
      from public.partidas m
     where m.estado = 'em_andamento' and m.jogador_b is not null
       and m.criado_em > now() - interval '3 hours'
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
$$;

-- ------------------------------------------------- 3. DESAFIAR QUALQUER UM ONLINE
/**
 * O [Desafiar] da ficha. Ao contrário de `desafiar_amigo`, NÃO exige amizade: a
 * aba Online existe para achar adversário. As travas que sobram são as que
 * impedem spam e convite desperdiçado:
 *   - o alvo tem de estar no jogo AGORA e fora de duelo;
 *   - no máximo 6 desafios por minuto por conta;
 *   - o deck passa pela mesma porta da banlist (`problemas_do_ydk`, 0047).
 * Um desafio novo substitui o anterior que eu mandei e ainda espera resposta.
 */
create or replace function public.desafiar_jogador(p_alvo uuid, p_deck text)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  v_uid   uuid := auth.uid();
  v_ydk   text;
  v_nova  uuid;
  v_probs text[];
begin
  if v_uid is null then raise exception 'nao autenticado'; end if;
  if p_alvo is null or p_alvo = v_uid then raise exception 'escolha outro jogador para desafiar'; end if;

  if not exists (select 1 from public.perfis
                  where id = p_alvo and visto_em > now() - public.janela_online()) then
    raise exception 'esse jogador nao esta no jogo agora';
  end if;
  if exists (select 1 from public.partidas
              where (jogador_a = p_alvo or jogador_b = p_alvo)
                and estado = 'em_andamento' and jogador_b is not null
                and criado_em > now() - interval '3 hours') then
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

  insert into public.partidas (jogador_a, deck_a, ydk_a, seed, modo, host, convidado)
  values (v_uid, p_deck, v_ydk, (random() * 9223372036854775807)::bigint,
          'ponte', v_uid, p_alvo)
  returning id into v_nova;

  return jsonb_build_object(
    'partida', v_nova,
    'restam_ms', (extract(epoch from public.prazo_convite()) * 1000)::bigint);
end;
$$;

-- ------------------------------------------------- 4. OS DESAFIOS QUE CHEGAM
-- Muda o tipo de retorno (ganha `icone_id` e `restam_ms`), então é derrubar e
-- recriar. Um cliente antigo ignora as colunas novas.
drop function if exists public.meus_desafios();
create function public.meus_desafios()
returns table(partida uuid, de uuid, usuario text, etiqueta int, criado_em timestamptz,
              icone_id text, restam_ms bigint)
language sql stable security definer
set search_path = public as $$
  select m.id, m.jogador_a, p.usuario, p.etiqueta, m.criado_em, p.icone_id,
         greatest(0, extract(epoch from (m.criado_em + public.prazo_convite() - now())) * 1000)::bigint
    from public.partidas m
    join public.perfis p on p.id = m.jogador_a
   where m.convidado = auth.uid()
     and m.estado = 'aguardando'
     and m.criado_em > now() - public.prazo_convite()
   order by m.criado_em desc;
$$;

-- ------------------------------------------------- 5. ACEITAR, COM PRAZO
-- O mesmo `aceitar_desafio` (0047), mais três coisas:
--   - o prazo (com 5 s de folga para a viagem da rede): passado, é recusado;
--   - quem aceita não pode estar em outro duelo;
--   - o desafio que EU tinha mandado e ainda espera vira lixo — senão, aceito
--     aqui, ele poderia ser aceito lá também e eu estaria em dois duelos.
create or replace function public.aceitar_desafio(p_partida uuid, p_deck text)
returns jsonb language plpgsql security definer
set search_path = public as $$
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
$$;

-- ------------------------------------------------- 6. QUEM PODE CHAMAR
-- `create function` dá EXECUTE a PUBLIC por padrão, e `grant ... to
-- authenticated` soma em vez de restringir (ver 0013 e 0056): fecha primeiro.
revoke execute on function public.prazo_convite()                         from public, anon;
revoke execute on function public.duelistas_online(text, text, int, int)  from public, anon;
revoke execute on function public.desafiar_jogador(uuid, text)            from public, anon;
revoke execute on function public.meus_desafios()                         from public, anon;
revoke execute on function public.aceitar_desafio(uuid, text)             from public, anon;
grant execute on function public.prazo_convite()                          to authenticated;
grant execute on function public.duelistas_online(text, text, int, int)   to authenticated;
grant execute on function public.desafiar_jogador(uuid, text)             to authenticated;
grant execute on function public.meus_desafios()                          to authenticated;
grant execute on function public.aceitar_desafio(uuid, text)              to authenticated;

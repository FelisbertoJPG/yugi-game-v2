-- 0077 — O DUELO ENTRE JOGADORES NA ARENA (etapa 2 do PVP, F4 do SAIR-DO-EXE.md)
--                                                                  (16/12/2026)
--
-- Até aqui o duelo entre duas pessoas só existia na PONTE: o motor roda no
-- `.exe` de quem desafiou, e a página dele repassa ao outro a visão de cada
-- jogada. Na URL não há motor na máquina de ninguém — a arena (o motor no
-- Render) passa a hospedar a partida, com os DOIS jogadores na mesma sala.
--
-- A diferença que importa: na arena quem viu o duelo acabar foi o SERVIDOR, e é
-- ele quem grava o fim (vencedor e motivo: fim do duelo, desistência, tempo
-- esgotado, queda de conexão). Por isso:
--   - `arena_montar_partida` e `arena_encerrar_partida` são só do papel de
--     SERVIÇO (a chave mora no painel do Render), como as do duelo contra NPC
--     (0063);
--   - numa partida `arena`, o cliente NÃO pode se declarar vencedor pelo
--     `encerrar_partida` — só desistir. Na ponte isso continua como era (quem
--     hospeda roda o motor e é a palavra dele; por isso a ponte não paga nada).
--
-- Ainda sem prêmio e sem ranking: isso é decisão de economia, para depois.

-- ------------------------------------------------- 1. O DESAFIO ESCOLHE ONDE RODA
-- `desafiar_jogador` (0076) ganha `p_modo`: 'ponte' (o .exe de quem desafia) ou
-- 'arena' (o servidor). Trocar a assinatura é derrubar e recriar: com as duas
-- versões no ar, o PostgREST não saberia qual chamar quando o corpo não traz
-- `p_modo` ("could not choose the best candidate function").
drop function if exists public.desafiar_jogador(uuid, text);
create function public.desafiar_jogador(p_alvo uuid, p_deck text, p_modo text default 'ponte')
returns jsonb language plpgsql security definer
set search_path = public as $$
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

  -- Na arena não há anfitrião: o motor é do servidor (`host` nulo).
  insert into public.partidas (jogador_a, deck_a, ydk_a, seed, modo, host, convidado)
  values (v_uid, p_deck, v_ydk, (random() * 9223372036854775807)::bigint,
          p_modo, case when p_modo = 'ponte' then v_uid end, p_alvo)
  returning id into v_nova;

  return jsonb_build_object(
    'partida', v_nova, 'modo', p_modo,
    'restam_ms', (extract(epoch from public.prazo_convite()) * 1000)::bigint);
end;
$$;

-- ------------------------------------------------- 2. A ARENA MONTA A PARTIDA
/**
 * O que a arena precisa para abrir a sala: os dois decks CONGELADOS na partida
 * (os do momento do desafio e do aceite — ninguém troca de baralho depois), a
 * semente, quem é quem, e o ASSENTO de quem pediu (0 = jogador_a, que é o
 * jogador 0 do motor). Só o papel de serviço chama.
 */
create or replace function public.arena_montar_partida(p_partida uuid, p_usuario uuid)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare m record;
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

  return jsonb_build_object(
    'jogador_a', m.jogador_a, 'jogador_b', m.jogador_b,
    'deck_a', m.ydk_a, 'deck_b', m.ydk_b, 'seed', m.seed,
    'assento', case when m.jogador_a = p_usuario then 0 else 1 end);
end;
$$;

-- ------------------------------------------------- 3. A ARENA GRAVA O FIM
/**
 * O fim, visto pelo servidor. `p_motivo`:
 *   fim         — o motor declarou o vencedor (LP, deck vazio, efeito)
 *   empate      — o motor declarou empate
 *   desistencia — o jogador saiu ou apertou desistir (o outro ganha)
 *   tempo       — passou 2 min sem jogar (o outro ganha)
 *   queda       — a conexão dele caiu (o outro ganha)
 *   travou      — o motor travou (ninguém ganha; a partida é abandonada)
 *
 * Idempotente: a partida já fechada devolve `ja_estava` e não muda nada — a
 * arena tenta de novo quando a rede falha, e tentar demais não pode reescrever
 * o vencedor.
 */
create or replace function public.arena_encerrar_partida(p_partida uuid, p_vencedor uuid, p_motivo text)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare m record;
begin
  if coalesce(p_motivo, '') not in ('fim', 'empate', 'desistencia', 'tempo', 'queda', 'travou') then
    raise exception 'motivo desconhecido: %', p_motivo;
  end if;

  select * into m from public.partidas where id = p_partida for update;
  if m is null then raise exception 'partida nao encontrada'; end if;
  if m.modo <> 'arena' then raise exception 'esta partida nao e da arena'; end if;
  if m.estado in ('encerrada', 'abandonada') then
    return jsonb_build_object('ok', true, 'ja_estava', true, 'vencedor', m.vencedor);
  end if;
  if p_vencedor is not null and p_vencedor <> m.jogador_a and p_vencedor is distinct from m.jogador_b then
    raise exception 'vencedor invalido para esta partida';
  end if;

  update public.partidas
     set estado = case when p_motivo = 'travou' then 'abandonada' else 'encerrada' end,
         vencedor = case when p_motivo in ('travou', 'empate') then null else p_vencedor end,
         encerrada_em = now()
   where id = p_partida;

  return jsonb_build_object('ok', true, 'vencedor', p_vencedor, 'motivo', p_motivo);
end;
$$;

-- ------------------------------------------------- 4. NA ARENA, O CLIENTE SÓ DESISTE
-- O mesmo `encerrar_partida` (0056), com UMA trava a mais: numa partida `arena`
-- quem diz quem venceu é o servidor, então o cliente só pode desistir (vencedor
-- nulo, ou o OUTRO). Sem isto, qualquer um gravaria a própria vitória chamando a
-- função com o próprio id — a mesma porta que a ponte deixa aberta de propósito.
create or replace function public.encerrar_partida(p_partida uuid, p_vencedor uuid default null, p_empate boolean default false)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  uid uuid := auth.uid();
  m record;
  v_vencedor uuid;
  v_outro uuid;
  v_motivo text;
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  select * into m from public.partidas where id = p_partida for update;
  if m is null then raise exception 'partida nao encontrada'; end if;
  if m.jogador_a <> uid and coalesce(m.jogador_b, '00000000-0000-0000-0000-000000000000') <> uid then
    raise exception 'voce nao esta nesta partida';
  end if;

  if m.estado in ('encerrada', 'abandonada') then
    return jsonb_build_object('ok', true, 'ja_estava', true, 'vencedor', m.vencedor);
  end if;

  v_outro := case when m.jogador_a = uid then m.jogador_b else m.jogador_a end;
  if m.modo = 'arena' and (coalesce(p_empate, false)
                           or (p_vencedor is not null and p_vencedor is distinct from v_outro)) then
    raise exception 'na arena quem decide o fim do duelo e o servidor';
  end if;

  if coalesce(p_empate, false) then
    v_vencedor := null;
    v_motivo   := 'empate';
  else
    v_vencedor := coalesce(p_vencedor, v_outro);
    v_motivo   := case when p_vencedor is null then 'desistencia' else 'duelo' end;
  end if;

  if v_vencedor is not null
     and v_vencedor <> m.jogador_a
     and v_vencedor is distinct from m.jogador_b then
    raise exception 'vencedor invalido para esta partida';
  end if;

  update public.partidas
     set estado = 'encerrada', vencedor = v_vencedor, encerrada_em = now()
   where id = p_partida;

  if v_outro is not null then
    insert into public.lances (partida, tipo, autor, para, dados)
    values (p_partida, 'fim', uid, v_outro,
            jsonb_build_object('vencedor', v_vencedor, 'motivo', v_motivo));
  end if;

  return jsonb_build_object('ok', true, 'vencedor', v_vencedor, 'motivo', v_motivo);
end;
$$;

-- ------------------------------------------------- 5. QUEM PODE CHAMAR
-- `create function` dá EXECUTE a PUBLIC; `grant` soma em vez de restringir
-- (0013, 0056): fecha primeiro, depois abre só para quem deve.
revoke execute on function public.desafiar_jogador(uuid, text, text)          from public, anon;
revoke execute on function public.arena_montar_partida(uuid, uuid)            from public, anon, authenticated;
revoke execute on function public.arena_encerrar_partida(uuid, uuid, text)    from public, anon, authenticated;
revoke execute on function public.encerrar_partida(uuid, uuid, boolean)       from public, anon;
grant execute on function public.desafiar_jogador(uuid, text, text)           to authenticated;
grant execute on function public.arena_montar_partida(uuid, uuid)             to service_role;
grant execute on function public.arena_encerrar_partida(uuid, uuid, text)     to service_role;
grant execute on function public.encerrar_partida(uuid, uuid, boolean)        to authenticated;

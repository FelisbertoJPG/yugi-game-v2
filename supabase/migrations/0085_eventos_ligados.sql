-- 0085: ligar e desligar os eventos (o dono, 19/12/2026).
--
-- `conteudo/eventos` guarda { "<id>": { "ligado": true } }. A leitura é aberta, como a de
-- todo `conteudo`, e a tela esconde a porta do desligado (`web/js/eventos.js`). A TRAVA é
-- aqui: quem está com a página velha aberta, ou no `.exe` antigo, também para.
--
-- Desligar o Bosque PAUSA: a campanha fica como está e volta ao ligar. Andar, trocar,
-- beber, resgatar, desafiar o chefe, começar e comprar item são recusados. A luta de dados
-- e o duelo de chefe que já estavam abertos terminam (não passam pela `mesa_porta`).
--
-- As três funções da Mesa são as da 0065, 0071 e 0073 com UMA checagem a mais cada.
--
-- Aplicar à mão no SQL Editor, depois da 0084.

alter table public.conteudo drop constraint if exists conteudo_chave_check;
alter table public.conteudo add constraint conteudo_chave_check
  check (
    chave = any (array['banlist', 'boosters', 'npcs', 'npc-base-meta',
                       'cardlists', 'npc-drops', 'npc-deck-ativo', 'npc-trilha',
                       'cardmaker-presets', 'mesa', 'mesa-monstros', 'eventos'])
    or chave ~ '^lista[a-z0-9-]{0,31}$'
    or chave ~ '^cena-[a-z0-9][a-z0-9-]{0,30}$'
  );

insert into public.conteudo (chave, dados) values ('eventos', '{"bosque": {"ligado": true}}'::jsonb)
on conflict (chave) do nothing;

-- Evento sem registro está ligado: sem esta chave o jogo segue como era.
create or replace function public.evento_ligado(p_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (dados #>> array[p_id, 'ligado'])::boolean from public.conteudo where chave = 'eventos'), true);
$$;

-- Só o admin. Muda UM evento de cada vez, sem regravar os outros.
create or replace function public.evento_ligar(p_id text, p_ligado boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  if not public.eh_admin() then raise exception 'apenas admin liga e desliga evento'; end if;
  if p_ligado is null then raise exception 'diga se e para ligar ou desligar'; end if;
  update public.conteudo
     set dados = jsonb_set(dados, array[p_id, 'ligado'], to_jsonb(p_ligado)), atualizado_em = now()
   where chave = 'eventos' and dados ? p_id
  returning dados into d;
  if d is null then raise exception 'evento desconhecido: %', p_id; end if;
  return d;
end $$;

-- função nova nasce com EXECUTE para todo mundo no Supabase (0013)
revoke all on function public.evento_ligado(text), public.evento_ligar(text, boolean) from public, anon, authenticated;
grant execute on function public.evento_ligar(text, boolean) to authenticated;

-- ============================================================== a trava na Mesa
create or replace function public.mesa_porta(p_seq int, p_pedido text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.mesa_campanhas;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  select * into c from public.mesa_campanhas where usuario_id = uid and encerrada_em is null for update;
  if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'sem_campanha', 'estado', null); end if;
  if p_seq = c.seq - 1 and c.ultima_hash = md5(p_pedido) then return c.ultima; end if;
  if p_seq is distinct from c.seq then return public.mesa_recusa(c.id, 'fora_de_ordem'); end if;
  if not public.evento_ligado('bosque') then return public.mesa_recusa(c.id, 'evento_desligado'); end if;
  if c.ultima_em > clock_timestamp() - interval '150 milliseconds' then return public.mesa_recusa(c.id, 'devagar'); end if;
  perform public.mesa_conciliar(c.id);
  return null;
end $$;

create or replace function public.mesa_comecar() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cfg jsonb := public.mesa_cfg(); ativa uuid; s jsonb; heroi jsonb; m public.mesa_mapas; nova uuid; mx int;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  if not public.evento_ligado('bosque') then
    return jsonb_build_object('ok', false, 'motivo', 'evento_desligado', 'estado', null);
  end if;
  perform pg_advisory_xact_lock(hashtext('mesa_comecar:' || uid::text));
  select id into ativa from public.mesa_campanhas where usuario_id = uid and encerrada_em is null;
  if ativa is not null then return public.mesa_recusa(ativa, 'ja_tem_campanha'); end if;
  -- campanha nova é "em breve": quem já jogou uma não começa outra. A encerrada pelo
  -- RESET (0071) não conta: o reset é o dono dando um recomeço a todo mundo.
  if not coalesce((cfg #>> '{nova_campanha,ligada}')::boolean, false)
     and exists (select 1 from public.mesa_campanhas where usuario_id = uid and motivo_fim is distinct from 'reset') then
    return jsonb_build_object('ok', false, 'motivo', 'campanha_nova_em_breve', 'estado', null);
  end if;
  select * into m from public.mesa_mapas where edicao = cfg ->> 'edicao_atual' and area = 0;
  if m.edicao is null then raise exception 'a edicao % nao tem o mapa da primeira area publicado', cfg ->> 'edicao_atual'; end if;
  s := public.mesa_sortear_heroi(cfg);
  heroi := s -> 'heroi'; mx := (heroi ->> 'max')::int;
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (uid, m.edicao, heroi, mx, coalesce((cfg #>> '{stamina,max}')::int, 30), coalesce(cfg -> 'inicio', '{}'::jsonb))
  returning id into nova;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas)
  values (nova, 0, m.inicio, m.inicio, m.inicio, public.mesa_revelar('{}', m.larg, m.alt, m.inicio, 1));
  return jsonb_build_object('ok', true, 'sorteio', s, 'estado', public.mesa_estado_de(nova));
end $$;

create or replace function public.mesa_comprar_com_dp(p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cfg jsonb := public.mesa_cfg(); oferta jsonb; preco int; saldo int; camp uuid; qtd int;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  if not public.evento_ligado('bosque') then raise exception 'o evento esta desligado no momento'; end if;
  select x into oferta from jsonb_array_elements(coalesce(cfg -> 'loja_dp', '[]'::jsonb)) x where x ->> 'item' = p_item limit 1;
  if oferta is null then raise exception 'este item nao esta a venda'; end if;
  preco := (oferta ->> 'preco')::int;
  qtd := coalesce((oferta ->> 'n')::int, 1);
  -- a campanha aberta primeiro: sem ela, nada é cobrado
  select id into camp from public.mesa_campanhas where usuario_id = uid and encerrada_em is null for update;
  if camp is null then raise exception 'comece a campanha da Mesa do Mestre primeiro'; end if;
  -- `carteira_minha` cria a carteira de quem ainda não tem; a trava vem depois (comprar_item, 0064)
  perform public.carteira_minha();
  select (dados ->> 'dp')::int into saldo from public.carteiras where usuario_id = uid for update;
  if coalesce(saldo, 0) < preco then raise exception 'DP insuficiente'; end if;
  update public.carteiras set dados = dados || jsonb_build_object('dp', saldo - preco), atualizado_em = now() where usuario_id = uid;
  perform public.mesa_dar_item(camp, p_item, qtd);
  insert into public.mesa_extrato (usuario_id, origem, dp) values (uid, 'loja:' || p_item || ':' || gen_random_uuid(), -preco);
  return jsonb_build_object('ok', true, 'item', p_item, 'preco', preco,
                            'itens', (select itens from public.mesa_campanhas where id = camp),
                            'carteira', public.carteira_minha());
end $$;

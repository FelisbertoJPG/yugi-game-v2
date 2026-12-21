-- 0091 — XP, SUBIR DE NÍVEL e as RECOMPENSAS DE NÍVEL (21/12/2026).
--
-- Pedido do dono, no dia em que o nível entrou (0089/0090): barra de XP, animação
-- de level up, um menu "recompensas de lv up" no painel do admin, um lugar para o
-- jogador ver a progressão, e o nível dos OUTROS à vista. Decisões dele:
--   • o XP vem de VENCER NPC, com o valor definido por DECK no Deck Builder do NPC
--     (o `#xp` do .ydk, ao lado do `#reward` em DP). PVP não dá XP por ora;
--   • a recompensa do nível chega NA HORA, dentro da animação: é o servidor que
--     credita, na mesma transação do prêmio da vitória.
--
-- 1) `perfis.xp` — o XP DENTRO do nível atual (não o total da vida). Guardar o
--    nível e o resto, e não só o total, é o que deixa o admin mudar a curva depois
--    sem rebaixar ninguém: a curva nova vale do ponto em que cada um está.
--
-- 2) A trava (`travar_nivel`, 0089) passa a guardar o XP também, e muda de
--    critério. Ela olhava `auth.uid() is not null`, e dentro do prêmio da vitória o
--    uid é o do JOGADOR: a trava recusaria o XP que o próprio jogo dá. Agora ela é
--    SECURITY INVOKER e olha `current_user`: quem chega pela API (anon,
--    authenticated) é barrado, a não ser admin; a função do jogo (`ganhar_xp`, que é
--    SECURITY DEFINER e roda como dona) passa. Só dispara quando nível ou XP estão
--    no SET — trocar ícone continua livre.
--
-- 3) `conteudo/niveis` (leitura aberta, escrita de admin, a RLS de sempre):
--        { xpPadrao: 0,       XP da vitória quando o deck do NPC não tem `#xp`
--          xpBase: 100,       XP para ir do nível 1 ao 2
--          xpPasso: 50,       quanto cada nível seguinte pede a mais
--          recompensas: { "2": { dp, cartas: [{id,qtd}], itens: [{tipo,id}] } } }
--    Formato e a MESMA conta em JS em web/js/niveis.js (`custoDoNivel`). Sem o doc
--    ninguém ganha XP (`xpPadrao` ausente = 0): aplicar esta migration não muda nada
--    para quem joga até o admin configurar.
--
-- 4) `ganhar_xp` e `entregar_recompensa_de_nivel` — internas (só service_role).
--    `premiar_vitoria` chama a primeira DEPOIS de gravar a carteira e os itens do
--    bônus (a recompensa credita na mesma carteira) e devolve `xp` na resposta:
--    `{ganho, antes:{nivel,xp,custo}, depois:{…}, niveis:[{nivel, recompensa}]}`.
--    A arena repassa a resposta inteira (`FonteDaArena`, JsonNode cru), então o
--    `.exe` e a URL recebem o mesmo campo sem mudar o motor.
--
-- 5) O nível dos OUTROS: `perfis` só é legível pelo dono (RLS), então ele sai pelas
--    funções que já listam gente — `duelistas_online`, `meus_amigos` e
--    `buscar_jogador`. As duas últimas devolvem TABLE e mudar o tipo de retorno
--    exige DROP; os grants são refeitos iguais aos de antes (authenticated e
--    service_role).
--
-- Aplicar depois da 0090.

-- ------------------------------------------------------------------ 1) a coluna
alter table public.perfis
  add column if not exists xp integer not null default 0;

alter table public.perfis drop constraint if exists perfis_xp_check;
alter table public.perfis add constraint perfis_xp_check check (xp >= 0);

-- ------------------------------------------------------------------ 2) a trava
create or replace function public.travar_nivel()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if (new.nivel is distinct from old.nivel or new.xp is distinct from old.xp)
     and current_user in ('anon', 'authenticated')
     and not public.eh_admin() then
    raise exception 'o nivel e o xp so mudam pelo jogo';
  end if;
  return new;
end;
$$;

drop trigger if exists perfis_travar_nivel on public.perfis;
create trigger perfis_travar_nivel
  before update of nivel, xp on public.perfis
  for each row execute function public.travar_nivel();

-- ------------------------------------------------------------------ 3) a chave
alter table public.conteudo drop constraint if exists conteudo_chave_check;
alter table public.conteudo add constraint conteudo_chave_check check (
  chave = any (array['banlist', 'boosters', 'npcs', 'npc-base-meta', 'cardlists',
                     'npc-drops', 'npc-deck-ativo', 'npc-trilha', 'cardmaker-presets',
                     'mesa', 'mesa-monstros', 'eventos', 'receitas', 'campanhas',
                     'drops-campanha', 'niveis'])
  or chave ~ '^lista[a-z0-9-]{0,31}$'
  or chave ~ '^cena-[a-z0-9][a-z0-9-]{0,30}$');

-- ------------------------------------------------------------------ 4) a curva e a entrega
-- XP para ir do nível N ao N+1. A MESMA conta está em `custoDoNivel` (niveis.js).
-- Seis dígitos no máximo em cada termo: 999.999 + 999.999 × 998 ainda cabe em int.
create or replace function public.xp_para_subir(p_cfg jsonb, p_nivel int)
returns int
language sql
immutable
set search_path = public
as $$
  select greatest(1,
    coalesce(case when (p_cfg->>'xpBase') ~ '^[0-9]{1,6}$' then (p_cfg->>'xpBase')::int end, 100)
    + coalesce(case when (p_cfg->>'xpPasso') ~ '^[0-9]{1,6}$' then (p_cfg->>'xpPasso')::int end, 50)
      * greatest(coalesce(p_nivel, 1) - 1, 0));
$$;

-- A recompensa de UM nível: DP e cartas na carteira, itens pela entrega de sempre
-- (`entregar_item_bonus`: ícone, deck estrutural, sleeve…). Item que a pessoa já
-- tem volta null e é pulado, como no bônus de primeira vitória.
create or replace function public.entregar_recompensa_de_nivel(p_uid uuid, p_rec jsonb, p_boosters jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dp int := 0;
  v_cartas jsonb := '[]'::jsonb;
  v_itens jsonb := '[]'::jsonb;
  c record; it record; w jsonb; col jsonb; ent jsonb;
begin
  if p_uid is null or p_rec is null or jsonb_typeof(p_rec) <> 'object' then return null; end if;
  if coalesce(p_rec->>'dp', '') ~ '^[0-9]{1,6}$' then v_dp := least((p_rec->>'dp')::int, 100000); end if;

  select dados into w from public.carteiras where usuario_id = p_uid for update;
  if w is not null then
    col := coalesce(w->'collection', '{}'::jsonb);
    for c in select (e->>'id')::bigint as id,
                    least(greatest(coalesce(case when (e->>'qtd') ~ '^[0-9]{1,2}$' then (e->>'qtd')::int end, 1), 1), 3) as qtd
               from jsonb_array_elements(case when jsonb_typeof(p_rec->'cartas') = 'array'
                                              then p_rec->'cartas' else '[]'::jsonb end) e
              where (e->>'id') ~ '^[0-9]{1,12}$'
    loop
      col := jsonb_set(col, array[c.id::text],
                       to_jsonb(coalesce((col->>c.id::text)::int, 0) + c.qtd), true);
      v_cartas := v_cartas || jsonb_build_object('id', c.id, 'qtd', c.qtd,
                    'raridade', public.raridade_da_carta(p_boosters, c.id::text));
    end loop;
    w := w || jsonb_build_object('dp', coalesce((w->>'dp')::int, 0) + v_dp, 'collection', col);
    update public.carteiras set dados = w where usuario_id = p_uid;
  else
    -- Sem carteira não há onde creditar (não acontece: `premiar_vitoria` a cria
    -- antes). Dizer 0 é dizer a verdade sobre o que entrou.
    v_dp := 0;
  end if;

  -- Os itens DEPOIS da carteira: o estrutural credita as cartas dele nela.
  for it in select e->>'tipo' as tipo, e->>'id' as id
              from jsonb_array_elements(case when jsonb_typeof(p_rec->'itens') = 'array'
                                             then p_rec->'itens' else '[]'::jsonb end) e
  loop
    ent := public.entregar_item_bonus(p_uid, it.tipo, it.id);
    if ent is not null then v_itens := v_itens || ent; end if;
  end loop;

  return jsonb_build_object('dp', v_dp, 'cartas', v_cartas, 'itens', v_itens);
end;
$$;

-- Soma o XP e sobe quantos níveis ele pagar, entregando a recompensa de cada um.
-- 999 é o teto (o mesmo `perfis_nivel_check`); lá o XP para de acumular.
create or replace function public.ganhar_xp(p_uid uuid, p_xp int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cfg jsonb; boosters jsonb;
  v_ganho int; v_nivel int; v_xp bigint; v_custo int;
  antes jsonb; subiu jsonb := '[]'::jsonb; ent jsonb;
begin
  v_ganho := least(coalesce(p_xp, 0), 100000);
  if p_uid is null or v_ganho <= 0 then return null; end if;

  select dados into cfg from public.conteudo where chave = 'niveis';
  select dados into boosters from public.conteudo where chave = 'boosters';
  select p.nivel, p.xp into v_nivel, v_xp from public.perfis p where p.id = p_uid for update;
  if v_nivel is null then return null; end if;

  antes := jsonb_build_object('nivel', v_nivel, 'xp', v_xp, 'custo', public.xp_para_subir(cfg, v_nivel));
  v_xp := v_xp + v_ganho;

  while v_nivel < 999 loop
    v_custo := public.xp_para_subir(cfg, v_nivel);
    exit when v_xp < v_custo;
    v_xp := v_xp - v_custo;
    v_nivel := v_nivel + 1;
    ent := public.entregar_recompensa_de_nivel(p_uid, cfg -> 'recompensas' -> v_nivel::text, boosters);
    subiu := subiu || jsonb_build_object('nivel', v_nivel, 'recompensa', ent);
  end loop;
  if v_nivel >= 999 then v_xp := 0; end if;

  update public.perfis set nivel = v_nivel, xp = v_xp where id = p_uid;

  return jsonb_build_object(
    'ganho', v_ganho,
    'antes', antes,
    'depois', jsonb_build_object('nivel', v_nivel, 'xp', v_xp, 'custo', public.xp_para_subir(cfg, v_nivel)),
    'niveis', subiu);
end;
$$;

revoke all on function public.xp_para_subir(jsonb, int) from public, anon, authenticated;
revoke all on function public.entregar_recompensa_de_nivel(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.ganhar_xp(uuid, int) from public, anon, authenticated;
grant execute on function public.xp_para_subir(jsonb, int) to service_role;
grant execute on function public.entregar_recompensa_de_nivel(uuid, jsonb, jsonb) to service_role;
grant execute on function public.ganhar_xp(uuid, int) to service_role;

-- O corpo de produção (lido com pg_get_functiondef em 21/12/2026) + o bloco do XP,
-- marcado com [0091]. Nada mais mudou.
create or replace function public.premiar_vitoria(p_duelo uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  uid uuid := auth.uid();
  d record; w jsonb; npcs jsonb; npc jsonb;
  premio int; assinatura bigint; col jsonb;
  cfg jsonb; doNpc jsonb; escolhidoCfg jsonb; pool jsonb; qtd int; i int; escolhida bigint;
  sorteadas jsonb := '[]'::jsonb;
  drops jsonb := '[]'::jsonb;
  nova boolean;
  boosters jsonb;
  pesos jsonb := '{"UR": 4, "SR": 14, "R": 30, "N": 52}'::jsonb;
  baldes text[]; total int; sorteio numeric; r text; escolhido text; lista jsonb;
  chanceIcone int; faltando text[]; icone_id text; icone jsonb := null;
  bonus jsonb; primeira boolean := false; c record; it record;
  itens jsonb := '[]'::jsonb; entregue jsonb;
  ganho_xp jsonb; xp_ganho int; cfg_niveis jsonb; -- [0091]
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  select * into d from public.duelos
   where id = p_duelo and usuario_id = uid for update;

  if d is null then raise exception 'duelo nao encontrado'; end if;
  if d.premiado_em is not null then raise exception 'este duelo ja foi premiado'; end if;
  -- Duelo de ARENA so' o servidor premia (`arena_encerrar_duelo`, 0063).
  if d.modo = 'arena' and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'duelo da arena: quem premia e o servidor';
  end if;
  -- Adversario de EVENTO (0065) so paga no duelo do evento, provado pela arena.
  if public.npc_do_evento(d.npc) is not null and not (d.origem = 'mesa' and d.modo = 'arena') then
    raise exception 'adversario do evento: so paga no duelo do evento';
  end if;
  if now() - d.iniciado_em < interval '30 seconds' then
    raise exception 'duelo curto demais para ter sido jogado';
  end if;

  select dados into npcs from public.conteudo where chave = 'npcs';
  if npcs is not null then
    if jsonb_typeof(npcs) = 'array' then
      select value into npc from jsonb_array_elements(npcs)
        where value->>'id' = d.npc limit 1;
    else
      npc := npcs -> d.npc;
    end if;
  end if;

  -- O REGISTRO vence; sem ele, o `#reward`/`#signature` do DECK ENFRENTADO
  -- (o que o editor grava e a tela mostra); sem os dois, o padrao (0062).
  premio := greatest(0, coalesce((npc->>'rewardDp')::int,
                                 public.meta_num_do_ydk(public.ydk_do_deck_npc(d.npc, d.deck_npc), 'reward'),
                                 (public.eco_const()->>'win_reward')::int));
  assinatura := coalesce(nullif(npc->>'signatureId', '')::bigint,
                         public.meta_num_do_ydk(public.ydk_do_deck_npc(d.npc, d.deck_npc), 'signature'));

  select dados into cfg from public.conteudo where chave = 'npc-drops';
  doNpc := cfg -> d.npc;

  if d.deck_npc is not null
     and coalesce(doNpc -> 'decks', '{}'::jsonb) ? d.deck_npc then
    escolhidoCfg := doNpc -> 'decks' -> d.deck_npc;
  else
    escolhidoCfg := doNpc;
  end if;

  -- Os boosters saem daqui de cima porque o BÔNUS também precisa deles para
  -- dizer a raridade de cada carta na tela de fim de duelo.
  select dados into boosters from public.conteudo where chave = 'boosters';

  pool := escolhidoCfg -> 'pool';
  qtd := least(greatest(coalesce((escolhidoCfg ->> 'quantidade')::int, 0), 0), 20);

  if jsonb_typeof(pool) = 'array' then
    pool := jsonb_build_object('N', pool);
  end if;

  select array_agg(k order by k) into baldes
    from jsonb_object_keys(coalesce(pool, '{}'::jsonb)) k
   where pesos ? k and jsonb_array_length(pool -> k) > 0;

  w := public.carteira_minha();
  col := coalesce(w->'collection', '{}'::jsonb);

  if baldes is not null and array_length(baldes, 1) > 0 and qtd > 0 then
    select sum((pesos->>k)::int) into total from unnest(baldes) k;
    for i in 1..qtd loop
      sorteio := random() * total;
      escolhido := baldes[array_length(baldes, 1)];
      foreach r in array baldes loop
        sorteio := sorteio - (pesos->>r)::int;
        if sorteio <= 0 then escolhido := r; exit; end if;
      end loop;
      lista := pool -> escolhido;
      escolhida := nullif(lista ->> floor(random() * jsonb_array_length(lista))::int, '')::bigint;
      if escolhida is not null then
        nova := coalesce((col->>escolhida::text)::int, 0) = 0;
        col := jsonb_set(col, array[escolhida::text],
                         to_jsonb(coalesce((col->>escolhida::text)::int, 0) + 1), true);
        sorteadas := sorteadas || to_jsonb(escolhida);
        drops := drops || jsonb_build_object('id', escolhida,
                                             'raridade', escolhido,
                                             'nova', nova);
      end if;
    end loop;
  elsif assinatura is not null then
    nova := coalesce((col->>assinatura::text)::int, 0) = 0;
    col := jsonb_set(col, array[assinatura::text],
                     to_jsonb(coalesce((col->>assinatura::text)::int, 0) + 1), true);
    sorteadas := jsonb_build_array(assinatura);
    drops := jsonb_build_array(
               jsonb_build_object('id', assinatura,
                                  'raridade', public.raridade_da_carta(boosters, assinatura::text),
                                  'nova', nova));
  end if;

  chanceIcone := least(greatest(coalesce((escolhidoCfg ->> 'chanceIcone')::int, 0), 0), 100);

  if chanceIcone > 0 then
    select array_agg(x.id order by x.id) into faltando
      from jsonb_array_elements_text(coalesce(escolhidoCfg -> 'icones', '[]'::jsonb)) as t(id)
      join public.icones x on x.id = t.id
     where not x.gratuito
       and not exists (select 1 from public.icones_do_jogador j
                        where j.icone_id = x.id and j.usuario_id = uid);

    if faltando is not null and array_length(faltando, 1) > 0
       and random() * 100 < chanceIcone then
      icone_id := faltando[1 + floor(random() * array_length(faltando, 1))::int];

      insert into public.icones_do_jogador (usuario_id, icone_id)
      values (uid, icone_id) on conflict do nothing;

      select jsonb_build_object('id', x.id, 'nome', x.nome,
                                'imagem', x.imagem, 'raridade', x.raridade)
        into icone
        from public.icones x where x.id = icone_id;
    end if;
  end if;

  -- ------------------------------------------------- BÔNUS DE PRIMEIRA VITÓRIA
  -- "É a primeira" = não existe outro duelo MEU contra este NPC e este DECK já
  -- premiado. `is not distinct from` porque `deck_npc` pode ser nulo, e
  -- `null = null` seria falso — o bônus sairia toda vitória.
  bonus := escolhidoCfg -> 'bonus';
  if bonus is not null and jsonb_typeof(bonus) = 'object' then
    primeira := not exists (
      select 1 from public.duelos x
       where x.usuario_id = uid
         and x.npc = d.npc
         and x.deck_npc is not distinct from d.deck_npc
         and x.premiado_em is not null
         and x.id <> d.id);
  end if;

  if primeira then
    for c in select (e->>'id')::bigint as id,
                    least(greatest(coalesce((e->>'qtd')::int, 1), 1), 3) as qtd
               from jsonb_array_elements(coalesce(bonus -> 'cartas', '[]'::jsonb)) e
              where (e->>'id') ~ '^[0-9]+$'
    loop
      nova := coalesce((col->>c.id::text)::int, 0) = 0;
      col := jsonb_set(col, array[c.id::text],
                       to_jsonb(coalesce((col->>c.id::text)::int, 0) + c.qtd), true);
      -- Uma entrada por CÓPIA: a tela revela carta a carta, e duas cópias têm de
      -- virar duas viradas. O selo de "nova" só vale para a primeira delas.
      for i in 1..c.qtd loop
        sorteadas := sorteadas || to_jsonb(c.id);
        drops := drops || jsonb_build_object(
          'id', c.id,
          'raridade', public.raridade_da_carta(boosters, c.id::text),
          'nova', nova and i = 1,
          'bonus', true);
      end loop;
    end loop;
  end if;

  w := w || jsonb_build_object('dp', (w->>'dp')::int + premio)
         || jsonb_build_object('collection', col);

  update public.carteiras set dados = w where usuario_id = uid;
  update public.duelos set premiado_em = now() where id = p_duelo;

  -- Os ITENS vêm DEPOIS da gravação da carteira: a entrega de um estrutural
  -- credita as cartas dele na mesma carteira, por conta própria. Fazendo antes,
  -- o `update` acima apagaria o que ela creditou.
  if primeira then
    for it in select e->>'tipo' as tipo, e->>'id' as id
                from jsonb_array_elements(coalesce(bonus -> 'itens', '[]'::jsonb)) e
    loop
      -- UMA entrega, todos os tipos (0052). Item repetido volta null
      -- e e pulado em silencio: vitoria nenhuma e negada por causa de
      -- um premio que a pessoa ja tinha.
      entregue := public.entregar_item_bonus(uid, it.tipo, it.id);
      if entregue is not null then itens := itens || entregue; end if;
    end loop;

    w := public.carteira_minha();
  end if;

  -- [0091] início — o XP da vitória: o `#xp` do deck enfrentado; sem ele, o
  -- `xpPadrao` de `conteudo/niveis`; sem os dois, nada. `#xp 0` é "este deck não
  -- dá XP" (o coalesce só pula o NULO). Vem por ÚLTIMO porque a recompensa do
  -- nível credita na carteira que acabou de ser gravada.
  select dados into cfg_niveis from public.conteudo where chave = 'niveis';
  xp_ganho := least(greatest(coalesce(
                public.meta_num_do_ydk(public.ydk_do_deck_npc(d.npc, d.deck_npc), 'xp'),
                case when (cfg_niveis->>'xpPadrao') ~ '^[0-9]{1,6}$' then (cfg_niveis->>'xpPadrao')::bigint end,
                0), 0), 100000)::int;
  ganho_xp := public.ganhar_xp(uid, xp_ganho);
  if jsonb_array_length(coalesce(ganho_xp->'niveis', '[]'::jsonb)) > 0 then
    w := public.carteira_minha();
  end if;
  -- [0091] fim

  return jsonb_build_object('premio', premio,
                            'carta', sorteadas->0,
                            'cartas', sorteadas,
                            'drops', drops,
                            'icone', icone,
                            'bonus', primeira,
                            'bonusItens', itens,
                            'carteira', w,
                            'xp', ganho_xp); -- [0091]
end;
$function$;

-- ------------------------------------------------------------------ 5) o nível dos outros
-- `duelistas_online` devolve jsonb: o nível é só mais um campo (corpo de produção
-- + `p.nivel` na base e `'nivel'` no item, marcados [0091]).
create or replace function public.duelistas_online(p_filtro text default 'livre', p_busca text default null,
                                                   p_limite integer default 5, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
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
           p.nivel, -- [0091]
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
               'nivel', g.nivel, -- [0091]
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

-- `meus_amigos` e `buscar_jogador`: o mesmo corpo, com `nivel` no fim da tabela.
drop function if exists public.meus_amigos();
create function public.meus_amigos()
returns table(id uuid, usuario text, etiqueta integer, direcao text, desde timestamp with time zone,
              online boolean, icone_id text, visto_em timestamp with time zone, nivel smallint)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.usuario, p.etiqueta,
         case when a.estado = 'aceito' then 'amigo'
              when a.de = auth.uid()   then 'enviado'
              else 'recebido' end as direcao,
         a.atualizado_em,
         (p.visto_em > now() - public.janela_online()) as online,
         p.icone_id,
         p.visto_em,
         p.nivel
    from public.amizades a
    join public.perfis p
      on p.id = case when a.de = auth.uid() then a.para else a.de end
   where (a.de = auth.uid() or a.para = auth.uid())
     and a.estado in ('aceito', 'pendente')
     -- Amizade aceita tem DUAS linhas (ida e volta); sem isto o amigo apareceria
     -- duas vezes na lista.
     and (a.estado <> 'aceito' or a.de = auth.uid())
   -- Pedido recebido primeiro (tem prazo), depois quem esta' ONLINE, depois o
   -- nome. A ordem e' do banco porque as duas telas que leem isto — a home e o
   -- Multiplayer — precisam concordar sobre quem aparece no topo.
   order by (a.estado = 'pendente' and a.para = auth.uid()) desc,
            (p.visto_em > now() - public.janela_online()) desc,
            p.usuario;
$$;

drop function if exists public.buscar_jogador(text);
create function public.buscar_jogador(p_termo text)
returns table(id uuid, usuario text, etiqueta integer, nivel smallint)
language sql
stable
security definer
set search_path = public
as $$
  select p.id, p.usuario, p.etiqueta, p.nivel
    from public.perfis p
   where p.id <> auth.uid()
     and char_length(trim(coalesce(p_termo, ''))) >= 2
     and (
       (trim(p_termo) ~ '^[0-9]+$' and p.etiqueta = trim(p_termo)::int)
       or p.usuario ilike trim(p_termo) || '%'
     )
   order by (p.usuario ilike trim(p_termo) || '%') desc, p.usuario
   limit 20;
$$;

revoke all on function public.meus_amigos() from public, anon;
revoke all on function public.buscar_jogador(text) from public, anon;
grant execute on function public.meus_amigos() to authenticated, service_role;
grant execute on function public.buscar_jogador(text) to authenticated, service_role;

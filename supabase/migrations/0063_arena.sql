-- ============================================================================
-- 0063 — A ARENA: o motor no servidor monta o duelo e grava o desfecho
--
-- F1 do SAIR-DO-EXE.md. Ate' aqui todo duelo rodava no motor da maquina de
-- quem joga, e o `/start` recebia do navegador TUDO o que define a partida: o
-- deck do jogador, o deck do adversario, o nivel dele, o campo e ate' o Lua das
-- cartas do Card Builder. Na maquina do jogador isso nao tinha consequencia —
-- o motor era dele. Numa arena publica seria deixar quem joga escolher o
-- proprio adversario.
--
-- Na arena (`duel-server --arena`) o `/start` recebe SO' o id do duelo, com o
-- token do jogador, e o servidor monta o resto LENDO DAQUI, com a chave de
-- servico que mora so' no host:
--
--   arena_montar_duelo(duelo, usuario)  — o que o motor precisa, e marca o
--                                         duelo como `arena`
--   arena_encerrar_duelo(duelo, resultado) — quem viu o LP zerar foi a arena;
--                                         e' ela quem grava e paga
--
-- E o navegador perde a palavra sobre duelo de arena: `encerrar_duelo` e
-- `premiar_vitoria` recusam esse duelo quando quem chama nao e' o servidor.
--
-- O QUE ISTO NAO FECHA, de proposito (SAIR-DO-EXE.md, F5): o Game Local (o
-- `.exe`) continua pagando a vitoria como sempre — a pagina diz "venci" e o
-- banco acredita (REGRAS-NO-SERVIDOR.md §2). A coluna `modo` e' o que torna
-- mensuravel quanto da economia passa por cada um, e decidivel um dia.
-- ============================================================================

-- ------------------------------------------------------------- duelos.modo
-- Quem marca `arena` e' SO' a arena (`arena_montar_duelo`, papel de servico):
-- o navegador nunca escolhe o modo, e por isso nao consegue tirar um duelo da
-- arena para voltar a dizer "venci". O jogador nem escreve em `duelos` — a
-- unica policy e' de LEITURA (`duelos_ler_proprio`).
alter table public.duelos
  add column if not exists modo text not null default 'local'
    check (modo in ('local', 'arena'));

comment on column public.duelos.modo is
  'local = o motor rodou na maquina do jogador e o desfecho veio da pagina; '
  'arena = o motor rodou no servidor (duel-server --arena), que gravou o desfecho. '
  'So'' a arena marca `arena` (arena_montar_duelo).';

-- ------------------------------------------------------ cartas_custom.motor
-- O que o MOTOR precisa de uma carta do Card Builder — `type`, `level`,
-- `attribute`, `race`, `atk`, `def` — sai de `dadosDoMotor` (web/js/cardbuilder.js),
-- que traduz o documento do editor (tipo, subtipo, "tratado como Normal"...)
-- para os bits do motor. Ate' aqui quem fazia essa conta era a PAGINA do
-- duelo, a cada `/start`.
--
-- A arena nao tem a pagina. Refazer a conta em C# ou em SQL seria uma segunda
-- implementacao da mesma regra — e ela divergiria calada na primeira peca nova
-- do builder (a Fusao ja' saiu uma vez como "type 4", lida como Armadilha).
-- Entao a conta passa a ser GRAVADA, como o `lua` ja' e': um derivado que o
-- editor regenera a cada salvar (`cardbuilderbanco.js`). Sem `motor`, a arena
-- recusa o duelo dizendo qual carta abrir e salvar de novo.
alter table public.cartas_custom add column if not exists motor jsonb;

comment on column public.cartas_custom.motor is
  'Derivado de `dados` por dadosDoMotor (web/js/cardbuilder.js), gravado junto do `lua` a cada salvar. '
  'E'' o que a arena manda ao motor; nunca editar a mao.';

-- As 11 cartas que ja' existiam, com o MESMO `dadosDoMotor` rodado sobre os
-- `dados` delas em 10/12/2026. A trava em `atualizado_em` impede gravar a conta
-- de uma versao velha: carta editada depois disso fica sem `motor` ate' ser
-- salva de novo, e a arena diz isso — nunca roda com numeros de outra versao.
update public.cartas_custom set motor = '{"id":950000001,"alias":0,"setcode":0,"type":33,"level":7,"attribute":16,"race":8192,"atk":2500,"def":1500}'::jsonb
 where id = 950000001 and motor is null and atualizado_em = '2026-09-14T03:29:43.43146+00:00';
update public.cartas_custom set motor = '{"id":950000002,"alias":0,"setcode":0,"type":131076,"level":0,"attribute":0,"race":0,"atk":0,"def":0}'::jsonb
 where id = 950000002 and motor is null and atualizado_em = '2026-09-26T18:46:38.153721+00:00';
update public.cartas_custom set motor = '{"id":950000003,"alias":0,"setcode":0,"type":49,"level":7,"attribute":1,"race":1,"atk":2400,"def":1400}'::jsonb
 where id = 950000003 and motor is null and atualizado_em = '2026-09-26T18:46:38.153721+00:00';
update public.cartas_custom set motor = '{"id":950000004,"alias":0,"setcode":0,"type":131076,"level":0,"attribute":0,"race":0,"atk":0,"def":0}'::jsonb
 where id = 950000004 and motor is null and atualizado_em = '2026-09-28T04:01:15.885372+00:00';
update public.cartas_custom set motor = '{"id":950000005,"alias":0,"setcode":0,"type":33,"level":7,"attribute":32,"race":2,"atk":2500,"def":2100}'::jsonb
 where id = 950000005 and motor is null and atualizado_em = '2026-09-25T04:17:07.498167+00:00';
update public.cartas_custom set motor = '{"id":950000006,"alias":0,"setcode":0,"type":4,"level":0,"attribute":0,"race":0,"atk":0,"def":0}'::jsonb
 where id = 950000006 and motor is null and atualizado_em = '2026-09-24T04:57:45.028285+00:00';
update public.cartas_custom set motor = '{"id":950000008,"alias":0,"setcode":0,"type":33,"level":4,"attribute":32,"race":8192,"atk":1100,"def":500}'::jsonb
 where id = 950000008 and motor is null and atualizado_em = '2026-09-26T18:24:15.324803+00:00';
update public.cartas_custom set motor = '{"id":950000009,"alias":0,"setcode":0,"type":17,"level":5,"attribute":32,"race":8192,"atk":1600,"def":1100}'::jsonb
 where id = 950000009 and motor is null and atualizado_em = '2026-09-26T18:03:57.375196+00:00';
update public.cartas_custom set motor = '{"id":950000011,"alias":0,"setcode":0,"type":113,"level":9,"attribute":32,"race":8192,"atk":2900,"def":1100}'::jsonb
 where id = 950000011 and motor is null and atualizado_em = '2026-09-27T04:01:16.00341+00:00';
update public.cartas_custom set motor = '{"id":950000012,"alias":0,"setcode":0,"type":17,"level":7,"attribute":32,"race":8,"atk":2300,"def":2000}'::jsonb
 where id = 950000012 and motor is null and atualizado_em = '2026-09-27T05:20:48.407773+00:00';
update public.cartas_custom set motor = '{"id":950000013,"alias":0,"setcode":0,"type":17,"level":8,"attribute":1,"race":2048,"atk":2500,"def":2500}'::jsonb
 where id = 950000013 and motor is null and atualizado_em = '2026-09-28T20:52:33.164829+00:00';

-- ------------------------------------------------------ arena_montar_duelo
/**
 * Tudo o que o motor precisa para abrir um duelo, lido do banco — e nada
 * vindo do navegador alem do id. Marca o duelo como `arena`.
 *
 * `p_usuario` e' o `sub` do token que a arena CONFERIU (ES256, JWKS). Duelo de
 * outra conta e' recusado: sem isso, quem soubesse o id de um duelo alheio o
 * jogaria no lugar do dono.
 *
 * De onde vem cada peca (SAIR-DO-EXE.md §4):
 *   o deck do jogador  -> `decks_jogador` pelo `duelos.deck` (o slug), ja'
 *                         validado por `salvar_deck` — e a banlist conferida
 *                         de novo aqui, porque `iniciar_duelo` conferiu as
 *                         cartas que o NAVEGADOR mandou, nao as salvas;
 *   o deck do NPC      -> `ydk_do_deck_npc`, a MESMA busca do premio (0062);
 *   o nivel e o campo  -> o registro do NPC (`conteudo/npcs`, ou o overlay dos
 *                         fixos, `npc-base-meta`) e o tabuleiro dele. O
 *                         tabuleiro ATIVO do navegador nao entra: na arena ele
 *                         seria uma magia de campo de graca, escolhida por
 *                         quem joga;
 *   o Card Builder     -> `cartas_custom`, onde so' admin escreve (`motor` e
 *                         `lua`, os dois derivados que o editor grava).
 *
 * Um duelo ja' marcado `arena` e' recusado: se o processo da arena caiu no
 * meio da partida, o caminho e' comecar outro (`iniciar_duelo` abandona este),
 * nunca rejogar o mesmo registro.
 *
 * A mao inicial escolhida (Testar Duelo) nao existe aqui: o Testar Duelo nao
 * registra duelo, e duelo registrado e' duelo que paga.
 */
create or replace function public.arena_montar_duelo(p_duelo uuid, p_usuario uuid)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare
  d record;
  npcs jsonb; npc jsonb; base jsonb;
  ydk_jog text; ydk_npc text; nivel text; tab text; campo bigint;
  probs text[] := '{}';
  ids bigint[]; faltam bigint[]; cartas jsonb;
begin
  -- A trava de verdade e' o GRANT (so' `service_role`). Esta e' a segunda: o
  -- Supabase concede EXECUTE em funcao nova a `anon`/`authenticated` por padrao
  -- (ver 0013), e um `grant` esquecido numa migration futura abriria a porta.
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'so o servidor da arena monta duelo';
  end if;

  select * into d from public.duelos where id = p_duelo for update;
  if d is null then raise exception 'duelo nao encontrado'; end if;
  if d.usuario_id is distinct from p_usuario then
    raise exception 'este duelo e de outra conta';
  end if;
  if d.resultado is not null then
    raise exception 'este duelo ja foi encerrado (%)', d.resultado;
  end if;
  if d.modo = 'arena' then
    raise exception 'este duelo ja esta numa arena — comece outro';
  end if;
  if d.npc is null then raise exception 'duelo sem adversario'; end if;
  if nullif(btrim(coalesce(d.deck, '')), '') is null then
    raise exception 'o duelo nao diz qual deck seu — na arena so vale deck salvo na conta';
  end if;

  select x.ydk into ydk_jog from public.decks_jogador x
   where x.usuario_id = d.usuario_id and x.nome = d.deck;
  if ydk_jog is null then
    raise exception 'o deck "%" nao esta salvo na sua conta', d.deck;
  end if;

  -- Admin passa, como em `iniciar_duelo`: ele grava deck que quebra a banlist
  -- de proposito (`p_livre`, 0024). `eh_admin()` nao serve aqui — ela le
  -- `auth.uid()`, e quem chama e' o servidor, nao o jogador.
  if not coalesce((select p.admin from public.perfis p where p.id = d.usuario_id), false) then
    probs := public.problemas_do_ydk(ydk_jog);
    if array_length(probs, 1) > 0 then
      raise exception 'este deck nao pode duelar: %; ajuste-o no Deck Builder',
                      array_to_string(probs[1:5], '; ');
    end if;
  end if;

  ydk_npc := public.ydk_do_deck_npc(d.npc, d.deck_npc);
  if ydk_npc is null then
    raise exception 'o deck do adversario (%) nao foi encontrado', coalesce(d.deck_npc, 'ativo');
  end if;

  -- O registro do NPC: customizado no array `conteudo/npcs`; os tres fixos no
  -- overlay `npc-base-meta` (eles sao `const` no front e nao estao no array).
  select c.dados into npcs from public.conteudo c where c.chave = 'npcs';
  if jsonb_typeof(npcs) = 'array' then
    select value into npc from jsonb_array_elements(npcs) where value->>'id' = d.npc limit 1;
  elsif jsonb_typeof(npcs) = 'object' then
    npc := npcs -> d.npc;
  end if;
  select c.dados -> d.npc into base from public.conteudo c where c.chave = 'npc-base-meta';

  -- A MESMA regra de `npcLevel` (web/js/npcs.js): so' 'avancado' le a mao.
  nivel := case when coalesce(npc->>'level', base->>'level') = 'avancado'
                then 'avancado' else 'iniciante' end;

  tab := nullif(btrim(coalesce(npc->>'board', base->>'board', '')), '');
  if tab is not null then
    select case when jsonb_typeof(t.dados->'fieldSpell') = 'number'
                then (t.dados->>'fieldSpell')::bigint end
      into campo from public.tabuleiros t where t.nome = tab;
  end if;

  -- As cartas do Card Builder dos DOIS decks (main e Extra; o side nao vai ao
  -- duelo). Faltando `motor` ou a carta, recusa: sem os dados, o motor a
  -- trataria como carta inexistente e ela ficaria muda a partida inteira — a
  -- mesma recusa que `cartasCustomDoDuelo` faz na pagina.
  select array_agg(distinct y.id) into ids
    from (select * from public.ydk_por_secao(ydk_jog)
          union all
          select * from public.ydk_por_secao(ydk_npc)) y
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

  update public.duelos set modo = 'arena' where id = p_duelo;

  return jsonb_build_object(
    'npc',      d.npc,
    'deck',     ydk_jog,
    'deck_npc', ydk_npc,
    'nivel',    nivel,
    'campo',    campo,
    'cartas',   coalesce(cartas, '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------- arena_encerrar_duelo
/**
 * O desfecho de um duelo de arena, gravado por quem o viu: a arena. Se for
 * vitoria, paga pelo caminho de sempre — `premiar_vitoria`, com todas as travas
 * dele (uma vez por duelo, minimo de 30s, premio do registro/deck).
 *
 * `premiar_vitoria` e `carteira_minha` leem `auth.uid()`, e aqui quem chama e'
 * o servidor, que nao e' ninguem. Reescrever as ~200 linhas do premio para
 * receber o usuario como parametro foi exatamente como a 0033 desfez a 0031
 * sem erro nenhum. Em vez disso o `sub` e' posto no MESMO lugar de onde
 * `auth.uid()` o le (`request.jwt.claim.sub`, o primeiro do `coalesce` dela),
 * so' nesta transacao — e so' aqui, numa funcao que so' o servidor executa.
 *
 * Idempotente: duelo ja' encerrado devolve o que ficou gravado.
 */
create or replace function public.arena_encerrar_duelo(p_duelo uuid, p_resultado text)
returns jsonb language plpgsql security definer
set search_path = public as $$
declare d record; premio jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'so o servidor da arena encerra duelo de arena';
  end if;
  if p_resultado not in ('vitoria', 'derrota', 'empate', 'abandonado') then
    raise exception 'resultado invalido: %', p_resultado;
  end if;

  select * into d from public.duelos where id = p_duelo for update;
  if d is null then raise exception 'duelo nao encontrado'; end if;
  if d.modo <> 'arena' then raise exception 'este duelo nao e de arena'; end if;

  if d.resultado is not null then
    return jsonb_build_object('ok', true, 'ja_estava', true, 'resultado', d.resultado);
  end if;

  update public.duelos
     set resultado = p_resultado, encerrado_em = now()
   where id = p_duelo;

  if p_resultado = 'vitoria' then
    perform set_config('request.jwt.claim.sub', d.usuario_id::text, true);
    begin
      premio := public.premiar_vitoria(p_duelo);
    exception when others then
      -- O desfecho fica gravado mesmo com o premio recusado (o mesmo criterio
      -- de `encerrar_duelo`: o dado permanente vale mais que o efeito colateral).
      return jsonb_build_object('ok', true, 'resultado', p_resultado,
                                'premio_recusado', SQLERRM);
    end;
  end if;

  return jsonb_build_object('ok', true, 'resultado', p_resultado, 'premio', premio);
end;
$$;

revoke all on function public.arena_montar_duelo(uuid, uuid)   from public, anon, authenticated;
revoke all on function public.arena_encerrar_duelo(uuid, text) from public, anon, authenticated;
grant execute on function public.arena_montar_duelo(uuid, uuid)   to service_role;
grant execute on function public.arena_encerrar_duelo(uuid, text) to service_role;

-- ------------------------------- o navegador perde a palavra no duelo de arena
-- Por SUBSTITUICAO DE TEXTO sobre a definicao viva, como a 0053 e a 0062: as
-- duas funcoes mudam em tres linhas cada, e reescreve-las inteiras e' a chance
-- de desfazer outra coisa sem querer. Trecho nao encontrado = a migration
-- FALHA inteira.
do $migra$
declare fonte text; velho text; novo text;
begin
  -- encerrar_duelo: o desfecho de um duelo de arena nao vem da pagina. A
  -- saida "ja estava" continua vindo ANTES: a pagina que perguntar depois da
  -- arena recebe o que a arena gravou.
  select pg_get_functiondef(p.oid) into fonte
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'encerrar_duelo';

  velho := E'  if d.resultado is not null then\n'
        || E'    return jsonb_build_object(''ok'', true, ''ja_estava'', true, ''resultado'', d.resultado);\n'
        || E'  end if;\n';
  novo := velho
       || E'\n'
       || E'  -- Duelo de ARENA: quem viu o fim foi o servidor, e e'' ele quem grava\n'
       || E'  -- (`arena_encerrar_duelo`, 0063). Aceitar daqui seria a pagina dizendo\n'
       || E'  -- "venci" outra vez.\n'
       || E'  if d.modo = ''arena'' then\n'
       || E'    raise exception ''duelo da arena: o desfecho e gravado pelo servidor'';\n'
       || E'  end if;\n';

  if position(velho in fonte) = 0 then
    raise exception 'nao achei o "ja_estava" em encerrar_duelo — a funcao mudou; refaca a mao';
  end if;
  execute replace(fonte, velho, novo);

  -- premiar_vitoria: ela e' executavel pelo jogador DIRETO (`/rpc/premiar_vitoria`),
  -- sem passar por `encerrar_duelo`. Sem esta trava, a porta fechada acima
  -- continuaria aberta uma funcao ao lado.
  select pg_get_functiondef(p.oid) into fonte
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'premiar_vitoria';

  velho := E'  if d.premiado_em is not null then raise exception ''este duelo ja foi premiado''; end if;\n';
  novo := velho
       || E'  -- Duelo de ARENA so'' o servidor premia (`arena_encerrar_duelo`, 0063).\n'
       || E'  if d.modo = ''arena'' and coalesce(auth.role(), '''') <> ''service_role'' then\n'
       || E'    raise exception ''duelo da arena: quem premia e o servidor'';\n'
       || E'  end if;\n';

  if position(velho in fonte) = 0 then
    raise exception 'nao achei a trava "ja foi premiado" em premiar_vitoria — a funcao mudou; refaca a mao';
  end if;
  execute replace(fonte, velho, novo);
end
$migra$;

-- Conferir depois de aplicar:
--   select prosrc like '%arena%' from pg_proc where proname in ('encerrar_duelo','premiar_vitoria');
--   select count(*) filter (where motor is null) from public.cartas_custom;   -- 0
--   select proname, has_function_privilege('authenticated', oid, 'execute')
--     from pg_proc where proname like 'arena_%';                              -- f, f

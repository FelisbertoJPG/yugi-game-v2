-- 0065: a MESA DO MESTRE online, fase M0 (MESA-ONLINE.md; as decisões do dono na §12).
--
-- O cliente não decide nada que valha alguma coisa: dado, sorteio, mapa, névoa,
-- stamina, prêmio, quem caiu e quem resgatou são deste banco (e a luta, da Edge
-- Function `mesa-luta`, que só grava por `mesa_luta_gravar`). Toda tabela tem RLS e
-- nenhuma escrita pela API: só as funções `security definer` daqui escrevem.
--
-- APLICAR À MÃO no SQL Editor (o apply pelo MCP é barrado). Ordem:
--   1. esta migration;  2. a 0066 (os monstros e as áreas, gerada);
--   3. os mapas: `tools/mesa-autoria/bosque-1.sql` (SEGREDO, fora do git);
--   4. os blocos de PROVA do fim deste arquivo, um por vez (cada um desfaz tudo).
--
-- Convenções (§5): toda função que muda algo recebe `p_seq`; recusa de porta não é
-- exceção, é `{ok: false, motivo, estado}`. Exceção é erro de programa ou de login.

-- ============================================================== as tabelas
create table if not exists public.mesa_mapas (
  edicao       text not null,
  area         smallint not null check (area between 0 and 99),
  larg         smallint not null check (larg between 3 and 60),
  alt          smallint not null check (alt between 1 and 60),
  inicio       smallint not null,
  saida        smallint not null,
  casas        jsonb not null,             -- [terreno, tipo, id] por casa
  semente      bigint,                     -- só para reproduzir; o mapa é a verdade
  hash         text not null default '',   -- calculado pelo gatilho (mesa_hash_mapa)
  publicado_em timestamptz not null default now(),
  primary key (edicao, area)
);
comment on table public.mesa_mapas is
  'SEGREDO: a API nao le (so admin). Mapa novo e edicao nova: os indices de casa de vistas/limpas/pos/corpos apontariam para outra casa (MESA-ONLINE.md §3).';

create table if not exists public.mesa_campanhas (
  id           uuid primary key default gen_random_uuid(),
  usuario_id   uuid not null references auth.users(id) on delete cascade,
  edicao       text not null,
  heroi        jsonb not null,               -- o retrato do sorteio: id, nome, raca, attr, nv, atk, def, rar, max
  hp           smallint not null,
  stamina      smallint not null,
  stamina_em   timestamptz not null default now(),
  fichas       int not null default 0 check (fichas >= 0),
  itens        jsonb not null default '{}'::jsonb,   -- {pocao, vigor, reviver}
  bencao       smallint not null default 0,
  decks        jsonb not null default '{}'::jsonb,   -- decks do evento: {insetos: 1}
  area         smallint not null default 0,
  liberadas    smallint not null default 1,
  encontro     jsonb,                        -- {tipo:'luta', luta_id} | {tipo:'chefe', duelo_id?}
  seq          int not null default 0,
  ultima       jsonb,
  ultima_hash  text,
  ultima_em    timestamptz,
  iniciada_em  timestamptz not null default now(),
  encerrada_em timestamptz,
  motivo_fim   text
);
create unique index if not exists mesa_campanhas_uma_ativa on public.mesa_campanhas (usuario_id) where encerrada_em is null;

create table if not exists public.mesa_progresso (
  campanha_id   uuid not null references public.mesa_campanhas(id) on delete cascade,
  area          smallint not null,
  pos           smallint not null,
  anterior      smallint not null,
  fogueira      smallint not null,
  vistas        smallint[] not null default '{}',
  limpas        smallint[] not null default '{}',
  pergaminho    boolean not null default false,
  chave         boolean not null default false,
  chefe         boolean not null default false,
  atualizado_em timestamptz not null default now(),
  primary key (campanha_id, area)
);

create table if not exists public.mesa_lutas (
  id            uuid primary key default gen_random_uuid(),
  campanha_id   uuid not null references public.mesa_campanhas(id) on delete cascade,
  area          smallint not null,
  casa          smallint not null,
  monstro_id    bigint not null,
  mimico        boolean not null default false,
  inicio        jsonb not null,      -- o retrato da largada: heroi, monstro, cfg
  estado        jsonb,               -- o estado do módulo (web/js/mesa/luta.js); null = não abriu
  regras_versao text,
  aberta_em     timestamptz not null default now(),
  fechada_em    timestamptz,
  desfecho      text check (desfecho in ('vitoria', 'derrota', 'fuga', 'abandono')),
  premio        jsonb
);
create unique index if not exists mesa_lutas_uma_aberta on public.mesa_lutas (campanha_id) where fechada_em is null;

-- O rastro de cada jogada. PERMANENTE (D8): nada de limpeza nem pg_cron.
create table if not exists public.mesa_lances (
  luta_id  uuid not null references public.mesa_lutas(id) on delete cascade,
  seq      int not null,
  comandos text[] not null,
  dados    smallint[] not null default '{}',
  turnos   jsonb,
  em       timestamptz not null default now(),
  primary key (luta_id, seq)
);

create table if not exists public.mesa_corpos (
  id               uuid primary key default gen_random_uuid(),
  campanha_id      uuid not null references public.mesa_campanhas(id) on delete cascade,
  usuario_id       uuid not null,
  edicao           text not null,
  area             smallint not null,
  casa             smallint not null,          -- onde caiu (a casa do monstro)
  anterior         smallint not null,          -- de onde veio: é onde levanta (§6.2)
  luta_id          uuid references public.mesa_lutas(id) on delete set null,
  caiu_em          timestamptz not null default now(),
  acorda_em        timestamptz not null,
  carregador       uuid references public.mesa_campanhas(id) on delete set null,
  carregado_em     timestamptz,
  passos_carregado int not null default 0,
  pegadas          int not null default 0,
  fim              text check (fim in ('reviveu', 'fogueira', 'acordou')),
  resgatador       uuid,
  fim_em           timestamptz,
  fim_casa         smallint
);
create unique index if not exists mesa_corpos_um_por_campanha on public.mesa_corpos (campanha_id) where fim is null;
create unique index if not exists mesa_corpos_um_por_carregador on public.mesa_corpos (carregador) where fim is null and carregador is not null;

-- [M0] Quem resgatou quem, nos DOIS modos (reviver e pegar para carregar). O desenho
-- contava só pelo `mesa_corpos.resgatador`, que nasce no fim do resgate; mas os
-- limites de D3 (o mesmo par a cada 7 dias, 5 por dia) e o vigor de D2 valem na
-- hora de PEGAR o corpo, antes de existir um fim. Permanente, como o resto.
create table if not exists public.mesa_resgates (
  id         bigserial primary key,
  resgatador uuid not null,
  caido      uuid not null,
  corpo_id   uuid not null references public.mesa_corpos(id) on delete cascade,
  modo       text not null check (modo in ('reviver', 'carregar')),
  em         timestamptz not null default now()
);
create index if not exists mesa_resgates_por_resgatador on public.mesa_resgates (resgatador, em);

-- O livro-razão do que entrou na CONTA. A chave é por conta e por casa da edição,
-- NUNCA por campanha: a campanha nova um dia não reabre a fazenda (§9.1).
create table if not exists public.mesa_extrato (
  usuario_id uuid not null,
  origem     text not null,                 -- luta:<edicao>:<area>:<casa>
  dp         int not null default 0,
  cartas     jsonb not null default '[]'::jsonb,
  em         timestamptz not null default now(),
  primary key (usuario_id, origem)
);

-- O duelo do chefe é um duelo de sempre, marcado (§4, §7).
alter table public.duelos add column if not exists origem text;
alter table public.duelos add column if not exists mesa_campanha uuid;
alter table public.duelos add column if not exists mesa_area smallint;

-- ============================================================== RLS
alter table public.mesa_mapas     enable row level security;
alter table public.mesa_campanhas enable row level security;
alter table public.mesa_progresso enable row level security;
alter table public.mesa_lutas     enable row level security;
alter table public.mesa_lances    enable row level security;
alter table public.mesa_corpos    enable row level security;
alter table public.mesa_resgates  enable row level security;
alter table public.mesa_extrato   enable row level security;

revoke all on public.mesa_mapas, public.mesa_campanhas, public.mesa_progresso, public.mesa_lutas,
              public.mesa_lances, public.mesa_corpos, public.mesa_resgates, public.mesa_extrato
  from anon, authenticated;
revoke all on sequence public.mesa_resgates_id_seq from anon, authenticated;
grant select on public.mesa_mapas, public.mesa_lances, public.mesa_extrato to authenticated;

drop policy if exists mesa_mapas_so_admin on public.mesa_mapas;
create policy mesa_mapas_so_admin on public.mesa_mapas for select to authenticated using (public.eh_admin());
drop policy if exists mesa_lances_do_dono on public.mesa_lances;
create policy mesa_lances_do_dono on public.mesa_lances for select to authenticated using (
  public.eh_admin() or exists (select 1 from public.mesa_lutas l join public.mesa_campanhas c on c.id = l.campanha_id
                               where l.id = mesa_lances.luta_id and c.usuario_id = auth.uid()));
drop policy if exists mesa_extrato_do_dono on public.mesa_extrato;
create policy mesa_extrato_do_dono on public.mesa_extrato for select to authenticated using (usuario_id = auth.uid() or public.eh_admin());

-- ============================================================== a lista de chaves
-- `conteudo` só aceita chaves de uma lista branca (`conteudo_chave_check`, última
-- versão na 0061). A Mesa grava duas chaves novas: `mesa` (a configuração viva, aqui
-- embaixo) e `mesa-monstros` (a 0066). Sem elas na lista, o insert é recusado e a
-- migration inteira volta (foi o que aconteceu na primeira tentativa, em 15/12/2026).
alter table public.conteudo drop constraint if exists conteudo_chave_check;

alter table public.conteudo add constraint conteudo_chave_check
  check (
    chave = any (array['banlist', 'boosters', 'npcs', 'npc-base-meta',
                       'cardlists', 'npc-drops', 'npc-deck-ativo', 'npc-trilha',
                       'cardmaker-presets', 'mesa', 'mesa-monstros'])
    or chave ~ '^lista[a-z0-9-]{0,31}$'
    or chave ~ '^cena-[a-z0-9][a-z0-9-]{0,30}$'
  );

-- ============================================================== conteudo/mesa
-- A configuração viva (§4): muda sem migration e sem Release. Os números do sorteio,
-- da vida por nível e da poção são os do protótipo (`CFG_DO_PROTOTIPO` em
-- web/js/mesa/batalha.js; `npm run mesa:check` avisa se divergirem). O loot é
-- PROVISÓRIO (D7: os baús dão poção de VIDA e poção de VIGOR). As `areas` vêm da 0066.
insert into public.conteudo (chave, dados) values ('mesa', $cfg${
  "edicao_atual": "bosque-1",
  "nova_campanha": { "ligada": false },
  "stamina": { "ligada": true, "max": 30, "recarga_min": 10, "passo": 1, "carregando": 2, "fuga": 2 },
  "vida_por_nivel": 5,
  "pocao_cura": 8,
  "inicio": { "pocao": 1, "reviver": 1 },
  "dp_por_inimigo": 25,
  "lutas_por_hora": 120,
  "fichas_luta": [1, 3], "fichas_mimico_extra": 3,
  "bau_PROVISORIO": [
    { "chance": 60, "item": "pocao" },
    { "chance": 40, "item": "vigor" }
  ],
  "troca_PROVISORIO": [
    { "item": "pocao", "preco": 10 },
    { "item": "reviver", "preco": 25 },
    { "item": "recarga", "stamina": 10, "preco": 15 }
  ],
  "morte": { "espera_h": 24, "acorda_vida": 1, "reviver_vida_pct": 50,
             "carregar_max_passos": 40, "carregar_max_min": 30, "pegadas_max": 3,
             "resgates_por_dia": 5, "mesmo_par_dias": 7, "conta_min_dias": 7,
             "premio_carregar": { "item": "vigor", "n": 1 } },
  "raridades": [
    { "cod": "UR", "nome": "Ultra Rara", "chance": 4,  "cor": "#e8c46a", "nv_min": 7, "nv_max": 12, "atk_min": 2000 },
    { "cod": "SR", "nome": "Super Rara", "chance": 16, "cor": "#cbb7ff", "nv_min": 5, "nv_max": 6,  "atk_min": 0 },
    { "cod": "R",  "nome": "Rara",       "chance": 35, "cor": "#86b9e4", "nv_min": 4, "nv_max": 4,  "atk_min": 0 },
    { "cod": "N",  "nome": "Normal",     "chance": 45, "cor": "#c3c7cb", "nv_min": 3, "nv_max": 3,  "atk_min": 0 }
  ],
  "sortes": [
    { "texto": "Um mapa rasgado no chão: a névoa em volta se abre.", "efeito": "revela", "n": 3 },
    { "texto": "Um galho estala atrás de você: você recua para a casa de onde veio.", "efeito": "recua" },
    { "texto": "Espinhos no caminho: menos 3 de vida.", "efeito": "vida", "n": -3 },
    { "texto": "Uma fonte de água limpa: mais 5 de vida.", "efeito": "vida", "n": 5 },
    { "texto": "Uma bolsa esquecida: mais 4 fichas.", "efeito": "fichas", "n": 4 },
    { "texto": "Vento contrário: menos 2 de stamina.", "efeito": "stamina", "n": -2 },
    { "texto": "Os dados sorriem: a sua próxima rolagem soma 2.", "efeito": "bencao", "n": 2 },
    { "texto": "Uma poção caída no chão: mais uma poção.", "efeito": "item", "item": "pocao", "n": 1 }
  ],
  "areas": []
}$cfg$::jsonb)
on conflict (chave) do nothing;

-- ============================================================== peças internas
create or replace function public.mesa_cfg() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select dados from public.conteudo where chave = 'mesa'), '{}'::jsonb);
$$;

-- O dado do banco: pgcrypto, nunca random() (§10.1). 48 bits: [0, 1).
create or replace function public.mesa_sorte() returns double precision
language sql volatile as $$
  select ('x' || encode(extensions.gen_random_bytes(6), 'hex'))::bit(48)::bigint / 281474976710656.0::double precision;
$$;
create or replace function public.mesa_inteiro(p_de int, p_ate int) returns int
language sql volatile as $$
  select p_de + floor(public.mesa_sorte() * (p_ate - p_de + 1))::int;
$$;
-- Uma entrada de uma lista com `chance` (pesos; não precisam somar 100).
create or replace function public.mesa_sortear(p_lista jsonb) returns jsonb
language plpgsql volatile as $$
declare total numeric; x numeric; e jsonb;
begin
  if jsonb_typeof(p_lista) <> 'array' then return null; end if;
  select coalesce(sum(greatest(0, coalesce((v->>'chance')::numeric, 0))), 0) into total from jsonb_array_elements(p_lista) v;
  if total <= 0 then return null; end if;
  x := public.mesa_sorte() * total;
  for e in select v from jsonb_array_elements(p_lista) v loop
    x := x - greatest(0, coalesce((e->>'chance')::numeric, 0));
    if x < 0 then return e; end if;
  end loop;
  return p_lista -> -1;
end $$;

-- As quatro vizinhas (cima, baixo, esquerda, direita: a ordem do protótipo).
create or replace function public.mesa_vizinhas(p_larg int, p_alt int, p_i int) returns smallint[]
language sql immutable as $$
  select coalesce(array_agg(v::smallint), '{}') from (values
    (p_i - p_larg, p_i >= p_larg), (p_i + p_larg, p_i + p_larg < p_larg * p_alt),
    (p_i - 1, p_i % p_larg > 0),   (p_i + 1, p_i % p_larg < p_larg - 1)) x(v, ok) where ok;
$$;
-- Abre a névoa num quadrado de raio `p_raio` em volta da casa (o `revelar` do protótipo).
create or replace function public.mesa_revelar(p_vistas smallint[], p_larg int, p_alt int, p_c int, p_raio int)
returns smallint[] language sql immutable as $$
  select array(select distinct v from (
    select unnest(coalesce(p_vistas, '{}')) as v
    union
    select (r * p_larg + c)::smallint
      from generate_series(greatest(0, p_c / p_larg - p_raio), least(p_alt - 1, p_c / p_larg + p_raio)) r,
           generate_series(greatest(0, p_c % p_larg - p_raio), least(p_larg - 1, p_c % p_larg + p_raio)) c) t
    order by v);
$$;
-- Quantas casas abertas se alcançam andando a partir de `p_de`.
create or replace function public.mesa_alcancaveis(p_larg int, p_alt int, p_casas jsonb, p_de int) returns int
language plpgsql immutable as $$
declare visto boolean[] := array_fill(false, array[p_larg * p_alt]); fila int[] := array[p_de]; k int := 1; i int; j smallint; n int := 0;
begin
  visto[p_de + 1] := true;
  while k <= coalesce(array_length(fila, 1), 0) loop
    i := fila[k]; k := k + 1; n := n + 1;
    foreach j in array public.mesa_vizinhas(p_larg, p_alt, i) loop
      if not visto[j + 1] and p_casas -> j ->> 1 <> 'bloqueio' then visto[j + 1] := true; fila := fila || j::int; end if;
    end loop;
  end loop;
  return n;
end $$;
-- O hash do mapa. A MESMA serialização de `hashDoMapa` (tools/mesa-autoria.mjs).
create or replace function public.mesa_hash_mapa(p_larg int, p_alt int, p_inicio int, p_saida int, p_casas jsonb)
returns text language sql immutable as $$
  select encode(sha256(convert_to(p_larg || ':' || p_alt || ':' || p_inicio || ':' || p_saida || ':' || p_casas::text, 'UTF8')), 'hex');
$$;

-- A stamina AGORA, com o relógio do banco (§10.4): [stamina, segundos até a próxima].
create or replace function public.mesa_stamina_agora(p_st int, p_em timestamptz, p_cfg jsonb) returns int[]
language plpgsql stable as $$
declare rec int := greatest(1, coalesce((p_cfg#>>'{stamina,recarga_min}')::int, 10)) * 60;
        mx int := coalesce((p_cfg#>>'{stamina,max}')::int, 30);
        passou bigint := greatest(0, floor(extract(epoch from now() - p_em)))::bigint; st int;
begin
  if p_st >= mx then return array[p_st, null]::int[]; end if;   -- acima do máximo (a Recarga da Troca) não recarrega
  st := least(mx, p_st + (passou / rec))::int;
  return array[st, case when st >= mx then null else (rec - (passou % rec))::int end];
end $$;
-- Grava a stamina de agora na linha (guardando o resto do tempo que já correu).
create or replace function public.mesa_stamina_acerta(p_camp uuid) returns int
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; cfg jsonb := public.mesa_cfg(); a int[];
        rec int := greatest(1, coalesce((cfg#>>'{stamina,recarga_min}')::int, 10)) * 60;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  a := public.mesa_stamina_agora(c.stamina, c.stamina_em, cfg);
  update public.mesa_campanhas
     set stamina = a[1],
         stamina_em = case when a[2] is null then now()
                           else c.stamina_em + make_interval(secs => (a[1] - c.stamina) * rec) end
   where id = p_camp;
  return a[1];
end $$;
-- O custo de uma ação. Desligada, a stamina custa zero pelo MESMO caminho (§10.4).
create or replace function public.mesa_custo(p_cfg jsonb, p_chave text) returns int
language sql immutable as $$
  select case when coalesce((p_cfg#>>'{stamina,ligada}')::boolean, true)
              then greatest(0, coalesce((p_cfg -> 'stamina' ->> p_chave)::int, 0)) else 0 end;
$$;
create or replace function public.mesa_stamina_gastar(p_camp uuid, p_custo int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_custo <= 0 then return true; end if;
  if public.mesa_stamina_acerta(p_camp) < p_custo then return false; end if;
  update public.mesa_campanhas set stamina = stamina - p_custo where id = p_camp;
  return true;
end $$;

create or replace function public.mesa_dar_item(p_camp uuid, p_item text, p_n int) returns void
language sql security definer set search_path = public as $$
  update public.mesa_campanhas
     set itens = jsonb_set(itens, array[p_item], to_jsonb(greatest(0, coalesce((itens ->> p_item)::int, 0) + p_n)))
   where id = p_camp;
$$;
create or replace function public.mesa_limpar(p_camp uuid, p_area int, p_casa int) returns void
language sql security definer set search_path = public as $$
  update public.mesa_progresso set limpas = array_append(limpas, p_casa::smallint)
   where campanha_id = p_camp and area = p_area and not (p_casa::smallint = any(limpas));
$$;
-- O evento de um NPC (`conteudo/npcs`): 'mesa' para os chefes e o baú dos decks (§8.1).
create or replace function public.npc_do_evento(p_npc text) returns text
language sql stable security definer set search_path = public as $$
  select case when jsonb_typeof(c.dados) = 'array'
              then (select nullif(v ->> 'evento', '') from jsonb_array_elements(c.dados) v where v ->> 'id' = p_npc limit 1)
              else nullif(c.dados -> p_npc ->> 'evento', '') end
    from public.conteudo c where c.chave = 'npcs';
$$;

-- O ESCRITOR ÚNICO do que a Mesa põe na conta (§9.1). A linha do livro-razão é a
-- trava: a carteira só é tocada se ela entrou. Uma vez por transação, sempre por aqui.
create or replace function public.mesa_creditar(p_uid uuid, p_origem text, p_dp int, p_cartas jsonb default '[]'::jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare n int; w jsonb;
begin
  insert into public.mesa_extrato (usuario_id, origem, dp, cartas) values (p_uid, p_origem, p_dp, coalesce(p_cartas, '[]'::jsonb))
  on conflict (usuario_id, origem) do nothing;
  get diagnostics n = row_count;
  if n = 0 then return 0; end if;
  if p_dp = 0 then return 0; end if;
  select dados into w from public.carteiras where usuario_id = p_uid for update;
  if w is null then
    insert into public.carteiras as cw (usuario_id, dados)
    values (p_uid, jsonb_build_object('dp', (public.eco_const() ->> 'start_dp')::int + p_dp, 'collection', '{}'::jsonb, 'pity', '{}'::jsonb, 'urSpend', 0))
    on conflict (usuario_id) do update
      set dados = jsonb_set(cw.dados, '{dp}', to_jsonb(coalesce((cw.dados ->> 'dp')::int, 0) + p_dp)),
          atualizado_em = now();
  else
    update public.carteiras set dados = jsonb_set(w, '{dp}', to_jsonb(coalesce((w ->> 'dp')::int, 0) + p_dp)), atualizado_em = now()
     where usuario_id = p_uid;
  end if;
  return p_dp;
end $$;

-- ============================================================== o mapa: validação e trava
create or replace function public.mesa_mapas_trava() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; i int; t text; ter text; abertas int := 0; inicios int := 0; chefes int := 0; chaves int := 0; sel boolean;
begin
  if tg_op in ('UPDATE', 'DELETE') and exists (select 1 from public.mesa_campanhas where edicao = old.edicao) then
    raise exception 'a edicao % esta em uso: mapa novo e edicao nova (MESA-ONLINE.md §3)', old.edicao;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  n := new.larg * new.alt;
  if jsonb_typeof(new.casas) <> 'array' or jsonb_array_length(new.casas) <> n then
    raise exception 'mapa %/%: % casas, esperava % (larg x alt)', new.edicao, new.area, jsonb_array_length(new.casas), n;
  end if;
  for i in 0 .. n - 1 loop
    t := new.casas -> i ->> 1; ter := new.casas -> i ->> 0;
    if jsonb_typeof(new.casas -> i) <> 'array' or jsonb_array_length(new.casas -> i) <> 3
       or coalesce(ter, '') not in ('mata', 'terra', 'grama', 'pedra', 'agua')
       or coalesce(t, '') not in ('bloqueio', 'vazia', 'inicio', 'chefe', 'monstro', 'mimico', 'mapa', 'chave', 'bauDeck', 'descanso', 'bau', 'sorte') then
      raise exception 'mapa %/%: a casa % nao e [terreno, tipo, id] valido', new.edicao, new.area, i;
    end if;
    if t in ('monstro', 'mimico', 'chefe') and jsonb_typeof(new.casas -> i -> 2) <> 'number' then
      raise exception 'mapa %/%: a casa % (%) nao diz qual monstro', new.edicao, new.area, i, t;
    end if;
    abertas := abertas + (t <> 'bloqueio')::int; inicios := inicios + (t = 'inicio')::int;
    chefes := chefes + (t = 'chefe')::int; chaves := chaves + (t = 'chave')::int;
  end loop;
  if inicios <> 1 or new.casas -> new.inicio ->> 1 <> 'inicio' then raise exception 'mapa %/%: precisa de um inicio, na casa `inicio`', new.edicao, new.area; end if;
  if chefes <> 1 or new.casas -> new.saida ->> 1 <> 'chefe' then raise exception 'mapa %/%: precisa de uma saida com o chefe, na casa `saida`', new.edicao, new.area; end if;
  sel := (public.mesa_cfg() -> 'areas' -> new.area ->> 'selada')::boolean;
  if chaves > 1 or (sel is not null and chaves <> case when sel then 1 else 0 end) then
    raise exception 'mapa %/%: a chave existe so em area selada, e uma vez', new.edicao, new.area;
  end if;
  if public.mesa_alcancaveis(new.larg, new.alt, new.casas, new.inicio) <> abertas then
    raise exception 'mapa %/%: ha casa aberta que nao se alcanca do inicio', new.edicao, new.area;
  end if;
  new.hash := public.mesa_hash_mapa(new.larg, new.alt, new.inicio, new.saida, new.casas);
  new.publicado_em := now();
  return new;
end $$;
drop trigger if exists mesa_mapas_trava on public.mesa_mapas;
create trigger mesa_mapas_trava before insert or update or delete on public.mesa_mapas
  for each row execute function public.mesa_mapas_trava();

-- ============================================================== o estado que a tela recebe
create or replace function public.mesa_outros_de(p_camp uuid, p_area int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.mesa_campanhas; vis smallint[]; jog jsonb; cor jsonb; total int;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  select vistas into vis from public.mesa_progresso where campanha_id = p_camp and area = p_area;
  vis := coalesce(vis, '{}');
  -- os vivos, a última casa de cada um; só nas casas que você já viu (D6); sem quem venceu a área
  select coalesce(jsonb_agg(x order by x.quando desc), '[]'::jsonb) into jog from (
    select pf.usuario as apelido, (o.heroi ->> 'id')::bigint as heroi_id, pg.pos as casa, pg.atualizado_em as quando,
           (select pk.usuario from public.mesa_corpos k join public.perfis pk on pk.id = k.usuario_id
             where k.carregador = o.id and k.fim is null limit 1) as carregando
      from public.mesa_progresso pg
      join public.mesa_campanhas o on o.id = pg.campanha_id
      join public.perfis pf on pf.id = o.usuario_id
     where pg.area = p_area and o.edicao = c.edicao and o.encerrada_em is null and o.id <> c.id
       and not pg.chefe and pg.atualizado_em > now() - interval '7 days' and pg.pos = any(vis)
       and not exists (select 1 from public.mesa_corpos k where k.campanha_id = o.id and k.fim is null)
     order by pg.atualizado_em desc limit 8) x;
  -- os corpos: todos, MESMO debaixo da névoa (D4); o carregado, na casa de quem carrega
  select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'apelido', pf.usuario, 'heroi_id', (kc.heroi ->> 'id')::bigint,
           'casa', coalesce(cp.pos, k.casa), 'desde', k.caiu_em, 'acorda_em', k.acorda_em, 'carregado_por', pc.usuario) order by k.caiu_em), '[]'::jsonb)
    into cor
    from public.mesa_corpos k
    join public.mesa_campanhas kc on kc.id = k.campanha_id
    join public.perfis pf on pf.id = k.usuario_id
    left join public.mesa_campanhas carr on carr.id = k.carregador
    left join public.mesa_progresso cp on cp.campanha_id = carr.id and cp.area = k.area
    left join public.perfis pc on pc.id = carr.usuario_id
   where k.fim is null and k.edicao = c.edicao and k.area = p_area and k.acorda_em > now() and k.campanha_id <> c.id;
  select count(*) into total from public.mesa_progresso pg join public.mesa_campanhas o on o.id = pg.campanha_id
   where pg.area = p_area and o.edicao = c.edicao and o.encerrada_em is null and o.id <> c.id
     and not pg.chefe and pg.atualizado_em > now() - interval '7 days';
  return jsonb_build_object('jogadores', jog, 'corpos', cor, 'total', total);
end $$;

create or replace function public.mesa_estado_de(p_camp uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.mesa_campanhas; g public.mesa_progresso; m public.mesa_mapas; cfg jsonb := public.mesa_cfg();
        st int[]; casas jsonb; viz jsonb; corpo public.mesa_corpos; leva public.mesa_corpos; aqui public.mesa_corpos;
        acoes jsonb := '[]'::jsonb; luta jsonb; chefe jsonb; d record; apel text; levapel text;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  if c.id is null then return null; end if;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = c.area;
  select * into m from public.mesa_mapas where edicao = c.edicao and area = c.area;
  st := public.mesa_stamina_agora(c.stamina, c.stamina_em, cfg);
  -- só as casas VISTAS: [i, terreno, tipo, id, limpa]. A casa não vista nem chega aqui (§10.7).
  select coalesce(jsonb_agg(jsonb_build_array(v, m.casas -> v -> 0, m.casas -> v -> 1, m.casas -> v -> 2, v = any(g.limpas)) order by v), '[]'::jsonb)
    into casas from unnest(g.vistas) v;
  select coalesce(jsonb_agg(v), '[]'::jsonb) into viz
    from unnest(public.mesa_vizinhas(m.larg, m.alt, g.pos)) v
   where v = any(g.vistas) and m.casas -> v ->> 1 <> 'bloqueio';
  select * into corpo from public.mesa_corpos where campanha_id = c.id and fim is null;
  if corpo.id is not null and corpo.carregador is not null then
    select pf.usuario into apel from public.mesa_campanhas x join public.perfis pf on pf.id = x.usuario_id where x.id = corpo.carregador;
  end if;
  select * into leva from public.mesa_corpos where carregador = c.id and fim is null;
  if leva.id is not null then select usuario into levapel from public.perfis where id = leva.usuario_id; end if;
  -- o corpo no chão na casa em que ele está: o que dá para fazer (a porta; quem decide é mesa_resgatar)
  if corpo.id is null then
    select * into aqui from public.mesa_corpos
     where edicao = c.edicao and area = c.area and casa = g.pos and fim is null and carregador is null
       and campanha_id <> c.id and acorda_em > now() order by caiu_em limit 1;
    if aqui.id is not null then
      if coalesce((c.itens ->> 'reviver')::int, 0) > 0 then acoes := acoes || jsonb_build_object('corpo', aqui.id, 'modo', 'reviver'); end if;
      if leva.id is null then acoes := acoes || jsonb_build_object('corpo', aqui.id, 'modo', 'carregar'); end if;
    end if;
  end if;
  if c.encontro ->> 'tipo' = 'luta' then
    select jsonb_build_object('id', l.id, 'monstro', l.inicio -> 'monstro', 'mimico', l.mimico, 'estado', l.estado)
      into luta from public.mesa_lutas l where l.id = (c.encontro ->> 'luta_id')::uuid;
  elsif c.encontro ->> 'tipo' = 'chefe' then
    chefe := jsonb_build_object('npc', cfg -> 'areas' -> c.area -> 'chefe' -> 'npc', 'carta', cfg -> 'areas' -> c.area -> 'chefe' -> 'carta');
    if c.encontro ? 'duelo_id' then
      select id, resultado into d from public.duelos where id = (c.encontro ->> 'duelo_id')::uuid;
      chefe := chefe || jsonb_build_object('duelo', d.id, 'resultado', d.resultado);
    end if;
  end if;
  return jsonb_build_object(
    'campanha', jsonb_build_object('id', c.id, 'edicao', c.edicao, 'heroi', c.heroi, 'hp', c.hp, 'max', (c.heroi ->> 'max')::int,
       'stamina', st[1], 'stamina_max', coalesce((cfg #>> '{stamina,max}')::int, 30), 'proxima_s', st[2],
       'fichas', c.fichas, 'itens', c.itens, 'bencao', c.bencao, 'decks', c.decks, 'area', c.area, 'liberadas', c.liberadas,
       'completa', coalesce(c.motivo_fim = 'completa', false), 'encontro', c.encontro),
    'area', jsonb_build_object('n', c.area, 'larg', m.larg, 'alt', m.alt, 'casas', casas, 'pos', g.pos, 'anterior', g.anterior,
       'fogueira', g.fogueira, 'pergaminho', g.pergaminho, 'chave', g.chave, 'chefe', g.chefe,
       'saida', case when g.pergaminho then m.saida end,
       'selada', coalesce((cfg -> 'areas' -> c.area ->> 'selada')::boolean, false)),
    'vizinhas', viz,
    'caido', case when corpo.id is null then null else jsonb_build_object('id', corpo.id, 'casa', corpo.casa, 'acorda_em', corpo.acorda_em, 'carregado_por', apel) end,
    'carregando', case when leva.id is null then null else jsonb_build_object('id', leva.id, 'apelido', levapel, 'desde', leva.carregado_em, 'passos', leva.passos_carregado) end,
    'acoes_no_corpo', acoes,
    'luta', luta, 'chefe', chefe,
    'resgates', (select count(*) from public.mesa_corpos k where k.resgatador = c.usuario_id),
    'outros', public.mesa_outros_de(c.id, c.area),
    'seq', c.seq,
    'cfg', cfg - 'areas' || jsonb_build_object('areas', (select coalesce(jsonb_agg(a - 'monstros'), '[]'::jsonb) from jsonb_array_elements(cfg -> 'areas') a)));
end $$;

create or replace function public.mesa_recusa(p_camp uuid, p_motivo text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', false, 'motivo', p_motivo, 'estado', public.mesa_estado_de(p_camp));
$$;

-- Fecha uma chamada que mudou algo: seq + 1, guarda a resposta para o reenvio (§10.2).
create or replace function public.mesa_feito(p_camp uuid, p_pedido text, p_resposta jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s int; r jsonb;
begin
  update public.mesa_campanhas set seq = seq + 1, ultima_hash = md5(p_pedido), ultima_em = clock_timestamp()
   where id = p_camp returning seq into s;
  r := coalesce(p_resposta, '{}'::jsonb) || jsonb_build_object('ok', true, 'seq', s, 'estado', public.mesa_estado_de(p_camp));
  update public.mesa_campanhas set ultima = r where id = p_camp;
  return r;
end $$;

-- ============================================================== conciliar e levantar
create or replace function public.mesa_levantar(p_corpo uuid, p_modo text, p_casa int, p_resgatador uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k public.mesa_corpos; cc public.mesa_campanhas; cfg jsonb := public.mesa_cfg(); mx int; vida int; onde smallint;
begin
  select * into k from public.mesa_corpos where id = p_corpo for update;
  if k.id is null or k.fim is not null then return; end if;
  select * into cc from public.mesa_campanhas where id = k.campanha_id;
  mx := (cc.heroi ->> 'max')::int;
  -- Onde levanta (§6.2): NUNCA onde o carregador está; na fogueira que ele viu, ou na casa de onde veio.
  if p_modo = 'acordou' then vida := coalesce((cfg #>> '{morte,acorda_vida}')::int, 1); onde := k.anterior;
  elsif p_modo = 'reviveu' then vida := greatest(1, ceil(mx * coalesce((cfg #>> '{morte,reviver_vida_pct}')::numeric, 50) / 100.0)::int); onde := k.anterior;
  elsif p_modo = 'fogueira' then vida := mx; onde := p_casa;
  else raise exception 'modo de levantar invalido: %', p_modo;
  end if;
  update public.mesa_corpos set fim = p_modo, fim_em = now(), fim_casa = onde, resgatador = p_resgatador, carregador = null where id = k.id;
  update public.mesa_campanhas set hp = least(mx, vida), seq = seq + case when p_modo = 'acordou' then 0 else 1 end where id = k.campanha_id;
  update public.mesa_progresso set pos = onde, anterior = onde,
         fogueira = case when p_modo = 'fogueira' then onde else fogueira end, atualizado_em = now()
   where campanha_id = k.campanha_id and area = k.area;
end $$;

-- O que venceu sozinho, resolvido na próxima chamada (sem cron): o corpo que acordou,
-- o corpo nas costas que passou do tempo, e o duelo do chefe que a arena já encerrou.
create or replace function public.mesa_chefe_aplicar(p_camp uuid, p_duelo uuid, p_resultado text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; g public.mesa_progresso; m public.mesa_mapas; n int;
begin
  select * into c from public.mesa_campanhas where id = p_camp for update;
  if c.id is null or c.encontro ->> 'tipo' is distinct from 'chefe' or c.encontro ->> 'duelo_id' is distinct from p_duelo::text then
    return;   -- já aplicado (idempotente)
  end if;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = c.area for update;
  if p_resultado = 'vitoria' then
    select * into m from public.mesa_mapas where edicao = c.edicao and area = c.area;
    n := greatest(1, coalesce(jsonb_array_length(public.mesa_cfg() -> 'areas'), 10));
    update public.mesa_progresso set chefe = true, limpas = case when m.saida = any(limpas) then limpas else array_append(limpas, m.saida) end,
           atualizado_em = now() where campanha_id = c.id and area = c.area;
    update public.mesa_campanhas set encontro = null, seq = seq + 1,
           liberadas = greatest(liberadas, least(n, c.area + 2)),
           motivo_fim = case when c.area + 1 >= n then 'completa' else motivo_fim end
     where id = c.id;
  else
    -- perder, empatar ou abandonar o duelo volta uma casa; perder duelo não mata (§6.1)
    update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = c.area;
    update public.mesa_campanhas set encontro = null, seq = seq + 1 where id = c.id;
  end if;
end $$;

create or replace function public.mesa_conciliar(p_camp uuid) returns void
language plpgsql security definer set search_path = public as $$
declare k record; e jsonb; res text; cfg jsonb := public.mesa_cfg();
begin
  for k in select id from public.mesa_corpos where campanha_id = p_camp and fim is null and acorda_em <= now() loop
    perform public.mesa_levantar(k.id, 'acordou', null, null);
  end loop;
  update public.mesa_corpos set carregador = null
   where carregador = p_camp and fim is null
     and (carregado_em < now() - make_interval(mins => coalesce((cfg #>> '{morte,carregar_max_min}')::int, 30))
          or passos_carregado >= coalesce((cfg #>> '{morte,carregar_max_passos}')::int, 40));
  select encontro into e from public.mesa_campanhas where id = p_camp;
  if e ->> 'tipo' = 'chefe' and e ? 'duelo_id' then
    select resultado into res from public.duelos where id = (e ->> 'duelo_id')::uuid;
    if res is not null then perform public.mesa_chefe_aplicar(p_camp, (e ->> 'duelo_id')::uuid, res); end if;
  end if;
end $$;

-- A porta de toda chamada que muda algo: trava a campanha e decide se segue (null) ou
-- se já tem resposta (o reenvio do 4G, a chamada fora de ordem, o ritmo).
create or replace function public.mesa_porta(p_seq int, p_pedido text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.mesa_campanhas;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  select * into c from public.mesa_campanhas where usuario_id = uid and encerrada_em is null for update;
  if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'sem_campanha', 'estado', null); end if;
  if p_seq = c.seq - 1 and c.ultima_hash = md5(p_pedido) then return c.ultima; end if;
  if p_seq is distinct from c.seq then return public.mesa_recusa(c.id, 'fora_de_ordem'); end if;
  if c.ultima_em > clock_timestamp() - interval '150 milliseconds' then return public.mesa_recusa(c.id, 'devagar'); end if;
  perform public.mesa_conciliar(c.id);
  return null;
end $$;

-- ============================================================== do jogador
create or replace function public.mesa_estado() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c uuid; cfg jsonb := public.mesa_cfg();
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  select id into c from public.mesa_campanhas where usuario_id = uid and encerrada_em is null for update;
  if c is null then
    return jsonb_build_object('campanha', null,
      'pode_comecar', coalesce((cfg #>> '{nova_campanha,ligada}')::boolean, false)
                      or not exists (select 1 from public.mesa_campanhas where usuario_id = uid),
      'cfg', cfg - 'areas');
  end if;
  perform public.mesa_conciliar(c);
  return public.mesa_estado_de(c);
end $$;

-- A primeira campanha começa sozinha, com o sorteio (§5). O sorteio já está gravado
-- quando a carta vira: fechar o app antes da revelação não sorteia de novo.
create or replace function public.mesa_comecar() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cfg jsonb := public.mesa_cfg(); ativa uuid; rar jsonb; mons jsonb; esc jsonb;
        heroi jsonb; m public.mesa_mapas; nova uuid; mx int; base jsonb;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  perform pg_advisory_xact_lock(hashtext('mesa_comecar:' || uid::text));
  select id into ativa from public.mesa_campanhas where usuario_id = uid and encerrada_em is null;
  if ativa is not null then return public.mesa_recusa(ativa, 'ja_tem_campanha'); end if;
  if not coalesce((cfg #>> '{nova_campanha,ligada}')::boolean, false)
     and exists (select 1 from public.mesa_campanhas where usuario_id = uid) then
    return jsonb_build_object('ok', false, 'motivo', 'campanha_nova_em_breve', 'estado', null);
  end if;
  select * into m from public.mesa_mapas where edicao = cfg ->> 'edicao_atual' and area = 0;
  if m.edicao is null then raise exception 'a edicao % nao tem o mapa da primeira area publicado', cfg ->> 'edicao_atual'; end if;
  select dados into base from public.conteudo where chave = 'mesa-monstros';
  rar := public.mesa_sortear(cfg -> 'raridades');
  if rar is null then raise exception 'conteudo/mesa sem raridades'; end if;
  -- os sorteáveis (os Normais) que servem à raridade: a MESMA regra de serveRaridade (batalha.js)
  select jsonb_agg(e order by (e ->> 0)::bigint) into mons
    from jsonb_array_elements(base -> 'monstros') e
   where (e -> 0) in (select s from jsonb_array_elements(base -> 'sorteaveis') s)
     and (e ->> 4)::int between (rar ->> 'nv_min')::int and (rar ->> 'nv_max')::int
     and (coalesce((rar ->> 'atk_min')::int, 0) = 0 or (e ->> 5)::int >= (rar ->> 'atk_min')::int);
  if mons is null then raise exception 'nenhum monstro sorteavel para a raridade % (conteudo/mesa-monstros)', rar ->> 'cod'; end if;
  esc := mons -> floor(public.mesa_sorte() * jsonb_array_length(mons))::int;
  mx := (esc ->> 4)::int * coalesce((cfg ->> 'vida_por_nivel')::int, 5);
  heroi := jsonb_build_object('id', (esc ->> 0)::bigint, 'nome', esc ->> 1, 'raca', esc ->> 2, 'attr', esc ->> 3,
             'nv', (esc ->> 4)::int, 'atk', (esc ->> 5)::int, 'def', (esc ->> 6)::int, 'rar', rar ->> 'cod', 'max', mx);
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (uid, m.edicao, heroi, mx, coalesce((cfg #>> '{stamina,max}')::int, 30), coalesce(cfg -> 'inicio', '{}'::jsonb))
  returning id into nova;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas)
  values (nova, 0, m.inicio, m.inicio, m.inicio, public.mesa_revelar('{}', m.larg, m.alt, m.inicio, 1));
  return jsonb_build_object('ok', true, 'sorteio', jsonb_build_object('rar', rar - 'nv_min' - 'nv_max' - 'atk_min', 'heroi', heroi),
                            'estado', public.mesa_estado_de(nova));
end $$;

-- Chegar é abrir (§5): a casa se resolve na transação do passo.
create or replace function public.mesa_resolver_casa(p_camp uuid, p_casa int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; g public.mesa_progresso; m public.mesa_mapas; cfg jsonb := public.mesa_cfg();
        t text; mid bigint; e jsonb; leva public.mesa_corpos; vis smallint[]; luta uuid; mon jsonb; deck text; nv int; f int;
        acfg jsonb; apel text;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = c.area;
  select * into m from public.mesa_mapas where edicao = c.edicao and area = c.area;
  acfg := cfg -> 'areas' -> c.area;
  t := m.casas -> p_casa ->> 1; mid := (m.casas -> p_casa ->> 2)::bigint;
  if t = 'descanso' then
    update public.mesa_campanhas set hp = (heroi ->> 'max')::int where id = c.id;
    update public.mesa_progresso set fogueira = p_casa where campanha_id = c.id and area = c.area;
    -- a ENTREGA (§6.3): só numa fogueira desta área que o caído já viu
    select * into leva from public.mesa_corpos where carregador = c.id and fim is null;
    if leva.id is not null then
      select vistas into vis from public.mesa_progresso where campanha_id = leva.campanha_id and area = leva.area;
      select usuario into apel from public.perfis where id = leva.usuario_id;
      if leva.edicao = c.edicao and leva.area = c.area and p_casa::smallint = any(coalesce(vis, '{}')) then
        perform public.mesa_levantar(leva.id, 'fogueira', p_casa, c.usuario_id);
        return jsonb_build_object('tipo', t, 'entregou', apel);
      end if;
      return jsonb_build_object('tipo', t, 'nao_conhece', apel);
    end if;
    return jsonb_build_object('tipo', t);
  end if;
  if p_casa::smallint = any(g.limpas) then return jsonb_build_object('tipo', t, 'limpa', true); end if;

  if t = 'bau' then
    perform public.mesa_limpar(c.id, c.area, p_casa);
    e := public.mesa_sortear(cfg -> 'bau_PROVISORIO');
    if e ? 'item' then perform public.mesa_dar_item(c.id, e ->> 'item', coalesce((e ->> 'n')::int, 1));
    elsif e ? 'fichas' then f := public.mesa_inteiro((e -> 'fichas' ->> 0)::int, (e -> 'fichas' ->> 1)::int);
      update public.mesa_campanhas set fichas = fichas + f where id = c.id; e := e || jsonb_build_object('n', f);
    end if;   -- carta e DP no loot ficam para a M2 (D7): entrada desconhecida é baú vazio
    return jsonb_build_object('tipo', t, 'bau', coalesce(e, '{"vazio": true}'::jsonb) - 'chance');
  elsif t = 'sorte' then
    perform public.mesa_limpar(c.id, c.area, p_casa);
    e := cfg -> 'sortes' -> floor(public.mesa_sorte() * greatest(1, jsonb_array_length(cfg -> 'sortes')))::int;
    if e ->> 'efeito' = 'revela' then
      update public.mesa_progresso set vistas = public.mesa_revelar(vistas, m.larg, m.alt, p_casa, coalesce((e ->> 'n')::int, 3))
       where campanha_id = c.id and area = c.area;
    elsif e ->> 'efeito' = 'recua' then
      update public.mesa_progresso set pos = anterior where campanha_id = c.id and area = c.area;
    elsif e ->> 'efeito' = 'vida' then   -- os espinhos nunca deixam a vida abaixo de 1
      update public.mesa_campanhas set hp = least((heroi ->> 'max')::int, greatest(1, hp + (e ->> 'n')::int)) where id = c.id;
    elsif e ->> 'efeito' = 'fichas' then
      update public.mesa_campanhas set fichas = greatest(0, fichas + (e ->> 'n')::int) where id = c.id;
    elsif e ->> 'efeito' = 'stamina' then
      perform public.mesa_stamina_acerta(c.id);
      update public.mesa_campanhas set stamina = greatest(0, stamina + (e ->> 'n')::int) where id = c.id;
    elsif e ->> 'efeito' = 'bencao' then
      update public.mesa_campanhas set bencao = (e ->> 'n')::int where id = c.id;
    elsif e ->> 'efeito' = 'item' then
      perform public.mesa_dar_item(c.id, e ->> 'item', coalesce((e ->> 'n')::int, 1));
    end if;
    return jsonb_build_object('tipo', t, 'sorte', e);
  elsif t = 'mapa' then
    perform public.mesa_limpar(c.id, c.area, p_casa);
    update public.mesa_progresso set pergaminho = true where campanha_id = c.id and area = c.area;
    return jsonb_build_object('tipo', t, 'saida', m.saida);
  elsif t = 'chave' then
    perform public.mesa_limpar(c.id, c.area, p_casa);
    update public.mesa_progresso set chave = true where campanha_id = c.id and area = c.area;
    return jsonb_build_object('tipo', t);
  elsif t = 'bauDeck' then
    -- o deck do evento da área (§8.2); de novo, o nível seguinte, se o admin o montou
    perform public.mesa_limpar(c.id, c.area, p_casa);
    deck := acfg ->> 'deck_evento';
    if deck is null then return jsonb_build_object('tipo', t, 'vazio', true); end if;
    nv := coalesce((c.decks ->> deck)::int, 0);
    if nv = 0 or public.ydk_do_deck_npc('mesa-decks', deck || '-' || (nv + 1)) is not null then
      update public.mesa_campanhas set decks = jsonb_set(decks, array[deck], to_jsonb(nv + 1)) where id = c.id;
      return jsonb_build_object('tipo', t, 'deck', deck, 'nivel', nv + 1);
    end if;
    return jsonb_build_object('tipo', t, 'deck', deck, 'nivel', nv, 'repetido', true);
  elsif t in ('monstro', 'mimico') then
    select e2 into mon from jsonb_array_elements((select dados -> 'monstros' from public.conteudo where chave = 'mesa-monstros')) e2
     where (e2 ->> 0)::bigint = mid limit 1;
    if mon is null then raise exception 'o monstro % nao tem stats em conteudo/mesa-monstros (npm run mesa:check)', mid; end if;
    -- o retrato da largada (§10.8): o herói com a vida e a bênção, o monstro com os stats, o cfg
    insert into public.mesa_lutas (campanha_id, area, casa, monstro_id, mimico, inicio)
    values (c.id, c.area, p_casa, mid, t = 'mimico', jsonb_build_object(
      'heroi', c.heroi || jsonb_build_object('hp', c.hp, 'max', (c.heroi ->> 'max')::int, 'flat', c.bencao, 'extra', 0),
      'monstro', jsonb_build_object('id', mid, 'nome', mon ->> 1, 'raca', mon ->> 2, 'attr', mon ->> 3,
                                    'nv', (mon ->> 4)::int, 'atk', (mon ->> 5)::int, 'def', (mon ->> 6)::int),
      'cfg', jsonb_build_object('pocao_cura', coalesce((cfg ->> 'pocao_cura')::int, 8), 'vida_por_nivel', coalesce((cfg ->> 'vida_por_nivel')::int, 5)),
      'mimico', t = 'mimico'))
    returning id into luta;
    update public.mesa_campanhas set bencao = 0, encontro = jsonb_build_object('tipo', 'luta', 'luta_id', luta) where id = c.id;
    return jsonb_build_object('tipo', t, 'luta', luta);
  elsif t = 'chefe' and not g.chefe then
    update public.mesa_campanhas set encontro = jsonb_build_object('tipo', 'chefe') where id = c.id;
    return jsonb_build_object('tipo', t);
  end if;
  return jsonb_build_object('tipo', t);
end $$;

create or replace function public.mesa_andar(p_seq int, p_casa int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'andar:' || p_casa; r jsonb; c public.mesa_campanhas; g public.mesa_progresso; m public.mesa_mapas;
        cfg jsonb := public.mesa_cfg(); t text; leva public.mesa_corpos; antes smallint[]; novas jsonb; casa jsonb;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if exists (select 1 from public.mesa_corpos where campanha_id = c.id and fim is null) then return public.mesa_recusa(c.id, 'caido'); end if;
  if c.encontro is not null then return public.mesa_recusa(c.id, 'encontro_pendente'); end if;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = c.area for update;
  select * into m from public.mesa_mapas where edicao = c.edicao and area = c.area;
  if p_casa is null or not (p_casa::smallint = any(public.mesa_vizinhas(m.larg, m.alt, g.pos))) then return public.mesa_recusa(c.id, 'longe'); end if;
  if not (p_casa::smallint = any(g.vistas)) then return public.mesa_recusa(c.id, 'nao_vista'); end if;
  t := m.casas -> p_casa ->> 1;
  if t = 'bloqueio' then return public.mesa_recusa(c.id, 'bloqueio'); end if;
  if t = 'chefe' and not g.chefe and coalesce((cfg -> 'areas' -> c.area ->> 'selada')::boolean, false) and not g.chave then
    return public.mesa_recusa(c.id, 'selada');
  end if;
  if t in ('monstro', 'mimico') and not (p_casa::smallint = any(g.limpas))
     and (select count(*) from public.mesa_lutas where campanha_id = c.id and aberta_em > now() - interval '1 hour')
         >= coalesce((cfg ->> 'lutas_por_hora')::int, 120) then
    return public.mesa_recusa(c.id, 'muitas_lutas');
  end if;
  -- o corpo nas costas: passou do limite, volta para onde caiu antes do passo (§6.4)
  select * into leva from public.mesa_corpos where carregador = c.id and fim is null for update;
  if leva.id is not null and (leva.passos_carregado >= coalesce((cfg #>> '{morte,carregar_max_passos}')::int, 40)
       or leva.carregado_em < now() - make_interval(mins => coalesce((cfg #>> '{morte,carregar_max_min}')::int, 30))) then
    update public.mesa_corpos set carregador = null where id = leva.id;
    leva := null;
  end if;
  if not public.mesa_stamina_gastar(c.id, public.mesa_custo(cfg, case when leva.id is not null then 'carregando' else 'passo' end)) then
    return public.mesa_recusa(c.id, 'sem_stamina');
  end if;
  antes := g.vistas;
  update public.mesa_progresso set anterior = pos, pos = p_casa, vistas = public.mesa_revelar(vistas, m.larg, m.alt, p_casa, 1), atualizado_em = now()
   where campanha_id = c.id and area = c.area;
  if leva.id is not null then update public.mesa_corpos set passos_carregado = passos_carregado + 1 where id = leva.id; end if;
  casa := public.mesa_resolver_casa(c.id, p_casa);
  select coalesce(jsonb_agg(v), '[]'::jsonb) into novas
    from unnest((select vistas from public.mesa_progresso where campanha_id = c.id and area = c.area)) v where not (v = any(antes));
  return public.mesa_feito(c.id, pedido, jsonb_build_object('casa', casa, 'novas', novas));
end $$;

create or replace function public.mesa_trocar_area(p_seq int, p_area int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'area:' || p_area; r jsonb; c public.mesa_campanhas; m public.mesa_mapas;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if exists (select 1 from public.mesa_corpos where campanha_id = c.id and fim is null) then return public.mesa_recusa(c.id, 'caido'); end if;
  if c.encontro is not null then return public.mesa_recusa(c.id, 'encontro_pendente'); end if;
  if exists (select 1 from public.mesa_corpos where carregador = c.id and fim is null) then return public.mesa_recusa(c.id, 'carregando'); end if;
  if p_area is null or p_area < 0 or p_area >= c.liberadas then return public.mesa_recusa(c.id, 'area_fechada'); end if;
  select * into m from public.mesa_mapas where edicao = c.edicao and area = p_area;
  if m.edicao is null then return public.mesa_recusa(c.id, 'area_sem_mapa'); end if;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas)
  values (c.id, p_area, m.inicio, m.inicio, m.inicio, public.mesa_revelar('{}', m.larg, m.alt, m.inicio, 1))
  on conflict (campanha_id, area) do nothing;
  update public.mesa_campanhas set area = p_area where id = c.id;
  return public.mesa_feito(c.id, pedido, '{}'::jsonb);
end $$;

-- A poção fora da luta: a de VIDA cura pelo cfg; a de VIGOR (D2/D7) enche a stamina. [M0: p_item]
create or replace function public.mesa_beber_pocao(p_seq int, p_item text default 'pocao') returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'beber:' || coalesce(p_item, ''); r jsonb; c public.mesa_campanhas; cfg jsonb := public.mesa_cfg(); st int; mx int;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if exists (select 1 from public.mesa_corpos where campanha_id = c.id and fim is null) then return public.mesa_recusa(c.id, 'caido'); end if;
  if c.encontro ->> 'tipo' = 'luta' then return public.mesa_recusa(c.id, 'na_luta_e_pela_luta'); end if;
  if p_item not in ('pocao', 'vigor') then return public.mesa_recusa(c.id, 'item_desconhecido'); end if;
  if coalesce((c.itens ->> p_item)::int, 0) < 1 then return public.mesa_recusa(c.id, 'sem_item'); end if;
  if p_item = 'pocao' then
    if c.hp >= (c.heroi ->> 'max')::int then return public.mesa_recusa(c.id, 'vida_cheia'); end if;
    update public.mesa_campanhas set hp = least((heroi ->> 'max')::int, hp + coalesce((cfg ->> 'pocao_cura')::int, 8)) where id = c.id;
  else
    st := public.mesa_stamina_acerta(c.id); mx := coalesce((cfg #>> '{stamina,max}')::int, 30);
    if st >= mx then return public.mesa_recusa(c.id, 'stamina_cheia'); end if;
    update public.mesa_campanhas set stamina = mx, stamina_em = now() where id = c.id;
  end if;
  perform public.mesa_dar_item(c.id, p_item, -1);
  return public.mesa_feito(c.id, pedido, jsonb_build_object('bebeu', p_item));
end $$;

-- A Troca: só itens da campanha, com o preço lido do cfg (nunca do pedido).
create or replace function public.mesa_trocar(p_seq int, p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'trocar:' || coalesce(p_item, ''); r jsonb; c public.mesa_campanhas; cfg jsonb := public.mesa_cfg(); e jsonb; preco int;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if exists (select 1 from public.mesa_corpos where campanha_id = c.id and fim is null) then return public.mesa_recusa(c.id, 'caido'); end if;
  select v into e from jsonb_array_elements(cfg -> 'troca_PROVISORIO') v where v ->> 'item' = p_item limit 1;
  if e is null then return public.mesa_recusa(c.id, 'item_desconhecido'); end if;
  preco := greatest(0, coalesce((e ->> 'preco')::int, 0));
  if c.fichas < preco then return public.mesa_recusa(c.id, 'sem_fichas'); end if;
  update public.mesa_campanhas set fichas = fichas - preco where id = c.id;
  if p_item = 'recarga' then
    perform public.mesa_stamina_acerta(c.id);   -- a Recarga pode passar do máximo (§10.4)
    update public.mesa_campanhas set stamina = stamina + coalesce((e ->> 'stamina')::int, 0) where id = c.id;
  else
    perform public.mesa_dar_item(c.id, p_item, 1);
  end if;
  return public.mesa_feito(c.id, pedido, jsonb_build_object('trocou', p_item, 'preco', preco));
end $$;

-- O resgate (§6, D2, D3). Trava o resgatador (na porta) e depois o caído: o caído não
-- resgata ninguém, então duas travas cruzadas nunca se esperam (§6.8).
create or replace function public.mesa_resgatar(p_seq int, p_corpo uuid, p_modo text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'resgatar:' || p_corpo || ':' || coalesce(p_modo, ''); r jsonb; uid uuid := auth.uid();
        c public.mesa_campanhas; g public.mesa_progresso; k public.mesa_corpos; cfg jsonb := public.mesa_cfg(); apel text;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = uid and encerrada_em is null;
  if coalesce(p_modo, '') not in ('reviver', 'carregar') then raise exception 'modo de resgate invalido: %', p_modo; end if;
  if exists (select 1 from public.mesa_corpos where campanha_id = c.id and fim is null) then return public.mesa_recusa(c.id, 'caido'); end if;
  if c.encontro is not null then return public.mesa_recusa(c.id, 'encontro_pendente'); end if;
  select * into k from public.mesa_corpos where id = p_corpo;
  if k.id is null or k.fim is not null then return public.mesa_recusa(c.id, 'ja_levantou'); end if;
  perform 1 from public.mesa_campanhas where id = k.campanha_id for update;
  select * into k from public.mesa_corpos where id = p_corpo for update;
  if k.fim is not null then return public.mesa_recusa(c.id, 'ja_levantou'); end if;
  if k.usuario_id = uid then return public.mesa_recusa(c.id, 'proprio_corpo'); end if;
  if k.acorda_em <= now() then perform public.mesa_levantar(k.id, 'acordou', null, null); return public.mesa_recusa(c.id, 'ja_levantou'); end if;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = c.area;
  if k.edicao <> c.edicao or k.area <> c.area or k.casa <> g.pos then return public.mesa_recusa(c.id, 'longe'); end if;
  -- o Reviver só vale no corpo no chão; e o corpo nas costas de alguém ninguém pega
  if k.carregador is not null then return public.mesa_recusa(c.id, 'nas_costas'); end if;
  -- D3: conta com 7 dias, o mesmo par a cada 7 dias, 5 por dia
  if (select created_at from auth.users where id = uid) > now() - make_interval(days => coalesce((cfg #>> '{morte,conta_min_dias}')::int, 7)) then
    return public.mesa_recusa(c.id, 'conta_nova');
  end if;
  if exists (select 1 from public.mesa_resgates where resgatador = uid and caido = k.usuario_id
              and em > now() - make_interval(days => coalesce((cfg #>> '{morte,mesmo_par_dias}')::int, 7))) then
    return public.mesa_recusa(c.id, 'mesmo_par');
  end if;
  if (select count(*) from public.mesa_resgates where resgatador = uid and em > now() - interval '1 day')
     >= coalesce((cfg #>> '{morte,resgates_por_dia}')::int, 5) then
    return public.mesa_recusa(c.id, 'limite_do_dia');
  end if;
  if p_modo = 'reviver' then
    if coalesce((c.itens ->> 'reviver')::int, 0) < 1 then return public.mesa_recusa(c.id, 'sem_reviver'); end if;
    perform public.mesa_dar_item(c.id, 'reviver', -1);
    perform public.mesa_levantar(k.id, 'reviveu', null, uid);
  else
    if exists (select 1 from public.mesa_corpos where carregador = c.id and fim is null) then return public.mesa_recusa(c.id, 'ja_carrega'); end if;
    if k.pegadas >= coalesce((cfg #>> '{morte,pegadas_max}')::int, 3) then return public.mesa_recusa(c.id, 'pegadas'); end if;
    update public.mesa_corpos set carregador = c.id, carregado_em = now(), passos_carregado = 0, pegadas = pegadas + 1 where id = k.id;
    update public.mesa_campanhas set seq = seq + 1 where id = k.campanha_id;
    -- D2: quem carrega ganha a poção de VIGOR na hora de pegar
    perform public.mesa_dar_item(c.id, coalesce(cfg #>> '{morte,premio_carregar,item}', 'vigor'), coalesce((cfg #>> '{morte,premio_carregar,n}')::int, 1));
  end if;
  insert into public.mesa_resgates (resgatador, caido, corpo_id, modo) values (uid, k.usuario_id, k.id, p_modo);
  select usuario into apel from public.perfis where id = k.usuario_id;
  return public.mesa_feito(c.id, pedido, jsonb_build_object('resgate', jsonb_build_object('modo', p_modo, 'apelido', apel)));
end $$;

create or replace function public.mesa_largar_corpo(p_seq int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'largar'; r jsonb; c public.mesa_campanhas; k uuid;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  update public.mesa_corpos set carregador = null where carregador = c.id and fim is null returning campanha_id into k;
  if k is null then return public.mesa_recusa(c.id, 'nada_nas_costas'); end if;
  update public.mesa_campanhas set seq = seq + 1 where id = k;
  return public.mesa_feito(c.id, pedido, '{}'::jsonb);
end $$;

-- ============================================================== o chefe-duelo (§7)
-- [M0] O "abandona o duelo aberto + teto de 60 por hora" de `iniciar_duelo`, extraído
-- (o desenho o chamava de `duelos_abrir`): iniciar_duelo passa a chamar esta função
-- (substituição de texto, mais abaixo) e o chefe da Mesa usa a MESMA regra.
create or replace function public.duelos_antes_de_abrir(p_uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare abertos int;
begin
  update public.duelos set resultado = 'abandonado', encerrado_em = now() where usuario_id = p_uid and resultado is null;
  select count(*) into abertos from public.duelos where usuario_id = p_uid and iniciado_em > now() - interval '1 hour';
  if abertos >= 60 then raise exception 'muitos duelos iniciados nesta hora'; end if;
end $$;

create or replace function public.mesa_chefe_iniciar(p_seq int, p_deck text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'chefe:' || coalesce(p_deck, ''); r jsonb; uid uuid := auth.uid(); c public.mesa_campanhas;
        cfg jsonb := public.mesa_cfg(); chefe jsonb; nv int; nome text; duelo uuid; aberto text;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = uid and encerrada_em is null;
  if c.encontro ->> 'tipo' is distinct from 'chefe' then return public.mesa_recusa(c.id, 'sem_chefe'); end if;
  nv := (c.decks ->> p_deck)::int;
  if nv is null or nv < 1 then return public.mesa_recusa(c.id, 'deck_fora_do_evento'); end if;
  nome := case when nv > 1 then p_deck || '-' || nv else p_deck end;
  if public.ydk_do_deck_npc('mesa-decks', nome) is null then return public.mesa_recusa(c.id, 'deck_nao_montado'); end if;
  chefe := cfg -> 'areas' -> c.area -> 'chefe';
  if chefe ->> 'npc' is null or public.npc_do_evento(chefe ->> 'npc') is distinct from 'mesa' then
    return public.mesa_recusa(c.id, 'chefe_nao_configurado');
  end if;
  perform public.duelos_antes_de_abrir(uid);
  insert into public.duelos (usuario_id, npc, deck, deck_npc, origem, mesa_campanha, mesa_area)
  values (uid, chefe ->> 'npc', nome, nullif(btrim(coalesce(chefe ->> 'deck', '')), ''), 'mesa', c.id, c.area)
  returning id into duelo;
  update public.mesa_campanhas set encontro = jsonb_build_object('tipo', 'chefe', 'duelo_id', duelo) where id = c.id;
  return public.mesa_feito(c.id, pedido, jsonb_build_object('duelo', duelo));
end $$;

create or replace function public.mesa_chefe_recuar(p_seq int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'recuar'; r jsonb; c public.mesa_campanhas;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if c.encontro ->> 'tipo' is distinct from 'chefe' then return public.mesa_recusa(c.id, 'sem_chefe'); end if;
  -- cancelar não deixa duelo pendurado (§12)
  if c.encontro ? 'duelo_id' then
    update public.duelos set resultado = 'abandonado', encerrado_em = now()
     where id = (c.encontro ->> 'duelo_id')::uuid and resultado is null;
  end if;
  update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = c.area;
  update public.mesa_campanhas set encontro = null where id = c.id;
  return public.mesa_feito(c.id, pedido, '{}'::jsonb);
end $$;

-- Chamada de DENTRO de arena_encerrar_duelo (substituição abaixo). Nunca do navegador.
create or replace function public.mesa_chefe_resultado(p_duelo uuid, p_resultado text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d record;
begin
  select id, origem, mesa_campanha into d from public.duelos where id = p_duelo;
  if d.id is null or d.origem is distinct from 'mesa' then return null; end if;
  perform public.mesa_chefe_aplicar(d.mesa_campanha, p_duelo, p_resultado);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mesa_outros(p_area int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c uuid;
begin
  if auth.uid() is null then raise exception 'nao autenticado'; end if;
  select id into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if c is null then return jsonb_build_object('jogadores', '[]'::jsonb, 'corpos', '[]'::jsonb, 'total', 0); end if;
  return public.mesa_outros_de(c, p_area);
end $$;

-- ============================================================== a luta (só o serviço: a Edge)
create or replace function public.mesa_luta_ler(p_usuario uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; l public.mesa_lutas; cfg jsonb := public.mesa_cfg(); st int[];
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'so o servidor da luta le a luta'; end if;
  select * into c from public.mesa_campanhas where usuario_id = p_usuario and encerrada_em is null;
  if c.id is null then return jsonb_build_object('campanha', null, 'luta', null); end if;
  select * into l from public.mesa_lutas where id = (c.encontro ->> 'luta_id')::uuid and fechada_em is null;
  st := public.mesa_stamina_agora(c.stamina, c.stamina_em, cfg);
  return jsonb_build_object(
    'campanha', jsonb_build_object('id', c.id, 'seq', c.seq, 'ultima_hash', c.ultima_hash, 'ultima', c.ultima,
                                   'pocoes', coalesce((c.itens ->> 'pocao')::int, 0),
                                   'fuga', st[1] >= public.mesa_custo(cfg, 'fuga')),
    'luta', case when l.id is null then null else jsonb_build_object('id', l.id, 'inicio', l.inicio, 'estado', l.estado, 'regras_versao', l.regras_versao) end);
end $$;

create or replace function public.mesa_fechar_luta(p_camp uuid, p_luta uuid, p_desfecho text, p_estado jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; l public.mesa_lutas; g public.mesa_progresso; cfg jsonb := public.mesa_cfg();
        mx int; hp int; f int; dp int; premio jsonb; caido jsonb;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  select * into l from public.mesa_lutas where id = p_luta;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = l.area for update;
  mx := (c.heroi ->> 'max')::int; hp := (p_estado #>> '{eu,hp}')::int;
  if p_desfecho = 'vitoria' then
    f := public.mesa_inteiro(coalesce((cfg -> 'fichas_luta' ->> 0)::int, 1), coalesce((cfg -> 'fichas_luta' ->> 1)::int, 3))
         + case when l.mimico then coalesce((cfg ->> 'fichas_mimico_extra')::int, 3) else 0 end;
    perform public.mesa_limpar(c.id, l.area, l.casa);
    update public.mesa_campanhas set fichas = fichas + f, hp = least(mx, greatest(1, hp)) where id = c.id;
    -- os 25 DP pelo escritor único: a mesma casa da mesma edição paga uma vez por CONTA
    dp := public.mesa_creditar(c.usuario_id, 'luta:' || c.edicao || ':' || l.area || ':' || l.casa,
                               coalesce((cfg ->> 'dp_por_inimigo')::int, 25), '[]'::jsonb);
    premio := jsonb_build_object('fichas', f, 'dp', dp);
  elsif p_desfecho = 'derrota' then
    -- o corpo (§6.1): na casa do monstro, levanta na casa de onde veio; o que ele carregava volta ao chão
    update public.mesa_corpos set carregador = null where carregador = c.id and fim is null;
    insert into public.mesa_corpos (campanha_id, usuario_id, edicao, area, casa, anterior, luta_id, acorda_em)
    values (c.id, c.usuario_id, c.edicao, l.area, l.casa, g.anterior, l.id,
            now() + interval '1 hour' * coalesce((cfg #>> '{morte,espera_h}')::numeric, 24));
    update public.mesa_campanhas set hp = 0 where id = c.id;
    select jsonb_build_object('casa', k.casa, 'acorda_em', k.acorda_em) into caido from public.mesa_corpos k where k.campanha_id = c.id and k.fim is null;
  elsif p_desfecho = 'fuga' then
    perform public.mesa_stamina_acerta(c.id);
    update public.mesa_campanhas set stamina = greatest(0, stamina - public.mesa_custo(cfg, 'fuga')), hp = least(mx, greatest(1, hp)) where id = c.id;
    update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = l.area;
  else
    raise exception 'desfecho invalido: %', p_desfecho;
  end if;
  update public.mesa_lutas set fechada_em = now(), desfecho = p_desfecho, premio = premio where id = p_luta;
  update public.mesa_campanhas set encontro = null where id = c.id;
  return jsonb_build_object('premio', premio, 'caido', caido);
end $$;

create or replace function public.mesa_luta_gravar(p_usuario uuid, p_luta uuid, p_seq int, p_hash text, p_estado jsonb,
                                                   p_lance jsonb, p_consumo jsonb, p_desfecho text, p_regras text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; l public.mesa_lutas; np int; mx int; fechado jsonb := '{}'::jsonb; resp jsonb; s int;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'so o servidor da luta grava a luta'; end if;
  select * into c from public.mesa_campanhas where usuario_id = p_usuario and encerrada_em is null for update;
  if c.id is null then raise exception 'sem campanha ativa'; end if;
  if p_seq = c.seq - 1 and c.ultima_hash = p_hash then return c.ultima; end if;
  if p_seq is distinct from c.seq then return jsonb_build_object('ok', false, 'motivo', 'fora_de_ordem', 'seq', c.seq); end if;
  if c.encontro ->> 'luta_id' is distinct from p_luta::text then return jsonb_build_object('ok', false, 'motivo', 'sem_luta', 'seq', c.seq); end if;
  select * into l from public.mesa_lutas where id = p_luta for update;
  if l.fechada_em is not null then return jsonb_build_object('ok', false, 'motivo', 'luta_fechada', 'seq', c.seq); end if;
  -- a coerência barata (§5): nada negativo, a vida dentro do máximo, o desfecho igual ao do estado
  np := coalesce((p_consumo ->> 'pocao')::int, 0);
  mx := (c.heroi ->> 'max')::int;
  if np < 0 or np > coalesce((c.itens ->> 'pocao')::int, 0) then raise exception 'consumo de pocao (%) maior que o da campanha', np; end if;
  if (p_estado #>> '{eu,max}')::int is distinct from mx or (p_estado #>> '{eu,hp}')::int > mx
     or coalesce((p_estado ->> 'pocoes')::int, 0) < 0 then
    raise exception 'estado da luta incoerente';
  end if;
  if p_desfecho is distinct from nullif(p_estado ->> 'desfecho', '') then raise exception 'desfecho incoerente com o estado'; end if;
  update public.mesa_lutas set estado = p_estado, regras_versao = p_regras where id = p_luta;
  insert into public.mesa_lances (luta_id, seq, comandos, dados, turnos)
  values (p_luta, c.seq, array(select jsonb_array_elements_text(coalesce(p_lance -> 'comandos', '[]'::jsonb))),
          array(select (x #>> '{}')::smallint from jsonb_array_elements(coalesce(p_lance -> 'dados', '[]'::jsonb)) x),
          p_lance -> 'turnos');
  if np > 0 then perform public.mesa_dar_item(c.id, 'pocao', -np); end if;
  update public.mesa_campanhas set hp = least(mx, greatest(0, (p_estado #>> '{eu,hp}')::int)) where id = c.id;
  if p_desfecho is not null then fechado := public.mesa_fechar_luta(c.id, p_luta, p_desfecho, p_estado); end if;
  update public.mesa_campanhas set seq = seq + 1, ultima_hash = p_hash, ultima_em = clock_timestamp() where id = c.id returning seq into s;
  resp := jsonb_build_object('ok', true, 'seq', s, 'turnos', p_lance -> 'turnos', 'pode', p_lance -> 'pode', 'estado', p_estado,
                             'desfecho', p_desfecho, 'regras_versao', p_regras) || fechado;
  if p_desfecho is not null then resp := resp || jsonb_build_object('mesa', public.mesa_estado_de(c.id)); end if;
  update public.mesa_campanhas set ultima = resp where id = c.id;
  return resp;
end $$;

-- ============================================================== do admin
create or replace function public.mesa_publicar_mapa(p_edicao text, p_area int, p_mapa jsonb, p_semente bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h text;
begin
  if not public.eh_admin() then raise exception 'so admin publica mapa'; end if;
  insert into public.mesa_mapas (edicao, area, larg, alt, inicio, saida, casas, semente)
  values (p_edicao, p_area, (p_mapa ->> 'larg')::int, (p_mapa ->> 'alt')::int, (p_mapa ->> 'inicio')::int,
          (p_mapa ->> 'saida')::int, p_mapa -> 'casas', p_semente)
  returning hash into h;     -- edição em uso é recusada pelo gatilho; repetir a área é chave duplicada
  return jsonb_build_object('ok', true, 'hash', h);
end $$;
create or replace function public.mesa_ver_mapa(p_edicao text, p_area int) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'so admin ve mapa'; end if;
  return (select to_jsonb(m) from public.mesa_mapas m where edicao = p_edicao and area = p_area);
end $$;
-- Só os hashes, para o conferidor (`npm run mesa:check`) comparar com a ferramenta.
-- Não entrega casa nenhuma: o hash sem o gerador não reconstrói o mapa.
create or replace function public.mesa_mapas_hashes() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('edicao', edicao, 'area', area, 'hash', hash) order by edicao, area), '[]'::jsonb) from public.mesa_mapas;
$$;

-- ============================================================== permissões
-- O Supabase dá EXECUTE a anon/authenticated em função nova (0013): fecha TODAS as
-- mesa_* e abre só as do jogador, as do serviço e o conferidor.
do $grants$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname like 'mesa\_%' or p.proname in ('npc_do_evento', 'duelos_antes_de_abrir')) loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
end $grants$;
grant execute on function public.mesa_estado(), public.mesa_comecar(), public.mesa_andar(int, int), public.mesa_trocar_area(int, int),
  public.mesa_beber_pocao(int, text), public.mesa_trocar(int, text), public.mesa_resgatar(int, uuid, text), public.mesa_largar_corpo(int),
  public.mesa_chefe_iniciar(int, text), public.mesa_chefe_recuar(int), public.mesa_outros(int),
  public.mesa_publicar_mapa(text, int, jsonb, bigint), public.mesa_ver_mapa(text, int) to authenticated;
grant execute on function public.mesa_luta_ler(uuid), public.mesa_luta_gravar(uuid, uuid, int, text, jsonb, jsonb, jsonb, text, text) to service_role;
grant execute on function public.mesa_mapas_hashes() to anon, authenticated;

-- ============================================================== as funções que já existem
-- Por SUBSTITUIÇÃO DE TEXTO sobre a definição viva (a técnica da 0053/0062/0063):
-- trecho não achado, ou achado mais de uma vez, e a migration FALHA inteira. As
-- quebras de linha da definição viva são normalizadas antes (as arena_* foram
-- coladas com CRLF).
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

-- iniciar_duelo: o chefe não se enfrenta fora da Mesa (§8.1), e o "abandona + 60 por
-- hora" passa a ser a função única que o chefe da Mesa também usa.
select pg_temp.remenda('iniciar_duelo',
  E'  if uid is null then raise exception ''nao autenticado''; end if;\n',
  E'  if uid is null then raise exception ''nao autenticado''; end if;\n'
  || E'  -- Adversario de EVENTO (a Mesa do Mestre, 0065) so se enfrenta no evento.\n'
  || E'  if not public.eh_admin() and public.npc_do_evento(p_npc) is not null then\n'
  || E'    raise exception ''este adversario so se enfrenta no evento'';\n'
  || E'  end if;\n');
select pg_temp.remenda('iniciar_duelo',
  E'  update public.duelos\n     set resultado = ''abandonado'', encerrado_em = now()\n   where usuario_id = uid and resultado is null;\n\n'
  || E'  select count(*) into abertos from public.duelos\n   where usuario_id = uid and iniciado_em > now() - interval ''1 hour'';\n'
  || E'  if abertos >= 60 then raise exception ''muitos duelos iniciados nesta hora''; end if;\n',
  E'  -- O abandono do aberto e o teto por hora moram numa funcao so (0065): o chefe da Mesa usa a mesma.\n'
  || E'  perform public.duelos_antes_de_abrir(uid);\n');

-- encerrar_duelo: duelo da Mesa não aceita desfecho da página (no .exe o chefe não conta).
select pg_temp.remenda('encerrar_duelo',
  E'  if d.modo = ''arena'' then\n    raise exception ''duelo da arena: o desfecho e gravado pelo servidor'';\n  end if;\n',
  E'  if d.modo = ''arena'' then\n    raise exception ''duelo da arena: o desfecho e gravado pelo servidor'';\n  end if;\n'
  || E'  -- Duelo da MESA (0065): quem encerra e so a arena.\n'
  || E'  if d.origem = ''mesa'' then\n    raise exception ''duelo da Mesa: o desfecho e gravado pela arena'';\n  end if;\n');

-- premiar_vitoria: NPC de evento só paga no duelo do evento, na arena.
select pg_temp.remenda('premiar_vitoria',
  E'    raise exception ''duelo da arena: quem premia e o servidor'';\n  end if;\n',
  E'    raise exception ''duelo da arena: quem premia e o servidor'';\n  end if;\n'
  || E'  -- Adversario de EVENTO (0065) so paga no duelo do evento, provado pela arena.\n'
  || E'  if public.npc_do_evento(d.npc) is not null and not (d.origem = ''mesa'' and d.modo = ''arena'') then\n'
  || E'    raise exception ''adversario do evento: so paga no duelo do evento'';\n'
  || E'  end if;\n');

-- arena_montar_duelo: o caminho da Mesa (§8.3). O deck do jogador sai de `decks_npc`
-- (mesa-decks), conferido contra a campanha, e NUNCA cai para `decks_jogador`, nem por
-- nome igual: um deck pessoal chamado "insetos" não enfrenta o chefe.
select pg_temp.remenda('arena_montar_duelo',
  E'  select x.ydk into ydk_jog from public.decks_jogador x\n   where x.usuario_id = d.usuario_id and x.nome = d.deck;\n'
  || E'  if ydk_jog is null then\n    raise exception ''o deck "%" nao esta salvo na sua conta'', d.deck;\n  end if;\n',
  E'  if d.origem = ''mesa'' then\n'
  || E'    -- MESA (0065): so deck do evento que a campanha ganhou; o nivel pelo sufixo -N.\n'
  || E'    if not exists (select 1 from public.mesa_campanhas m\n'
  || E'                    where m.id = d.mesa_campanha and m.usuario_id = d.usuario_id\n'
  || E'                      and coalesce((m.decks ->> regexp_replace(d.deck, ''-[0-9]+$'', ''''))::int, 0)\n'
  || E'                          >= coalesce(nullif(substring(d.deck from ''-([0-9]+)$''), '''')::int, 1)) then\n'
  || E'      raise exception ''o deck "%" nao e um deck do evento desta campanha'', d.deck;\n'
  || E'    end if;\n'
  || E'    ydk_jog := public.ydk_do_deck_npc(''mesa-decks'', d.deck);\n'
  || E'    if ydk_jog is null then\n      raise exception ''o deck do evento "%" nao foi montado'', d.deck;\n    end if;\n'
  || E'  else\n'
  || E'  select x.ydk into ydk_jog from public.decks_jogador x\n   where x.usuario_id = d.usuario_id and x.nome = d.deck;\n'
  || E'  if ydk_jog is null then\n    raise exception ''o deck "%" nao esta salvo na sua conta'', d.deck;\n  end if;\n'
  || E'  end if;\n');
-- o deck do evento é conteúdo do admin: não passa pela banlist da conta (§8.3)
select pg_temp.remenda('arena_montar_duelo',
  E'  if not coalesce((select p.admin from public.perfis p where p.id = d.usuario_id), false) then\n',
  E'  if d.origem is distinct from ''mesa''\n     and not coalesce((select p.admin from public.perfis p where p.id = d.usuario_id), false) then\n');

-- arena_encerrar_duelo: o resultado vai à Mesa na MESMA transação, antes do prêmio
-- (o ramo do prêmio recusado sai cedo com `return`).
select pg_temp.remenda('arena_encerrar_duelo',
  E'  update public.duelos\n     set resultado = p_resultado, encerrado_em = now()\n   where id = p_duelo;\n',
  E'  update public.duelos\n     set resultado = p_resultado, encerrado_em = now()\n   where id = p_duelo;\n\n'
  || E'  -- O chefe da Mesa do Mestre (0065): o resultado volta para a campanha.\n'
  || E'  if d.origem = ''mesa'' then\n    perform public.mesa_chefe_resultado(p_duelo, p_resultado);\n  end if;\n');

-- Conferir depois de aplicar:
--   select proname, prosrc like '%0065%' from pg_proc where proname in
--     ('iniciar_duelo','encerrar_duelo','premiar_vitoria','arena_montar_duelo','arena_encerrar_duelo');   -- todas t
--   select proname, has_function_privilege('anon', oid, 'execute') from pg_proc where proname like 'mesa\_%';  -- só mesa_mapas_hashes t
--   select count(*) from public.conteudo where chave = 'mesa';                                              -- 1

/* ============================================================== AS PROVAS
   Rode DEPOIS de aplicar a 0065 e a 0066 (os mapas do bosque não são necessários:
   cada prova monta a edição 'prova', um corredor de 6 casas). Cole UM bloco por vez.
   Cada bloco termina em `raise exception 'PROVA OK ...'`, que DESFAZ tudo: a
   mensagem vermelha "PROVA OK" é o sucesso; qualquer outra é a falha. Usa as duas
   contas mais antigas do banco (precisam ter mais de 7 dias, por D3).

   O corredor:  0 inicio | 1 vazia | 2 fogueira | 3 monstro | 4 vazia | 5 chefe

-- ---------------------------------------------------------------- prova 1: andar e a sequência
do $p$
declare a uuid; b uuid; ca uuid; r jsonb;
begin
  select id into a from auth.users order by created_at limit 1;
  update public.conteudo set dados = jsonb_set(dados, '{edicao_atual}', '"prova"') where chave = 'mesa';
  insert into public.mesa_mapas (edicao, area, larg, alt, inicio, saida, casas) values ('prova', 0, 6, 1, 0, 5,
    '[["terra","inicio",null],["terra","vazia",null],["terra","descanso",null],["terra","monstro",58192742],["terra","vazia",null],["terra","chefe",52584282]]');
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (a, 'prova', '{"id":1,"nome":"H","raca":"Warrior","attr":"EARTH","nv":4,"atk":1500,"def":1000,"max":20}', 20, 30, '{"pocao":1,"reviver":1}')
  returning id into ca;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas) values (ca, 0, 0, 0, 0, '{0,1}');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  r := public.mesa_andar(0, 1);
  if not (r ->> 'ok')::boolean then raise exception 'FALHOU: andar para a vizinha: %', r ->> 'motivo'; end if;
  update public.mesa_campanhas set ultima_em = null where id = ca;
  -- controle: duas casas de uma vez
  r := public.mesa_andar(1, 3);
  if (r ->> 'ok')::boolean or r ->> 'motivo' <> 'longe' then raise exception 'FALHOU: duas casas passou (%)', r; end if;
  -- o reenvio (o mesmo seq, o mesmo pedido) devolve a mesma resposta sem andar
  r := public.mesa_andar(0, 1);
  if (r ->> 'seq')::int <> 1 or (select pos from public.mesa_progresso where campanha_id = ca) <> 1 then raise exception 'FALHOU: o reenvio andou de novo'; end if;
  -- controle: o seq velho com OUTRO pedido é recusado
  r := public.mesa_andar(0, 2);
  if r ->> 'motivo' is distinct from 'fora_de_ordem' then raise exception 'FALHOU: seq velho aceito (%)', r ->> 'motivo'; end if;
  raise exception 'PROVA OK 1: vizinha anda, duas casas nao; o reenvio devolve a mesma resposta; seq velho recusado';
end $p$;

-- ---------------------------------------------------------------- prova 2: a vitória paga 25 DP uma vez por casa
do $p$
declare a uuid; ca uuid; l uuid; dp0 int; dp1 int; r jsonb; est jsonb;
begin
  select id into a from auth.users order by created_at limit 1;
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (a, 'prova', '{"id":1,"nome":"H","raca":"Warrior","attr":"EARTH","nv":4,"atk":1500,"def":1000,"max":20}', 20, 30, '{}')
  returning id into ca;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas) values (ca, 0, 3, 2, 0, '{0,1,2,3,4}');
  dp0 := coalesce((select (dados ->> 'dp')::int from public.carteiras where usuario_id = a), (public.eco_const() ->> 'start_dp')::int);
  est := '{"v":1,"fase":"fim","desfecho":"vitoria","eu":{"hp":12,"max":20},"ele":{"hp":0,"max":5},"pocoes":0}';
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.role', 'service_role', true); perform set_config('request.jwt.claim.sub', '', true);
  insert into public.mesa_lutas (campanha_id, area, casa, monstro_id, inicio) values (ca, 0, 3, 58192742, '{}') returning id into l;
  update public.mesa_campanhas set encontro = jsonb_build_object('tipo', 'luta', 'luta_id', l) where id = ca;
  r := public.mesa_luta_gravar(a, l, 0, 'h1', est, '{"comandos":["atacar"],"dados":[6]}', '{}', 'vitoria', 'prova');
  if (r #>> '{premio,dp}')::int <> 25 then raise exception 'FALHOU: a vitoria nao pagou 25 (%)', r -> 'premio'; end if;
  -- controle: a MESMA casa, fechada de novo (outra luta), não paga
  insert into public.mesa_lutas (campanha_id, area, casa, monstro_id, inicio) values (ca, 0, 3, 58192742, '{}') returning id into l;
  update public.mesa_campanhas set encontro = jsonb_build_object('tipo', 'luta', 'luta_id', l) where id = ca;
  r := public.mesa_luta_gravar(a, l, 1, 'h2', est, '{"comandos":["atacar"],"dados":[6]}', '{}', 'vitoria', 'prova');
  if (r #>> '{premio,dp}')::int <> 0 then raise exception 'FALHOU: a mesma casa pagou duas vezes'; end if;
  select coalesce((dados ->> 'dp')::int, 0) into dp1 from public.carteiras where usuario_id = a;
  if dp1 - dp0 <> 25 then raise exception 'FALHOU: a carteira mudou % (esperava 25)', dp1 - dp0; end if;
  raise exception 'PROVA OK 2: 25 DP na primeira vitoria da casa, 0 na segunda, carteira +25';
end $p$;

-- ---------------------------------------------------------------- prova 3: o resgate
do $p$
declare a uuid; b uuid; ca uuid; cb uuid; k uuid; r jsonb;
begin
  select id into a from auth.users order by created_at limit 1;
  select id into b from auth.users order by created_at offset 1 limit 1;
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (a, 'prova', '{"id":1,"nome":"A","raca":"Warrior","attr":"EARTH","nv":4,"atk":1500,"def":1000,"max":20}', 20, 30, '{"reviver":1}') returning id into ca;
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (b, 'prova', '{"id":2,"nome":"B","raca":"Warrior","attr":"EARTH","nv":4,"atk":1500,"def":1000,"max":20}', 0, 30, '{"reviver":1}') returning id into cb;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas) values (ca, 0, 3, 2, 0, '{0,1,2,3,4}');
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas) values (cb, 0, 3, 4, 0, '{3,4,5}');
  insert into public.mesa_corpos (campanha_id, usuario_id, edicao, area, casa, anterior, acorda_em)
  values (cb, b, 'prova', 0, 3, 4, now() + interval '1 day') returning id into k;
  -- a mesma conta resgatando o próprio corpo é recusada
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  r := public.mesa_resgatar(0, k, 'reviver');
  if (r ->> 'ok')::boolean then raise exception 'FALHOU: o caido se resgatou'; end if;
  -- controle do Reviver: o corpo nas costas de alguém é recusado
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  update public.mesa_corpos set carregador = ca where id = k;
  r := public.mesa_resgatar(0, k, 'reviver');
  if r ->> 'motivo' is distinct from 'nas_costas' then raise exception 'FALHOU: reviveu corpo nas costas (%)', r ->> 'motivo'; end if;
  -- no chão, o Reviver levanta na casa de onde ele veio, com metade da vida
  update public.mesa_corpos set carregador = null where id = k;
  r := public.mesa_resgatar(0, k, 'reviver');
  if not (r ->> 'ok')::boolean then raise exception 'FALHOU: reviver no chao: %', r ->> 'motivo'; end if;
  if (select hp from public.mesa_campanhas where id = cb) <> 10 or (select pos from public.mesa_progresso where campanha_id = cb) <> 4 then
    raise exception 'FALHOU: levantou errado';
  end if;
  raise exception 'PROVA OK 3: o proprio corpo e o corpo nas costas recusados; no chao levanta na anterior com 50%%';
end $p$;

-- ---------------------------------------------------------------- prova 4: carregar até a fogueira, e os corpos na lista
do $p$
declare a uuid; b uuid; ca uuid; cb uuid; k uuid; r jsonb;
begin
  select id into a from auth.users order by created_at limit 1;
  select id into b from auth.users order by created_at offset 1 limit 1;
  -- o corredor de teste (cada prova se desfaz: a 4 anda, então monta o seu)
  update public.conteudo set dados = jsonb_set(dados, '{edicao_atual}', '"prova"') where chave = 'mesa';
  insert into public.mesa_mapas (edicao, area, larg, alt, inicio, saida, casas) values ('prova', 0, 6, 1, 0, 5,
    '[["terra","inicio",null],["terra","vazia",null],["terra","descanso",null],["terra","monstro",58192742],["terra","vazia",null],["terra","chefe",52584282]]');
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (a, 'prova', '{"id":1,"nome":"A","raca":"Warrior","attr":"EARTH","nv":4,"atk":1500,"def":1000,"max":20}', 20, 30, '{}') returning id into ca;
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (b, 'prova', '{"id":2,"nome":"B","raca":"Warrior","attr":"EARTH","nv":4,"atk":1500,"def":1000,"max":20}', 0, 30, '{}') returning id into cb;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas) values (ca, 0, 3, 4, 0, '{0,1,2,3,4}');
  -- o caído NUNCA viu a fogueira (casa 2)
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas) values (cb, 0, 3, 4, 0, '{3,4,5}');
  insert into public.mesa_corpos (campanha_id, usuario_id, edicao, area, casa, anterior, acorda_em)
  values (cb, b, 'prova', 0, 3, 4, now() + interval '1 minute') returning id into k;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', a::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  -- o corpo com acorda_em daqui a um minuto aparece para os outros
  if jsonb_array_length(public.mesa_outros(0) -> 'corpos') <> 1 then raise exception 'FALHOU: o corpo nao aparece'; end if;
  r := public.mesa_resgatar(0, k, 'carregar');
  if not (r ->> 'ok')::boolean then raise exception 'FALHOU: pegar o corpo: %', r ->> 'motivo'; end if;
  if (select (itens ->> 'vigor')::int from public.mesa_campanhas where id = ca) <> 1 then raise exception 'FALHOU: sem a pocao de vigor (D2)'; end if;
  update public.mesa_campanhas set ultima_em = null where id = ca;
  -- controle: a fogueira que ele não viu não entrega
  r := public.mesa_andar(1, 2);
  if r #>> '{casa,nao_conhece}' is null or (select fim from public.mesa_corpos where id = k) is not null then raise exception 'FALHOU: entregou numa fogueira desconhecida'; end if;
  -- a que ele viu entrega: volta um passo e entra de novo, com a casa 2 nas vistas dele
  update public.mesa_progresso set vistas = '{2,3,4,5}' where campanha_id = cb;
  update public.mesa_campanhas set ultima_em = null where id = ca;
  r := public.mesa_andar(2, 1);
  update public.mesa_campanhas set ultima_em = null where id = ca;
  r := public.mesa_andar(3, 2);
  if (select fim from public.mesa_corpos where id = k) is distinct from 'fogueira' or (select pos from public.mesa_progresso where campanha_id = cb) <> 2 then
    raise exception 'FALHOU: nao entregou na fogueira que ele viu';
  end if;
  -- o corpo com acorda_em passado some da lista dos outros
  insert into public.mesa_corpos (campanha_id, usuario_id, edicao, area, casa, anterior, acorda_em, caiu_em)
  values (cb, b, 'prova', 0, 3, 4, now() - interval '1 minute', now() - interval '1 day');
  if jsonb_array_length(public.mesa_outros(0) -> 'corpos') <> 0 then raise exception 'FALHOU: o corpo que acordou continua na lista'; end if;
  raise exception 'PROVA OK 4: pegar da o vigor; fogueira desconhecida nao entrega, a vista entrega; quem acordou some da lista';
end $p$;

-- ---------------------------------------------------------------- prova 5: a trava do deck e o chefe fora do evento
do $p$
declare a uuid; b uuid; ca uuid; d1 uuid; d2 uuid; d3 uuid; r jsonb; outro text; ok boolean;
begin
  select id into a from auth.users order by created_at limit 1;
  select id into b from auth.users order by created_at offset 1 limit 1;
  update public.perfis set admin = true where id = a;     -- só para pular a banlist do deck pessoal de teste
  update public.perfis set admin = false where id = b;
  update public.conteudo set dados = dados || '[{"id":"mesa-chefe-prova","name":"Chefe","evento":"mesa"}]'::jsonb where chave = 'npcs';
  insert into public.decks_npc (npc, nome, ydk) values ('mesa-decks', 'insetos', E'#main\n58192742\n'), ('mesa-chefe-prova', 'chefe', E'#main\n52584282\n')
  on conflict do nothing;
  insert into public.decks_jogador (usuario_id, nome, ydk) values (a, 'insetos', E'#main\n89091579\n') on conflict do nothing;
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, decks)
  values (a, 'prova', '{"id":1,"max":20}', 20, 30, '{"insetos":1}') returning id into ca;
  insert into public.duelos (usuario_id, npc, deck, deck_npc, origem, mesa_campanha, mesa_area) values (a, 'mesa-chefe-prova', 'insetos', 'chefe', 'mesa', ca, 0) returning id into d1;
  insert into public.duelos (usuario_id, npc, deck, deck_npc, origem, mesa_campanha, mesa_area) values (a, 'mesa-chefe-prova', 'insetos', 'chefe', 'mesa', ca, 0) returning id into d2;
  insert into public.duelos (usuario_id, npc, deck, deck_npc) values (a, 'mesa-chefe-prova', 'insetos', 'chefe') returning id into d3;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('request.jwt.claim.role', 'service_role', true); perform set_config('request.jwt.claim.sub', '', true);
  r := public.arena_montar_duelo(d1, a);
  if r ->> 'deck' not like '%58192742%' then raise exception 'FALHOU: o duelo da Mesa nao usou o deck do evento'; end if;
  -- controle: sem o deck na campanha, o MESMO nome no decks_jogador não serve
  update public.mesa_campanhas set decks = '{}' where id = ca;
  begin r := public.arena_montar_duelo(d2, a); ok := true; exception when others then ok := false; end;
  if ok then raise exception 'FALHOU: o deck pessoal de mesmo nome abriu o duelo da Mesa'; end if;
  -- e o duelo normal com esse nome abre o deck pessoal
  r := public.arena_montar_duelo(d3, a);
  if r ->> 'deck' not like '%89091579%' then raise exception 'FALHOU: o duelo normal nao abriu o deck pessoal'; end if;
  -- o chefe por iniciar_duelo é recusado; o controle (um NPC sem evento) abre
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', b::text, true); perform set_config('request.jwt.claim.role', 'authenticated', true);
  begin perform public.iniciar_duelo('mesa-chefe-prova', null, null, '999.0.0', '999.0.0', null); ok := true; exception when others then ok := false; end;
  if ok then raise exception 'FALHOU: o chefe abriu fora do evento'; end if;
  select v ->> 'id' into outro from public.conteudo c, jsonb_array_elements(c.dados) v where c.chave = 'npcs' and not v ? 'evento' limit 1;
  perform public.iniciar_duelo(outro, null, null, '999.0.0', '999.0.0', null);
  raise exception 'PROVA OK 5: deck do evento abre a Mesa, o pessoal de mesmo nome nao; chefe fora do evento recusado, NPC comum abre';
end $p$;
*/

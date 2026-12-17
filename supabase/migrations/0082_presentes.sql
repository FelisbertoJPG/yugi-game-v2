-- 0082 — PRESENTES: o admin dá cartas e/ou um Deck Estrutural a um jogador,
--        e ele recebe o popup do deck inicial (17/12/2026).
--
-- O dono deu o "Kisara Sacrifice" a um jogador pelo caminho da 0081 (só deck,
-- só SQL) e pediu: "criar a possibilidade de dar presentes nesse estilo de
-- popup". Daqui em diante um PRESENTE é uma linha em `presentes`: as cartas
-- (já creditadas na Coleção), o deck (já entregue, 1 por conta) e um recado.
-- A home mostra cada presente não avisado num popup, e [Receber] grava
-- `avisado_em`.
--
-- Quem dá é o ADMIN, pela tela `web/presentes.html` (Área de Teste), chamando
-- `admin_presentear` — a trava é `eh_admin()` AQUI, não a tela. As cartas não
-- passam pela Lista: presente pode ser carta que ainda não sai em pacote (mas o
-- deck com ela continua recusado em `salvar_deck` enquanto ela não estiver na
-- lista ativa — o presente não abre a porta dos fundos da banlist).
--
-- A 0081 (`compras_estruturais.presente`, `presentear_estrutural`) continua de
-- pé para o caminho por SQL; o deck dado AQUI não usa aquela marca, para não
-- abrir dois popups do mesmo presente.

create table if not exists public.presentes (
  id         bigserial primary key,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  cartas     jsonb not null default '[]'::jsonb,   -- [{id, qtd, nome}]
  deck_id    text,                                  -- o estrutural, se houve
  deck_nome  text,                                  -- o nome que ele ganhou em `decks_jogador`
  mensagem   text,
  dado_por   uuid references auth.users(id) on delete set null,
  criado_em  timestamptz not null default now(),
  avisado_em timestamptz
);

create index if not exists presentes_pendentes_idx
  on public.presentes (usuario_id) where avisado_em is null;

-- Ninguém lê nem grava direto: só pelas funções abaixo.
alter table public.presentes enable row level security;
revoke all on table public.presentes from public, anon, authenticated;

-- ---------------------------------------------------------------- as cartas
-- Normaliza a lista (mesmo id somado, 1 a 3 cópias por carta, até 30 cartas
-- diferentes), credita na Coleção e devolve os itens como ficaram. Interna: só
-- `admin_presentear` e o papel de serviço chamam.
create or replace function public.creditar_cartas_de_presente(p_usuario uuid, p_cartas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  itens jsonb;
  col   jsonb;
  r     record;
begin
  if p_cartas is null or jsonb_typeof(p_cartas) <> 'array' or jsonb_array_length(p_cartas) = 0 then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'qtd', x.qtd, 'nome', x.nome) order by x.ord), '[]'::jsonb)
    into itens
    from (select (e->>'id')::bigint as id,
                 least(3, sum(greatest(1, least(3, coalesce((e->>'qtd')::int, 1)))))::int as qtd,
                 max(nullif(btrim(e->>'nome'), '')) as nome,
                 min(t.ord) as ord
            from jsonb_array_elements(p_cartas) with ordinality as t(e, ord)
           group by (e->>'id')::bigint) x
   where x.id > 0;

  if jsonb_array_length(itens) > 30 then raise exception 'presente com cartas demais (max 30 diferentes)'; end if;
  if jsonb_array_length(itens) = 0 then return itens; end if;

  select coalesce(dados->'collection', '{}'::jsonb) into col
    from public.carteiras where usuario_id = p_usuario
     for update;
  if not found then
    raise exception 'esta conta ainda nao tem carteira (o jogador precisa ter aberto o jogo uma vez)';
  end if;

  for r in select (e->>'id')::bigint as id, (e->>'qtd')::int as qtd from jsonb_array_elements(itens) e loop
    col := jsonb_set(col, array[r.id::text], to_jsonb(coalesce((col->>r.id::text)::int, 0) + r.qtd), true);
  end loop;

  update public.carteiras
     set dados = coalesce(dados, '{}'::jsonb) || jsonb_build_object('collection', col)
   where usuario_id = p_usuario;

  return itens;
end;
$$;

-- ---------------------------------------------------------------- dar
/**
 * O admin dá um presente: cartas (`[{id, qtd, nome}]`), um Deck Estrutural
 * (`p_deck`, o id) ou os dois, com um recado opcional. Tudo ou nada: o deck é
 * conferido ANTES de qualquer carta ser creditada, e uma recusa desfaz tudo.
 */
create or replace function public.admin_presentear(
  p_usuario  uuid,
  p_cartas   jsonb default '[]'::jsonb,
  p_deck     text  default null,
  p_mensagem text  default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  d     record;
  v     jsonb;
  ent   jsonb;
  itens jsonb;
  novo  bigint;
  msg   text := nullif(left(btrim(coalesce(p_mensagem, '')), 200), '');
begin
  -- `auth.uid()` nulo é o SQL Editor / papel de serviço: o dono, de propósito.
  if auth.uid() is not null and not public.eh_admin() then
    raise exception 'so admin pode dar presentes';
  end if;
  if not exists (select 1 from public.perfis where id = p_usuario) then
    raise exception 'jogador nao encontrado';
  end if;

  p_deck := nullif(btrim(coalesce(p_deck, '')), '');
  if p_deck is not null then
    select * into d from public.decks_estruturais where id = p_deck;
    if d is null then raise exception 'deck estrutural "%" nao existe', p_deck; end if;
    v := public.validar_deck_estrutural(d.ydk);
    if not (v->>'ok')::boolean then raise exception 'o deck "%" esta incompleto', d.nome; end if;
    if exists (select 1 from public.compras_estruturais c where c.usuario_id = p_usuario and c.deck_id = p_deck) then
      raise exception 'este jogador ja tem o deck "%"', d.nome;
    end if;
  end if;

  itens := public.creditar_cartas_de_presente(p_usuario, coalesce(p_cartas, '[]'::jsonb));

  if p_deck is not null then
    ent := public.entregar_estrutural(p_usuario, p_deck);
    if ent is null then raise exception 'nao consegui entregar o deck "%"', d.nome; end if;
  end if;

  if jsonb_array_length(itens) = 0 and ent is null then
    raise exception 'presente vazio: escolha ao menos uma carta ou um deck';
  end if;

  insert into public.presentes (usuario_id, cartas, deck_id, deck_nome, mensagem, dado_por)
  values (p_usuario, itens, p_deck, ent->>'deck', msg, auth.uid())
  returning id into novo;

  return jsonb_build_object('id', novo, 'cartas', itens, 'deck', ent->>'deck', 'mensagem', msg);
end;
$$;

-- ---------------------------------------------------------------- receber
-- Os presentes ainda não avisados desta conta, do mais velho ao mais novo.
create or replace function public.presentes_pendentes()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'nao autenticado'; end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id, 'cartas', p.cartas, 'mensagem', p.mensagem,
             'deck', case when p.deck_id is null then null else jsonb_build_object(
                       'id', p.deck_id, 'nome', coalesce(p.deck_nome, e.nome), 'capa', e.capa,
                       'cartas', (select count(*) from public.ydk_cartas(e.ydk))) end)
             order by p.id), '[]'::jsonb)
      from public.presentes p
      left join public.decks_estruturais e on e.id = p.deck_id
     where p.usuario_id = auth.uid() and p.avisado_em is null);
end;
$$;

-- [Receber]: o popup daquele presente não volta.
create or replace function public.presente_visto(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'nao autenticado'; end if;
  update public.presentes set avisado_em = now()
   where id = p_id and usuario_id = auth.uid() and avisado_em is null;
end;
$$;

-- ---------------------------------------------------------------- quem chama
revoke all on function public.creditar_cartas_de_presente(uuid, jsonb)          from public, anon, authenticated;
revoke all on function public.admin_presentear(uuid, jsonb, text, text)          from public, anon;
revoke all on function public.presentes_pendentes()                              from public, anon;
revoke all on function public.presente_visto(bigint)                             from public, anon;
grant execute on function public.admin_presentear(uuid, jsonb, text, text)       to authenticated, service_role;
grant execute on function public.presentes_pendentes()                           to authenticated;
grant execute on function public.presente_visto(bigint)                          to authenticated;

-- Conferir depois de aplicar:
--   select has_function_privilege('authenticated', 'public.creditar_cartas_de_presente(uuid,jsonb)', 'execute');  -- f
--   select count(*) from public.presentes;                                                                         -- 0

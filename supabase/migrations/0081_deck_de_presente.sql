-- 0081 — DECK ESTRUTURAL DE PRESENTE, para UMA conta (17/12/2026).
--
-- O dono pediu: dar o "Kisara Sacrifice" só para um jogador, com o mesmo popup
-- do deck inicial (0079). Marcar o deck como `inicial` não serve — o
-- `decks_iniciais_pendentes` entrega todo deck `inicial` a QUEM abrir a home.
--
-- O presente é marcado na própria posse: `compras_estruturais.presente`. O
-- popup passa a abrir para `inicial` OU `presente` ainda não avisado, e diz
-- qual dos dois foi (`presente` na resposta), porque o texto do inicial ("todo
-- duelista começa com este deck") seria mentira num presente. Compra da Loja
-- continua sem popup (`presente` falso).
--
-- Dar um deck a alguém, daqui em diante, é uma linha no SQL Editor:
--   select public.presentear_estrutural('<uuid da conta>', '<id do estrutural>');
-- Só o papel de serviço executa (o SQL Editor e o MCP do dono).

alter table public.compras_estruturais
  add column if not exists presente boolean not null default false;

create or replace function public.decks_iniciais_pendentes()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  d   record;
  res jsonb;
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  perform public.carteira_minha();

  for d in select e.id from public.decks_estruturais e where e.inicial order by e.ordem nulls last, e.id loop
    perform public.entregar_estrutural(uid, d.id);   -- já é dele: pula
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'nome', e.nome, 'deck', c.nome_do_deck, 'capa', e.capa,
           'cartas', (select count(*) from public.ydk_cartas(e.ydk)),
           'presente', c.presente and not e.inicial)
           order by e.ordem nulls last, e.id), '[]'::jsonb)
    into res
    from public.compras_estruturais c
    join public.decks_estruturais e on e.id = c.deck_id
   where c.usuario_id = uid and (e.inicial or c.presente) and c.avisado_em is null;

  return res;
end;
$$;

-- Entrega (se ainda não é dele) e marca como presente não avisado: o popup abre
-- no próximo boot da home daquela conta. Devolve a posse, ou nulo se o deck não
-- existe / está incompleto / a conta não tem carteira.
create or replace function public.presentear_estrutural(p_usuario uuid, p_deck text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r record;
begin
  perform public.entregar_estrutural(p_usuario, p_deck);
  update public.compras_estruturais
     set presente = true
   where usuario_id = p_usuario and deck_id = p_deck and avisado_em is null
  returning deck_id, nome_do_deck, comprado_em into r;
  if r is null then return null; end if;
  return jsonb_build_object('deck', r.deck_id, 'nome', r.nome_do_deck, 'entregue_em', r.comprado_em);
end;
$$;

revoke all on function public.decks_iniciais_pendentes() from public, anon;
grant execute on function public.decks_iniciais_pendentes() to authenticated;
revoke all on function public.presentear_estrutural(uuid, text) from public, anon, authenticated;
grant execute on function public.presentear_estrutural(uuid, text) to service_role;

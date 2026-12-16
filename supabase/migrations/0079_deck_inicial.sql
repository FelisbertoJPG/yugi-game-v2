-- 0079 — o DECK INICIAL (16/12/2026).
--
-- O dono montou o Deck Estrutural "Starter Deck" (`starter-deck`, fora da Loja,
-- preço 0) e pediu: todo mundo começa com ele, e um popup avisa que ele chegou
-- — uma vez só; recebido, o popup não aparece mais.
--
-- A ENTREGA é a que já existe para o bônus de vitória (`entregar_estrutural`,
-- 0050): credita as cartas na Coleção, cria a cópia em `decks_jogador` e grava
-- a posse em `compras_estruturais` (1 por conta — chamar de novo não duplica).
--
-- Ela é PREGUIÇOSA, no primeiro boot da home depois desta migration, e não um
-- gatilho na criação da conta: assim vale igual para as contas que já existem
-- e para as novas, sem varrer ninguém aqui — e a carteira, que nasce sob
-- demanda (`carteira_minha`), já existe quando a entrega precisa dela.
--
-- O AVISO mora na própria posse: `compras_estruturais.avisado_em`, nulo até a
-- pessoa tocar em [Receber]. Só os decks marcados `inicial` entram nessa conta;
-- um estrutural comprado na Loja nunca abre o popup.

alter table public.decks_estruturais
  add column if not exists inicial boolean not null default false;

alter table public.compras_estruturais
  add column if not exists avisado_em timestamptz;

update public.decks_estruturais set inicial = true where id = 'starter-deck';

-- Entrega os decks iniciais que a conta ainda não tem e devolve os que ela
-- ainda não viu chegar: [{id, nome, deck, capa, cartas}].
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

  -- A carteira nasce aqui se ainda não existe: sem ela a entrega não tem onde
  -- creditar as cartas e devolveria nulo.
  perform public.carteira_minha();

  for d in select e.id from public.decks_estruturais e where e.inicial order by e.ordem nulls last, e.id loop
    perform public.entregar_estrutural(uid, d.id);   -- já é dele: pula
  end loop;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'nome', e.nome, 'deck', c.nome_do_deck, 'capa', e.capa,
           'cartas', (select count(*) from public.ydk_cartas(e.ydk)))
           order by e.ordem nulls last, e.id), '[]'::jsonb)
    into res
    from public.compras_estruturais c
    join public.decks_estruturais e on e.id = c.deck_id
   where c.usuario_id = uid and e.inicial and c.avisado_em is null;

  return res;
end;
$$;

-- [Receber]: o popup daquele deck não aparece mais.
create or replace function public.deck_inicial_visto(p_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'nao autenticado'; end if;
  update public.compras_estruturais
     set avisado_em = now()
   where usuario_id = auth.uid() and deck_id = p_id and avisado_em is null;
end;
$$;

revoke all on function public.decks_iniciais_pendentes() from public, anon;
revoke all on function public.deck_inicial_visto(text) from public, anon;
grant execute on function public.decks_iniciais_pendentes() to authenticated;
grant execute on function public.deck_inicial_visto(text) to authenticated;

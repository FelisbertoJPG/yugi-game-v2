-- 0064 — AS ANIMAÇÕES DAS CARTAS NA LOJA
--
-- O pedido (12/12/2026): a invocação e a destruição têm uma animação padrão, de
-- graça, e as outras entram na Loja por 1000 DP cada; na hora de montar o deck se
-- escolhe qual usar. *O código diz o que existe* (`web/js/efeitosduelo.js`); aqui
-- fica o que se VENDE, e quem tem o quê.
--
-- Três peças:
--   1. dois tipos novos de item, e os sete itens;
--   2. `comprar_item`, que vale para qualquer item com `na_loja`;
--   3. a fechadura: o deck salvo perde a animação que a conta não tem. A escolha
--      viaja no próprio `.ydk` (`#invocacao`, `#destruicao`), que é o que o outro
--      jogador recebe no multiplayer, então sem isto um `salvar_deck` feito na mão
--      mostraria de graça o que se vende.

-- ---------------------------------------------------------------------------
-- 1. Os itens. O id é `<tipo>-<animação>`.
alter table public.itens drop constraint if exists itens_tipo_check;
alter table public.itens add constraint itens_tipo_check
  check (tipo in ('generico', 'sleeve', 'playmat', 'deckbox',
                  'cabelo', 'roupa', 'calca', 'sapato',
                  'invocacao', 'destruicao'));

insert into public.itens (id, tipo, nome, preco, na_loja, ordem) values
  ('invocacao-pancada',    'invocacao',  'Pancada',   1000, true, 1),
  ('invocacao-energia',    'invocacao',  'Energia',   1000, true, 2),
  ('destruicao-estilhaco', 'destruicao', 'Estilhaço', 1000, true, 3),
  ('destruicao-queima',    'destruicao', 'Queima',    1000, true, 4),
  ('destruicao-corte',     'destruicao', 'Corte',     1000, true, 5),
  ('destruicao-explosao',  'destruicao', 'Explosão',  1000, true, 6),
  ('destruicao-dissolver', 'destruicao', 'Dissolver', 1000, true, 7)
on conflict (id) do nothing;   -- rodar de novo não desfaz um preço já mudado

-- ---------------------------------------------------------------------------
-- 2. A compra. Uma vez por conta, como o Deck Estrutural.
create or replace function public.comprar_item(p_item text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  uid uuid := auth.uid();
  i   record;
  dp  int;
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  select * into i from public.itens where id = p_item and na_loja;
  if i is null then raise exception 'este item nao esta a venda'; end if;

  -- `carteira_minha` cria a carteira de quem ainda não tem; a trava vem depois,
  -- para dois cliques ao mesmo tempo não lerem o mesmo saldo.
  perform public.carteira_minha();
  select (dados->>'dp')::int into dp from public.carteiras where usuario_id = uid for update;

  if exists (select 1 from public.itens_do_jogador j where j.usuario_id = uid and j.item_id = i.id) then
    raise exception 'voce ja tem este item';
  end if;
  if coalesce(dp, 0) < i.preco then raise exception 'DP insuficiente'; end if;

  update public.carteiras
     set dados = dados || jsonb_build_object('dp', dp - i.preco)
   where usuario_id = uid;
  insert into public.itens_do_jogador (usuario_id, item_id) values (uid, i.id);

  return jsonb_build_object('ok', true, 'id', i.id, 'nome', i.nome, 'preco', i.preco,
                            'carteira', public.carteira_minha());
end;
$$;

revoke all on function public.comprar_item(text) from public, anon;
grant execute on function public.comprar_item(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. A fechadura, na tabela: pega `salvar_deck`, a compra de estrutural e o que
--    vier depois. Tira a linha em vez de recusar o deck: a animação é enfeite, e
--    um deck não pode deixar de salvar por causa dela.
create or replace function public.decks_jogador_valida_animacao()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  t text;
  v text;
begin
  foreach t in array array['invocacao', 'destruicao'] loop
    v := substring(new.ydk from '(?n)^#' || t || '[ \t]+([a-z-]+)[ \t\r]*$');
    if v is not null and not exists (
         select 1 from public.itens_do_jogador j
          where j.usuario_id = new.usuario_id and j.item_id = t || '-' || v) then
      new.ydk := regexp_replace(new.ydk, '(^|\n)#' || t || '[^\n]*', '\1', 'g');
    end if;
  end loop;
  return new;
end;
$$;

-- Gatilho não é rota: sem isto a API a ofereceria como função (ver a 0055).
revoke all on function public.decks_jogador_valida_animacao() from public, anon, authenticated;

drop trigger if exists decks_jogador_animacao on public.decks_jogador;
create trigger decks_jogador_animacao
  before insert or update of ydk on public.decks_jogador
  for each row execute function public.decks_jogador_valida_animacao();

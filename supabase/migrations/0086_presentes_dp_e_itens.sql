-- 0086: PRESENTES com DP e itens, além de cartas e deck (o dono, 19/12/2026).
--
-- Um presente passa a levar qualquer combinação de cartas, um Deck Estrutural, DP e
-- itens. Continua tudo ou nada: uma recusa no meio desfaz o presente inteiro.
--
-- `p_itens` = [{ "tipo", "id", "qtd" }]:
--   icone                                 ícone de perfil (um por conta)
--   generico, sleeve, playmat, deckbox    o catálogo `itens` (um por conta)
--   mesa                                  pocao, vigor ou reviver, de 1 a 20, na mochila da
--                                         campanha ABERTA (sem campanha, é recusado)
--
-- Quem ainda não tem carteira ganha uma aqui, com o saldo inicial de sempre. Antes o
-- presente era recusado até a pessoa abrir o jogo.
--
-- A função antiga (4 parâmetros) é DERRUBADA: com as duas de pé, a chamada de 4 seria
-- ambígua. Os parâmetros novos têm padrão, e a tela antiga continua funcionando.
--
-- Aplicar à mão no SQL Editor, depois da 0085.

alter table public.presentes
  add column if not exists dp    int   not null default 0,
  add column if not exists itens jsonb not null default '[]'::jsonb;   -- [{tipo, id, nome, qtd}]

drop function if exists public.admin_presentear(uuid, jsonb, text, text);

create or replace function public.admin_presentear(
  p_usuario  uuid,
  p_cartas   jsonb default '[]'::jsonb,
  p_deck     text  default null,
  p_mensagem text  default null,
  p_dp       int   default 0,
  p_itens    jsonb default '[]'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  d        record;
  v        jsonb;
  ent      jsonb;
  v_cartas jsonb;
  v_itens  jsonb := '[]'::jsonb;
  v_dp     int   := coalesce(p_dp, 0);
  v_item   jsonb;
  v_dado   jsonb;
  v_nome   text;
  v_qtd    int;
  v_camp   uuid;
  novo     bigint;
  msg      text := nullif(left(btrim(coalesce(p_mensagem, '')), 200), '');
begin
  -- `auth.uid()` nulo é o SQL Editor / papel de serviço: o dono, de propósito.
  if auth.uid() is not null and not public.eh_admin() then
    raise exception 'so admin pode dar presentes';
  end if;
  if not exists (select 1 from public.perfis where id = p_usuario) then
    raise exception 'jogador nao encontrado';
  end if;
  if v_dp < 0 or v_dp > 1000000 then raise exception 'DP fora do limite (de 0 a 1.000.000)'; end if;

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

  -- os itens, antes da carteira: a mesma ordem de trava da compra na Mesa (0073)
  if jsonb_typeof(coalesce(p_itens, '[]'::jsonb)) <> 'array' then raise exception 'lista de itens invalida'; end if;
  if jsonb_array_length(coalesce(p_itens, '[]'::jsonb)) > 30 then raise exception 'itens demais (max 30)'; end if;
  for v_item in select t.x from jsonb_array_elements(coalesce(p_itens, '[]'::jsonb)) as t(x) loop
    if v_item->>'tipo' = 'mesa' then
      v_nome := case v_item->>'id' when 'pocao' then 'Poção de vida' when 'vigor' then 'Poção de vigor'
                                   when 'reviver' then 'Reviver' end;
      if v_nome is null then raise exception 'item da Mesa "%" nao existe', v_item->>'id'; end if;
      v_qtd := greatest(1, least(20, coalesce((v_item->>'qtd')::int, 1)));
      select c.id into v_camp from public.mesa_campanhas c
       where c.usuario_id = p_usuario and c.encerrada_em is null for update;
      if v_camp is null then
        raise exception 'este jogador ainda nao comecou a Mesa do Mestre, e % so cabe na mochila de la', v_nome;
      end if;
      perform public.mesa_dar_item(v_camp, v_item->>'id', v_qtd);
      v_itens := v_itens || jsonb_build_object('tipo', 'mesa', 'id', v_item->>'id', 'nome', v_nome, 'qtd', v_qtd);
    elsif v_item->>'tipo' in ('icone', 'generico', 'sleeve', 'playmat', 'deckbox') then
      v_dado := public.entregar_item_bonus(p_usuario, v_item->>'tipo', v_item->>'id');
      if v_dado is null then
        raise exception 'este jogador ja tem "%", ou o item nao existe mais', coalesce(v_item->>'nome', v_item->>'id');
      end if;
      -- sem a imagem: ela é lida do catálogo na hora do popup
      v_itens := v_itens || jsonb_build_object('tipo', v_dado->>'tipo', 'id', v_dado->>'id', 'nome', v_dado->>'nome', 'qtd', 1);
    else
      raise exception 'tipo de item desconhecido: %', v_item->>'tipo';
    end if;
  end loop;

  -- a carteira de quem nunca abriu o jogo, como em `carteira_minha`
  insert into public.carteiras (usuario_id, dados)
  values (p_usuario, jsonb_build_object('dp', (public.eco_const()->>'start_dp')::int,
                                        'collection', '{}'::jsonb, 'pity', '{}'::jsonb, 'urSpend', 0))
  on conflict (usuario_id) do nothing;

  v_cartas := public.creditar_cartas_de_presente(p_usuario, coalesce(p_cartas, '[]'::jsonb));

  if v_dp > 0 then
    update public.carteiras
       set dados = dados || jsonb_build_object('dp', coalesce((dados->>'dp')::int, 0) + v_dp),
           atualizado_em = now()
     where usuario_id = p_usuario;
  end if;

  if p_deck is not null then
    ent := public.entregar_estrutural(p_usuario, p_deck);
    if ent is null then raise exception 'nao consegui entregar o deck "%"', d.nome; end if;
  end if;

  if jsonb_array_length(v_cartas) = 0 and ent is null and v_dp = 0 and jsonb_array_length(v_itens) = 0 then
    raise exception 'presente vazio: escolha carta, deck, DP ou item';
  end if;

  insert into public.presentes (usuario_id, cartas, deck_id, deck_nome, mensagem, dado_por, dp, itens)
  values (p_usuario, v_cartas, p_deck, ent->>'deck', msg, auth.uid(), v_dp, v_itens)
  returning id into novo;

  return jsonb_build_object('id', novo, 'cartas', v_cartas, 'deck', ent->>'deck', 'mensagem', msg,
                            'dp', v_dp, 'itens', v_itens);
end;
$$;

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
             'id', p.id, 'cartas', p.cartas, 'mensagem', p.mensagem, 'dp', p.dp,
             'itens', (select coalesce(jsonb_agg(t.x || jsonb_build_object('imagem',
                                case when t.x->>'tipo' = 'mesa' then null
                                     when t.x->>'tipo' = 'icone' then (select c.imagem from public.icones c where c.id = t.x->>'id')
                                     else (select i.imagem from public.itens i where i.id = t.x->>'id') end)
                              order by t.ord), '[]'::jsonb)
                         from jsonb_array_elements(p.itens) with ordinality as t(x, ord)),
             'deck', case when p.deck_id is null then null else jsonb_build_object(
                       'id', p.deck_id, 'nome', coalesce(p.deck_nome, e.nome), 'capa', e.capa,
                       'cartas', (select count(*) from public.ydk_cartas(e.ydk))) end)
             order by p.id), '[]'::jsonb)
      from public.presentes p
      left join public.decks_estruturais e on e.id = p.deck_id
     where p.usuario_id = auth.uid() and p.avisado_em is null);
end;
$$;

-- ---------------------------------------------------------------- quem chama
revoke all on function public.admin_presentear(uuid, jsonb, text, text, int, jsonb)    from public, anon;
grant execute on function public.admin_presentear(uuid, jsonb, text, text, int, jsonb) to authenticated, service_role;

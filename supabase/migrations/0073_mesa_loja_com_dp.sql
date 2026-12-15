-- 0073: itens da Mesa do Mestre na LOJA do jogo, por DP (o dono, 15/12/2026).
--
-- Poção de vida 500 DP, poção de vigor (a stamina cheia) 500 DP e Reviver 1000 DP. O
-- item vai para a mochila da campanha ABERTA: sem campanha, a compra é recusada antes
-- de cobrar. O preço sai da configuração (`conteudo/mesa.loja_dp`), nunca do pedido, e
-- cada compra é uma linha no extrato da Mesa, com o DP negativo (o registro de sempre).
--
-- Preço novo é uma linha de SQL:
--   update conteudo set dados = jsonb_set(dados, '{loja_dp}', '[{"item":"pocao","preco":500}, ...]') where chave = 'mesa';
--
-- Aplicar à mão no SQL Editor, depois da 0072.

update public.conteudo
   set dados = jsonb_set(dados, '{loja_dp}', '[{"item": "pocao", "preco": 500}, {"item": "vigor", "preco": 500}, {"item": "reviver", "preco": 1000}]'::jsonb),
       atualizado_em = now()
 where chave = 'mesa';

create or replace function public.mesa_comprar_com_dp(p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cfg jsonb := public.mesa_cfg(); oferta jsonb; preco int; saldo int; camp uuid; qtd int;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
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

-- função nova nasce com EXECUTE para todo mundo no Supabase (0013): só quem está logado compra
revoke all on function public.mesa_comprar_com_dp(text) from public, anon;
grant execute on function public.mesa_comprar_com_dp(text) to authenticated;

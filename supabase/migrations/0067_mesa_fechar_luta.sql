-- 0067: conserta `mesa_fechar_luta` (a Mesa do Mestre, 0065), achado pela PROVA 2 da 0065
-- em 15/12/2026, já com a 0065 aplicada.
--
-- Duas variáveis da função tinham o nome de colunas das tabelas que ela atualiza:
--   * `hp` (a vida no estado da luta) e a coluna `mesa_campanhas.hp`;
--   * `premio` (o prêmio montado aqui) e a coluna `mesa_lutas.premio`.
-- O PL/pgSQL não escolhe sozinho e para com "column reference ... is ambiguous". Ou seja:
-- toda luta que acabasse (vitória, derrota ou fuga) quebrava ao gravar o fim.
-- A conta é a mesma; só os nomes mudaram: `vida` e `o_premio`.

create or replace function public.mesa_fechar_luta(p_camp uuid, p_luta uuid, p_desfecho text, p_estado jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; l public.mesa_lutas; g public.mesa_progresso; cfg jsonb := public.mesa_cfg();
        mx int; vida int; f int; dp int; o_premio jsonb; caido jsonb;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  select * into l from public.mesa_lutas where id = p_luta;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = l.area for update;
  mx := (c.heroi ->> 'max')::int; vida := (p_estado #>> '{eu,hp}')::int;
  if p_desfecho = 'vitoria' then
    f := public.mesa_inteiro(coalesce((cfg -> 'fichas_luta' ->> 0)::int, 1), coalesce((cfg -> 'fichas_luta' ->> 1)::int, 3))
         + case when l.mimico then coalesce((cfg ->> 'fichas_mimico_extra')::int, 3) else 0 end;
    perform public.mesa_limpar(c.id, l.area, l.casa);
    update public.mesa_campanhas set fichas = fichas + f, hp = least(mx, greatest(1, vida)) where id = c.id;
    -- os 25 DP pelo escritor único: a mesma casa da mesma edição paga uma vez por CONTA
    dp := public.mesa_creditar(c.usuario_id, 'luta:' || c.edicao || ':' || l.area || ':' || l.casa,
                               coalesce((cfg ->> 'dp_por_inimigo')::int, 25), '[]'::jsonb);
    o_premio := jsonb_build_object('fichas', f, 'dp', dp);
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
    update public.mesa_campanhas set stamina = greatest(0, stamina - public.mesa_custo(cfg, 'fuga')), hp = least(mx, greatest(1, vida)) where id = c.id;
    update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = l.area;
  else
    raise exception 'desfecho invalido: %', p_desfecho;
  end if;
  update public.mesa_lutas set fechada_em = now(), desfecho = p_desfecho, premio = o_premio where id = p_luta;
  update public.mesa_campanhas set encontro = null where id = c.id;
  return jsonb_build_object('premio', o_premio, 'caido', caido);
end $$;

/* ============================================================== A PROVA
   Depois de aplicar esta migration, rode o bloco abaixo SOZINHO no SQL Editor. Ele
   termina em `raise exception 'PROVA OK 2 ...'`, que desfaz tudo: a mensagem vermelha
   "PROVA OK 2" é o sucesso. É a mesma prova 2 da 0065, a que achou o defeito.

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
*/

-- 0068: o RELEVO da área inteira no estado da Mesa (15/12/2026, M1).
--
-- `mesa_estado_de` (0065) devolvia só as casas VISTAS, com o conteúdo. A tela pinta o
-- bosque de uma vez (as árvores, as trilhas e o rio dependem de saber onde há mata), e
-- pintar casa por casa faria a mata mudar de lugar a cada passo. Então o estado passa a
-- levar `area.relevo`: o TERRENO de todas as casas ('mata', 'terra', 'grama', 'agua',
-- 'pedra'), e NADA mais. O conteúdo de cada casa (baú, monstro, saída, chave,
-- pergaminho, fogueira) continua saindo só das casas vistas, em `area.casas`.
--
-- O que isto entrega a quem espiar a resposta: o desenho do labirinto. O que continua
-- secreto: onde está a saída, os baús, os monstros e o resto. Decidido com o dono na M1.
--
-- O resto da função é o da 0065, sem mudança.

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
       -- o RELEVO de todas as casas (0068): só o terreno, para o bosque ser pintado inteiro
       'relevo', (select coalesce(jsonb_agg(x -> 0 order by o), '[]'::jsonb) from jsonb_array_elements(m.casas) with ordinality t(x, o)),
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

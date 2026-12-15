-- 0074: os monstros RENASCEM uma hora depois de vencidos, e cada vitória paga 5 DP
-- (o dono, 15/12/2026).
--
-- - O renascer: uma casa de monstro vencida volta a ter o monstro quando a última vitória
--   nela passa de `conteudo/mesa.renasce_min` minutos (60). A hora já está gravada:
--   `mesa_lutas.fechada_em` com desfecho 'vitoria'. Nada novo na tabela, só um índice.
--   O estado (`mesa_estado_de`) mostra a casa limpa só enquanto a vitória é recente, e
--   pisar nela depois disso tira a casa de `limpas` e abre a luta. Só o monstro comum
--   renasce: o mímico, o baú e o resto continuam de uma vez.
-- - O DP: como o monstro volta, cada VITÓRIA paga, e não só a primeira da casa. A chave
--   do extrato passa a ser a luta ('luta:<id>'), e o valor cai de 25 para 5
--   (`dp_por_inimigo`).
--
-- Aplicar à mão no SQL Editor, depois da 0073. Se algum trecho não bater, ela falha inteira.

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

create index if not exists mesa_lutas_vitorias on public.mesa_lutas (campanha_id, area, casa, fechada_em desc) where desfecho = 'vitoria';

-- A casa foi vencida há menos de `renasce_min` minutos? (então o monstro ainda está caído)
create or replace function public.mesa_vencido_recente(p_camp uuid, p_area int, p_casa int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.mesa_lutas l
                  where l.campanha_id = p_camp and l.area = p_area and l.casa = p_casa and l.desfecho = 'vitoria'
                    and l.fechada_em > now() - make_interval(mins => coalesce((public.mesa_cfg() ->> 'renasce_min')::int, 60)));
$$;
revoke all on function public.mesa_vencido_recente(uuid, int, int) from public, anon, authenticated;

-- o estado: a casa de monstro só aparece limpa enquanto a vitória é recente
select pg_temp.remenda('mesa_estado_de',
  E'v = any(g.limpas)) order by v)',
  E'v = any(g.limpas) and (m.casas -> v ->> 1 is distinct from ''monstro'' or public.mesa_vencido_recente(c.id, c.area, v::int))) order by v)');

-- pisar: o monstro que renasceu tira a casa de `limpas`, e a luta abre como da primeira vez
select pg_temp.remenda('mesa_resolver_casa',
  E'  if p_casa::smallint = any(g.limpas) then return jsonb_build_object(''tipo'', t, ''limpa'', true); end if;\n',
  E'  -- 0074: o monstro renasce uma hora depois de vencido\n'
  || E'  if t = ''monstro'' and p_casa::smallint = any(g.limpas) and not public.mesa_vencido_recente(c.id, c.area, p_casa) then\n'
  || E'    update public.mesa_progresso set limpas = array_remove(limpas, p_casa::smallint) where campanha_id = c.id and area = c.area;\n'
  || E'    g.limpas := array_remove(g.limpas, p_casa::smallint);\n'
  || E'  end if;\n'
  || E'  if p_casa::smallint = any(g.limpas) then return jsonb_build_object(''tipo'', t, ''limpa'', true); end if;\n');

-- o DP: uma linha do extrato por LUTA vencida (o monstro volta, a vitória paga de novo)
select pg_temp.remenda('mesa_fechar_luta',
  E'''luta:'' || c.edicao || coalesce('':r'' || nullif(cfg ->> ''dp_rodada'', ''1''), '''') || '':'' || l.area || '':'' || l.casa',
  E'''luta:'' || l.id');

update public.conteudo set dados = dados || '{"dp_por_inimigo": 5, "renasce_min": 60}'::jsonb, atualizado_em = now() where chave = 'mesa';

-- a prova: o estado e a casa leem o renascer, e o DP é 5
do $$
begin
  if position('mesa_vencido_recente' in pg_get_functiondef('public.mesa_estado_de(uuid)'::regprocedure)) = 0
     or position('mesa_vencido_recente' in pg_get_functiondef('public.mesa_resolver_casa(uuid,integer)'::regprocedure)) = 0 then
    raise exception 'FALHOU: o renascer nao entrou';
  end if;
  if (select dados ->> 'dp_por_inimigo' from public.conteudo where chave = 'mesa') <> '5' then raise exception 'FALHOU: o DP nao e 5'; end if;
end $$;

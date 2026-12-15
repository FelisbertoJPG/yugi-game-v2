-- 0075: as ONDAS de inimigos (o dono, 15/12/2026). Aplicar à mão no SQL Editor, depois
-- da 0074, e só depois de aprovar a abertura nova na bancada (tools/prototipo-mesa.html#premios).
--
-- Um evento ao andar a mais, "Emboscada em ondas": de 2 a 5 monstros da área, um atrás do
-- outro, na MESMA luta. A vida que sobra de um vai para o próximo; cada um vencido vale
-- 20 DP; fugir no meio custa 4 de vigor e leva 3 casas para trás, pelo caminho já visto.
--
-- Como a luta continua sem mexer nas regras nem na Edge: a fila mora no retrato da largada
-- (`mesa_lutas.inicio.ondas`). Quando uma vitória chega com gente na fila,
-- `mesa_luta_gravar` NÃO fecha a luta: `mesa_proxima_onda` paga a onda, põe o próximo no
-- retrato (com a vida de agora) e zera o estado. A Edge abre a próxima com o `[]` de sempre.
-- Se algum trecho remendado não bater, ela falha inteira.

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

-- ============================================================== o motor, com as ondas
create or replace function public.mesa_efeito(p_camp uuid, p_casa int, p_e jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; g public.mesa_progresso; m public.mesa_mapas; cfg jsonb := public.mesa_cfg();
        e jsonb := p_e; ef text := p_e ->> 'efeito'; n int := coalesce((p_e ->> 'n')::int, 0); mx int;
        d6 int; sub jsonb; outra int; mid bigint; mon jsonb; luta uuid; tot int; ids jsonb;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = c.area;
  select * into m from public.mesa_mapas where edicao = c.edicao and area = c.area;
  if ef = 'revela' then
    update public.mesa_progresso set vistas = public.mesa_revelar(vistas, m.larg, m.alt, p_casa, coalesce(nullif(n, 0), 3))
     where campanha_id = c.id and area = c.area;
  elsif ef = 'recua' then
    update public.mesa_progresso set pos = anterior where campanha_id = c.id and area = c.area;
  elsif ef = 'vida' then   -- nunca abaixo de 1, nunca acima do máximo
    update public.mesa_campanhas set hp = least((heroi ->> 'max')::int, greatest(1, hp + n)) where id = c.id;
  elsif ef = 'fichas' then
    update public.mesa_campanhas set fichas = greatest(0, fichas + n) where id = c.id;
  elsif ef = 'stamina' then  -- o que dá não passa do máximo (a Troca pode passar; o evento, não)
    perform public.mesa_stamina_acerta(c.id);
    mx := coalesce((cfg #>> '{stamina,max}')::int, 30);
    update public.mesa_campanhas set stamina = greatest(0, case when n > 0 then least(greatest(stamina, mx), stamina + n) else stamina + n end)
     where id = c.id;
  elsif ef = 'bencao' then
    update public.mesa_campanhas set bencao = n where id = c.id;
  elsif ef = 'item' then
    perform public.mesa_dar_item(c.id, p_e ->> 'item', coalesce(nullif(n, 0), 1));
  elsif ef = 'dado' then
    -- o Mestre rola: 1-2 azar, 3-4 nada, 5-6 sorte (um dos eventos simples da lista)
    d6 := public.mesa_inteiro(1, 6);
    if d6 <= 2 or d6 >= 5 then
      sub := public.mesa_sortear((select jsonb_agg(x) from jsonb_array_elements(cfg #> '{eventos,lista}') x
               where x ->> 'selo' = case when d6 <= 2 then 'azar' else 'sorte' end
                 and x ->> 'efeito' in ('revela', 'recua', 'vida', 'fichas', 'stamina', 'bencao', 'item')));
      if sub is not null then sub := public.mesa_efeito(p_camp, p_casa, sub - 'chance'); end if;
    end if;
    e := e || jsonb_build_object('d6', d6, 'resultado', sub);
  elsif ef = 'pegadas' then
    -- a última casa de outro jogador da área, só entre as que você já viu (D6)
    select pg.pos into outra from public.mesa_progresso pg join public.mesa_campanhas o on o.id = pg.campanha_id
     where pg.area = c.area and o.edicao = c.edicao and o.encerrada_em is null and o.id <> c.id and not pg.chefe
       and pg.atualizado_em > now() - interval '7 days' and pg.pos = any(g.vistas) and pg.pos <> p_casa
     order by pg.atualizado_em desc limit 1;
    e := e || jsonb_build_object('casa', outra);
  elsif ef = 'ondas' then
    -- 0075: de `min` a `max` monstros da área, um atrás do outro, na MESMA luta. A fila vai no
    -- retrato da largada (inicio.ondas), e cada vitória com gente na fila chama o próximo
    -- (mesa_proxima_onda, de dentro de mesa_luta_gravar)
    tot := public.mesa_inteiro(coalesce((p_e ->> 'min')::int, 2), coalesce((p_e ->> 'max')::int, 5));
    select jsonb_agg((cfg -> 'areas' -> c.area -> 'monstros' ->> floor(public.mesa_sorte()
             * greatest(1, jsonb_array_length(coalesce(cfg -> 'areas' -> c.area -> 'monstros', '[]'::jsonb))))::int)::bigint)
      into ids from generate_series(1, tot);
    mid := (ids ->> 0)::bigint;
    select e2 into mon from jsonb_array_elements((select dados -> 'monstros' from public.conteudo where chave = 'mesa-monstros')) e2
     where (e2 ->> 0)::bigint = mid limit 1;
    if mon is null then return e || jsonb_build_object('efeito', 'nada'); end if;
    insert into public.mesa_lutas (campanha_id, area, casa, monstro_id, mimico, inicio)
    values (c.id, c.area, p_casa, mid, false, jsonb_build_object(
      'heroi', c.heroi || jsonb_build_object('hp', c.hp, 'max', (c.heroi ->> 'max')::int, 'flat', c.bencao, 'extra', 0),
      'monstro', jsonb_build_object('id', mid, 'nome', mon ->> 1, 'raca', mon ->> 2, 'attr', mon ->> 3,
                                    'nv', (mon ->> 4)::int, 'atk', (mon ->> 5)::int, 'def', (mon ->> 6)::int),
      'cfg', jsonb_build_object('pocao_cura', coalesce((cfg ->> 'pocao_cura')::int, 8), 'vida_por_nivel', coalesce((cfg ->> 'vida_por_nivel')::int, 5)),
      'mimico', false,
      'ondas', jsonb_build_object('ids', ids, 'fila', ids - 0, 'total', tot, 'dp_cada', coalesce((p_e ->> 'dp_cada')::int, 20),
                                  'fuga_vigor', coalesce((p_e ->> 'fuga_vigor')::int, 4), 'fuga_casas', coalesce((p_e ->> 'fuga_casas')::int, 3))))
    returning id into luta;
    update public.mesa_campanhas set bencao = 0, encontro = jsonb_build_object('tipo', 'luta', 'luta_id', luta) where id = c.id;
    e := e || jsonb_build_object('luta', luta, 'monstro', mid, 'ids', ids, 'total', tot);
  elsif ef = 'emboscada' then
    -- um monstro da área, e a luta começa na casa onde você está (o retrato da largada, §10.8)
    mid := (cfg -> 'areas' -> c.area -> 'monstros' ->> floor(public.mesa_sorte()
             * greatest(1, jsonb_array_length(coalesce(cfg -> 'areas' -> c.area -> 'monstros', '[]'::jsonb))))::int)::bigint;
    select e2 into mon from jsonb_array_elements((select dados -> 'monstros' from public.conteudo where chave = 'mesa-monstros')) e2
     where (e2 ->> 0)::bigint = mid limit 1;
    if mon is null then return e || jsonb_build_object('efeito', 'nada'); end if;
    insert into public.mesa_lutas (campanha_id, area, casa, monstro_id, mimico, inicio)
    values (c.id, c.area, p_casa, mid, false, jsonb_build_object(
      'heroi', c.heroi || jsonb_build_object('hp', c.hp, 'max', (c.heroi ->> 'max')::int, 'flat', c.bencao, 'extra', 0),
      'monstro', jsonb_build_object('id', mid, 'nome', mon ->> 1, 'raca', mon ->> 2, 'attr', mon ->> 3,
                                    'nv', (mon ->> 4)::int, 'atk', (mon ->> 5)::int, 'def', (mon ->> 6)::int),
      'cfg', jsonb_build_object('pocao_cura', coalesce((cfg ->> 'pocao_cura')::int, 8), 'vida_por_nivel', coalesce((cfg ->> 'vida_por_nivel')::int, 5)),
      'mimico', false))
    returning id into luta;
    update public.mesa_campanhas set bencao = 0, encontro = jsonb_build_object('tipo', 'luta', 'luta_id', luta) where id = c.id;
    e := e || jsonb_build_object('luta', luta, 'monstro', mid);
  end if;
  return e;
end $$;

-- ============================================================== a próxima onda
create or replace function public.mesa_proxima_onda(p_camp uuid, p_luta uuid, p_estado jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; l public.mesa_lutas; fila jsonb; prox bigint; mon jsonb; vencida int; total int; pago int;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  select * into l from public.mesa_lutas where id = p_luta;
  fila := l.inicio #> '{ondas,fila}';
  total := (l.inicio #>> '{ondas,total}')::int;
  vencida := total - jsonb_array_length(fila);          -- a onda que acabou de cair
  pago := public.mesa_creditar(c.usuario_id, 'luta:' || l.id || ':onda' || vencida, coalesce((l.inicio #>> '{ondas,dp_cada}')::int, 20), '[]'::jsonb);
  prox := (fila ->> 0)::bigint;
  select e2 into mon from jsonb_array_elements((select dados -> 'monstros' from public.conteudo where chave = 'mesa-monstros')) e2
   where (e2 ->> 0)::bigint = prox limit 1;
  if mon is null then raise exception 'o monstro % da onda nao tem stats (conteudo/mesa-monstros)', prox; end if;
  update public.mesa_lutas
     set estado = null, monstro_id = prox,
         inicio = jsonb_set(jsonb_set(jsonb_set(inicio, '{ondas,fila}', fila - 0),
                  '{monstro}', jsonb_build_object('id', prox, 'nome', mon ->> 1, 'raca', mon ->> 2, 'attr', mon ->> 3,
                                                  'nv', (mon ->> 4)::int, 'atk', (mon ->> 5)::int, 'def', (mon ->> 6)::int)),
                  '{heroi}', (inicio -> 'heroi') || jsonb_build_object('hp', (p_estado #>> '{eu,hp}')::int, 'flat', 0))
   where id = p_luta;
  return jsonb_build_object('onda', jsonb_build_object('vencida', vencida, 'total', total, 'proximo', prox, 'dp', pago));
end $$;

-- ============================================================== a fuga: N casas para trás
-- A distância de cada casa vista até o começo da área (só por casas vistas e andáveis), e
-- N passos, cada um para a vizinha mais perto do começo.
create or replace function public.mesa_recuar(p_camp uuid, p_area int, p_n int) returns smallint
language plpgsql stable security definer set search_path = public as $$
declare c public.mesa_campanhas; g public.mesa_progresso; m public.mesa_mapas; dist int[]; fila int[]; i int; j int; k int := 1; aqui int; prox int;
begin
  select * into c from public.mesa_campanhas where id = p_camp;
  select * into g from public.mesa_progresso where campanha_id = p_camp and area = p_area;
  select * into m from public.mesa_mapas where edicao = c.edicao and area = p_area;
  dist := array_fill(-1, array[m.larg * m.alt]);
  dist[m.inicio + 1] := 0;
  fila := array[m.inicio::int];
  while k <= coalesce(array_length(fila, 1), 0) loop
    i := fila[k]; k := k + 1;
    for j in select unnest(public.mesa_vizinhas(m.larg, m.alt, i))::int loop
      if dist[j + 1] = -1 and j::smallint = any(g.vistas) and (m.casas -> j ->> 1) is distinct from 'bloqueio' then
        dist[j + 1] := dist[i + 1] + 1;
        fila := fila || j;
      end if;
    end loop;
  end loop;
  aqui := g.pos;
  for passo in 1 .. greatest(0, p_n) loop
    prox := null;
    select u.v into prox from unnest(public.mesa_vizinhas(m.larg, m.alt, aqui)) as u(v)
     where dist[u.v + 1] >= 0 and dist[aqui + 1] >= 0 and dist[u.v + 1] < dist[aqui + 1] order by dist[u.v + 1] limit 1;
    exit when prox is null;
    aqui := prox;
  end loop;
  return aqui::smallint;
end $$;

revoke all on function public.mesa_proxima_onda(uuid, uuid, jsonb), public.mesa_recuar(uuid, int, int) from public, anon, authenticated;

-- a gravação: vitória com gente na fila chama a próxima onda, e a luta continua
select pg_temp.remenda('mesa_luta_gravar',
  E'  if p_desfecho is not null then fechado := public.mesa_fechar_luta(c.id, p_luta, p_desfecho, p_estado); end if;\n',
  E'  -- 0075: as ONDAS. Vitória com gente na fila não fecha a luta: a onda paga, e o próximo entra\n  if p_desfecho = ''vitoria'' and jsonb_array_length(coalesce(l.inicio #> ''{ondas,fila}'', ''[]''::jsonb)) > 0 then\n    fechado := public.mesa_proxima_onda(c.id, p_luta, p_estado);\n    p_desfecho := null;\n  elsif p_desfecho is not null then fechado := public.mesa_fechar_luta(c.id, p_luta, p_desfecho, p_estado); end if;\n');

-- o fechar: a última onda vale o DP da onda, e a fuga das ondas custa mais
select pg_temp.remenda('mesa_fechar_luta',
  E'coalesce((cfg ->> ''dp_por_inimigo'')::int, 25)',
  E'coalesce((l.inicio #>> ''{ondas,dp_cada}'')::int, (cfg ->> ''dp_por_inimigo'')::int, 25)');
select pg_temp.remenda('mesa_fechar_luta',
  E'    update public.mesa_campanhas set stamina = greatest(0, stamina - public.mesa_custo(cfg, ''fuga'')), hp = least(mx, greatest(1, vida)) where id = c.id;\n    update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = l.area;\n',
  E'    update public.mesa_campanhas set stamina = greatest(0, stamina - case when l.inicio ? ''ondas'' then coalesce((l.inicio #>> ''{ondas,fuga_vigor}'')::int, 4)\n                                                                     else public.mesa_custo(cfg, ''fuga'') end),\n                                     hp = least(mx, greatest(1, vida)) where id = c.id;\n    if l.inicio ? ''ondas'' then\n      -- 0075: fugir das ondas leva N casas para trás, pelo caminho já visto\n      update public.mesa_progresso set pos = public.mesa_recuar(c.id, l.area, coalesce((l.inicio #>> ''{ondas,fuga_casas}'')::int, 3)), atualizado_em = now()\n       where campanha_id = c.id and area = l.area;\n      update public.mesa_progresso set anterior = pos where campanha_id = c.id and area = l.area;\n    else\n      update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = l.area;\n    end if;\n');

-- o estado: a luta aberta conta as ondas (para a tela retomar no meio delas)
select pg_temp.remenda('mesa_estado_de',
  E'''monstro'', l.inicio -> ''monstro'', ''mimico'', l.mimico,',
  E'''monstro'', l.inicio -> ''monstro'', ''ondas'', l.inicio -> ''ondas'', ''mimico'', l.mimico,');

-- o evento na lista (uma vez só)
update public.conteudo
   set dados = jsonb_set(dados, '{eventos,lista}', (dados #> '{eventos,lista}') || jsonb_build_array($ev${"titulo":"Emboscada em ondas","selo":"azar","chance":6,"efeito":"ondas","min":2,"max":5,"dp_cada":20,"fuga_vigor":4,"fuga_casas":3,"mostra":"Inimigos em ondas","fala":"Shh... não é um. São vários. Prepare os dados.","texto":"Um de cada vez, na mesma luta: a vida que sobra de um vai para o próximo. Cada um vencido vale 20 DP. Fugir no meio custa 4 de vigor e te leva 3 casas para trás."}$ev$::jsonb)),
       atualizado_em = now()
 where chave = 'mesa' and not exists (select 1 from jsonb_array_elements(dados #> '{eventos,lista}') x where x ->> 'efeito' = 'ondas');

-- a prova
do $$
begin
  if position('mesa_proxima_onda' in pg_get_functiondef('public.mesa_luta_gravar(uuid,uuid,integer,text,jsonb,jsonb,jsonb,text,text)'::regprocedure)) = 0 then
    raise exception 'FALHOU: a gravacao nao chama a proxima onda';
  end if;
  if position('ondas' in pg_get_functiondef('public.mesa_efeito(uuid,integer,jsonb)'::regprocedure)) = 0 then raise exception 'FALHOU: o motor sem ondas'; end if;
  if not exists (select 1 from public.conteudo c, jsonb_array_elements(c.dados #> '{eventos,lista}') x where c.chave = 'mesa' and x ->> 'efeito' = 'ondas') then
    raise exception 'FALHOU: o evento das ondas nao entrou';
  end if;
end $$;

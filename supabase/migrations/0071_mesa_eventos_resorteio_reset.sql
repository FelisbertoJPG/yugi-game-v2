-- 0071: a Mesa do Mestre, segunda rodada (o dono, 15/12/2026). Aplicar à mão no SQL
-- Editor, depois da 0070. Se algum trecho remendado não bater, ela falha inteira.
--
-- 1. EVENTOS AO ANDAR: em casa vazia, só na PRIMEIRA vez que se pisa nela (a casa fica
--    limpa), 12% de chance de um evento da lista `conteudo/mesa.eventos` (o dono aprovou
--    os 10 da prévia). Andar de um lado para o outro não faz nascer evento.
-- 2. UM MOTOR DE EFEITOS SÓ (`mesa_efeito`): a sorte das casas passa a usá-lo, e ele ganha
--    o dado do Mestre (1-2 azar, 3-4 nada, 5-6 sorte), as pegadas e a emboscada.
-- 3. SORTEAR DE NOVO, UMA VEZ (`mesa_resortear`): só antes do primeiro passo. O sorteio do
--    Game Master mora numa função só (`mesa_sortear_heroi`), a de começar e a de resortear.
-- 4. O RESET: toda campanha aberta acaba com o motivo 'reset', e quem tinha uma sorteia de
--    novo. NADA é apagado (o registro das jogadas é permanente, D8).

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

alter table public.mesa_campanhas add column if not exists resorteou boolean not null default false;

-- ============================================================== o motor de efeitos
create or replace function public.mesa_efeito(p_camp uuid, p_casa int, p_e jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas; g public.mesa_progresso; m public.mesa_mapas; cfg jsonb := public.mesa_cfg();
        e jsonb := p_e; ef text := p_e ->> 'efeito'; n int := coalesce((p_e ->> 'n')::int, 0); mx int;
        d6 int; sub jsonb; outra int; mid bigint; mon jsonb; luta uuid;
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

-- a sorte das casas e o evento das casas vazias passam pelo motor
select pg_temp.remenda('mesa_resolver_casa', E'    e := cfg -> ''sortes'' -> floor(public.mesa_sorte() * greatest(1, jsonb_array_length(cfg -> ''sortes'')))::int;\n    if e ->> ''efeito'' = ''revela'' then\n      update public.mesa_progresso set vistas = public.mesa_revelar(vistas, m.larg, m.alt, p_casa, coalesce((e ->> ''n'')::int, 3))\n       where campanha_id = c.id and area = c.area;\n    elsif e ->> ''efeito'' = ''recua'' then\n      update public.mesa_progresso set pos = anterior where campanha_id = c.id and area = c.area;\n    elsif e ->> ''efeito'' = ''vida'' then   -- os espinhos nunca deixam a vida abaixo de 1\n      update public.mesa_campanhas set hp = least((heroi ->> ''max'')::int, greatest(1, hp + (e ->> ''n'')::int)) where id = c.id;\n    elsif e ->> ''efeito'' = ''fichas'' then\n      update public.mesa_campanhas set fichas = greatest(0, fichas + (e ->> ''n'')::int) where id = c.id;\n    elsif e ->> ''efeito'' = ''stamina'' then\n      perform public.mesa_stamina_acerta(c.id);\n      update public.mesa_campanhas set stamina = greatest(0, stamina + (e ->> ''n'')::int) where id = c.id;\n    elsif e ->> ''efeito'' = ''bencao'' then\n      update public.mesa_campanhas set bencao = (e ->> ''n'')::int where id = c.id;\n    elsif e ->> ''efeito'' = ''item'' then\n      perform public.mesa_dar_item(c.id, e ->> ''item'', coalesce((e ->> ''n'')::int, 1));\n    end if;\n    return jsonb_build_object(''tipo'', t, ''sorte'', e);\n', E'    e := cfg -> ''sortes'' -> floor(public.mesa_sorte() * greatest(1, jsonb_array_length(cfg -> ''sortes'')))::int;\n    -- 0071: o efeito sai do motor único (mesa_efeito), o mesmo dos eventos ao andar\n    return jsonb_build_object(''tipo'', t, ''sorte'', public.mesa_efeito(c.id, p_casa, e));\n');
select pg_temp.remenda('mesa_resolver_casa', E'  elsif t = ''chefe'' and not g.chefe then\n', E'  elsif t = ''vazia'' then\n    -- 0071: o EVENTO AO ANDAR, só na primeira vez que se pisa na casa (ela fica limpa)\n    perform public.mesa_limpar(c.id, c.area, p_casa);\n    if public.mesa_sorte() * 100 < coalesce((cfg #>> ''{eventos,chance}'')::numeric, 0) then\n      e := public.mesa_sortear(cfg #> ''{eventos,lista}'');\n      if e is not null then\n        return jsonb_build_object(''tipo'', t, ''evento'', public.mesa_efeito(c.id, p_casa, e - ''chance''));\n      end if;\n    end if;\n    return jsonb_build_object(''tipo'', t);\n  elsif t = ''chefe'' and not g.chefe then\n');

-- os 10 eventos ao andar (a prévia aprovada pelo dono); o admin ajusta aqui
update public.conteudo set dados = dados || jsonb_build_object('eventos', $ev${"chance":12,"lista":[{"titulo":"Amora silvestre","selo":"sorte","chance":12,"efeito":"vida","n":3,"mostra":"+3 de vida","fala":"Um pé de amora no caminho. Pegue um punhado.","texto":"Mais 3 de vida."},{"titulo":"Tronco oco","selo":"sorte","chance":12,"efeito":"fichas","n":2,"mostra":"+2 fichas","fala":"Esse tronco oco tilintou. Alguém escondeu fichas aí.","texto":"Mais 2 fichas para a Troca."},{"titulo":"Atalho entre as raízes","selo":"sorte","chance":10,"efeito":"stamina","n":1,"mostra":"+1 de stamina","fala":"Um atalho entre as raízes. Esse passo sai de graça.","texto":"O ponto de stamina deste passo volta."},{"titulo":"Vagalumes","selo":"sorte","chance":8,"efeito":"revela","n":2,"jeito":"vagalumes","mostra":"A névoa em volta se abre","fala":"Vagalumes. Siga a luz: ela mostra o que tem em volta.","texto":"As casas num raio de 2 em volta de você ficam à vista."},{"titulo":"O Mestre rola um dado","selo":"evento","chance":10,"efeito":"dado","mostra":"1 ou 2 azar · 3 ou 4 nada · 5 ou 6 sorte","fala":"Deixa eu ver uma coisa... Vou rolar um dado para você.","texto":"O dado decide: azar, nada ou sorte."},{"titulo":"Corvo ladrão","selo":"azar","chance":10,"efeito":"fichas","n":-1,"jeito":"corvo","mostra":"−1 ficha","fala":"Um corvo! E ele gostou das suas fichas.","texto":"Menos 1 ficha. Sem fichas, ele vai embora de bico vazio."},{"titulo":"Lama funda","selo":"azar","chance":10,"efeito":"stamina","n":-1,"jeito":"lama","mostra":"−1 de stamina","fala":"Lama até o joelho. Andar aqui cansa.","texto":"Menos 1 de stamina."},{"titulo":"Galho no rosto","selo":"azar","chance":8,"efeito":"vida","n":-2,"jeito":"galho","mostra":"−2 de vida","fala":"Cuidado com o galho! ...Tarde demais.","texto":"Menos 2 de vida. Nunca abaixo de 1."},{"titulo":"Pegadas de outro jogador","selo":"evento","chance":6,"efeito":"pegadas","mostra":"Mostra onde alguém parou","fala":"Pegadas frescas. Alguém passou por aqui há pouco.","texto":"A câmera vai até a última casa de outro jogador desta área."},{"titulo":"Emboscada!","selo":"azar","chance":4,"efeito":"emboscada","mostra":"Uma luta na hora","fala":"Shh. Ouviu isso? ...Emboscada!","texto":"Um monstro da área salta do mato, e a luta começa agora."}]}$ev$::jsonb), atualizado_em = now()
 where chave = 'mesa';

-- ============================================================== o sorteio do Game Master
create or replace function public.mesa_sortear_heroi(p_cfg jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare rar jsonb; mons jsonb; esc jsonb; mx int; base jsonb;
begin
  select dados into base from public.conteudo where chave = 'mesa-monstros';
  rar := public.mesa_sortear(p_cfg -> 'raridades');
  if rar is null then raise exception 'conteudo/mesa sem raridades'; end if;
  -- os sorteáveis (os Normais) que servem à raridade: a MESMA regra de serveRaridade (batalha.js)
  select jsonb_agg(e order by (e ->> 0)::bigint) into mons
    from jsonb_array_elements(base -> 'monstros') e
   where (e -> 0) in (select s from jsonb_array_elements(base -> 'sorteaveis') s)
     and (e ->> 4)::int between (rar ->> 'nv_min')::int and (rar ->> 'nv_max')::int
     and (coalesce((rar ->> 'atk_min')::int, 0) = 0 or (e ->> 5)::int >= (rar ->> 'atk_min')::int);
  if mons is null then raise exception 'nenhum monstro sorteavel para a raridade % (conteudo/mesa-monstros)', rar ->> 'cod'; end if;
  esc := mons -> floor(public.mesa_sorte() * jsonb_array_length(mons))::int;
  mx := (esc ->> 4)::int * coalesce((p_cfg ->> 'vida_por_nivel')::int, 5);
  return jsonb_build_object('rar', rar - 'nv_min' - 'nv_max' - 'atk_min',
    'heroi', jsonb_build_object('id', (esc ->> 0)::bigint, 'nome', esc ->> 1, 'raca', esc ->> 2, 'attr', esc ->> 3,
             'nv', (esc ->> 4)::int, 'atk', (esc ->> 5)::int, 'def', (esc ->> 6)::int, 'rar', rar ->> 'cod', 'max', mx));
end $$;

create or replace function public.mesa_comecar() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cfg jsonb := public.mesa_cfg(); ativa uuid; s jsonb; heroi jsonb; m public.mesa_mapas; nova uuid; mx int;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  perform pg_advisory_xact_lock(hashtext('mesa_comecar:' || uid::text));
  select id into ativa from public.mesa_campanhas where usuario_id = uid and encerrada_em is null;
  if ativa is not null then return public.mesa_recusa(ativa, 'ja_tem_campanha'); end if;
  -- campanha nova é "em breve": quem já jogou uma não começa outra. A encerrada pelo
  -- RESET (0071) não conta: o reset é o dono dando um recomeço a todo mundo.
  if not coalesce((cfg #>> '{nova_campanha,ligada}')::boolean, false)
     and exists (select 1 from public.mesa_campanhas where usuario_id = uid and motivo_fim is distinct from 'reset') then
    return jsonb_build_object('ok', false, 'motivo', 'campanha_nova_em_breve', 'estado', null);
  end if;
  select * into m from public.mesa_mapas where edicao = cfg ->> 'edicao_atual' and area = 0;
  if m.edicao is null then raise exception 'a edicao % nao tem o mapa da primeira area publicado', cfg ->> 'edicao_atual'; end if;
  s := public.mesa_sortear_heroi(cfg);
  heroi := s -> 'heroi'; mx := (heroi ->> 'max')::int;
  insert into public.mesa_campanhas (usuario_id, edicao, heroi, hp, stamina, itens)
  values (uid, m.edicao, heroi, mx, coalesce((cfg #>> '{stamina,max}')::int, 30), coalesce(cfg -> 'inicio', '{}'::jsonb))
  returning id into nova;
  insert into public.mesa_progresso (campanha_id, area, pos, anterior, fogueira, vistas)
  values (nova, 0, m.inicio, m.inicio, m.inicio, public.mesa_revelar('{}', m.larg, m.alt, m.inicio, 1));
  return jsonb_build_object('ok', true, 'sorteio', s, 'estado', public.mesa_estado_de(nova));
end $$;

-- Sortear de novo: UMA vez, e só antes do primeiro passo (depois, o Game Master é da campanha).
create or replace function public.mesa_resortear() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.mesa_campanhas; s jsonb;
begin
  if uid is null then raise exception 'nao autenticado'; end if;
  perform pg_advisory_xact_lock(hashtext('mesa_comecar:' || uid::text));
  select * into c from public.mesa_campanhas where usuario_id = uid and encerrada_em is null for update;
  if c.id is null then return jsonb_build_object('ok', false, 'motivo', 'sem_campanha', 'estado', null); end if;
  if c.resorteou then return public.mesa_recusa(c.id, 'ja_resorteou'); end if;
  if c.seq > 0 then return public.mesa_recusa(c.id, 'campanha_andando'); end if;
  s := public.mesa_sortear_heroi(public.mesa_cfg());
  update public.mesa_campanhas set heroi = s -> 'heroi', hp = (s #>> '{heroi,max}')::int, resorteou = true where id = c.id;
  return jsonb_build_object('ok', true, 'sorteio', s, 'estado', public.mesa_estado_de(c.id));
end $$;

-- função nova nasce com EXECUTE para todo mundo no Supabase (0013): o motor e o sorteio
-- ficam fechados (só as funções da Mesa os chamam); o resortear é do jogador
revoke all on function public.mesa_efeito(uuid, int, jsonb), public.mesa_sortear_heroi(jsonb) from public, anon, authenticated;
revoke all on function public.mesa_resortear() from public, anon, authenticated;
grant execute on function public.mesa_resortear() to authenticated;

-- ============================================================== o reset (pedido do dono, 15/12/2026)
update public.mesa_corpos set fim = 'acordou', fim_em = now() where fim is null;
update public.mesa_campanhas set encerrada_em = now(), motivo_fim = 'reset', encontro = null where encerrada_em is null;

-- a prova: nada ficou aberto, e o motor está no lugar
do $$
begin
  if exists (select 1 from public.mesa_campanhas where encerrada_em is null) then raise exception 'FALHOU: ainda ha campanha aberta'; end if;
  if position('mesa_efeito' in pg_get_functiondef('public.mesa_resolver_casa(uuid,integer)'::regprocedure)) = 0 then
    raise exception 'FALHOU: a casa nao chama o motor de efeitos';
  end if;
  if (select jsonb_array_length(dados #> '{eventos,lista}') from public.conteudo where chave = 'mesa') <> 10 then
    raise exception 'FALHOU: os eventos nao entraram na configuracao';
  end if;
end $$;

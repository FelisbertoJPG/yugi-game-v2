-- 0088: a MOLDURA e o CHEFE DE DADOS do Bosque Sombrio (o dono, 19/12/2026).
--
-- A MOLDURA é um item raro (`itens.moldura`). Quem vence uma luta pode gastar uma e desenhar o
-- inimigo: 1 cópia dele entra no deck da campanha (`desenhos`), até 3 cópias por carta. Só vale
-- logo depois da vitória: o próximo passo no mapa apaga a chance (`a_desenhar`). Ela sai de um
-- lugar só: 1 garantida ao vencer o chefe da área (`conteudo/mesa`, moldura.chefe).
--
-- O CHEFE DE DADOS: a luta contra o chefe nos dados, pela mesma Edge `mesa-luta`. Perder é a
-- regra de morte de sempre (§6); só que o corpo fica na casa de fora, porque na do chefe quem
-- fosse resgatar seria empurrado. NASCE DESLIGADO: com `chefe_dados.ligado` falso o chefe segue
-- empurrando, e `mesa_chefe_dados` recusa. Para abrir, é só esta chave em conteudo/mesa.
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

-- ============================================================== os dados
alter table public.mesa_campanhas add column if not exists desenhos bigint[] not null default '{}';
alter table public.mesa_campanhas add column if not exists a_desenhar bigint;

-- o que já estiver na chave vence: reaplicar não desliga um chefe que o dono ligou
update public.conteudo
   set dados = jsonb_build_object(
         'chefe_dados', jsonb_build_object('ligado', false, 'areas', jsonb_build_object('0', 'hercules'), 'fichas', 12),
         'moldura', jsonb_build_object('chefe', 1)) || dados,
       atualizado_em = now()
 where chave = 'mesa';

-- ============================================================== o deck com os desenhados
-- As 3 cópias do Game Master, depois os desenhados, depois o deck base. Continua sendo a conta
-- única da tela e da arena (0084).
create or replace function public.mesa_ydk_do_deck(p_camp uuid, p_deck text) returns text
language plpgsql stable security definer set search_path = public as $$
declare fonte text := public.ydk_do_deck_npc('mesa_decks', p_deck); mestre bigint; feitos bigint[];
begin
  if fonte is null or p_deck is distinct from 'base' then return fonte; end if;
  select (heroi ->> 'id')::bigint, desenhos into mestre, feitos from public.mesa_campanhas where id = p_camp;
  if mestre is null then raise exception 'a campanha % nao tem Game Master', p_camp; end if;
  return regexp_replace(fonte, '#main[ \t]*\r?\n',
    E'#main\n' || repeat(mestre || E'\n', 3) || coalesce((select string_agg(x || E'\n', '' order by o) from unnest(feitos) with ordinality t(x, o)), ''));
end $$;
revoke all on function public.mesa_ydk_do_deck(uuid, text) from public, anon, authenticated;

select pg_temp.remenda('mesa_estado_de', $v$'liberadas', c.liberadas,$v$, $n$'desenhos', to_jsonb(c.desenhos), 'liberadas', c.liberadas,$n$);

-- ============================================================== desenhar
create or replace function public.mesa_desenhar(p_seq int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'desenhar'; r jsonb; c public.mesa_campanhas;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if c.a_desenhar is null or c.encontro is not null then return public.mesa_recusa(c.id, 'nada_a_desenhar'); end if;
  if coalesce((c.itens ->> 'moldura')::int, 0) < 1 then return public.mesa_recusa(c.id, 'sem_moldura'); end if;
  if (select count(*) from public.ydk_por_secao(public.mesa_ydk_do_deck(c.id, 'base')) y where y.id = c.a_desenhar) >= 3 then
    return public.mesa_recusa(c.id, 'tres_copias');
  end if;
  update public.mesa_campanhas set desenhos = array_append(desenhos, a_desenhar), a_desenhar = null where id = c.id;
  perform public.mesa_dar_item(c.id, 'moldura', -1);
  return public.mesa_feito(c.id, pedido, jsonb_build_object('desenhou', c.a_desenhar));
end $$;
revoke all on function public.mesa_desenhar(int) from public, anon;
grant execute on function public.mesa_desenhar(int) to authenticated;

-- o próximo passo no mapa apaga a chance de desenhar
select pg_temp.remenda('mesa_andar', $v$  antes := g.vistas;
$v$, $n$  update public.mesa_campanhas set a_desenhar = null where id = c.id and a_desenhar is not null;
  antes := g.vistas;
$n$);

-- ============================================================== o chefe caiu
-- A saída abre e a Moldura entra. Uma conta só para os dois jeitos de vencer: os dados e o duelo.
create or replace function public.mesa_chefe_caiu(p_camp uuid, p_area int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare cfg jsonb := public.mesa_cfg(); fim int; n int := greatest(1, coalesce(jsonb_array_length(cfg -> 'areas'), 10));
        q int := coalesce((cfg #>> '{moldura,chefe}')::int, 1);
begin
  select m.saida into fim from public.mesa_mapas m join public.mesa_campanhas c on c.edicao = m.edicao where c.id = p_camp and m.area = p_area;
  update public.mesa_progresso set chefe = true, limpas = case when fim = any(limpas) then limpas else array_append(limpas, fim::smallint) end,
         atualizado_em = now() where campanha_id = p_camp and area = p_area;
  update public.mesa_campanhas set liberadas = greatest(liberadas, least(n, p_area + 2)),
         motivo_fim = case when p_area + 1 >= n then 'completa' else motivo_fim end where id = p_camp;
  if q < 1 then return '{}'::jsonb; end if;
  perform public.mesa_dar_item(p_camp, 'moldura', q);
  return jsonb_build_object('moldura', q);
end $$;
revoke all on function public.mesa_chefe_caiu(uuid, int) from public, anon, authenticated;

create or replace function public.mesa_chefe_aplicar(p_camp uuid, p_duelo uuid, p_resultado text) returns void
language plpgsql security definer set search_path = public as $$
declare c public.mesa_campanhas;
begin
  select * into c from public.mesa_campanhas where id = p_camp for update;
  if c.id is null or c.encontro ->> 'tipo' is distinct from 'chefe' or c.encontro ->> 'duelo_id' is distinct from p_duelo::text then
    return;   -- já aplicado (idempotente)
  end if;
  if p_resultado = 'vitoria' then
    perform public.mesa_chefe_caiu(c.id, c.area);
  else
    -- perder, empatar ou abandonar o duelo volta uma casa; perder duelo não mata (§6.1)
    update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = c.area;
  end if;
  update public.mesa_campanhas set encontro = null, seq = seq + 1 where id = c.id;
end $$;
revoke all on function public.mesa_chefe_aplicar(uuid, uuid, text) from public, anon, authenticated;

-- ============================================================== o chefe nos dados
create or replace function public.mesa_chefe_dados(p_seq int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare pedido text := 'chefe_dados'; r jsonb; c public.mesa_campanhas; g public.mesa_progresso; cfg jsonb := public.mesa_cfg();
        qual text; mid bigint; mon jsonb; luta uuid;
begin
  r := public.mesa_porta(p_seq, pedido); if r is not null then return r; end if;
  select * into c from public.mesa_campanhas where usuario_id = auth.uid() and encerrada_em is null;
  if c.encontro ->> 'tipo' is distinct from 'chefe' or c.encontro ? 'duelo_id' then return public.mesa_recusa(c.id, 'sem_chefe'); end if;
  qual := cfg #>> array['chefe_dados', 'areas', c.area::text];
  if qual is null or coalesce((cfg #>> '{chefe_dados,ligado}')::boolean, false) is not true then return public.mesa_recusa(c.id, 'chefe_dormindo'); end if;
  select * into g from public.mesa_progresso where campanha_id = c.id and area = c.area;
  mid := (cfg -> 'areas' -> c.area::int -> 'chefe' ->> 'carta')::bigint;
  select e2 into mon from jsonb_array_elements((select dados -> 'monstros' from public.conteudo where chave = 'mesa-monstros')) e2
   where (e2 ->> 0)::bigint = mid limit 1;
  if mon is null then raise exception 'o chefe % nao tem stats em conteudo/mesa-monstros (npm run mesa:check)', mid; end if;
  -- o mesmo retrato da largada de mesa_resolver_casa, com `chefe`: é por ele que as regras dão os golpes próprios
  insert into public.mesa_lutas (campanha_id, area, casa, monstro_id, mimico, inicio)
  values (c.id, c.area, g.pos, mid, false, jsonb_build_object(
    'heroi', c.heroi || jsonb_build_object('hp', c.hp, 'max', (c.heroi ->> 'max')::int, 'flat', c.bencao, 'extra', 0),
    'monstro', jsonb_build_object('id', mid, 'nome', mon ->> 1, 'raca', mon ->> 2, 'attr', mon ->> 3,
                                  'nv', (mon ->> 4)::int, 'atk', (mon ->> 5)::int, 'def', (mon ->> 6)::int, 'chefe', qual),
    'cfg', jsonb_build_object('pocao_cura', coalesce((cfg ->> 'pocao_cura')::int, 8), 'vida_por_nivel', coalesce((cfg ->> 'vida_por_nivel')::int, 5)),
    'mimico', false))
  returning id into luta;
  update public.mesa_campanhas set bencao = 0, encontro = jsonb_build_object('tipo', 'luta', 'luta_id', luta) where id = c.id;
  return public.mesa_feito(c.id, pedido, jsonb_build_object('luta', luta));
end $$;
revoke all on function public.mesa_chefe_dados(int) from public, anon;
grant execute on function public.mesa_chefe_dados(int) to authenticated;

-- ============================================================== o fim da luta
select pg_temp.remenda('mesa_fechar_luta',
$v$         + case when l.mimico then coalesce((cfg ->> 'fichas_mimico_extra')::int, 3) else 0 end;
$v$,
$n$         + case when l.mimico then coalesce((cfg ->> 'fichas_mimico_extra')::int, 3) else 0 end;
    if l.inicio #>> '{monstro,chefe}' is not null then f := coalesce((cfg #>> '{chefe_dados,fichas}')::int, 12); end if;
$n$);
select pg_temp.remenda('mesa_fechar_luta',
$v$    o_premio := jsonb_build_object('fichas', f, 'dp', dp);
$v$,
$n$    o_premio := jsonb_build_object('fichas', f, 'dp', dp);
    -- 0088: quem caiu pode ser desenhado numa Moldura, até o próximo passo; e o chefe abre a saída
    update public.mesa_campanhas set a_desenhar = l.monstro_id where id = c.id;
    if l.inicio #>> '{monstro,chefe}' is not null then o_premio := o_premio || jsonb_build_object('itens', public.mesa_chefe_caiu(c.id, l.area)); end if;
$n$);
select pg_temp.remenda('mesa_fechar_luta',
$v$l.area, l.casa, g.anterior, l.id,$v$,
$n$l.area, case when l.inicio #>> '{monstro,chefe}' is not null then g.anterior else l.casa end, g.anterior, l.id,$n$);
select pg_temp.remenda('mesa_fechar_luta',
$v$    update public.mesa_campanhas set hp = 0 where id = c.id;
$v$,
$n$    update public.mesa_campanhas set hp = 0 where id = c.id;
    -- 0088: contra o chefe, o corpo fica na casa de fora (na dele ninguém chega para resgatar)
    if l.inicio #>> '{monstro,chefe}' is not null then
      update public.mesa_progresso set pos = anterior, atualizado_em = now() where campanha_id = c.id and area = l.area;
    end if;
$n$);

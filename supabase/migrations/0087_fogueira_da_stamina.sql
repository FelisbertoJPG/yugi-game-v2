-- 0087: a FOGUEIRA devolve 1 de stamina, além de encher a vida (o dono, 19/12/2026).
--
-- Nunca passa do máximo. O quanto mora em conteudo/mesa, `stamina.fogueira` (sem a chave, 1).
-- Pisar numa casa custa 1, então a fogueira sai de graça, e ficar indo e voltando dela ainda
-- gasta. A resposta da casa ganha `stamina` (o que entrou), e é dela que a tela tira o "+1".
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

select pg_temp.remenda('mesa_resolver_casa',
$v$    update public.mesa_campanhas set hp = (heroi ->> 'max')::int where id = c.id;
$v$,
$n$    -- 0087: a fogueira também devolve stamina, até o máximo (`f` é o que entrou)
    f := least(coalesce((cfg #>> '{stamina,fogueira}')::int, 1),
               greatest(0, coalesce((cfg #>> '{stamina,max}')::int, 30) - public.mesa_stamina_acerta(c.id)));
    update public.mesa_campanhas set hp = (heroi ->> 'max')::int, stamina = stamina + f where id = c.id;
$n$);

select pg_temp.remenda('mesa_resolver_casa',
  $v$jsonb_build_object('tipo', t, 'entregou', apel)$v$, $n$jsonb_build_object('tipo', t, 'stamina', f, 'entregou', apel)$n$);
select pg_temp.remenda('mesa_resolver_casa',
  $v$jsonb_build_object('tipo', t, 'nao_conhece', apel)$v$, $n$jsonb_build_object('tipo', t, 'stamina', f, 'nao_conhece', apel)$n$);
select pg_temp.remenda('mesa_resolver_casa',
$v$    end if;
    return jsonb_build_object('tipo', t);
  end if;
  if p_casa::smallint = any(g.limpas)$v$,
$n$    end if;
    return jsonb_build_object('tipo', t, 'stamina', f);
  end if;
  if p_casa::smallint = any(g.limpas)$n$);

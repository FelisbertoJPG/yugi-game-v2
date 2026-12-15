-- 0070: o evento vai ao ar para testar a LUTA DE DADOS (o dono, 15/12/2026).
--
-- - O duelo do chefe fica DESLIGADO: a saída mostra o chefe, "acorda em breve", e
--   ninguém passa da área. Chave `chefe_duelo.ligado` em conteudo/mesa (ausente =
--   desligado); mesa_chefe_iniciar recusa com `chefe_dormindo`.
-- - O baú grande fica DESLIGADO: os decks do evento vão ser outros (baseados no Game
--   Master), e por enquanto baú só dá poção de vida ou de vigor. Chave
--   `decks_evento.ligado` (ausente = desligado); a casa não dá nada e não é limpa,
--   para o baú voltar intacto quando a chave ligar.
--
-- Ligar depois: update conteudo set dados = jsonb_set(dados, '{chefe_duelo}', '{"ligado": true}') where chave = 'mesa';
-- Aplicar à mão no SQL Editor. Se algum trecho não bater, ela falha inteira.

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
  E'  elsif t = ''bauDeck'' then\n',
  E'  elsif t = ''bauDeck'' and coalesce((cfg #>> ''{decks_evento,ligado}'')::boolean, false) is not true then\n'
  || E'    -- 0070: os decks do evento ainda nao existem; o bau grande nao da nada (e nao e limpo)\n'
  || E'    return jsonb_build_object(''tipo'', t, ''desligado'', true);\n'
  || E'  elsif t = ''bauDeck'' then\n');

select pg_temp.remenda('mesa_chefe_iniciar',
  E'  if c.encontro ->> ''tipo'' is distinct from ''chefe'' then return public.mesa_recusa(c.id, ''sem_chefe''); end if;\n',
  E'  if c.encontro ->> ''tipo'' is distinct from ''chefe'' then return public.mesa_recusa(c.id, ''sem_chefe''); end if;\n'
  || E'  -- 0070: o duelo do chefe so com a chave ligada (o evento foi ao ar para testar os dados)\n'
  || E'  if coalesce((cfg #>> ''{chefe_duelo,ligado}'')::boolean, false) is not true then return public.mesa_recusa(c.id, ''chefe_dormindo''); end if;\n');

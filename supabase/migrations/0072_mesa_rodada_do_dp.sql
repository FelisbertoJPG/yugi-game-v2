-- 0072: as casas vencidas pagam de novo depois do reset (o dono, 15/12/2026).
--
-- Os 25 DP da vitória entram no extrato com uma chave por CONTA (`mesa_extrato`, única
-- por usuario_id + origem): 'luta:<edição>:<área>:<casa>'. Assim a mesma casa paga uma
-- vez só, mesmo numa campanha nova. Depois do reset da 0071, o dono quis que as casas
-- já vencidas paguem de novo. Nada do extrato é apagado (o registro é permanente, D8):
-- a chave ganha a RODADA, `conteudo/mesa.dp_rodada`. A rodada 1 (ou sem a chave) é a
-- chave antiga; a 2 é 'luta:<edição>:r2:<área>:<casa>'. O próximo reset é só subir o número:
--   update conteudo set dados = jsonb_set(dados, '{dp_rodada}', '3') where chave = 'mesa';
--
-- Aplicar à mão no SQL Editor, depois da 0071. Se o trecho não bater, ela falha inteira.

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

select pg_temp.remenda('mesa_fechar_luta',
  E'''luta:'' || c.edicao || '':'' || l.area || '':'' || l.casa',
  E'''luta:'' || c.edicao || coalesce('':r'' || nullif(cfg ->> ''dp_rodada'', ''1''), '''') || '':'' || l.area || '':'' || l.casa');

update public.conteudo set dados = jsonb_set(dados, '{dp_rodada}', '2'), atualizado_em = now() where chave = 'mesa';

-- a prova: a função lê a rodada, e a configuração está na 2
do $$
begin
  if position('dp_rodada' in pg_get_functiondef('public.mesa_fechar_luta(uuid,uuid,text,jsonb)'::regprocedure)) = 0 then
    raise exception 'FALHOU: o fechar luta nao le a rodada';
  end if;
  if (select dados ->> 'dp_rodada' from public.conteudo where chave = 'mesa') is distinct from '2' then
    raise exception 'FALHOU: a rodada nao e 2';
  end if;
end $$;

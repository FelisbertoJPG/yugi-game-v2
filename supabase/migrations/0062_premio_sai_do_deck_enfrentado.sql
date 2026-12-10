-- ============================================================================
-- 0062 — O DP (e a carta de assinatura) da vitória saem do DECK ENFRENTADO
--
-- O relato: *"na hora de editar os adversarios, eu defini uma quantidade de DP
-- nova, ela aparece pra outros players, porem o valor recebido da win e' o valor
-- antigo"*.
--
-- O editor do adversario (Deck Builder `?npc=<id>`) grava o premio no `.ydk` do
-- DECK — `#reward 200`, em `decks_npc` —, e e' dali que a Trilha, a cidade e o
-- cabecalho do duelo leem o numero: por isso ele "aparece pra outros players".
-- Mas `premiar_vitoria` nunca leu `decks_npc`. Ele lia `rewardDp` do REGISTRO
-- (`conteudo/npcs`), que nenhuma tela edita e que esta' nulo em todo adversario,
-- e caia no `win_reward` fixo (100). Conferido no banco em 10/12/2026: a vitoria
-- das 18:31 contra o Para Dox ("Bem vindo ao Labirinto!", `#reward 200`) pagou
-- 100. Nao era "o valor antigo": era sempre 100, para qualquer deck.
--
-- A CARTA DE ASSINATURA tinha o mesmo buraco, e ja' consertado uma vez: a 0031
-- a fez sair do `#signature` do deck (`assinatura_do_npc`). A 0033 reescreveu a
-- funcao inteira a partir de uma copia anterior a 0031 e a linha voltou a ler
-- so' o registro — sem erro nenhum. Desde entao, vencer um deck SEM pool de drop
-- (Rugido Ancestral, Majestic Road, os do Kaiba e do Joey, dois do Yugi) pagava
-- so' o DP, sem carta: o sintoma exato que a 0031 descreve.
--
-- A ORDEM e' a mesma da tela (`trilha.js`: `npc.rewardDp ?? deck.rewardDp ??
-- 100`) e a mesma regra da 0031 para a assinatura: o REGISTRO preenchido vence;
-- sem ele, o deck enfrentado; sem os dois, o padrao.
--
-- O deck e' o ENFRENTADO (`duelos.deck_npc`, gravado por `iniciar_duelo`), e nao
-- o ativo: cada deck tem o seu premio, e e' isso que faz destrancar o deck
-- dificil valer a pena. `deck_npc` guarda o nome de EXIBICAO (o `#name` de
-- dentro do .ydk); a coluna `nome` de `decks_npc` e' o SLUG. Casar so' pela
-- coluna erraria em silencio (a mesma armadilha que a 0031 documenta). O `#name`
-- pode chegar com `\r` (ha' .ydk CRLF no banco — "Legend Of Blue Eyes\r"), dai'
-- o `btrim` com `\r`.
--
-- O premio continua sendo decidido AQUI: o .ydk e' conteudo de admin (RLS
-- `eh_admin()` em `decks_npc`), e o cliente so' diz QUAL deck enfrentou.
-- ============================================================================

-- O .ydk do deck que o jogador enfrentou. Com `p_deck` nulo (cliente velho, que
-- nao mandava o deck), o ATIVO publicado e depois o primeiro em ordem
-- alfabetica — o mesmo padrao do front e da `assinatura_do_npc`. Com `p_deck`
-- preenchido e nao achado (renomeado no meio do duelo), devolve NULL: pagar o
-- premio de OUTRO deck seria um palpite, e o padrao e' honesto.
create or replace function public.ydk_do_deck_npc(p_npc text, p_deck text)
returns text language plpgsql stable
set search_path = public as $$
declare alvo text; achado text; veio_do_duelo boolean;
begin
  alvo := nullif(btrim(coalesce(p_deck, '')), '');
  veio_do_duelo := alvo is not null;

  if alvo is null then
    select dados -> p_npc ->> 'nome' into alvo
      from public.conteudo where chave = 'npc-deck-ativo';
  end if;

  if alvo is not null then
    select x.ydk into achado from public.decks_npc x
     where x.npc = p_npc
       and (btrim(coalesce(substring(x.ydk from '(?n)^[ \t]*#name[ \t]+(.+)$'), ''),
                  E' \t\r') = alvo
            or x.nome = alvo)
     order by x.nome
     limit 1;
  end if;

  if achado is null and not veio_do_duelo then
    select x.ydk into achado from public.decks_npc x
     where x.npc = p_npc order by x.nome limit 1;
  end if;

  return achado;
end;
$$;

-- Um `#chave <numero>` do cabecalho do .ydk, como `metaDoYdk` (projectdecks.js)
-- o le: linha propria, valor so' de digitos — "200abc" la' vira texto e cai no
-- padrao, e aqui tambem. Ate' 9 digitos: cabe em `int` (o `premio` e' int) e
-- cobre todo id de carta, inclusive os do Card Builder (950000000+).
create or replace function public.meta_num_do_ydk(p_ydk text, p_chave text)
returns bigint language sql immutable
set search_path = public as $$
  select nullif(substring(p_ydk from '(?n)^[ \t]*#' || p_chave || '[ \t]+([0-9]{1,9})[ \t\r]*$'), '')::bigint
$$;

-- So' `premiar_vitoria` chama as duas, e ele e' SECURITY DEFINER. Nao ha' por que
-- virarem `/rpc/...` (ver 0013).
revoke all on function public.ydk_do_deck_npc(text, text)  from public, anon, authenticated;
revoke all on function public.meta_num_do_ydk(text, text)  from public, anon, authenticated;

-- E `premiar_vitoria` passa a usa-las. Por SUBSTITUICAO DE TEXTO sobre a
-- definicao viva, como a 0053: reescrever as ~200 linhas para trocar quatro e' a
-- chance de mudar outra coisa sem querer — que foi exatamente como a 0033
-- desfez a 0031. Se o trecho nao for encontrado, a migration FALHA inteira.
do $migra$
declare
  fonte text;
  velho text;
  novo  text;
begin
  select pg_get_functiondef(p.oid) into fonte
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'premiar_vitoria';

  velho := E'  premio := greatest(0, coalesce((npc->>''rewardDp'')::int,\n'
        || E'                                 (public.eco_const()->>''win_reward'')::int));\n'
        || E'  assinatura := nullif(npc->>''signatureId'', '''')::bigint;\n';

  novo := E'  -- O REGISTRO vence; sem ele, o `#reward`/`#signature` do DECK ENFRENTADO\n'
       || E'  -- (o que o editor grava e a tela mostra); sem os dois, o padrao (0062).\n'
       || E'  premio := greatest(0, coalesce((npc->>''rewardDp'')::int,\n'
       || E'                                 public.meta_num_do_ydk(public.ydk_do_deck_npc(d.npc, d.deck_npc), ''reward''),\n'
       || E'                                 (public.eco_const()->>''win_reward'')::int));\n'
       || E'  assinatura := coalesce(nullif(npc->>''signatureId'', '''')::bigint,\n'
       || E'                         public.meta_num_do_ydk(public.ydk_do_deck_npc(d.npc, d.deck_npc), ''signature''));\n';

  if position(velho in fonte) = 0 then
    raise exception 'nao achei o calculo do premio em premiar_vitoria — a funcao mudou; refaca a mao';
  end if;

  execute replace(fonte, velho, novo);
end
$migra$;

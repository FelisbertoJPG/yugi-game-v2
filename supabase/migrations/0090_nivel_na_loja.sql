-- 0090 — o NÍVEL barra o booster na Loja (21/12/2026).
--
-- O pedido do dono: "implementar o nível e deixar apenas liberado [um booster] por
-- hora na loja". O booster diz a partir de que nível ele abre (`nivel` no documento
-- `conteudo/boosters`, 1 = todos — `nivelDoBooster` em web/js/boosters.js), e o
-- jogador tem `perfis.nivel` (0089). A Loja tranca a caixa, mas a trava de verdade
-- é aqui: sem ela, uma chamada direta a `abrir_pacote` abriria qualquer booster.
--
-- O corpo é o da versão em produção (lida com pg_get_functiondef em 21/12/2026),
-- com UMA mudança: o bloco "O NÍVEL", logo depois de achar o booster. Booster sem
-- `nivel` (ou com lixo nele) vale 1 — o mesmo que o front faz.
--
-- Aplicar depois da 0089 (é ela que cria `perfis.nivel`).

create or replace function public.abrir_pacote(p_booster text, p_qtd integer default 1)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
  k jsonb := public.eco_const();
  w jsonb; boosters jsonb; b jsonb;
  preco int; dp int; pity int; ur_pity int;
  garante_sr boolean; garante_ur boolean; tem_ur boolean;
  col jsonb; saiu jsonb := '[]'::jsonb;
  i int; q int; r int; rar text; pool jsonb; carta bigint;
  qtd int; garantida boolean; saiu_ur boolean; slot_sr int;
  nivel_exigido int; meu_nivel int;
begin
  if uid is null then raise exception 'nao autenticado'; end if;

  qtd := least(greatest(coalesce(p_qtd, 1), 1), 10);

  select dados into boosters from public.conteudo where chave = 'boosters';
  if boosters is null then raise exception 'nenhum booster publicado'; end if;

  if jsonb_typeof(boosters) = 'object' then
    b := boosters -> p_booster;
  else
    select value into b from jsonb_array_elements(boosters)
      where value->>'name' = p_booster limit 1;
  end if;
  if b is null then raise exception 'booster % nao existe', p_booster; end if;

  -- O NÍVEL (0090): o booster acima do nível do jogador não abre.
  nivel_exigido := case when coalesce(b->>'nivel', '') ~ '^[0-9]{1,3}$'
                        then greatest((b->>'nivel')::int, 1) else 1 end;
  select coalesce(p.nivel, 1) into meu_nivel from public.perfis p where p.id = uid;
  meu_nivel := coalesce(meu_nivel, 1);
  if nivel_exigido > meu_nivel then
    raise exception 'este booster libera no nivel % (voce esta no nivel %)', nivel_exigido, meu_nivel;
  end if;

  preco := coalesce((b->>'price')::int, 100);
  w := public.carteira_minha();
  dp := (w->>'dp')::int;
  if dp < preco * qtd then raise exception 'DP insuficiente'; end if;

  tem_ur   := jsonb_array_length(coalesce(b->'cards'->'UR', '[]'::jsonb)) > 0;
  pity     := coalesce((w->'pity'->>p_booster)::int, 0);
  -- MIGRAÇÃO SUAVE: quem nunca abriu depois desta mudança não tem `urPity`, e
  -- começa do zero. Herdar algo do `urSpend` antigo seria converter DP em
  -- pacotes por um preço que pode ter mudado — um número inventado. Zero é a
  -- resposta honesta, e o pior que faz é adiar uma garantia.
  ur_pity  := coalesce((w->'urPity'->>p_booster)::int, 0);
  col      := coalesce(w->'collection', '{}'::jsonb);

  for q in 1..qtd loop
    pity    := pity + 1;
    ur_pity := ur_pity + 1;

    garante_ur := tem_ur and ur_pity >= (k->>'ur_pity_packs')::int;
    garante_sr := (pity % (k->>'pity_every')::int) = 0;

    -- A UR fica na carta 1; a SR anda para a 2 quando as duas disparam no mesmo
    -- pacote. Sem isto a SR garantida sumia calada no multiplo das duas.
    slot_sr := case when garante_ur then 2 else 1 end;
    saiu_ur := false;

    for i in 1..(k->>'pack_size')::int loop
      garantida := false;
      if i = 1 and garante_ur then rar := 'UR'; garantida := true;
      elsif i = slot_sr and garante_sr then rar := 'SR'; garantida := true;
      else
        r := floor(random() * 1000)::int;
        rar := case
          when r < (k->'odds'->>'UR')::int then 'UR'
          when r < (k->'odds'->>'UR')::int + (k->'odds'->>'SR')::int then 'SR'
          when r < (k->'odds'->>'UR')::int + (k->'odds'->>'SR')::int
                 + (k->'odds'->>'R')::int then 'R'
          else 'N' end;
      end if;

      foreach rar in array (case rar
          when 'UR' then array['UR','SR','R','N']
          when 'SR' then array['SR','R','N','UR']
          when 'R'  then array['R','N','SR','UR']
          else array['N','R','SR','UR'] end)
      loop
        pool := coalesce(b->'cards'->rar, '[]'::jsonb);
        exit when jsonb_array_length(pool) > 0;
      end loop;
      if jsonb_array_length(pool) = 0 then raise exception 'booster % esta vazio', p_booster; end if;

      -- O que ZERA o contador é a raridade que REALMENTE saiu, depois da
      -- cascata: pedir UR num booster sem UR entrega outra coisa, e zerar ali
      -- prometeria uma UR que nunca veio.
      if rar = 'UR' then saiu_ur := true; end if;

      carta := (pool -> floor(random() * jsonb_array_length(pool))::int)::text::bigint;
      saiu := saiu || jsonb_build_object('id', carta, 'rarity', rar,
                                         'pacote', q, 'guaranteed', garantida);
      col  := jsonb_set(col, array[carta::text],
                        to_jsonb(coalesce((col->>carta::text)::int, 0) + 1), true);
    end loop;

    -- Natural ou garantida, tanto faz: saiu UR, o piso recomeça.
    if saiu_ur then ur_pity := 0; end if;
  end loop;

  w := w
       || jsonb_build_object('dp', dp - preco * qtd)
       || jsonb_build_object('collection', col)
       || jsonb_build_object('pity', jsonb_set(coalesce(w->'pity','{}'::jsonb),
                                               array[p_booster], to_jsonb(pity), true))
       || jsonb_build_object('urPity', jsonb_set(coalesce(w->'urPity','{}'::jsonb),
                                                 array[p_booster], to_jsonb(ur_pity), true));

  update public.carteiras set dados = w where usuario_id = uid;
  return jsonb_build_object('cartas', saiu, 'carteira', w, 'pacotes', qtd);
end;
$function$;

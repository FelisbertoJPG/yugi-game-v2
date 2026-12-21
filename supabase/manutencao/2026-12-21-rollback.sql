-- ROLLBACK DO RESET GERAL de 21/12/2026 (`2026-12-21-reset-geral.sql`).
--
-- Pedido do dono: "caso sentirmos que o ritmo foi muito afetado, só darmos um
-- rollback". Devolve a TODAS as contas o que elas tinham na hora do backup
-- (schema `backup_20261221`).
--
-- ATENÇÃO, antes de rodar:
-- • O que os jogadores fizerem DEPOIS do reset se perde: a volta apaga o estado
--   novo e põe o antigo no lugar. Uma conta criada depois do reset volta a zero
--   (não estava no backup).
-- • `insert ... select *` vale enquanto as tabelas tiverem as MESMAS colunas, na
--   mesma ordem, que tinham no backup. Se uma migration posterior mexeu numa delas,
--   liste as colunas à mão nessa linha.
-- • O nível dos boosters NÃO volta aqui: é conteúdo, e o passo opcional no fim
--   devolve se for o caso. O estrutural do Gaia volta (as compras dependem dele),
--   mas FORA da Loja só se você rodar o opcional.

begin;
  -- o estado de agora sai, na ordem das chaves estrangeiras
  delete from public.mesa_campanhas;
  delete from public.mesa_extrato;
  delete from public.fila;
  delete from public.partidas;
  delete from public.duelos;
  delete from public.presentes;
  delete from public.compras_estruturais;
  delete from public.decks_jogador;
  delete from public.icones_do_jogador;
  delete from public.itens_do_jogador;
  delete from public.carteiras;
  delete from public.mensagens;

  -- o Deck Estrutural do Gaia, apagado no reset, volta (as compras dele dependem disso)
  insert into public.decks_estruturais select * from backup_20261221.decks_estruturais b
   where b.id = 'dragon-champion-s-force' and not exists (select 1 from public.decks_estruturais e where e.id = b.id);
  update public.decks_estruturais set na_loja = false where id = 'dragon-champion-s-force';

  -- o do backup entra, pais antes dos filhos; só de contas que ainda existem
  insert into public.carteiras           select * from backup_20261221.carteiras           where usuario_id in (select id from auth.users);
  insert into public.compras_estruturais select * from backup_20261221.compras_estruturais where usuario_id in (select id from auth.users)
                                                                                           and deck_id in (select id from public.decks_estruturais);
  insert into public.decks_jogador       select * from backup_20261221.decks_jogador       where usuario_id in (select id from auth.users);
  insert into public.duelos              select * from backup_20261221.duelos              where usuario_id in (select id from auth.users);
  insert into public.presentes           select * from backup_20261221.presentes           where usuario_id in (select id from auth.users);
  insert into public.icones_do_jogador   select * from backup_20261221.icones_do_jogador   where usuario_id in (select id from auth.users);
  insert into public.itens_do_jogador    select * from backup_20261221.itens_do_jogador    where usuario_id in (select id from auth.users);
  insert into public.mesa_campanhas      select * from backup_20261221.mesa_campanhas      where usuario_id in (select id from auth.users);
  insert into public.mesa_progresso      select * from backup_20261221.mesa_progresso      where campanha_id in (select id from public.mesa_campanhas);
  insert into public.mesa_lutas          select * from backup_20261221.mesa_lutas          where campanha_id in (select id from public.mesa_campanhas);
  insert into public.mesa_lances         select * from backup_20261221.mesa_lances         where luta_id in (select id from public.mesa_lutas);
  insert into public.mesa_corpos         select * from backup_20261221.mesa_corpos         where campanha_id in (select id from public.mesa_campanhas);
  insert into public.mesa_resgates       select * from backup_20261221.mesa_resgates       where corpo_id in (select id from public.mesa_corpos);
  insert into public.mesa_extrato        select * from backup_20261221.mesa_extrato        where usuario_id in (select id from auth.users);
  insert into public.partidas            select * from backup_20261221.partidas            where jogador_a in (select id from auth.users)
                                                                                           and (jogador_b is null or jogador_b in (select id from auth.users));
  insert into public.lances overriding system value
                                         select * from backup_20261221.lances              where partida in (select id from public.partidas);
  insert into public.mensagens overriding system value
                                         select * from backup_20261221.mensagens           where de in (select id from auth.users)
                                                                                           -- `para` nulo é o chat geral (60 das 75)
                                                                                           and (para is null or para in (select id from auth.users));

  -- o ícone de cada perfil; o nível volta ao 1, que era o de todos no backup
  update public.perfis p set icone_id = b.icone_id, nivel = 1
    from backup_20261221.perfis b where b.id = p.id;

  -- as sequências não podem ficar atrás dos ids devolvidos
  select setval('public.presentes_id_seq', greatest((select coalesce(max(id), 0) from public.presentes), 1));
  select setval('public.mesa_resgates_id_seq', greatest((select coalesce(max(id), 0) from public.mesa_resgates), 1));
commit;

-- OPCIONAL — a Loja como estava antes do nível:
-- update public.conteudo c set dados = b.dados, atualizado_em = now()
--   from backup_20261221.conteudo_boosters b where c.chave = 'boosters';
-- update public.decks_estruturais set na_loja = true where id = 'dragon-champion-s-force';

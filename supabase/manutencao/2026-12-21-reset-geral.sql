-- RESET GERAL DOS JOGADORES (21/12/2026) — pedido do dono, junto com a subida do
-- nível (migrations 0089 e 0090): "resetar todo mundo e todos os itens, baralhos
-- de player. Player zerados." e "salva um bkp de todas as contas pra caso sentirmos
-- que o ritmo foi muito afetado, só darmos um rollback".
--
-- NÃO é migration: roda UMA vez, à mão (SQL Editor ou MCP), na ordem dos passos.
-- O caminho de volta é `2026-12-21-rollback.sql`, que lê o backup do passo 1.
--
-- O QUE "ZERADO" QUER DIZER: o estado de uma conta recém-criada. Ela não tem linha
-- em `carteiras` — `carteira_minha()` cria com `start_dp` no primeiro acesso — e
-- os Decks Estruturais `inicial` chegam sozinhos (`decks_iniciais_pendentes`, na
-- home). Por isso zerar é APAGAR as linhas do jogador; o jogo refaz o resto.
--
-- FICAM: as contas (`auth.users`, `perfis`: nome, etiqueta, admin, aparência), as
-- AMIZADES e todo o conteúdo do jogo (boosters, NPCs, estruturais, cartas do Card
-- Builder, Mesa publicada). As MENSAGENS saem todas (decisão do dono). A conta do
-- admin é zerada como as outras.
--
-- O cache do navegador não ressuscita nada: deck que veio do banco tem `path` e
-- `hydrateDecks` o descarta quando o banco não o tem mais; a carteira é sempre a do
-- banco. Só o deck que o banco JÁ recusava (sem `path`) é tentado de novo — e
-- recusado de novo, porque a Coleção está vazia.

-- ===================================================================== PASSO 1
-- O BACKUP: um schema só dele, fora da API (o PostgREST só expõe `public`), sem
-- acesso para `anon`/`authenticated`. É uma cópia de TUDO o que é do jogador, mais
-- os dois conteúdos que o passo 2 mexe.
create schema if not exists backup_20261221;
revoke all on schema backup_20261221 from public, anon, authenticated;

create table backup_20261221.perfis              as select * from public.perfis;
create table backup_20261221.carteiras           as select * from public.carteiras;
create table backup_20261221.compras_estruturais as select * from public.compras_estruturais;
create table backup_20261221.decks_jogador       as select * from public.decks_jogador;
create table backup_20261221.duelos              as select * from public.duelos;
create table backup_20261221.fila                as select * from public.fila;
create table backup_20261221.icones_do_jogador   as select * from public.icones_do_jogador;
create table backup_20261221.itens_do_jogador    as select * from public.itens_do_jogador;
create table backup_20261221.presentes           as select * from public.presentes;
create table backup_20261221.mesa_campanhas      as select * from public.mesa_campanhas;
create table backup_20261221.mesa_progresso      as select * from public.mesa_progresso;
create table backup_20261221.mesa_lutas          as select * from public.mesa_lutas;
create table backup_20261221.mesa_lances         as select * from public.mesa_lances;
create table backup_20261221.mesa_corpos         as select * from public.mesa_corpos;
create table backup_20261221.mesa_resgates       as select * from public.mesa_resgates;
create table backup_20261221.mesa_extrato        as select * from public.mesa_extrato;
create table backup_20261221.partidas            as select * from public.partidas;
create table backup_20261221.lances              as select * from public.lances;
create table backup_20261221.amizades            as select * from public.amizades;
create table backup_20261221.mensagens           as select * from public.mensagens;
create table backup_20261221.conteudo_boosters   as select * from public.conteudo where chave = 'boosters';
create table backup_20261221.decks_estruturais   as select * from public.decks_estruturais;

-- Conferir: cada contagem do backup bate com a da tabela de origem ANTES de seguir.

-- ===================================================================== PASSO 2
-- A LOJA: só o "Power of Normal" no nível 1 (o dono escolheu); todos os outros no
-- 2 — ninguém sobe de nível por ora, então ficam trancados na vitrine. O Deck
-- Estrutural do Gaia ("Dragon Champion's Force") é APAGADO de vez (decisão do dono;
-- a linha está no backup).
update public.conteudo
   set dados = (select jsonb_agg(b || jsonb_build_object('nivel', case when b->>'name' = 'Power of Normal' then 1 else 2 end)
                                 order by ord)
                  from jsonb_array_elements(dados) with ordinality as x(b, ord)),
       atualizado_em = now()
 where chave = 'boosters';

delete from public.decks_estruturais where id = 'dragon-champion-s-force';

-- ===================================================================== PASSO 3
-- O RESET, numa transação só. A ordem respeita as chaves estrangeiras (a Mesa e as
-- partidas apagam os filhos em cascata).
begin;
  delete from public.mesa_campanhas;        -- leva progresso, lutas, lances, corpos, resgates
  delete from public.mesa_extrato;
  delete from public.fila;
  delete from public.partidas;              -- leva os lances
  delete from public.duelos;                -- a Trilha, as vitórias por NPC, o bônus da 1ª vitória
  delete from public.presentes;
  delete from public.compras_estruturais;
  delete from public.decks_jogador;
  delete from public.icones_do_jogador;
  delete from public.itens_do_jogador;
  delete from public.carteiras;             -- DP, Coleção e contadores de pacote
  delete from public.mensagens;             -- o chat inteiro (as amizades ficam)
  update public.perfis set icone_id = null, nivel = 1;
commit;

-- Conferir: as doze tabelas acima com 0 linhas, e `perfis` com o mesmo total.

-- 0089 — NÍVEL do jogador, RECEITAS de deck, CAMPANHAS e DROP DE CAMPANHA (21/12/2026).
--
-- O pedido do dono: os boosters passam a ser liberados com o progresso ("a partir de
-- tal nível o player desbloqueia tal booster"); o NPC derrotado pode dar uma RECEITA
-- de deck ou um PACOTE para abrir na Loja; e a CAMPANHA ganha editor próprio, com a
-- ordem dos NPCs e um drop para quem a termina.
--
-- Esta migration só abre o lugar de cada coisa. NADA aqui entrega prêmio: a entrega
-- (receita e pacote no `premiar_vitoria`, o drop ao terminar a campanha, a Loja
-- barrando o booster acima do nível) é a etapa seguinte.
--
-- 1) `perfis.nivel` — o nível do jogador. Por ora SEM ganho de experiência (decisão
--    do dono: "só existindo mesmo, junto das opções dele"); todo mundo começa no 1,
--    que é também o nível padrão de todo booster (`nivelDoBooster` em boosters.js).
--    O `authenticated` tem UPDATE na tabela (é como ele troca ícone e aparência), e
--    a política `perfis_atualizar_proprio` deixa cada um mexer na PRÓPRIA linha: sem
--    a trava abaixo, qualquer jogador se daria o nível 999 por uma chamada REST. A
--    trava é a irmã da `travar_admin` (0007), com a mesma exceção do uid nulo — o
--    SQL Editor e o service_role, que é por onde o servidor vai subir o nível.
--
-- 2) Três chaves novas em `conteudo` (leitura aberta, escrita só de admin, a RLS de
--    sempre): `receitas`, `campanhas` e `drops-campanha`. Formato em
--    web/js/receitas.js e web/js/campanhas.js.
--
-- Aplicar depois da 0088.

alter table public.perfis
  add column if not exists nivel smallint not null default 1;

alter table public.perfis drop constraint if exists perfis_nivel_check;
alter table public.perfis add constraint perfis_nivel_check check (nivel between 1 and 999);

create or replace function public.travar_nivel()
returns trigger language plpgsql security definer
set search_path = public as $$
begin
  if new.nivel is distinct from old.nivel
     and auth.uid() is not null
     and not public.eh_admin() then
    raise exception 'o nivel so muda pelo jogo';
  end if;
  return new;
end;
$$;

revoke all on function public.travar_nivel() from public, anon, authenticated;

drop trigger if exists perfis_travar_nivel on public.perfis;
create trigger perfis_travar_nivel
  before update of nivel on public.perfis
  for each row execute function public.travar_nivel();

alter table public.conteudo drop constraint if exists conteudo_chave_check;
alter table public.conteudo add constraint conteudo_chave_check
  check (
    chave = any (array['banlist', 'boosters', 'npcs', 'npc-base-meta',
                       'cardlists', 'npc-drops', 'npc-deck-ativo', 'npc-trilha',
                       'cardmaker-presets', 'mesa', 'mesa-monstros', 'eventos',
                       'receitas', 'campanhas', 'drops-campanha'])
    or chave ~ '^lista[a-z0-9-]{0,31}$'
    or chave ~ '^cena-[a-z0-9][a-z0-9-]{0,30}$'
  );

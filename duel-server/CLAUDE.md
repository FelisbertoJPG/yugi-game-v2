# CLAUDE.md — `duel-server/`, `supabase/migrations/`, `tools/`, `ygo-data/`

O detalhe do servidor (as suítes do motor, as regras do `NpcBrain`, o
instalador/updater, as migrations, o ritual de publicar) mora na **base de
conhecimento** `memory_claude/backend.md`. **Não a leia inteira**: Grep pelos
termos do pedido e leia só os parágrafos que a tarefa toca. Ela saiu daqui em
14/12/2026 porque este arquivo é carregado INTEIRO a cada arquivo mexido nesta
pasta, e eram 120 KB. Para o protocolo do duelo, `DUEL-TRAINING-HANDOFF.md`;
para o updater, `INSTALADOR.md` (os dois também por Grep).

O que não se negocia no servidor, em uma linha cada:
- Compile com o servidor PARADO (`npm run duel:build`); o `.exe` rodando trava o build e o teste roda o binário velho.
- As regras são o `ocgcore` + Lua; tamanho errado no protocolo binário desalinha calado.
- Quem decide o que o jogador pode é a RLS e os RPCs; guarda de tela é porta, não fechadura.
- `store/` e `decks/` são intocáveis por código. Publicar = `.\publicar.exe` (o usuário roda).

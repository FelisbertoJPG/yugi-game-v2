# CLAUDE.md

> Documentação e comentários do projeto são em **português**. Siga a língua do
> arquivo que você está editando.

**Este arquivo é o ÍNDICE**, e tem de ficar bem abaixo de 40 mil caracteres:
regra curta que vale para o projeto todo. O detalhe de cada camada mora na
**BASE DE CONHECIMENTO** dela, em `memory_claude/` — que NADA carrega sozinho.
**Nunca leia uma base inteira**: Grep pelos termos do pedido e leia só os
parágrafos que a tarefa toca. (Até 14/12/2026 o detalhe morava em
`web/CLAUDE.md` e `duel-server/CLAUDE.md`, e o Claude Code os carregava INTEIROS
— 420 KB — a cada arquivo mexido naquelas pastas. Hoje os dois são ponteiros de
meia página.)

| você vai mexer em | base (Grep, não leia inteira) | leve | forte |
|---|---|---|---|
| `web/` — telas, módulos ESM, CSS, os testes em Node, as bancadas visuais | **`memory_claude/frontend.md`** | `/agent_frontend` | `/agent_frontend_forte` |
| `duel-server/`, `supabase/migrations/`, `tools/`, `ygo-data/` | **`memory_claude/backend.md`** | `/agent_backend` | `/agent_backend_forte` |
| as duas camadas, ou a pergunta é de projeto | as duas, por Grep | — | `arquiteto` |
| lentidão nova a investigar medindo | — | — | `/agent_otimizador` |
| qualquer área, com pressa | — | `/agent_rapido` | — |
| revisar o que mudou (só quando o dono pede) | a da área do diff | `/revisar` | — |

## GASTO PROPORCIONAL AO PEDIDO (regra do dono, 14/12/2026)

Copiada do projeto MMO dele (`Desktop/ds`), onde derrubou o consumo de tokens.
Aqui ela veio depois de uma animação aprovada custar 92% do limite dele, com
rodadas de medição que ninguém pediu e o push segurado à espera de uma segunda
aprovação.

- **Cada área tem dois agentes.** O **LEVE** (`/agent_<x>`) lê só o trecho da
  base que o pedido toca, faz direto e confere a SINTAXE (`node --check`): é
  barato. O **FORTE** (`/agent_<x>_forte`) lê a base que precisar, investiga e
  valida de verdade, com as suítes, a bancada e as fotos: é caro.
- **Ajuste pequeno ou pontual: faça direto, lendo o trecho da base.** Não
  pergunte. Em tarefa grande ou delicada, sugira o agente da área e pergunte
  (AskUserQuestion) como seguir: ler a base e fazer aqui, o leve, ou o forte. Não
  pergunte se o pedido já veio por um `/agent_…` ou se o dono já disse como
  prefere.
- **O forte é exceção**: só para o que mexe em conta/banco/protocolo de muita
  gente, ou para o bug que o leve não achou. Coisa visual pontual (uma cor, um
  tempo de animação, um som) é ler a base e fazer.
- **Pedido com várias partes: entregue TODAS**, sem adiar a principal.
- **Validação MÍNIMA**: o teste do assunto e, se for visual, UMA foto do caso
  pedido. Nada de medir o que não mudou nem repetir medição que já passou.
  Teste a mais só se o dono pedir.
- **O que o dono já aprovou, sobe.** Ajuste pedido em algo aprovado não volta
  para nova rodada de aprovação: faz, testa e sobe na mesma resposta.
- **Todo agente vai com TETO no prompt** (o que entregar e a validação mínima).
  Numa tarefa pequena, passou de ~100 mil tokens: pare, entregue o que tem e
  diga por quê. **No fim, diga o custo** (tokens e tempo do agente).
- **Não afirme o que não conferiu.** Antes de dizer "tem um botão em X" ou
  "aparece em Y", confira no código o caminho até onde ELE vai olhar. O que não
  foi conferido se diz "não conferido".
- **Erro já anotado não se repete**: antes de agir, Grep na base da área e nas
  memórias de feedback pelo assunto. Errou, o porquê vai para a base no mesmo
  commit do conserto.
- Documentação nova vai na base da área, no tópico certo. Área nova = a base +
  os dois agentes (`.claude/agents/`) + os dois comandos (`.claude/commands/`) +
  a linha na tabela acima.

> **`supabase/` e `tools/` não têm CLAUDE.md próprio, de propósito.** A verdade
> deles — a RLS, as migrations, o que entra num Release — é indivisível do
> servidor: `salvar_deck` e `premiar_vitoria` são o outro lado de `drops.js` e
> de `deck.js`, e `publish-release.ps1` é o outro lado do `UpdateEngine`. Dois
> arquivos sobre a mesma verdade divergiriam calados. Mexeu ali, leia
> **`memory_claude/backend.md`**.

## As três camadas

Três camadas independentes, unidas por HTTP local:

- **`web/`** — o jogo. HTML/CSS/JS puro, ESM, **zero dependências**, sem
  framework e sem build step: uma página por tela e um módulo por assunto em
  `web/js/`.
- **`duel-server/`** — .NET 8 hospedando o `ocgcore` (edo9300) por P/Invoke e
  expondo o duelo como RPC HTTP em 8770. É também quem serve o front dentro do
  `.exe` (`--app`) e quem instala e atualiza o jogo na máquina de quem joga.
- **`ygo-data/`** — dataset gerado do `cards.cdb` (13.728 cartas em JSON,
  índice de 2 MB para o browser, 12.702 scripts Lua). Camada de **dados**,
  nunca de regras.

Debaixo das três, e valendo mais que qualquer uma, está o **Supabase**
(`supabase/migrations/`): contas, carteira, coleção, decks, conteúdo publicado,
drops, trilha e presença. Quem decide o que o jogador pode é a RLS e os RPCs —
o cliente obedece.

> **As regras do Yu-Gi-Oh! *são* o `ocgcore` mais os scripts Lua.** Nunca
> reimplemente regra do lado de fora: se um monstro pode ou não mudar de posição,
> se uma armadilha pode ser ativada — o motor já responde isso nas listas que
> manda. Desenhe o que ele ofereceu.

## Comandos essenciais

```bash
npm run dev                  # front estático em http://localhost:8080 (Node puro, zero deps)
cd duel-server && dotnet run -- --serve   # motor de duelo em http://localhost:8770
```

Não existe `npm install` — o front tem **zero dependências**. Requer Node >= 18;
o duelo requer .NET 8 e **Windows x64** (`ocgcore.dll`/`sqlite3.dll` são nativas,
em `duel-server/native/`). O app mobile (`mobile/`) requer o Flutter SDK.

O catálogo completo de comandos está dividido como o resto: os testes em Node e
as bancadas visuais em **`memory_claude/frontend.md`**; as suítes do motor (`--test-*`), os
conferidores (`data:check`, `conteudo:check`, `boosters:check`), o
empacotamento e a publicação em **`memory_claude/backend.md`**.

## Dados e persistência

### Cópia local nunca vence a nuvem

O `localStorage` é cópia de TRABALHO. Onde ele é cache, só substitui o valor
local quando a leitura **alcançou** a fonte (`alcancou` em `pullFileEx`) — sem
rede, quem joga fica com o último estado conhecido em vez de cair num padrão
inventado. Isso vale para `npcs`, `npc-base-meta`, `npc-deck-ativo`, `banlist`,
`boosters` e `cardlists`, e é por isso que eles nunca competem com o publicado.

O **rascunho do Deck Estrutural** era a exceção, e custou caro: o boot fazia
`if (!restaurarRascunho()) limpar()`, então a cópia local vencia a nuvem
**sempre**. Um deck editado e publicado numa máquina (o comprador recebe na
hora, pelo gatilho da 0025) abria VELHO ao reabrir o editor noutra, porque ali
havia um rascunho pendurado — e ele só era apagado ao publicar **com sucesso
naquela máquina**, então quem publicou de outro lugar nunca o limpava.

Hoje o rascunho é **arquivado, não carregado**: ao abrir a tela ele vai para
`store/bkp/estrutural-<slug>-<carimbo>.json` e sai do navegador. Nada se perde e
nada compete com o publicado. Se o servidor estiver fora do ar ele **fica** no
navegador para a próxima tentativa — jogá-lo fora ali seria destruir o backup
por falta de servidor.

> `bkp/` é a **única** subpasta que `/__store/` aceita, e a regra está nos DOIS
> back-ends: `safeStorePath` (`tools/serve.mjs`) e `CaminhoStore`
> (`duel-server/src/StaticServer.cs`). Divergir faz a gravação funcionar no
> `npm run dev` e falhar no jogo instalado. O `startsWith`/`StartsWith` continua
> sendo a trava contra `..` — o regex só decide o formato do nome.
> `store/bkp/` está no `.gitignore` (é registro de uma máquina, não conteúdo) e
> sobrevive à atualização, porque `store/` é intocável (`UpdateEngine.Intocaveis`).

### Persistência em três níveis

1. **`localStorage`** — cópia de trabalho, rápida e síncrona. Não viaja entre
   máquinas nem sobrevive a limpar os dados do site.
2. **`decks/*.ydk` e `store/*.json`** — a verdade, versionada no git. Gravados
   pelo dev-server em `/__decks/*` e `/__store/*` — **POST** (gravar) só de
   localhost, sempre; **GET** (ler) libera de qualquer IP da rede quando o
   servidor sobe com `--lan` (é o que o app `mobile/` usa pra listar
   NPCs/decks sem escrever nada).
   Sem servidor no ar, a leitura ainda funciona por HTTP estático e a gravação
   cai para download do arquivo.
   **Na URL (o GitHub Pages) este nível NÃO EXISTE, e isso não é erro:** quem
   conclui é o banco, nada toca em `/__*` e nada vira download. O portão é UM,
   `temDisco()` em `web/js/hospedagem.js` — um 404 do Pages lido como "o arquivo
   não existe" destrava a publicação de um estado inventado por cima do banco
   (ver `semdisco.test.mjs`).
3. `.ydk` é o formato do ygopro — o mesmo que o `ocgcore` consome; nossos
   metadados vão em comentários `#chave valor`, que qualquer parser ignora.

Ordem que importa: **hidrate antes de gravar** (`hydrateWallet`, `hydrateBoosters`,
`hydrateDecks`, `loadNpcDecks` no boot da página). Gravar antes de ler é como um
estado vazio sobrescreve dados bons — já aconteceu.

O deck do jogador foi o último a entrar nesse esquema (antes só existia no
`localStorage`, e mudar de máquina mostrava os decks antigos daquele navegador).
Hoje ele mora no BANCO (`decks_jogador`, gravado só por `salvar_deck`), e o
"caminho" `player/<nome>.ydk` é só o nome que o resto do código ainda usa.
`hydrateDecks` (`web/js/storage.js`) faz uma coisa a mais que os outros
`hydrate*`: antes de sobrescrever o cache local ele **migra** todo deck que só
existe naquele navegador para o banco, sempre com um nome livre — nunca por
cima de um deck vindo de outra máquina. O deck que o banco RECUSA (cartas que a
conta não tem) fica no navegador, sem caminho. Sem alcançar o banco ele não faz
nada, de propósito: mexer no `localStorage` sem conseguir ler a fonte só
destruiria a cópia de trabalho. (O portão era o DISCO até 10/12/2026 — na URL
os decks nunca carregavam, e no `.exe` com o banco fora a lista era regravada
vazia.)

### Dado de conta não vai pro git

`store/accounts/`, `store/users/`, `decks/users/` e `store/sessions.json`
estão no `.gitignore` — ao contrário do resto de `store/`/`decks/` (que é
verdade do jogo versionada de propósito), dado de conta não tem por que ir
pro git. `store/wallet.legacy-backup.json` e `decks/legacy-backup-player/`
são o que existia ANTES do login existir, preservado como histórico —
nenhuma conta nova herda esses dados automaticamente.

## Armadilhas que atravessam as camadas

- **O jogo se chamava Duel Academy.** Virou **Classic Duels** em 17/08/2026, e
  três nomes NÃO acompanharam a troca, cada um por um motivo:
  - a pasta **`duel_academy/`** é o protótipo Unity e a raiz do
    `StreamingAssets` (o `cards.cdb` e os 21 mil `.lua` saem dali, via
    `YGODEMO_PATH`). É caminho de arquivo, não nome de produto;
  - existe uma **carta de verdade chamada "Duel Academy"** (id 5833312) no
    banco. Nunca rode um replace em `ygo-data/`;
  - a pasta de marcadores do instalador (`UpdateEngine.PastaMarcadores`)
    continua **`.duelacademy`**. Ela é invisível e mora DENTRO da instalação, que
    é movida inteira: renomeá-la faria todo cliente instalado concluir que não
    tem nada e rebaixar 28 MB à toa.

  A instalação mudou de `%LOCALAPPDATA%\DuelAcademy` para `…\ClassicDuels`, com
  migração no primeiro boot (`Payload.MigrarInstalacaoAntiga`) — dentro dela
  moram os `decks/` e o `store/`, que são de quem joga. Nunca sobrescreve e
  nunca apaga; falhar ali só significa instalar do zero. Coberto por
  `--test-update`.
- **`store/*.json` nascem sozinhos enquanto se joga e são fáceis de esquecer
  como untracked.** Depois de mexer na Loja/Booster Builder, confira `git status`.
- **`.gitignore`:** não adicione `*.csproj`/`*.sln` — `duel-server` e `launcher`
  são projetos .NET de verdade e precisam ser versionados.
- Pegadinhas do formato dos dados (`level` empacota 3 valores, `def` guarda link
  markers em Link, `atk == -2` significa "?", `alias != 0` quer dizer que o
  **nome** é tratado como o de outra carta — e isso é arte alternativa só quando
  o nome BATE; com nome diferente é carta distinta, com efeito e Lua próprios,
  então use `isAlternateArt`/`alt` e nunca `alias != 0` na mão) estão em `ygo-data/README.md` — leia antes de tocar em decodificação.

## Onde ler antes de mexer

- **`memory_claude/frontend.md`** — a base do front, por Grep antes de tocar em `web/`. Traz o catálogo
  dos testes em Node (cada um documentando o bug real que o originou), a
  arquitetura das telas, e as armadilhas de CSS/DOM que erram **caladas**.
- **`memory_claude/backend.md`** — a base do servidor, por Grep antes de tocar em `duel-server/`,
  `supabase/migrations/` ou `tools/`. Traz as suítes do motor, as regras do
  `NpcBrain`, o instalador/updater e o ritual de publicar.
- **`DUEL-TRAINING-HANDOFF.md`** — obrigatório para qualquer trabalho no duelo.
  Traz o protocolo binário do ocgcore decifrado empiricamente (tamanhos de
  entrada por mensagem, formato de resposta de cada seleção, os bugs que cada um
  causa), as regras do `NpcBrain` e a lista do que falta. Um tamanho errado de
  entrada desalinha o parse **sem erro nenhum** — o sintoma aparece turnos depois.
- **`INSTALADOR.md`** — obrigatório antes de mexer em `duel-server/src/update/` ou
  em `tools/publish-release.ps1`. Traz o schema do manifesto, a divisão por
  volatilidade, as travas de dado de conta e o porquê da limpeza por inventário.
  **`INSTALADOR-PENDENCIAS.md`** é o par dele: o que ficou faltando, por impacto
  no jogador. A atualização fantasma, a trava do update durante duelo, a poda dos
  backups, o caminho de volta e os testes offline/selfupdate já foram fechados —
  o que sobra é publicar um Release com `-ComExe` (a única parte da troca do exe
  que não dá para testar localmente) e decidir se `decks/npc/*.ydk` passam a
  viajar no Release. **Não rode `git init` aqui** — esta pasta é cópia de
  trabalho; o repositório fica na pasta original (§13 do documento).
  `MECANISMO-INSTALADOR.md` é o documento genérico de origem (instalador do
  Souls Craft), útil como referência do mecanismo em abstrato.
- **`SAIR-DO-EXE.md`** — obrigatório antes de qualquer trabalho de levar o jogo
  para a URL (jogar no navegador do celular, sem instalar). Traz o modelo do
  MMO (front estático + servidor hospedado + Supabase), o que já está pronto (o
  build Linux do motor, as salas por id do `WebServer`), o inventário do que
  ainda prende o jogo ao `.exe`, e a peça que muda de natureza: **na arena o
  `/start` recebe só o id do duelo e monta o resto lendo do Supabase**. Aceitar
  deck de NPC, nível ou Lua vindos do navegador num servidor público é deixar
  quem joga escolher o próprio adversário. As fases (F0–F5) e as decisões
  tomadas em 10/12/2026 estão lá. São DOIS modos: o **Game Local** (o `.exe`
  exatamente como é hoje, com conta, motor na máquina e updater — ele não sai
  de cena) e o **Jogar no Servidor** (a URL: arena no Render grátis, front no
  GitHub Pages, com outros players; o único modo do celular). A refatoração do
  front é a F3, e vários servidores menores, a F6. **Editar conteúdo como
  admin nunca acorda a arena**: vai do navegador direto ao Supabase; só duelo
  passa pelo motor. **Onde o jogo está rodando** (`.exe`/dev × URL pública) quem
  responde é `web/js/hospedagem.js` — não adivinhe por conta própria.
- **`CONTEUDO-COMPRADO-E-ATUALIZADO.md`** — o que fazer com quem já pagou no dia
  em que o conteúdo muda. A trava de 1 por conta (`compras_estruturais`, PK
  composta) é permanente, e por isso editar um Deck Estrutural já vendido era
  uma armadilha silenciosa. **Desde a migration 0025 não é mais:** um gatilho
  (`decks_estruturais_sincroniza`) credita na Coleção de quem comprou as cartas
  que ENTRARAM na versão nova e troca a cópia do deck dele — a não ser que ele
  tenha customizado, caso em que só as cartas vão (o deck dele é dele). Carta
  removida nunca é tomada de volta. O documento continua obrigatório pela
  decisão editorial que nenhum código resolve: **errata × nova edição** — a
  segunda é `id` novo e custa zero.
- **`TAGFORCE-BATALHA.md`** — o que a batalha do Tag Force 1 é por dentro (ela é 2D,
  sem modelo 3D nenhum) e o timing exato de cada animação, lido do ISO. Os
  formatos byte a byte estão em `tools/tagforce/README.md`.
- **`MUNDO-3D-HANDOFF.md`** — obrigatório antes de mexer no **Mundo**
  (`web/mundo3d.html`, `floresta*.js`, `boneco3d.js`, `mundovivo.js`) ou em
  `web/vendor/`. Autocontido, escrito para uma sessão nova em outra máquina:
  por que o three é VENDORIZADO e não vem de CDN, a divisão decide/desenha/loop
  (e por que os dois primeiros não podem encostar em DOM — é o que deixa a cena
  ser montada em Node no teste), as doze armadilhas do three que erram CALADAS,
  as DUAS decisões que mandam (uma conta de altura só; a cadência do envio da
  posição), o que os 49 testes guardam, e o que foi decidido de propósito para
  ninguém "consertar" depois — inclusive por que os NPCs estão desligados ali.
  **O §9.0 é a única parte não verificada por teste** (o canal de transmissão
  ao vivo) e traz como conferir em cinco minutos. `web/vendor/README.md` é o par
  dele: como atualizar o three e o que a atualização quebra em silêncio.
- `decks/README.md`, `store/README.md`, `boards/README.md`, `ygo-data/README.md`
  — formato e contrato de cada pasta.
- `continue.md` é local (gitignored) e **parcialmente desatualizado**: a seção
  "não existe duelo ainda" foi superada pelo `duel-server`. Vale pelas armadilhas
  do protótipo Unity e do formato dos dados.
- `duel_academy/` é o protótipo Unity que provou a integração com o `ocgcore` e
  a origem dos dados. Não é alvo de trabalho; `duel-server/src/*.cs` são as
  versões portadas e depuradas dos quatro `.cs` de lá.

## Agentes

Cada área tem o agente LEVE e o FORTE em `.claude/agents/` (`frontend` e
`frontend-forte`, `backend` e `backend-forte`), chamados por `/agent_frontend`,
`/agent_frontend_forte`, `/agent_backend` e `/agent_backend_forte` (a regra em
"Gasto proporcional ao pedido", no topo). Há ainda o `arquiteto` (o que
atravessa as camadas) e o `revisor` (`/revisar`: lê o diff com olhos de fora e
nunca edita). Os dois modos (`/agent1`, `/bug`), quando NÃO chamar cada um e
como acrescentar um: **`AGENTES.md`**.

## Commits

Conventional Commits com escopo, no imperativo e **sem acentos no assunto**:
`feat(booster): trava a raridade do reprint e da ordem a vitrine`. O histórico é
misto EN/PT (os recentes em PT). Ver `duel_academy/commit_guide.md`.

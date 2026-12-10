# Sair do `.exe` e ir para a URL

> O pedido (10/12/2026): *"eu quero fazer uma grande refatoração, como minha ideia
> é conseguir jogar no celular pelo navegador, vou precisar que tu prepare o
> cenário pra 'sair do .exe e ir pra URL' assim como é o MMO"*.

Este documento é o mapa da mudança: o que já está pronto, o que prende o jogo ao
`.exe` hoje, a peça que muda de natureza (o motor deixa de confiar no
navegador) e as fases, cada uma publicável sozinha. **O `.exe` continua
funcionando em todas as fases.** Ele só sai de cena no fim, e só se o dono
decidir.

---

## 1. O modelo: como o MMO faz

O `MMO-Project` (Lubelion Online, pasta `Desktop\ds`) já vive numa URL, e o
desenho dele tem três peças:

| peça | onde | o que mora ali |
|---|---|---|
| **o jogo** (arquivos estáticos) | GitHub Pages — `felisbertojpg.github.io/MMO-Project/` | HTML/JS/assets. Publicar = `git push` |
| **o servidor de mundo** | Render, plano grátis (`render.yaml`) | só a parte que PRECISA de servidor: o mundo compartilhado e as regras dele |
| **a verdade** | Supabase | contas, personagem, tudo que tem de sobreviver |

Duas lições de lá valem igual aqui:

- **O servidor de graça dorme e apaga o disco.** No Render grátis o processo
  dorme após 15 min sem pedido (acorda em ~1 min, e a tela avisa "acordando o
  servidor…") e o disco some a cada reinício. Por isso nada que importa mora no
  disco do servidor: mora no Supabase.
- **O jogo abre mesmo com o servidor dormindo.** Só a parte online espera. Aqui
  isso é ainda mais forte: Deck Builder, Loja, Inventário, Trilha e a home só
  falam com o Supabase. **O motor é a única coisa que precisa de servidor.**

O Classic Duels segue o mesmo desenho: **front estático + o motor hospedado (a
"arena") + Supabase.**

---

## 2. O que já está pronto (não refazer)

Boa parte do caminho já foi andada, em sessões diferentes:

- **O Supabase já é a verdade de quase tudo**: economia, coleção, decks do
  jogador e dos NPCs, conteúdo publicado, drops, trilha, duelos, filas, salas e
  amizades (`REGRAS-NO-SERVIDOR.md`).
- **O motor já compila e roda em Linux.** A `libocgcore.so` foi feita da fonte
  e as suítes passaram lá: 140 asserções, zero falhas, os mesmos números do
  Windows (receita em `OQ-FALTOU.md` §2). O `duel-server.csproj` já sabe gerar
  `linux-x64`, e `Nativas.cs` já acha a `libsqlite3.so.0` de uma máquina sem o
  pacote `-dev`.
- **O `WebServer` já tem salas por id** (`Sala`, `SalaDe`, `Faxina` de 30 min),
  escritas pensando na ARENA: *"um processo hospeda vários duelos ao mesmo
  tempo"*. O jogo de mesa e a ponte caem todos na sala `_` e não perceberam
  nada.
- **A decisão de servidor autoritativo já foi tomada** (`OQ-FALTOU.md` §3), e
  `partidas.modo` já distingue `arena` de `ponte`.
- **O front é zero dependência, sem build**: qualquer host estático serve.
- **O admin já publica no banco.** `projectstore` lê do banco antes do disco, e
  `saveProjectDeck` devolve `ok` quando o banco aceitou e o disco não existe
  (`semDisco`).
- **O Lua do motor já é isolado.** O servidor passa `enableUnsafeLibraries = 0`
  (`DuelSession.cs`), e o `ocgcore` então só abre `base`, `string`, `table` e
  `math`: sem `io`, sem `os`, e com `dofile`/`loadfile` anulados
  (`interpreter.cpp` do `ygopro-core`).

---

## 3. O que prende o jogo ao `.exe` hoje

Levantado no código em 10/12/2026:

| peça | quem usa | o que faz hoje | no mundo da URL |
|---|---|---|---|
| **o motor** — `/start`, `/respond`, `/encerrar`, `/espiar` | `duel.html`, via `acharServidor()` (`servidor.js`) | procura o motor no próprio origin (o `.exe`) e depois em `localhost:8770…8779` | o endereço da ARENA |
| **`/__versao`** | `versao.js` | diz ao banco qual `exe`/`game` este cliente é (trava da 0041) | não há `.exe`: o cliente web é sempre o último deploy, e quem precisa de versão é a ARENA |
| **`/__vivo`** | `vivo.js` | a batida que fecha o `.exe` quando a janela fecha | desligada |
| **`/__update/*`** | `atualizando.html` | o auto-updater | não existe: publicar é o deploy |
| **`/__store`, `/__decks`, `/__boards`** | `projectstore`, `projectdecks`, `projectboards`, `cena.js`, `estrutural.html` | gravam no disco da máquina do admin, além do banco | só o banco (já é tolerante na maior parte; ver F0) |
| **Lua do Card Builder no corpo do `/start`** | `duel.html` → `customCards` | o motor roda o Lua que o navegador mandou (só de chamada local) | **nunca do corpo**: a arena lê de `cartas_custom` |
| **o `payload.zip`** (`store/` e `decks/` como semente) | o `.exe` | o jogo abre sem rede | não há modo offline (um service worker pode vir depois) |
| **452 caminhos absolutos** (`/web/…`, `/ygo-data/…`) | 63 arquivos de `web/` | funcionam porque o `.exe` e o `npm run dev` servem na raiz | o host precisa servir na RAIZ do domínio, ou os caminhos mudam (ver §7) |
| **`logs/duel-server.log`** | o motor | log em disco ao lado do exe | a saída do processo (o disco do host some) |

O que o navegador precisa receber é pouco: `web/` (432 arquivos, 18 MB, dos
quais 8 MB são o `generico.glb` do Mundo) e, de `ygo-data/data`, só o
`cards.index.json` (2,1 MB), o `cards.json` (13,8 MB, baixado só na primeira
busca por texto) e os JSON pequenos. **Os dados do motor ficam só na arena**: o
`cards.cdb` e os 20.949 `.lua` de `duel_academy/Assets/StreamingAssets/YGODemo`,
que ele lê pelo `YGODEMO_PATH` (versionados no git, 51 MB com os `.meta` do
Unity). Os 12.702 scripts de `ygo-data/data/scripts` também não vão para o
front.

---

## 4. A peça que muda de natureza: o motor deixa de confiar no navegador

Hoje o `/start` recebe do navegador **tudo** o que define o duelo
(`duel.html`, ~linha 1910):

- o deck do jogador e o Extra;
- o deck do NPC, o Extra dele, o **nível** (`npcLevel`) e o **cérebro**;
- a magia de campo do tabuleiro e de quem ela é;
- o **Lua** das cartas do Card Builder;
- a mão inicial escolhida (Testar Duelo).

Na máquina do jogador isso não tinha consequência, porque o motor era dele. Numa
arena pública, servida para qualquer um, aceitar isso seria:

- **escolher o próprio adversário**: mandar o deck do Pegasus com 40 Normais
  fracas, nível iniciante;
- **rodar Lua arbitrário no servidor**. O Lua está isolado (§2), mas um
  `while true do end` ainda derruba a arena para todo mundo;
- **e continuar sem provar a vitória**, que é o buraco aberto de
  `REGRAS-NO-SERVIDOR.md` §2.

Na arena, o `/start` recebe **só o id do duelo**, com o token do jogador:

```
POST /start   { duelo: "<uuid de duelos>" }      Authorization: Bearer <JWT do Supabase>
```

e o servidor monta o resto **lendo do Supabase**:

| o quê | de onde |
|---|---|
| quem é o jogador | o JWT (ES256), conferido na chave pública do projeto (JWKS) |
| qual NPC e qual deck dele | a linha de `duelos` (`npc`, `deck`, `deck_npc`), que `iniciar_duelo` já grava e já passou pela banlist |
| o deck do jogador | `decks_jogador` (já validado por `salvar_deck`) |
| o deck do NPC, o `#cerebro` | `decks_npc`, casado pelo `#name` (a mesma busca da 0062) |
| o nível do NPC | `conteudo/npcs` |
| o campo | `tabuleiros` do NPC |
| as cartas do Card Builder | `cartas_custom`, onde só admin escreve |
| a mão inicial | só para admin (`eh_admin()`), e só em duelo sem prêmio |

**E o fim do duelo passa a ser do servidor.** Quem viu o LP chegar a zero foi a
arena, então é ela quem grava `duelos.resultado` e chama o prêmio, com uma
chave de serviço que mora só no host. O `encerrar_duelo` do navegador deixa de
aceitar `vitoria` para duelo de arena. É a mesma coluna de sempre, sem migração
de dado (`REGRAS-NO-SERVIDOR.md` 3b já previa isso). **É isso que separa "o
`.exe` rodando no computador de outro" de "uma arena".**

---

## 5. A arquitetura alvo

```
  celular / PC (navegador)
        │
        ├──► front estático (CDN) ── web/ + ygo-data/data (sem os scripts)
        │
        ├──► Supabase ── login, carteira, decks, conteúdo, filas, Realtime
        │
        └──► ARENA (container Linux)
               duel-server --arena
               ├─ ocgcore (.so) + cards.cdb + os .lua do YGODemo
               ├─ NpcBrain e os cérebros (o C# de hoje, sem tradução)
               └──► Supabase (chave de serviço): lê o que monta o duelo,
                    grava o resultado e o prêmio
```

Por que o motor fica no servidor e não vira WebAssembly no navegador: o
`ocgcore` até compila para WASM, mas o `InteractiveDuel`, o `NpcBrain`, os
cérebros e o protocolo decifrado byte a byte (`DUEL-TRAINING-HANDOFF.md`) são
milhares de linhas de C# que teriam de ser reescritas em JS. O celular pagaria a
CPU dos scripts, e a vitória continuaria sem prova. Com a arena, o C# é
aproveitado inteiro.

---

## 6. As fases

Cada fase é publicável sozinha, e o `.exe` continua jogando em todas.

### F0 — Fundação, sem quebrar o `.exe`

- **`web/js/hospedagem.js`**: o MESMO papel do `hospedagem.js` do MMO, um lugar
  só para dizer onde cada coisa está. No `.exe` e no `npm run dev`, o motor é o
  de hoje (`acharServidor`). Servido de um host estático, é a URL da arena.
  `servidor.js` passa a consultá-lo.
- **Modo web** (`ehWeb()`): sem `/__vivo`, sem `/__update`, sem `/__versao`. O
  selo de versão diz "web".
- **A trava de versão aceita o cliente web.** `checar_versao`/`iniciar_duelo`
  (0041) hoje esperam `exe`/`game`. Numa migration, o canal `web` passa, e quem
  tem versão é a arena (o duelo de arena vai pela arena).
- **Auditar as gravações em disco** (`/__store`, `/__decks`, `/__boards`,
  `cena.js`, o rascunho do Estrutural): toda tela de admin tem de concluir pelo
  banco e tratar "sem disco" como normal, nunca como erro.
- Testes em Node para `hospedagem.js` e para o modo web: o endereço certo em
  cada um dos três mundos (`.exe`, dev, web).

### F1 — A arena

- **`duel-server --arena`**: escuta em `0.0.0.0:$PORT` (a porta é do host), sem
  `StaticServer`, sem updater, sem payload, sem vigia de janela, com log na
  saída padrão.
- **JWT do Supabase conferido** (ES256, chave pública do JWKS) com
  `System.Security.Cryptography.ECDsa`, sem pacote novo. Hoje o servidor local
  não valida token nenhum.
- **`/start` por id de duelo** (§4), lendo do Supabase. O `/start` de hoje
  continua existindo para o `.exe`. Um modo não pode aceitar o corpo do outro,
  e o teste tem de provar isso.
- **Resultado gravado pelo servidor**: uma RPC nova, executável só pelo papel
  de serviço, que grava o desfecho e paga. `encerrar_duelo` recusa `vitoria`
  vinda do navegador para duelo de arena.
- **Tetos**: número máximo de salas por processo, tempo máximo por jogada do
  Lua, e a `Faxina` que já existe. Medir quanta memória um duelo segura (rodar
  as suítes com N salas simultâneas) para saber quantos cabem em 512 MB.
- **`Dockerfile`** em vários estágios: compila o Lua 5.4 **como C++** e o
  `ygopro-core` **no commit fixo `a7992f4`** (o de `Desktop\local\ygopro-core`,
  versão 11.0, a mesma da `ocgcore.dll`), faz o `dotnet publish -r linux-x64`,
  **roda as suítes `--test-*` dentro da imagem** e só então monta a imagem
  final com `libsqlite3` e o `YGODemo` (o `cards.cdb` e os `.lua`, sem os
  `.meta` do Unity), apontado pelo `YGODEMO_PATH`. O contexto do build é a raiz
  do repositório, porque os dados moram em `duel_academy/`.

### F2 — Hospedar

- A arena no host escolhido (§7), com a chave de serviço do Supabase e a do
  JWKS como **segredo do painel**, nunca no repositório (o mesmo cuidado do
  `TURN_CF_*` no `render.yaml` do MMO).
- O front no host estático escolhido (§7), publicando só o que o navegador usa.
- **Supabase Auth**: a URL nova entra em *Site URL* e *Redirect URLs*. Sem
  isso, o link de "recuperar senha" do e-mail aponta para lugar nenhum.
- **CORS da arena** só para o domínio do front (hoje é `*`, porque era
  localhost).
- **Tela de "acordando o servidor…"** antes do primeiro `/start`, se a arena
  dormir (o mesmo aviso do MMO).

### F3 — O celular

É a fase da tela, e a maior em volume de trabalho:

- **O duelo** (`duel.html`) tem 11 pontos de arrastar-e-soltar do HTML5, 1 regra
  `@media` e 12 de `:hover`. Arrastar do HTML5 não é confiável com o dedo, e
  hover não existe no toque. Passar a eventos de ponteiro (`pointerdown`/`move`/
  `up`), que valem para mouse e dedo. O "segurar para ampliar"
  (`wireLongPress`) já é o gesto certo e já existe.
- **O Deck Builder** (`builder.js`, 20 pontos de arrastar) segue o mesmo
  caminho. O clique já é um caminho alternativo em vários lugares.
- **Layout**: o tabuleiro em retrato e em paisagem, a mão rolável, alvos de
  toque com pelo menos ~44 px.
- **PWA**: um `manifest.json` e o ícone, para "adicionar à tela inicial" e abrir
  em tela cheia, como um app.
- Uma bancada (`tools/bancada-*.mjs`) com o tabuleiro em largura de celular,
  porque layout só se prova olhando.

### F4 — Multiplayer na arena

- Os dois jogadores conectados à MESMA sala da arena. A arena empurra a visão de
  cada um (SSE, ou o canal do Supabase Realtime que a ponte já usa).
- `partidas.modo = 'arena'` passa a poder pagar e contar ranking. A `ponte`
  (um navegador hospedando o motor) se aposenta.

### F5 — O destino do `.exe`

Decisão do dono, no fim. Ou ele vira o "modo offline contra os NPCs"
(`OQ-FALTOU.md` §5 sugeria isso), ou é aposentado junto com o updater, o
`publicar.exe` e os Releases.

---

## 7. Decisões em aberto

| decisão | opção A | opção B |
|---|---|---|
| **onde a arena roda** | **Render grátis**, como o MMO: custo zero, dorme após 15 min (o primeiro duelo espera ~1 min), região Virginia (~130 ms de ida e volta a partir do Brasil) | **Fly.io São Paulo** (`gru`): sempre ligado, ~20 ms. `OQ-FALTOU.md` estimou ~US$ 3–5/mês e recomendou esta, pela latência |
| **onde o front fica** | **GitHub Pages**, como o MMO: serve em `/yugi-game-v2/`, então os 452 caminhos `/web/…` têm de virar relativos (ou o site ganha um domínio próprio) | **Cloudflare Pages**: serve na raiz de `<projeto>.pages.dev`, os caminhos ficam como estão, CDN grátis (teto de 20 mil arquivos e 25 MB por arquivo; o front tem ~450) |
| **o `.exe` no fim** | continua como modo offline | é aposentado |

O jogo é por turnos e cada jogada é uma requisição, então 130 ms não estragam o
duelo. O que pesa no Render grátis é a espera de ~1 min para acordar.

---

## 8. Armadilhas conhecidas

- **O commit do `ocgcore` tem de ser o mesmo da `.dll`.** O protocolo foi
  decifrado empiricamente (`DUEL-TRAINING-HANDOFF.md`): um tamanho de mensagem
  que mude entre revisões desalinha o parse **sem erro nenhum**, e o sintoma
  aparece turnos depois. Por isso as suítes rodam DENTRO da imagem, antes de
  ela poder subir.
- **Lua compilado como C++** (o `ygopro-core` inclui os headers sem
  `extern "C"`), e o `meson.build` daquele checkout lista um `group.cpp` que não
  existe (`OQ-FALTOU.md` §2).
- **`DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1`** numa imagem sem locales.
- **Linux diferencia maiúscula de minúscula; o Windows não.** Um
  `/web/js/Builder.js` que funciona hoje quebra no host. O MMO tem a mesma
  regra escrita no CLAUDE.md dele.
- **O disco do host some** (Render). Log vai para a saída, e nada de estado em
  arquivo.
- **Aba fechada no meio do duelo não avisa ninguém.** A `Faxina` recolhe a sala,
  mas na arena o desfecho também tem de ser gravado: abandono vira `abandonado`,
  como `iniciar_duelo` já faz com o duelo anterior.
- **Lua em loop infinito** de uma carta do Card Builder trava a sala, e com ela
  a thread que a atende. É o motivo do teto de tempo por jogada em F1.

---

## 9. Como conferir

```sql
-- quem decide o prêmio: depois de F1, `encerrar_duelo` recusa vitória vinda do
-- navegador para duelo de arena
select prosrc like '%arena%' as sabe_da_arena
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'encerrar_duelo';
```

```bash
# o que ainda pede o .exe no front (deve sobrar só o que o modo .exe usa)
rg -n "/__(versao|vivo|update|store|decks|boards)|localhost:8770" web --glob '!pecas/**'

# o motor em Linux, com as mesmas suítes do Windows
docker build -f duel-server/Dockerfile -t classicduels-arena .
```

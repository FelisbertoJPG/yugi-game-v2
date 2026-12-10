# Sair do `.exe` e ir para a URL

> O pedido (10/12/2026): *"eu quero fazer uma grande refatoração, como minha ideia
> é conseguir jogar no celular pelo navegador, vou precisar que tu prepare o
> cenário pra 'sair do .exe e ir pra URL' assim como é o MMO"*.

Este documento é o mapa da mudança: o que já está pronto, o que prende o jogo ao
`.exe` hoje, a peça que muda de natureza (o motor deixa de confiar no
navegador) e as fases, cada uma publicável sozinha. **O `.exe` continua
funcionando até o corte** (F5), e o corte só vem depois do multiplayer na arena
(F4): a ponte de hoje depende do motor do `.exe` e está em uso.

> **Decidido em 10/12/2026** (§7): arena no **Render grátis**, front no
> **GitHub Pages** (os dois como o MMO). O `.exe` **deixa de ser o caminho
> online**: ele oferece **[Jogar online]**, que é a URL, e **[Jogar offline]**,
> sem login e sem conta, com o motor dele mesmo (F5). O modo offline vale
> também no navegador (F2b). A **refatoração geral do front** fica para depois
> e vira a F3 (a do celular).
>
> **O admin não acorda servidor nenhum para editar** (§1): DP de NPC, boosters,
> decks, banlist — tudo isso vai do navegador direto para o Supabase, que não
> dorme. Só DUELO acorda a arena.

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

### O que acorda a arena, e o que não acorda

A pergunta do dono (10/12/2026): *"como adm eu preciso poder fazer tudo que eu
fazia antes sem acordar o servidor toda hora — as manipulações por dentro do
jogo; hoje um amigo testou o jogo e eu manipulei o DP dos NPCs enquanto ele
jogava, e os boosters"*.

Essas manipulações **nunca passaram pelo motor**. O editor grava direto no
Supabase, do navegador, com o token de admin (`projectstore.js` → `enviar()`
→ `conteudo`; `projectdecks.js` → `decks_npc`), e a RLS (`eh_admin()`) é quem
autoriza. O disco (`/__store`) é só uma cópia a mais, que na URL não existe e
não faz falta. O Supabase não dorme, então na URL isso continua instantâneo, de
qualquer aparelho, inclusive com alguém jogando: o jogo do amigo lê o valor
novo ao abrir a próxima tela, e o prêmio é calculado no servidor no fim do
duelo (pelo deck enfrentado, desde a 0062).

| acorda a arena (~1 min, se ela dormiu) | não acorda nada |
|---|---|
| começar um duelo, inclusive o "Testar Duelo" do admin | login, Loja, abrir pacote, Inventário, Deck Builder, Trilha, home, amigos |
| | todo editor de admin: NPCs, DP, drops, boosters, banlist, listas, estruturais, tabuleiros, Card Builder, ícones, itens |

Para o admin testar um DUELO sem acordar nada, existe o modo offline do `.exe`
(F5), com o motor na própria máquina.

> **Uma exceção hoje, e ela sai no F0:** o editor de tabuleiros (`campo.html`)
> abre um duelo de verdade (`/start` com o deck no corpo) só para desenhar uma
> mão de exemplo na prévia. Na arena esse corpo é recusado (§4), e a prévia é
> LAYOUT, não regra: ela passa a sortear a mão no navegador.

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
| **580 caminhos absolutos** (`/web/…`, `/ygo-data/…`, `/store/…`) | 76 arquivos de `web/` (medido em 10/12) | funcionam porque o `.exe` e o `npm run dev` servem na raiz | o GitHub Pages serve em `/yugi-game-v2/`: **viram relativos** (F0), como o MMO já faz |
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

Cada fase é publicável sozinha, e o `.exe` continua jogando até o corte (F5).

### F0 — Fundação, sem quebrar o `.exe`

- ✅ **`web/js/hospedagem.js`** (10/12/2026): o MESMO papel do `hospedagem.js`
  do MMO. `ondeEstou()` responde `local` (o `.exe`, o `npm run dev`, a rede de
  casa do `--lan`) ou `web` (um host público) **pelo endereço da página, sem
  rede nenhuma** — o `.exe` e o dev sempre servem em `localhost`/IP privado, um
  host estático nunca. Na `web`: `servidor.js` devolve a arena
  (`ARENA_PADRAO`) sem varrer `localhost:8770…`, `vivo.js` não bate e
  `versao.js` não pergunta ao `/__versao`. `hospedagem.test.mjs` (12 testes)
  prova os dois lados, cada um com o par CONTROLE do outro endereço.
- **Os 580 caminhos absolutos viram relativos.** Toda página mora em `web/*.html`
  (nenhuma em subpasta), então a regra é uma só: na página, `/web/js/x.js` →
  `js/x.js` e `/ygo-data/…` → `../ygo-data/…`; num módulo, o `import` vira
  `./x.js`, e o `fetch` — que resolve contra a PÁGINA, não contra o módulo —
  vira `../ygo-data/…` (vale de qualquer página, porque todas estão no mesmo
  nível). Feito por script e guardado por uma varredura em Node que reprova
  caminho absoluto novo; as varreduras que procuram `'/web/js/…'` no fonte
  (`vivo.test.mjs` é uma) mudam junto.
- **A trava de versão NÃO precisa mudar agora.** Ela está em `avisar` desde
  24/08 (`versao_minima`: `exe ≥ 0.16.0`), e em `avisar` nem `iniciar_duelo`
  barra nem a tela sobe parede — o cliente web, que manda `exe` vazio, passa.
  **Antes de voltar para `bloquear`**, a trava tem de reconhecer o cliente web;
  senão ele é barrado junto com o `.exe` velho. É trabalho do corte (F5).
- **Auditar as gravações em disco** (`/__store`, `/__decks`, `/__boards`,
  `cena.js`, o rascunho do Estrutural): toda tela de admin tem de concluir pelo
  banco e tratar "sem disco" como normal, nunca como erro — na URL não existe
  disco nenhum.
- **A prévia do editor de tabuleiros sem motor** (`campo.html`): sorteia a mão
  no navegador em vez de abrir um duelo (ver §1).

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

- **A arena no Render grátis**, serviço `classicduels-arena` (o nome que
  `ARENA_PADRAO` já espera), runtime Docker, num `render.yaml` como o do MMO. A
  chave de serviço do Supabase vai como **segredo do painel** (`sync: false`),
  nunca no repositório — **o repositório é PÚBLICO** (conferido em 10/12).
- **O front no GitHub Pages**, publicado por uma GitHub Action
  (`actions/deploy-pages`) a cada push na `main`, com SÓ o que o navegador usa:
  `web/`, `ygo-data/data` sem os `scripts/`, e o punhado de `store/`, `decks/`
  e `boards/` que o front ainda lê por HTTP. Publicar pela Action, e não "a
  branch inteira", deixa de fora os 51 MB de Lua do motor e o resto do repo, e
  dispensa o Jekyll (que ignora pastas começando com `_`). Endereço:
  `https://felisbertojpg.github.io/yugi-game-v2/web/index.html`, com um
  `index.html` na raiz do artefato redirecionando para lá.
- **Supabase Auth**: a URL nova entra em *Site URL* e *Redirect URLs*. Sem
  isso, o link de "recuperar senha" do e-mail aponta para lugar nenhum.
- **CORS da arena** só para `https://felisbertojpg.github.io` (o origin não
  leva o caminho do projeto; hoje é `*`, porque era localhost).
- **Tela de "acordando o servidor…"** antes do primeiro `/start`, se a arena
  dormir (o mesmo aviso do MMO).

### F2b — O modo offline (sem conta)

Pedido em 10/12/2026: *"se eu abrir o .exe ele pode dar a opção de jogar
offline — sem login e sem conta, apenas local. Isso vai valer pro navegador
também. Vai servir pra muitas coisas, tipo testes quando eu não quiser abrir o
servidor pra 'ver uma tela'"*.

- **Onde**: um **[Jogar offline]** na tela de login, ao lado do [Entrar]. É o
  MESMO `login.html` no `.exe` e na URL; o que muda é o motor (abaixo).
- **Nada sobe, nada conta.** Sem sessão, nenhuma RPC é chamada: carteira,
  coleção, prêmio, decks, tudo fica no aparelho. O servidor não precisa
  confiar no offline porque o offline nunca fala com ele para escrever — não há
  o que forjar.
- **O conteúdo é o publicado**, só para LER: `conteudo`, `decks_npc`,
  `tabuleiros` e `cartas_custom` são legíveis sem login (RLS `*_ler_todos`,
  conferido em 10/12). Com internet, o offline vê os NPCs, boosters e decks de
  agora; sem internet, a última cópia que aquele aparelho viu (os caches de
  `npcs`, `boosters`, `banlist`, `cardlists` já existem), e na falta dela a
  semente que viaja com o site (`store/`, `decks/`).
- **O duelo** precisa de um motor:
  - no **`.exe`**, o dele mesmo, na máquina: o `/start` com o deck no corpo
    continua valendo ali, como hoje (é o computador de quem joga);
  - no **navegador**, não há motor local. A arena recusa o `/start` com corpo
    (§4), e é essa recusa que a protege. As saídas estão em §7.
- **A armadilha que já existe esperando**: um editor de admin usado offline
  grava no `localStorage` e, sem sessão, a publicação falha — e o que falha vai
  para a fila de pendências (`pendencias.js`), que é reenviada **na próxima
  sessão ONLINE, com o token do admin**. Uma edição de teste feita offline
  seria publicada sozinha dias depois. No offline a fila tem de ficar
  desligada, e o teste em Node tem de provar isso (com o par CONTROLE do
  online, que continua enfileirando).
- **O teste que manda**: no modo offline, nenhum `fetch` de ESCRITA sai para o
  Supabase em tela nenhuma (stub do `fetch`, contando método e destino).
- **Vem antes da F3** porque a refatoração do front é exatamente quando "ver
  uma tela sem logar" mais vale.

### F3 — O celular, e a refatoração do front

É a fase da tela, e a maior em volume de trabalho. **É também onde entra a
refatoração geral do front que o dono quer** (decidido em 10/12): refatorar
ANTES de existir a URL seria refatorar sem poder abrir o resultado no celular,
que é o alvo; e misturar "onde o jogo roda" com "como o front é escrito" na
mesma leva faz cada defeito ter duas causas possíveis. Por isso F0–F2 mexem no
front o mínimo (o `hospedagem.js` e os caminhos relativos, que qualquer
refatoração manteria) e a F3 começa com a decisão que é do dono: continuar
**zero dependência e sem build**, ou adotar ferramenta com build — a Action do
Pages roda um build sem custo, então as duas cabem. O que já se sabe que a
tela precisa:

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
- **Tem de vir ANTES do corte.** A ponte é usada: 25 partidas em `partidas`, a
  última em 10/12/2026 às 17:54. Ela roda o motor no `.exe` de quem hospeda, e
  na URL não há `.exe` — o `acharServidor()` da web devolve a arena, que não
  aceita o corpo do `/start` da ponte. Cortar o `.exe` antes da F4 é desligar
  o multiplayer.

### F5 — O corte: o `.exe` vira lançador (online ou offline)

**Decidido em 10/12/2026** (e ajustado no mesmo dia): o `.exe` deixa de ser o
caminho ONLINE. Ele abre a tela de login com as duas portas:

- **[Entrar]** leva à URL. Online é um só, o hospedado: duelo na arena,
  resultado gravado pelo servidor.
- **[Jogar offline]** fica no `.exe`: a cópia local do front, servida por ele, e
  o motor dele na máquina, sem conta (F2b). É também a bancada do admin para
  testar um duelo sem acordar a arena.

O que isso muda no resto:

- **O updater, o `StaticServer`, o motor local e o `publicar.exe` FICAM**: são
  o que mantém o offline do `.exe` em dia com o front publicado. O que sai é o
  `.exe` como caminho para ganhar alguma coisa.
- **A troca chega pelo updater, sem `-ComExe`.** Quem abre a janela é o MOTOR
  (`Program.AbrirJanela`, Edge/Chrome com `--app=`), e o motor é o pacote
  `engine` desde 19/08/2026 — a casca (`host/`) não muda.
- **O banco é quem aposenta o `.exe` online** (a regra de sempre: cliente
  obedece ao servidor). No corte, `encerrar_duelo`/`premiar_vitoria` deixam de
  pagar duelo que não seja de arena — o `.exe` velho que nunca atualizou ainda
  abre, mas não ganha nada. E a trava de versão passa a reconhecer o cliente
  web antes de alguém pô-la de novo em `bloquear` (ver F0).
- **O que sai de verdade**: a gravação em disco do admin (`/__store`,
  `/__decks`, `/__boards` — online, quem grava é o banco), o `/__versao` e a
  trava de versão do `.exe` (online é a URL, sempre o último deploy), e a
  ponte do multiplayer (substituída pela F4).
- **O `.exe` offline e a URL têm origens diferentes** (`localhost` × `github.io`),
  e o `localStorage` é por origem: o cache que o jogador enche jogando online
  não chega ao offline do `.exe`. Por isso o offline do `.exe` lê o conteúdo
  publicado direto do Supabase quando há rede (é legível sem login), em vez de
  depender do cache.

---

## 7. Decisões (tomadas em 10/12/2026)

| decisão | escolhido | o que ficou de fora, e por quê |
|---|---|---|
| **onde a arena roda** | **Render grátis**, como o MMO: custo zero, dorme após 15 min (o primeiro duelo espera ~1 min), região Virginia (~130 ms de ida e volta a partir do Brasil) | Fly.io São Paulo (~20 ms, sempre ligado, ~US$ 3–5/mês). A imagem Docker é a mesma nos dois: trocar depois é mudar de painel e o `ARENA_PADRAO` |
| **onde o front fica** | **GitHub Pages**, como o MMO (o repositório é público, então sai de graça) | Cloudflare Pages, que serviria na raiz sem mexer nos caminhos. Com o Pages os caminhos viram relativos (F0), o que um domínio próprio futuro também aceitaria |
| **o `.exe` no fim** | **lançador**: [Entrar] leva à URL, [Jogar offline] roda local, sem conta (F5). Ajustado no mesmo dia: a primeira resposta era "aposentado de vez, sem offline" | o `.exe` como caminho online, que ganharia prêmio sem prova |
| **modo offline** | **sim, no `.exe` e no navegador** (F2b): sem login, sem conta, nada sobe | — |
| **a refatoração do front** | **depois, como a F3** | refatorar antes da URL existir seria refatorar sem poder abrir no celular |

**Ainda em aberto (do dono), para a F2b:**

| pergunta | proposta | a outra opção |
|---|---|---|
| **o que o offline guarda** | **tudo liberado e nada guardado**: a coleção inteira à mão, DP sem uso, as telas de admin abertas como "admin local" com a edição presa no aparelho. É o que teste pede, e não duplica regra nenhuma | progresso LOCAL (DP e coleção só daquele aparelho): exige reescrever no navegador o abrir pacote e o prêmio, que hoje são SQL — duas cópias de cada regra, que divergem caladas |
| **duelo offline no navegador** | **não há**: sem `.exe`, o offline do navegador é para telas, decks e editores; duelo offline é no `.exe` | um modo **treino** na arena, sem login e sem prêmio, com deck do corpo e nunca Lua do corpo. Funciona no celular, mas acorda a arena — o que o offline queria evitar |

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
- **As horas grátis do Render são da CONTA, não do serviço.** O plano grátis dá
  um teto de horas de instância por mês para o workspace inteiro (750, na regra
  publicada pelo Render; conferir no painel), e quem dorme não gasta. A arena e
  o servidor do MMO na mesma conta dividem esse teto: os dois acordados o mês
  inteiro passam dele, e aí o Render suspende os serviços grátis até o mês
  virar.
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
# onde o jogo acha que está, e o que muda na URL pública
node web/js/hospedagem.test.mjs

# o que ainda pede o .exe no front (deve sobrar só o que o modo .exe usa)
rg -n "/__(versao|vivo|update|store|decks|boards)|localhost:8770" web --glob '!pecas/**'

# o motor em Linux, com as mesmas suítes do Windows
docker build -f duel-server/Dockerfile -t classicduels-arena .
```

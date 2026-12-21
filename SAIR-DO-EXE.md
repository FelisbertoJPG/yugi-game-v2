# Sair do `.exe` e ir para a URL

> O pedido (10/12/2026): *"eu quero fazer uma grande refatoração, como minha ideia
> é conseguir jogar no celular pelo navegador, vou precisar que tu prepare o
> cenário pra 'sair do .exe e ir pra URL' assim como é o MMO"*.

Este documento é o mapa da mudança: o que já está pronto, o que prende o jogo ao
`.exe` hoje, a peça que muda de natureza (o motor deixa de confiar no
navegador) e as fases, cada uma publicável sozinha. **Não há corte: o `.exe`
continua sendo o jogo que é hoje**, ao lado do modo novo.

> **Decidido em 10/12/2026** (§7). São **dois modos**, com nomes novos:
>
> - **Game Local** é o `.exe` EXATAMENTE como é hoje: login no Supabase,
>   carteira e coleção da conta, o motor na máquina, e as atualizações vindo do
>   Supabase (conteúdo) e do GitHub (o updater). Só existe no `.exe`.
> - **Jogar no Servidor** é a URL: o motor na arena (Render grátis), o front no
>   GitHub Pages, como o MMO. É o modo de jogar **com outros players**, e é o
>   único do celular, que nesse primeiro momento fica sem o Game Local.
>
> Mais adiante o servidor pode virar **vários servidores menores**, com um teto
> de jogadores cada (F6) — o que abre hospedagem além do Render.
>
> A **refatoração geral do front** fica para depois e vira a F3 (a do celular).
>
> **O admin não acorda servidor nenhum para editar** (§1): DP de NPC, boosters,
> decks, banlist — tudo isso vai do navegador direto para o Supabase, que não
> dorme. Só DUELO no servidor acorda a arena; no Game Local, nem isso.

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

Para o admin testar um DUELO sem acordar nada, existe o **Game Local** (o
`.exe`), com o motor na própria máquina, como sempre foi.

> **A exceção que havia saiu no F0 (10/12/2026):** o editor de tabuleiros
> (`campo.html`) abria um duelo de verdade (`/start` com o deck no corpo) só para
> desenhar uma mão de exemplo na prévia. Na arena esse corpo é recusado (§4), e a
> prévia é LAYOUT, não regra: hoje ela sorteia a mão no navegador
> (`previacampo.js`).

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
| ~~**`/__store`, `/__decks`, `/__boards`**~~ | ✅ **feito em 10/12**: `projectstore`, `projectdecks`, `projectboards`, `storage`, `estrutural.html` (o `cena.js` grava por `projectstore`) | gravam no disco da máquina do admin, além do banco | **só o banco**: na URL nenhuma tela toca em `/__*` (`temDisco`), e `semdisco.test.mjs` o prova |
| **Lua do Card Builder no corpo do `/start`** | `duel.html` → `customCards` | o motor roda o Lua que o navegador mandou (só de chamada local) | **nunca do corpo**: a arena lê de `cartas_custom` |
| **o `payload.zip`** (`store/` e `decks/` como semente) | o `.exe` | a primeira instalação do Game Local | não se aplica: a URL é sempre o último deploy (um service worker pode vir depois) |
| ~~**580 caminhos absolutos**~~ (`/web/…`, `/ygo-data/…`) | ✅ **feito em 10/12**: 557 trocas em 67 arquivos, mais o link de recuperar senha | funcionavam porque o `.exe` e o `npm run dev` servem na raiz | o GitHub Pages serve em `/yugi-game-v2/`: **viraram relativos** (F0), como o MMO já faz; `caminhos.test.mjs` reprova o absoluto novo |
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

Cada fase é publicável sozinha, e o `.exe` (o Game Local) continua jogando em
todas — ele não sai de cena (F5).

### F0 — Fundação, sem quebrar o `.exe`

- ✅ **`web/js/hospedagem.js`** (10/12/2026): o MESMO papel do `hospedagem.js`
  do MMO. `ondeEstou()` responde `local` (o `.exe`, o `npm run dev`, a rede de
  casa do `--lan`) ou `web` (um host público) **pelo endereço da página, sem
  rede nenhuma** — o `.exe` e o dev sempre servem em `localhost`/IP privado, um
  host estático nunca. Na `web`: `servidor.js` devolve a arena
  (`ARENA_PADRAO`) sem varrer `localhost:8770…`, `vivo.js` não bate e
  `versao.js` não pergunta ao `/__versao`. `hospedagem.test.mjs` (13 testes)
  prova os dois lados, cada um com o par CONTROLE do outro endereço.
- ✅ **Os caminhos absolutos viraram relativos** (10/12/2026): 557 trocas em
  67 arquivos, por script. Toda página mora em `web/*.html` (nenhuma em
  subpasta), então a regra é uma só: na página, `/web/js/x.js` → `./js/x.js` e
  `/ygo-data/…` → `../ygo-data/…`; num módulo, o `import` vira `./x.js` (ou
  `../../ygo-data/…`, contado a partir do MÓDULO), e o `fetch`/`location.href`
  — que resolvem contra a PÁGINA — viram `../ygo-data/…` e `deck.html` (valem de
  qualquer página, porque todas estão no mesmo nível); o `url()` de uma folha
  conta a partir dela (`../assets/…`). O link do e-mail de recuperar senha era
  montado de `location.origin + '/web/recuperar.html'` e hoje é
  `new URL('recuperar.html', location.href)`. As rotas `/__store`, `/__decks`,
  `/__vivo`, `/__update` continuam absolutas: são API do `.exe`, não arquivos.
  **`web/js/caminhos.test.mjs`** (9 testes) guarda tudo isso: nenhum absoluto
  novo, nenhuma página em subpasta, e todo import, `src`/`href`, `url()` e
  `.html` de navegação apontando para um arquivo que EXISTE, com a grafia exata
  (o Pages diferencia maiúscula). As 15 suítes que procuravam `'/web/js/…'` no
  fonte mudaram junto, com as contagens de teste iguais às de antes; as
  bancadas da home e da revelação também. O banco (`conteudo`, `icones`,
  `itens`, `perfis.aparencia`) e o `store/`/`boards/`/`decks/` foram conferidos:
  nenhum guarda caminho absoluto.
- **A trava de versão NÃO precisa mudar agora.** Ela está em `avisar` desde
  24/08 (`versao_minima`: `exe ≥ 0.16.0`), e em `avisar` nem `iniciar_duelo`
  barra nem a tela sobe parede — o cliente web, que manda `exe` vazio, passa.
  **Antes de voltar para `bloquear`**, a trava tem de reconhecer o cliente web;
  senão ele é barrado junto com o `.exe` velho. Ela continua sendo a trava do
  Game Local (o `.exe` fica), então o que falta é ela saber que o cliente da
  URL não tem `exe` para mandar.
- ✅ **As gravações em disco foram auditadas** (10/12/2026): toda tela conclui
  pelo banco e trata "sem disco" como normal. O portão é UM,
  **`temDisco()`** em `hospedagem.js` (`ondeEstou() === 'local'`), e a auditoria
  achou mais do que "tela que reclama":
  - **`pullFileEx` lia o 404 do Pages como "o arquivo não existe"**
    (`alcancou: true`). Com o banco fora, isso DESTRAVAVA as travas `leu*Disco`
    e a banlist montada do `localStorage` daquele navegador subia por cima da
    publicada assim que o banco voltasse. Na URL, `alcancou` hoje sai só do
    banco.
  - **Os decks do JOGADOR dependiam do disco.** `storage.js` usava o
    `canWrite()` de `projectdecks` (o disco) como portão de `hydrateDecks` e do
    `salvar_deck`, de quando o deck era um `.ydk` em `decks/player/`. Na URL eles
    nem carregavam nem salvavam. Hoje o portão é o BANCO
    (`lerDecksDoJogador().alcancou`) e a sessão.
  - **Dois defeitos antigos, do `.exe`, saíram junto:** com o disco no ar e o
    banco fora, `hydrateDecks` regravava a lista VAZIA por cima da cópia de
    trabalho; e o deck só daquele navegador que o banco recusava na migração
    (cartas que a conta não tem) ficava fora da lista regravada, ou seja, era
    apagado do único lugar onde existia. Hoje ele fica, sem caminho.
  - **Publicação recusada não vira mais download na URL** (deck de NPC e
    tabuleiro). No editor de tabuleiro isso era um arquivo baixado a cada
    salvamento automático.
  - **Nenhum POST para o disco sai na URL**, e com ele o token do Supabase que
    ia no cabeçalho para o github.io.
  - **As telas falam a língua da URL:** npcs.html troca a faixa vermelha de
    "servidor fora do ar" por "publicados no banco"; o Deck Builder do NPC diz
    "publicado" em vez de "salvo em decks/…", e não limpa o "sujo" quando nada
    foi guardado; o tabuleiro diz "✓ publicado" sem o "(sem disco local)"; a
    cena diz por que não publicou; a banlist lê `disco?.ok`.
  - **O rascunho do Estrutural** vai, na URL, para uma chave própria do
    navegador (`ygo:estrutural:bkp/…`, com o nome que o arquivo teria). Deixá-lo
    na chave de sempre não bastava: a primeira edição seguinte o sobrescreveria.

  `web/js/semdisco.test.mjs` (19 testes) roda os módulos de verdade contra uma
  rede de mentira (o Supabase responde como o Supabase, o resto como o Pages) e
  cada caso da URL tem o CONTROLE no `.exe`; contra o código antigo, 14 dos 19
  falham. O `cena.js` não precisou de nada (a gravação dele é a do
  `projectstore`; o `caminhoDaCena` com `/__store` só é usado pelo teste).
- ✅ **A prévia do editor de tabuleiros sem motor** (10/12/2026): `campo.html`
  sorteia a mão no navegador (`web/js/previacampo.js`) em vez de abrir um duelo
  (ver §1). A mudança consertou também um defeito do `.exe`: o `/start` da
  prévia não levava sala, caía na sala PADRÃO, e o servidor descarta o duelo que
  estiver nela (`sala.Duel?.Dispose()`). Abrir o editor, ou clicar em [sortear
  de novo], encerrava o duelo aberto em outra janela. A mão tem o tamanho que o
  motor compra (`TAMANHO_MAO_PADRAO`, lido do C# pelo teste), e o adversário,
  sem `npcDeck`, joga com o mesmo deck, então as contagens dos dois lados são
  iguais. `previacampo.test.mjs` (13 testes) prova a mão, as pilhas e a
  uniformidade do sorteio, com os pares CONTROLE de um sorteio que não embaralha
  e do Fisher–Yates com `i` no lugar de `i + 1`, e que o `campo.html` não chama
  mais o motor.

**Com isso o F0 está fechado.** A trava de versão (acima) só precisa mudar
antes de voltar para `bloquear`, e isso é decisão para quando houver cliente
web de verdade.

### F1 — A arena

> **Estado em 10/12/2026: a F1 está FECHADA.** O motor está feito e testado, a
> migration 0063 está aplicada (à mão, no SQL Editor) e o `Dockerfile` existe —
> com a receita dele provada em Linux (abaixo). A arena roda pelo mesmo
> `Atender` que a porta HTTP chama, e `--test-arena` (86 asserções) a prova sem
> rede. O front fala com ela desde a F2 (`duel.html`, abaixo).
> Conferido no banco depois de aplicar: as duas RPCs só executáveis pelo
> serviço, as 11 cartas com `motor`, os duelos antigos em `local`, e as travas
> de `encerrar_duelo`/`premiar_vitoria` DEPOIS do "já estava"/"já premiado".

- ✅ **`duel-server --arena`** (`src/arena/WebServer.Arena.cs`): escuta em
  `http://+:$PORT/` (padrão 8770), sem `StaticServer`, sem updater, sem
  payload, sem vigia de janela, com log **só** na saída padrão
  (`Log.SoConsole`, ligado antes da primeira linha). Cada requisição numa
  thread do pool — o Game Local atende uma por vez, e lá existe um jogador só;
  aqui cada sala continua com o PRÓPRIO cadeado, então duelos diferentes não
  esperam um pelo outro. Rotas: `POST /start`, `/respond`, `/encerrar` e
  `GET /health`. **Não existem** `/espiar` (a mão do NPC), `/__versao`,
  `/__vivo`, `/shutdown` nem arquivo nenhum do front — o teste confere 404 em
  cada uma. O ambiente: `PORT`, `SUPABASE_URL` (padrão: o projeto do jogo),
  **`SUPABASE_SERVICE_KEY`** (obrigatória — sem ela a arena **não sobe**, em vez
  de subir e responder 500 a todo mundo) e os tetos `ARENA_*`.
- ✅ **JWT do Supabase conferido** (`src/arena/Jwt.cs`): ES256 com
  `ECDsa.VerifyData(..., IeeeP1363)`, sem pacote novo. A chave sai do JWKS do
  projeto, e o leitor só aceita EC P-256 de assinatura (RSA, P-384 e `use: enc`
  ficam de fora); `kid` desconhecido recarrega o JWKS, com intervalo mínimo de
  30 s, e uma recarga que falha mantém as chaves de antes. **A assinatura é
  conferida antes de qualquer campo** — `alg` diferente de ES256 é recusado sem
  olhar o resto, e é isso que barra o `none` e o HS256 com a chave pública de
  segredo. Depois: `exp` obrigatório (30 s de folga de relógio), `iss` do
  projeto, `aud` e `role` = `authenticated`, `sub` um uuid. O teste tem um caso
  para cada recusa, mais o mais importante de todos: o `sub` trocado depois de
  assinar, que é virar dono do duelo de outra pessoa.
- ✅ **`/start` por id de duelo** (§4). A arena aceita **`{duelo}` e nada
  mais**: `deck`, `npcDeck`, `customCards`, `fieldSpell`, `sala` no corpo não
  são ignorados, são **recusados** (400) — ignorar calado deixaria um front
  velho achando que escolheu o deck. E o `/start` do Game Local **recusa**
  `duelo` com a frase "este servidor é o Game Local". O teste prova as duas
  direções, com o controle de que o corpo de sempre continua abrindo. A
  montagem é **`arena_montar_duelo(p_duelo, p_usuario)`** (0063), só para o
  papel de serviço: confere dono, duelo aberto e não iniciado na arena, refaz a
  banlist do deck salvo (admin é isento, como em `iniciar_duelo`), lê o deck do
  NPC por `ydk_do_deck_npc`, o nível de `conteudo/npcs`, o campo de
  `tabuleiros`, e as cartas do Card Builder dos DOIS decks — e marca o duelo
  `modo = 'arena'` na mesma transação. `/respond` aceita só
  `{duelo, action, arg?, args?}` (sem `jogador`, que é do multiplayer, e sem
  `sala`) e só do dono (403 para outra conta).
  - **A mão inicial escolhida não entra na arena.** O "Testar Duelo" é bancada
    de admin, e a bancada é o Game Local (F5). A arena não tem campo para ela.
  - **As cartas do Card Builder viajam do BANCO**, com o Lua que só admin
    escreve. O tipo/nível/ATK delas (o que o `cards.cdb` teria) é a coluna nova
    **`cartas_custom.motor`**, gravada pelo `salvarCarta` junto com o Lua, pelo
    MESMO `dadosDoMotor` do front — refazer a conta em SQL ou em C# seria uma
    segunda versão dela. As 11 cartas que já existiam ganharam o `motor` na
    própria migration, cada `update` travado no `atualizado_em` de quando ele
    foi calculado (uma carta salva entre o cálculo e a aplicação fica sem, e a
    arena recusa o duelo dizendo "abra e salve de novo no Card Builder").
    `cardbuilder.test.mjs` lê as chaves de `CartaCustom.Ler` no C# e cobra que
    `dadosDoMotor` escreva todas.
- ✅ **Resultado gravado pelo servidor**: **`arena_encerrar_duelo(p_duelo,
  p_resultado)`**, só para o papel de serviço, idempotente (`ja_estava`). Na
  vitória ela chama o MESMO `premiar_vitoria`, com `request.jwt.claim.sub`
  apontado para o dono — o prêmio tem uma implementação só. A 0063 também
  ensina as duas funções do navegador: `encerrar_duelo` recusa qualquer
  desfecho de duelo de arena, e `premiar_vitoria` recusa duelo de arena se quem
  chama não é o serviço. **O desfecho é lido do motor**, do lado de quem joga
  (`DesfechoDe`): vencedor 0 = vitória, 1 = derrota, −1 = empate; a guarda do
  laço (o duelo que travou, sem vencedor) é `abandonado` — nunca o `winner` 0 de
  um evento que não o tem. A resposta da jogada que acaba traz `arena` (o que o
  banco devolveu, com o prêmio), então a tela não precisa perguntar de novo.
  Banco fora na hora: duas tentativas, e o desfecho entra numa fila que a faxina
  tenta de novo por ~30 min. Se a arena CAIR com o duelo aberto, quem fecha é o
  próximo `iniciar_duelo` da conta, que já marca `abandonado` todo duelo aberto
  dela (conferido no banco em 10/12).
- ✅ **`duelos.modo`** (`local` × `arena`, padrão `local`): o Game Local
  continua pagando como hoje (F5), e a coluna é o que torna mensurável — e
  decidível, um dia — quanto da economia passa por cada um.
- ✅ **Tetos** (`TetosDaArena`, do ambiente): `ARENA_MAX_SALAS` (6), recusado
  com 503 **antes** de ler o banco, para o duelo não ficar marcado `arena` à
  toa; `ARENA_PRAZO_JOGADA_S` (30), cada jogada numa thread própria
  (`LongRunning`) esperada até o prazo — passou, o duelo vira `abandonado`, a
  resposta é 503 e a jogada presa é CONTADA; `ARENA_OCIOSA_MIN` (15), a faxina
  da arena, que grava `abandonado` e solta o motor (a faxina do Game Local não
  encosta em sala da arena); `ARENA_TETO_TRAVADAS` (1), em que o `/health`
  passa a responder 503 e, sem nenhum duelo vivo, o processo sai (código 3)
  para o host subir um limpo. Thread presa dentro do `ocgcore` não tem como ser
  parada — o que dá para fazer é contá-la e reiniciar quando ninguém perde nada.
- **Memória por duelo, MEDIDA NOS DOIS**: ~6,7 MB de working set por duelo
  aberto no Windows (8 duelos de 40 cartas, processo em ~150 MB) e **~7,0 MB no
  Linux** (+7,3 MB privados por duelo; processo em 174 MB de working set com os
  8). Em 512 MB isso dá folga para bem mais que as 6 salas do padrão.
- ✅ **`duel-server/Dockerfile`**, em três estágios, com o contexto na raiz do
  repositório (os dados moram em `duel_academy/`):
  1. **as nativas**, pela receita ÚNICA `tools/arena/compilar-ocgcore.sh` — a
     mesma que se roda fora do Docker, para a imagem não compilar diferente do
     que foi testado. Ela fixa as duas versões: o Lua **5.4.7** (com o SHA-256
     do tarball conferido) compilado **como C++**, e o `ygopro-core` **no commit
     `a7992f4`** (o de `Desktop\local\ygopro-core`, versão 11.0, a mesma da
     `ocgcore.dll`), buscado por hash com `--depth 1` e conferido depois. Os
     `.cpp` que existem são compilados direto, porque o `meson.build` daquele
     commit lista um `group.cpp` que não existe;
  2. **o motor e a casca** (`dotnet publish -r linux-x64`) e **as suítes rodando
     ali dentro**, contra a `.so` recém-saída: `--test-arena`, `--test-salas`,
     `--test-card-builder`, `--test-npc`, `--test-summons`, `--test-battle`,
     `--test-fusion`, `--test-synchro`, `--test-xyz` e `--test-chain`. Qualquer
     uma vermelha e a imagem não existe;
  3. **a imagem final**: só o runtime, a `libsqlite3-0`, o app e o `YGODemo` (o
     `cards.cdb` e os `.lua`, sem os `.meta` do Unity) em `YGODEMO_PATH=/dados`,
     rodando como o usuário sem privilégio `app`.

  O **`.dockerignore` é LISTA BRANCA** (ignora tudo e reabre só o que o
  Dockerfile copia): uma lista negra deixaria entrar o próximo arquivo sensível
  que alguém criasse. O `duel-server/token.txt` e o `payload.zip` ficam de fora
  pelas duas pontas. O **`.gitattributes`** fixa LF no `.sh` e no `Dockerfile`:
  com `core.autocrlf=true`, um checkout no Windows os entregaria com CRLF, e um
  `docker build` feito do Docker Desktop morreria na primeira linha do script.
  - **Provado em Linux, sem Docker** (não há Docker nesta máquina): o estágio de
    build reproduzido no WSL (Ubuntu, .NET 8) com o MESMO script e o que o
    `.dockerignore` deixa entrar — nativas em 64 s, publish em 69 s, as 10
    suítes verdes (`--test-arena` 77/0), e a arena de verdade no ar: sem a chave
    sai com código 2; com ela carrega o JWKS do projeto, `/health` 200, `/start`
    sem token 401, `/espiar` 404, preflight do CORS com `Authorization`. **O
    primeiro `docker build` de verdade será o do Render.**
- ✅ **`render.yaml`** na raiz (Blueprint): serviço `classicduels-arena` (o nome
  que `ARENA_PADRAO` espera), runtime Docker, plano grátis, Virginia,
  `healthCheckPath: /health` (o 503 da jogada presa é o sinal para o Render
  subir um contêiner limpo) e a `SUPABASE_SERVICE_KEY` com `sync: false` — o
  Render a pede no painel e nunca a lê do repositório.

### F2 — Hospedar

> **Estado em 10/12/2026: o código da F2 está todo no repositório** — a imagem,
> o `render.yaml`, a Action do Pages, o CORS e a tela. **O que falta é de
> painel, e é do dono**: criar o serviço no Render (com a chave de serviço),
> pôr o Pages em "GitHub Actions" e pôr a URL no Auth do Supabase. Cada item
> abaixo diz o que é dele.

- **A arena no Render grátis**, serviço `classicduels-arena` (o nome que
  `ARENA_PADRAO` já espera — `pages.test.mjs` cobra que os dois batam), runtime
  Docker, pelo `render.yaml` da raiz. A chave de serviço do Supabase vai como
  **segredo do painel** (`sync: false`), nunca no repositório — **o
  repositório é PÚBLICO** (conferido em 10/12). *Painel*: New → Blueprint →
  este repositório, e colar a `SUPABASE_SERVICE_KEY` quando ele pedir.
- ✅ **O front no GitHub Pages**, publicado pela Action
  `.github/workflows/pages.yml` a cada push na `main` que mexa no que o
  navegador usa. Quem decide o que vai é **`tools/pages/montar-site.mjs`**, uma
  LISTA BRANCA: `web/` (sem os `.test.mjs`), `ygo-data/src`, os cinco JSON que
  o `YgoDB.load` e a busca por texto usam, e a página de demonstração da Área
  de Teste — **382 arquivos, 34 MB**. Ficam de fora os `scripts/` e o
  `cards.cdb` (são do motor, que na URL é a arena), e `store/`, `decks/` e
  `boards/`: na URL o conteúdo vem do banco (`temDisco()` é falso), então eles
  não são lidos — o plano antigo dizia o contrário, e a varredura mostrou que
  nenhum caminho do front aponta para lá.
  - **A montagem se CONFERE antes de publicar** (`conferir`): todo caminho que
    o front escreve SAINDO de `web/` tem de cair num arquivo do site (resolvido
    com a base que o navegador usa: o import contra o módulo, o `url()` contra
    a folha, o resto contra a página), a pasta do `YgoDB.load` tem os arquivos
    que ele busca (LIDOS do `ygodb.js`), e nada de Lua, `.cdb`, `.ydk`, teste ou
    segredo vai junto. A Action roda a mesma conferência e **não publica** um
    site que falhe nela — um import que dá 404 na URL mata a tela inteira,
    calado, e no `.exe` ninguém veria.
  - O checkout da Action é **esparso** (só as pastas que o site usa) e o
    `paths:` dela cobre tudo que o montador copia — senão uma mudança ali não
    republicaria e o site ficaria velho, sem erro. `pages.test.mjs` cobra as
    duas listas contra a do montador.
  - Endereço: `https://felisbertojpg.github.io/yugi-game-v2/web/index.html`,
    com um `index.html` na raiz do artefato redirecionando para lá. *Painel*:
    Settings → Pages → Source = **GitHub Actions**, e depois Actions → pages →
    Run workflow (o primeiro push falha no passo de publicar sem isso).
- **Supabase Auth**: a URL nova entra em *Site URL* e *Redirect URLs* — a de
  recuperar senha é `https://felisbertojpg.github.io/yugi-game-v2/web/recuperar.html`
  (o `login.html` a monta relativa à página desde a F0). Sem isso, o link de
  "recuperar senha" do e-mail cai na Site URL. *Painel*: Authentication → URL
  Configuration.
- ✅ **CORS da arena** só para as páginas do jogo: **`ARENA_ORIGENS`**
  (separadas por vírgula; padrão `https://felisbertojpg.github.io` — o origin
  não leva o caminho do projeto). A origem que pediu volta no cabeçalho, com
  `Vary: Origin`; página de fora fica SEM cabeçalho, e é o navegador dela que
  não lê a resposta. **Não é fechadura**: quem barra é o token, e um `curl`
  ignora CORS. O que isto impede é outra PÁGINA usar a arena pelo navegador de
  quem a visita — um clone do jogo gastando as horas grátis, que são da conta
  do Render e divididas com o MMO. O `sendBeacon` do adeus é `text/plain` e sai
  em `no-cors`, então não depende disto. `--test-arena` prova a comparação (a
  origem inteira — por prefixo, `…github.io.outro.com` passaria), a lista do
  ambiente substituindo o padrão, e o `*`.
- ✅ **O `duel.html` fala com a arena** quando a página veio da URL
  (`NA_ARENA = ehWeb()`); no `.exe` a constante é `false` e nada muda. As
  peças, cada uma em `web/js/arena.js` (sem DOM) e provada em
  `arena.test.mjs`:
  - **o registro manda o NOME do deck salvo** (`iniciarDuelo(…, deckJogador)` →
    `p_deck`). `iniciar_duelo` sempre aceitou o campo, mas **a tela nunca o
    mandou** — `duelos.deck` estava vazio em todo duelo, e sem ele
    `arena_montar_duelo` recusa ("o duelo não diz qual deck seu"). O nome é o
    do `decks_jogador` (`nomeDeDeck`, de `projectdecks.js`);
  - **o corpo sai filtrado** (`corpoDaArena`): `/start` leva só `{duelo}`, a
    jogada leva `{duelo, action, arg, args}`, e as chaves aceitas são LIDAS do
    `SoEstasChaves` do C# pelo teste — uma chave a mais viraria toda jogada
    voltando 400. O token vai em `Authorization` (`tokenValido`, que renova);
  - **o prêmio sai da arena**: a resposta da jogada que acaba traz `arena`, e a
    tela lê por `lerDesfecho` (`web/js/desfecho.js`) — a MESMA leitura do
    `encerrarDuelo` do `.exe`, porque o formato é o mesmo. Na arena a tela não
    chama `encerrar_duelo` (o banco recusaria). Banco fora na hora
    (`pendente`) vira uma linha no log: o prêmio chega à Coleção depois;
  - **o adeus** (`pagehide`, desistir, voltar) é `sendBeacon` com `{duelo,
    token}` em **`text/plain`** — o beacon não manda cabeçalho, e
    `application/json` para outra origem exige um preflight que ele não faz: ele
    simplesmente não sairia;
  - ✅ **"acordando o servidor…"**: antes do `/start` a tela pergunta à
    raiz da arena (`acordarArena`; nunca ao `/health`, que a EasyPrivacy barra no
    navegador) e, se ela não responde em 2,5 s, acende a linha `#acordando`. Tenta por até 2 min; não acordando, o `/start` dá o erro;
  - **a recusa da arena chega escrita** ("a arena está cheia agora…", "sua
    sessão expirou…") em vez de "sem conexão com o duel-server";
  - **ficam fora da URL, com a frase dizendo onde estão**: o Treino e o Testar
    Duelo (não registram duelo, e a arena só abre duelo registrado), o
    multiplayer (F4) e o raio-x (`/espiar` não existe na arena).

  De brinde, um defeito do `.exe`: `encerrarDuelo` remontava a resposta campo
  a campo e deixava o **`icone`** para trás — a tela de fim o procura, e o
  ícone ganho na vitória nunca aparecia (a posse era gravada; só a notícia não
  chegava). Com a leitura única, ele chega nos dois modos.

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
- `partidas.modo = 'arena'` passa a poder pagar e contar ranking.
- **A ponte é usada e fica no Game Local até aqui**: 25 partidas em `partidas`,
  a última em 10/12/2026 às 17:54. Ela roda o motor no `.exe` de quem hospeda,
  então na URL ela não existe — o `acharServidor()` da web devolve a arena, que
  não aceita o corpo do `/start` da ponte. Até a F4, multiplayer é só no
  `.exe`; o "jogar com outros players" do servidor É esta fase.
- ✅ **O lado do servidor (16/12/2026, etapa 2 do PVP):** a arena hospeda a
  partida `modo = 'arena'` com os dois jogadores na mesma sala
  (`src/arena/WebServer.ArenaPvp.cs`, rotas `/pvp/entrar|jogar|aguardar|sair`).
  Cada um recebe SÓ a própria visão — ao contrário da ponte, ninguém enxerga a
  mão do outro. As visões chegam por espera longa (`/pvp/aguardar`, até 15 s,
  numeradas), sem canal novo do Supabase. O fim é do servidor
  (`arena_encerrar_partida`, migration 0077): o motor, a desistência, **2 min
  por jogada** e a **queda** (30 s sem notícia), os números aprovados na demo
  (`tools/prototipo-pvp.html`). Ainda sem prêmio nem ranking.
- ✅ **A tela (16/12/2026, etapa 3 do PVP):** `web/js/arenapvp.js` é o canal,
  com a MESMA cara da `abrirPonte` (`responder`, a visão pelo callback, o fim
  pelo `aoEncerrar`) — o `duel.html` troca só o canal quando
  `partidas.modo = 'arena'`. O relógio da vez fica no placar (em pé, embaixo da
  moldura), o quadro de fim diz o porquê (tempo, queda, desistência) e leva os
  dois à home em 15 s. Desistir é `/pvp/sair`; fechar a aba no meio é o mesmo
  `/pvp/sair`, por beacon `text/plain` com o token no corpo.
- **O modo da partida sai de onde quem desafia está** (`desafiarJogador`,
  `web/js/multiplayer.js`): na URL é `arena`, no `.exe` é `ponte`. Quem
  aceita tem de estar no MESMO lugar: o convite lê `partidas.modo` (a RLS já
  deixa o convidado ler a linha; sem migration) e só acende o Aceitar quando
  bate. Partida `arena` aberta no `.exe`, ou `ponte` aberta na URL, não roda e
  diz onde abrir — a arena só aceita as páginas publicadas (`ARENA_ORIGENS`).
- ✅ **A partida parada se fecha sozinha (16/12/2026, migration 0078).** Se a
  arena reinicia no meio do duelo (um deploy no Render), a sala some com o
  processo e a tela mostra "o servidor reiniciou e o duelo se perdeu" (o
  `/pvp/aguardar` volta 404). A linha da partida não fica mais presa: a arena
  bate um PULSO por minuto em cada sala viva (`arena_pulso`, que também carimba
  `partidas.servidor` com o nome dela) e, no boot, ANTES de abrir a porta,
  fecha o que estava em andamento com o nome dela (`arena_recolher_orfas`).
  Sem banco no boot, a regra dos 3 min sem pulso fecha do mesmo jeito. A regra
  vale para a ponte também (5 min sem lance) e para o convite vencido e a sala
  por link de quem saiu do jogo; quem a roda é toda porta de entrada do banco
  (`recolher_partidas_paradas`). O "estou preso" (`sair_de_tudo`) saiu da
  tela. Prêmio e ranking da partida `arena` ainda não existem.

### F5 — Os dois modos lado a lado: Game Local e Jogar no Servidor

A versão que vale, do dono (10/12/2026, terceira do dia): *"o offline pode ser
exatamente o que é hoje, com autenticação do Supabase e tudo mais; a única
diferença é que o online vai ser com outros players. Podemos mudar o nome pra
'Game Local' e 'Jogar no Servidor'… O celular não entra no Local, apenas o
.exe"*.

- **Game Local é o `.exe` sem mudar regra nenhuma**: login no Supabase,
  carteira e coleção da conta, o motor na máquina, o updater trazendo front e
  motor do GitHub e o conteúdo vindo do Supabase. Fica TUDO o que ele usa: o
  updater, o `StaticServer`, `/__vivo`, `/__versao`, a trava de versão, o
  `publicar.exe` e o ritual de Release. É também a bancada do admin para testar
  um duelo sem acordar a arena.
- **Jogar no Servidor é a URL** — o navegador do celular e o do PC. No `.exe`,
  um botão que abre a URL.
- **Na tela**, o que muda é dar nome ao que já existe: o `.exe` abre como hoje
  e mostra **[Jogar no Servidor]**; a URL só tem o servidor. Quem sabe em qual
  dos dois a página está é `hospedagem.js` (`local` × `web`), que já existe.
- **A mesma conta nos dois.** Carteira, coleção e decks moram no Supabase,
  então o que se ganha num aparece no outro.
- **O que isso deixa aberto, de propósito.** O Game Local continua pagando a
  vitória como hoje: a página diz "venci" e o banco acredita
  (`REGRAS-NO-SERVIDOR.md` §2). A arena grava o resultado ela mesma (F1), mas,
  enquanto o Local pagar igual, a prova da arena não fecha o buraco da
  economia; ela vale para o que for SÓ do servidor (ranking, PvP). Fechar de
  vez seria decidir, um dia, que o Local paga diferente. Para isso ser
  decidível, **`duelos` passa a gravar de qual modo veio cada duelo** (`local`
  × `arena`) já na F1 — sem a coluna, não há nem como medir.

### F6 — Vários servidores menores (depois)

Ideia do dono (10/12/2026): *"depois podemos separar os servidores em menores,
com quantidade x de pessoas por server, pois assim talvez abra até uma gama
maior de opções além do Render"*.

- **Cabe sem mudar a arquitetura.** A arena não guarda estado (o que importa
  mora no Supabase) e um duelo vive inteiro num processo só, então N arenas
  iguais são só N endereços.
- **Uma tabela `servidores`** (nome, url, região, teto de jogadores), e cada
  arena informa a própria lotação numa batida no Supabase. A tela mostra a
  lista com "x/N", a arena recusa o `/start` acima do teto, e o `ARENA_PADRAO`
  vira o padrão da lista.
- **PvP precisa dos dois na MESMA arena**: quem cria a sala escolhe o servidor,
  e ele fica gravado na linha da partida.
- **Hospedagem**: qualquer lugar que rode a imagem Docker da F1 — Render, Fly,
  Railway, Koyeb, uma VM grátis. Servidor menor cabe em plano grátis menor.
- **Servidor de TERCEIRO é outra conversa**: quem hospeda vê os duelos e, para
  gravar resultado, precisaria da chave de serviço do Supabase — que nunca sai
  das mãos do dono. Servidor de terceiro ou não paga prêmio, ou não existe.

---

## 7. Decisões (tomadas em 10/12/2026)

| decisão | escolhido | o que ficou de fora, e por quê |
|---|---|---|
| **onde a arena roda** | **Render grátis**, como o MMO: custo zero, dorme após 15 min (o primeiro duelo espera ~1 min), região Virginia (~130 ms de ida e volta a partir do Brasil) | Fly.io São Paulo (~20 ms, sempre ligado, ~US$ 3–5/mês). A imagem Docker é a mesma nos dois: trocar depois é mudar de painel e o `ARENA_PADRAO` |
| **onde o front fica** | **GitHub Pages**, como o MMO (o repositório é público, então sai de graça) | Cloudflare Pages, que serviria na raiz sem mexer nos caminhos. Com o Pages os caminhos viraram relativos (F0, feito), o que um domínio próprio futuro também aceita |
| **os modos** | **Game Local** (o `.exe` de hoje, com conta e sem mudar regra) e **Jogar no Servidor** (a URL, com outros players). O celular só tem o servidor (F5) | duas versões anteriores do mesmo dia: "o `.exe` aposentado de vez" e "um offline sem conta, no `.exe` e no navegador" |
| **vários servidores** | **depois** (F6), com teto de jogadores por servidor | — |
| **a refatoração do front** | **depois, como a F3** | refatorar antes da URL existir seria refatorar sem poder abrir no celular |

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
  `js/Builder.js` que funciona hoje quebra no host — no Render e no Pages. Do
  lado do front, `caminhos.test.mjs` confere a grafia de todo caminho; do lado
  do motor (os `.lua`, o `cards.cdb`) não há varredura ainda. O MMO tem a mesma
  regra escrita no CLAUDE.md dele.
- **O disco do host some** (Render). Log vai para a saída, e nada de estado em
  arquivo.
- **As horas grátis do Render são da CONTA, não do serviço.** O plano grátis dá
  um teto de horas de instância por mês para o workspace inteiro (750, na regra
  publicada pelo Render; conferir no painel), e quem dorme não gasta. A arena e
  o servidor do MMO na mesma conta dividem esse teto: os dois acordados o mês
  inteiro passam dele, e aí o Render suspende os serviços grátis até o mês
  virar.
- **Aba fechada no meio do duelo não avisa ninguém.** Na arena há três redes,
  da mais rápida à mais lenta: o `/encerrar` do `sendBeacon` (que não manda
  cabeçalho, e por isso aceita o token no CORPO), a faxina de 15 min, e o
  próximo `iniciar_duelo` da conta. As três gravam `abandonado`.
- **Lua em loop infinito** de uma carta do Card Builder trava a sala, e com ela
  a thread que a atende. É o motivo do teto de tempo por jogada em F1 — e a
  jogada roda numa thread PRÓPRIA, não do pool, porque presa no pool ela tiraria
  do servidor justamente a thread que atenderia o próximo pedido.
- **Na arena o deck que duela é o SALVO na conta, não a cópia da tela.** A
  arena o lê do banco pelo nome; uma edição que o Deck Builder ainda não subiu
  (ou que o banco recusou) não chega a ela. Deck sem `path` — o que só existe
  neste navegador — é recusado na porta, com a frase dizendo para salvá-lo.
- **A chave de serviço nunca vai para o repositório**, que é público. Ela mora
  só no painel do host. As chaves novas (`sb_secret_…`) vão só no `apikey`; a
  antiga (um JWT `service_role`) vai também no `Authorization` — a
  `FonteSupabase` decide pelo prefixo.

---

## 9. Como conferir

```sql
-- quem decide o prêmio: depois de F1, `encerrar_duelo` recusa vitória vinda do
-- navegador para duelo de arena
select prosrc like '%arena%' as sabe_da_arena
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname = 'encerrar_duelo';
```

```sql
-- a arena montada e paga pelo banco: as duas RPCs só para o serviço
select proname, has_function_privilege('authenticated', oid, 'execute') as navegador_chama
  from pg_proc where proname like 'arena_%';                    -- f, f
-- toda carta do Card Builder tem o que o motor precisa
select count(*) filter (where motor is null) as sem_motor from public.cartas_custom;   -- 0
-- quanto da economia passa por cada modo
select modo, resultado, count(*) from duelos group by 1, 2 order by 1, 2;
```

```bash
# a arena inteira, sem rede: token, os dois modos, o dono, duelos de verdade
# até o desfecho gravado, tetos, jogada presa, e a medida de memória
duel-server.exe --test-arena

# onde o jogo acha que está, e o que muda na URL pública
node web/js/hospedagem.test.mjs

# a tela falando com a arena: o corpo (chaves lidas do C#), o token, o adeus,
# o acordar e o prêmio lido do que a arena gravou
node web/js/arena.test.mjs

# o site da URL: monta, confere (a mesma conferência da Action), e cruza o
# `paths:`/checkout da Action, a origem que a arena libera e o render.yaml
node web/js/pages.test.mjs
node tools/pages/montar-site.mjs _site     # monta e confere à mão

# todo caminho do front é relativo e aponta para um arquivo que existe
node web/js/caminhos.test.mjs

# o que ainda pede o .exe no front (deve sobrar só o que o modo .exe usa)
rg -n "/__(versao|vivo|update|store|decks|boards)|localhost:8770" web --glob '!pecas/**'

# o motor em Linux, com as mesmas suítes do Windows
docker build -f duel-server/Dockerfile -t classicduels-arena .

# sem Docker (o WSL): a MESMA receita das nativas que a imagem usa
bash tools/arena/compilar-ocgcore.sh /tmp/ocg-out /tmp/ocg-trabalho
```

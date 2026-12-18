# Handoff — Servidor de Duelo & Treino (Frente 3 / W2)

> Documento pra uma sessão nova do Claude Code (possivelmente em outra máquina)
> continuar o trabalho do **duelo jogável**. Autocontido: não depende de memória
> de sessão. Complementa o `continue.md` (que é local/gitignored e cobre o resto
> do projeto: Deck Builder, ygo-data, NPCs, cartas customizadas, Lista 1).

## 1. O que é

Mini-RPG de Yu-Gi-Oh com duelo **fiel às regras** (o motor é o `ocgcore` + os
scripts Lua oficiais). O duelo roda num **servidor C# (.NET 8)** que expõe o motor
via HTTP local; o front web (`web/duel.html`) desenha o estado e manda as jogadas.
O objetivo do "treino" é **validar a mecânica** — jogar contra o motor e ver o que
quebra.

> A IA dos NPCs é escrita **só em código**, no `NpcBrain.cs`, como regras
> explícitas. Houve um plano de gravar as jogadas do jogador (`localStorage:
> ygo:plays`) pra virar "memória" do NPC; foi **descartado**, e o botão "salvar
> jogada" saiu do `duel.html`. Não reintroduza.

## 1.1. NPC do Teste de Batalha

O oponente **joga** (`web/js/`… não: `duel-server/src/NpcBrain.cs`). Regras, em
ordem de prioridade — são exatamente as especificadas, nada além:

1. **Pote da Ganância antes de tudo.** Se dá para ativar, ativa antes de invocar.
2. **Nível maior tem precedência.** Se dá para invocar com tributo, é essa a jogada.
3. **Statline da própria carta decide o modo.** Só vai para ataque quem tem
   **ATK > DEF**. Um 1200/2000 é parede: mesmo podendo vencer o que está em campo,
   rende mais setado do que atacando.
4. **Depois, o campo.** Se a ameaça do oponente supera o melhor *atacante*
   disponível, seta o de maior DEF em vez de entregar o monstro.
5. Sem jogada possível, encerra o turno.

A ordem das duas comparações importa: **primeiro o statline da carta, depois o
campo**. É o que faz o NPC setar um Aqua Madoor (1200/2000) contra um 1100 em vez
de invocá-lo em ataque — ele venceria a batalha, mas 2000 de defesa segura muito
mais do que 1200 de ataque.

**3.5. O campo à vista pode desmentir o statline** (`BaterRendeMaisQueAParede`).
O statline sozinho é cego: ele mandava SETAR um Ryu-Ran (2200/2600) recém-
invocado por tributo diante de dois monstros que ele atropelava — e esses dois
corpos viravam, no turno seguinte, o tributo/material de ritual de algo maior
que ele. A regra é uma troca, medida na mesma moeda dos dois lados:

- **ganho de bater** = o dano que passa (`ATK − valor do alvo`) mais **metade**
  do corpo que sai do campo dele (metade porque o corpo não vira meu: o que eu
  levo é o campo dele mais vazio, um tributo a menos). Campo vazio: o ataque
  direto inteiro.
- **perda de bater** = `DEF − ATK`, a defesa de que se abre mão ficando de pé.

Bate quando `ganho >= perda` — e **nunca** antes da segurança: se algo com a
face para cima do lado dele supera meu ATK, a parede ganha sempre. É esse peso
que separa os dois casos sem `if` para nenhum: o Aqua Madoor continua setando
(650 de ganho contra 800 de defesa aberta) e o Ryu-Ran bate.

Com **leitura** entra a segunda metade: se o corpo em campo dele já é o tributo
de um monstro na mão que quebra a minha DEF (`MaterialQueQuebraAParede`), deitar
não adia nada — derrubar o corpo agora é um tributo a menos. Sem leitura a mão
dele vem vazia e a regra some sozinha.

Vale nos **dois** caminhos, porque o furo entrava pelos dois: a invocação normal
(`Escolher`) e o `MSG_SELECT_POSITION` das Invocações Especiais (`DecidePosicao`,
que por isso recebe quem está invocando) — sem o segundo, o mesmo Ryu-Ran que
chega pelas Regras Antigas nasceria deitado.

Detalhes que importam:
- **"Pôr em defesa" = Set.** Pelas regras oficiais a Invocação Normal é sempre em
  ataque com a face para cima; a única forma legal de pôr um monstro em defesa no
  próprio turno é setá-lo. Por isso as regras de defesa viram `setmonster`.
- **Ameaça** se mede só pelo que está **com a face para cima** (pelo ATK vivo,
  um monstro deitado não ataca ninguém, então contá-lo como ameaça deixaria o NPC
  medroso à toa. Isso **não** é mais o limite do que ele *sabe* — ver "Leitura",
  abaixo.
- **ATK/DEF são os de AGORA, não os impressos na carta.** Todo número que o
  cérebro compara (ameaça, alvo do ataque, quem ataca, o que vale tributar)
  sai de `InteractiveDuel.StatsEmCampo`, que **pergunta ao core** — Equip
  Spell, magia de campo e efeito contínuo já resolvidos. Ele lia
  `DatabaseManager.Stats(code)`, o statline do `cards.cdb`, e o sintoma era o
  NPC atacar um monstro do jogador que já valia mais do que ele: +700 de
  equipamento eram invisíveis, e ele entregava o corpo numa batalha que a
  conta dele dizia ganhar. Nada acusava — a TELA já mostrava o ATK certo
  (evento `stats`), só quem decide o ataque é que não via. Sem acessador
  (testes de decisão isolada, que montam campo só com códigos) cai no
  impresso, que é o comportamento antigo. Teste: `--test-atk-vivo`, com o par
  controle — o MESMO duelo sem o equipamento, onde ele tem de atacar.
- Cada jogada vira um evento `{type:"npc", action, why}`, que o front mostra no
  log com o motivo. É assim que se confere se ele está seguindo as regras.
- `POST /start {"npc": false}` volta ao oponente desligado (auto-passa), que é o
  modo de treinar sozinho.

Teste: `npm run duel:test` (ou `duel-server.exe --test-npc`) — 63 checagens, a
maioria de decisão isolada (cada regra em situação controlada, incluindo o caso
da parede que venceria atacando, o Ryu-Ran que atropela o campo e os controles
que mantêm o Aqua Madoor e a Mystical Elf deitados) mais um duelo real onde o
NPC usa os Potes, invoca por ATK, faz invocação com tributo e seta em defesa
quando ameaçado.

### Leitura (o NPC vê a mão e as cartas baixadas) — e o NÍVEL

**Decisão de projeto, deliberada:** um NPC **avançado** enxerga o que um humano
não veria — a **mão** do oponente (`HandOf`), os monstros **virados** com a DEF
real (`AllMonstersPos`) e as magias/armadilhas **setadas** com o código real
(`SetStOf`). Não é bug nem vazamento para a tela: é o que permite medir o impacto
de cada carta em vez de jogar às cegas. O front continua sem receber nada disso
(o `Oculta()` do `InteractiveDuel` segue mascarando o que vai para o cliente); só
o cérebro enxerga.

> **Iniciante × Avançado.** A dificuldade é escolhida por adversário (`level` em
> `npcs.js`, `npcLevel` no `POST /start`) e existe num ponto só: **qual acesso é
> plugado no `NpcBrain`**. O iniciante recebe a visão honesta (`HandHonesta`,
> `MonstrosHonestos`, `SetStHonesto`: do lado do jogador só o que está com a face
> para cima, do próprio lado tudo) e, sem conhecer as cartas, as quatro regras
> abaixo não têm o que avaliar e ficam quietas sozinhas — sem um único `if` de
> dificuldade espalhado pelas regras. Os dois jogam igual; só um sabe o que você
> tem. **O padrão é iniciante**, inclusive para todo NPC criado antes disto
> existir e para os 3 fixos.

Tudo passa por uma escala única, `PESO_AMEACA` — quanto uma magia/armadilha
atrapalha, **medido na unidade do ATK**. É o que torna comparável "a magia que ele
acabou de ativar" com "o monstro que ainda está na mão dele". Quem não está na
tabela pesa 0.

Quatro regras usam isso:

1. **Batalha.** O monstro setado entra na conta pela DEF real (antes era "risco
   assumido" e o Battle Ox se jogava contra uma parede de 2000). Armadilha
   conhecida muda a jogada: com uma que pune o atacante (Sakuretsu/Cylinder) ele
   ataca com o **mais barato que ainda vence**; com uma que varre o campo
   (Mirror Force) ele **não ataca com vários** — mas ataca com **um só**, para
   puxá-la. Nunca atacar travaria o duelo até o deck acabar.
2. **A isca.** O golpe clássico contra bot é queimar uma carta média para o NPC
   gastar a negação nela. Agora ele compara o peso do gatilho com a maior ameaça
   na mão do oponente e **segura**, com dois limites para não virar paralisia:
   some o efeito se ele tiver 2+ negações baixadas, e acima de `PESO_INEGOCIAVEL`
   (2500) ele nega de qualquer jeito — deixar um Raigeki resolver "porque pode vir
   coisa pior" é perder hoje para se proteger de amanhã.
3. **Remoção direcionada.** O Dust Tornado/MST só sai se existir alvo que pese
   (antes bastava "ele tem alguma coisa setada"), e o `DecideSelect` **mira** na
   carta escolhida — sem isso ele estourava a primeira zona da lista, já que
   magia/armadilha tem ATK 0 no critério genérico.
4. **Não se estender.** Com Raigeki/Dark Hole na mão dele, o NPC não põe o segundo
   corpo em campo (os dois sairiam na mesma carta); com Heavy Storm/Harpie's, não
   seta a segunda armadilha. Só segura quando já tem campo que dá conta — estando
   atrás, precisa arriscar.
5. **Formação de isca.** O complemento da regra 1: em vez de só recusar o ataque
   contra uma Mirror Force baixada, ele **deita os outros e ataca com um só**
   (`reposition`, comando 2 do SELECT_IDLECMD). Em defesa os grandes ficam fora
   do alcance da varredora, e quem fica de pé é o mais barato que ainda GANHA a
   batalha — precisa vencer, senão a `DecideBattle` não declara ataque nenhum e a
   armadilha nunca sai. Casa a opção do motor pela **`sequence`**, não pelo
   código: dois Battle Ox iguais não se distinguem de outro jeito.

> Sem os acessos de leitura ligados, **todas simplesmente não fazem nada** e
> nenhuma dá erro. Por isso `--test-leitura` termina em duelos reais: um onde o
> NPC recusa o ataque **citando o código da carta virada** (prova positiva de que
> o encanamento chegou), o MESMO duelo no nível iniciante — onde ele ataca a
> parede às cegas, provando que a dificuldade é real — e um terceiro onde o motor
> **aceita** a mudança de posição (errar o comando `2` não dá erro: vira
> MSG_RETRY e a jogada some).

Teste: `duel-server.exe --test-leitura` — 29 checagens.

### Armadilhas de contra (negação)

A Lista 1 tem quatro: **Solemn Judgment** (metade dos LP, nega invocação *ou*
magia/armadilha), **Magic Jammer** (descarta 1, nega Magia), **Seven Tools of the
Bandit** (1000 LP, nega Armadilha) e **Horn of Heaven** (tributa 1 monstro, nega
invocação). O motor abre a janela delas sozinho na hora certa, então o problema
não é *quando pode* — é **se compensa**: ativar por ativar joga a carta (e, no
caso do Solemn, metade da vida) fora.

`NpcBrain.EscolheNegacao` decide em três perguntas, nesta ordem:

1. **O que abriu a janela?** Vem de `Question.chainTrigger*` (ver §4). Sem essa
   informação, ou se o gatilho for do PRÓPRIO NPC, ele **não nega** — no escuro,
   guardar é sempre melhor que chutar.
2. **Aquilo vale?** Invocação se mede sozinha: nega só o que tem **ATK ≥ 1800**
   *e* que o campo dele não supera (se ele já tem algo maior, a batalha resolve de
   graça). Magia e armadilha não dá para medir — o efeito mora no Lua —, então vão
   por lista fechada (`MAGIA_PERIGOSA` / `ARMADILHA_PERIGOSA`): só o que varre o
   campo, rouba, revive ou nega. O silêncio da lista significa "não vale", que é
   o erro barato.
3. **Dá para pagar?** Nenhum custo pode levar abaixo de **1000 LP**; o Horn só
   sai se o monstro que ele tributaria (o mais fraco, que é o que o `DecideSelect`
   sacrifica) valer menos que o que está sendo negado. Entre as que servem, escolhe
   a **mais barata** (`Contra.Ordem`) — Magic Jammer antes de Solemn Judgment
   contra uma magia, e o Solemn fica para o que só ele resolve.

Duas notas de manutenção:
- A tabela `CONTRA` vai **por ID, não pelo bit TYPE_COUNTER**. O Negate Attack
  também é Armadilha de Contra, mas o gatilho dele é uma *declaração de ataque* —
  pela regra genérica ele já é ativado na hora certa; se entrasse pelo tipo, a
  avaliação acima não acharia gatilho e o NPC pararia de usá-lo.
- A negação é a única que pode **furar a regra de "uma carta por cadeia"**: se o
  oponente encadeou algo por cima da carta que o NPC acabou de ativar, negar é
  exatamente o caso em que somar uma segunda carta não é desperdício.

Teste: `duel-server.exe --test-counter` — 17 checagens de decisão isolada e 8 de
dois duelos reais (negar uma invocação e negar um Raigeki). Os duelos reais estão
lá por um motivo específico: se o contexto da janela parar de chegar, nenhuma
regra acusa nada — o sintoma seria só "ele nunca mais usou Solemn Judgment".

### Escolha dirigida × quantas cartas o motor pediu

⚠️ **Responder MENOS cartas do que o `selMin` trava o duelo em silêncio.** O core
recusa a resposta e repõe a mesma pergunta; a tela fica parada esperando algo que
nunca vem, e não há erro em lugar nenhum.

Todas as escolhas DIRIGIDAS do `DecideSelect` devolvem **um** índice — o alvo do
equipamento, o Normal Nv5+, a busca no deck, o Toon World, a remoção de S/T, o
alvo do Mausoléu. Elas valem só quando o motor pede UMA carta, e por isso todas
passaram a exigir `escolhaUnica` (`need == 1`).

Foi o que travou um duelo real: a **Graceful Charity** (compra 3, descarta 2) é a
primeira carta destes decks a pedir DUAS cartas numa seleção. O deck do Para &
Dox tem seis Normais Nv5+ (três Labyrinth Wall e três Garnecia), então a mão
depois de dois Potes quase sempre tem dois — e o ramo do "Normal Nv5+" casava no
descarte e respondia uma. Relato: *"ativou 2 potes + 1 charity e travou"*.

Além da causa, ficou a **rede de segurança** no host (`InteractiveDuel.NpcSelect`):
resposta curta é completada com as opções que sobraram e o log grita. Jogada pior
nunca é pior que duelo travado — e a próxima regra nova cai na rede em vez de
congelar a partida.

### Classes de efeito — a tabela medida contra o banco

O cérebro reconhece o que uma carta FAZ sem lista de IDs, cruzando a `category`
do `cards.cdb` com o Lua dela (`DatabaseManager.Perfil`). Os bits abaixo foram
**medidos**, uma carta conhecida de cada classe — não deduzidos do
`constant.lua`, que neste core não bate com o banco:

| bit | classe | conferido em |
|---|---|---|
| `0x1` | destrói MONSTRO | Raigeki, Dark Hole, Thousand Knives |
| `0x2` | destrói MAGIA/ARMADILHA | MST, Heavy Storm, Dust Tornado, Dark Magic Attack |
| `0x100` | COMPRA | Pot of Greed, Graceful Charity, Jar of Greed, Trade-In |
| `0x220` | BUSCA no deck | Summoner's Art, Reinforcement, Sangan, Magician's Rod |
| `0x100000` | INVOCAÇÃO ESPECIAL | Monster Reborn, Ancient Rules, Dark Magic Veil, Magician's Circle |
| `0x800000` | FUSÃO | Polymerization, The Eye of Timaeus |

O que a categoria **não** distingue sai do Lua: descarte (`DiscardHand` /
`REASON_DISCARD`), reanimação (`SpecialSummon` **e** `LOCATION_GRAVE` — a
categoria trata igual quem invoca da mão) e custo de vida (`PayLP`, que cobre o
`Duel.PayLPCost` antigo e o `Cost.PayLP(n)` moderno; procurar só pelo primeiro
fazia o custo do Dark Magic Veil passar despercebido).

Três armadilhas que custaram teste vermelho:

1. **A Polymerization não tem marcador nenhum no script** — ela delega tudo a
   `Fusion.RegisterSummonEff`. Por isso a fusão é reconhecida SÓ pela categoria,
   sem exigir confirmação no Lua como as outras classes;
2. **`COM_REGRA_PROPRIA`**. A regra genérica é avaliada ANTES das específicas, e
   sem essa lista ela as engole: o Metamorphosis voltou a tributar o corpo único,
   o Burst Stream a sair com 1 monstro do outro lado e o Summoner's Art a ser
   ativado sem alvo — três suítes acusando de uma vez. Carta com condição própria
   entra nessa lista;
3. **Destruir o dele × destruir o MEU.** O Escape from the Dark Dimension traz um
   banido de volta e destrói esse mesmo monstro quando sai do campo, então a
   categoria dele acusa destruição. A regra de remoção ignora quem também invoca
   — quem põe corpo em campo é julgado pela regra de invocação.

**Duas coisas que só um duelo de verdade mostrou** (relato do jogador: "ganhei
de lavada, ele setou o bastão do mago em vez de buscar"):

1. **Nunca SETAR um monstro que ganha ao ser Invocado.** Setar é pôr com a face
   para baixo, e o gatilho `EVENT_SUMMON_SUCCESS` simplesmente não acontece. O
   NPC setou o Magician's Rod (1600/**100**) como parede contra um 1800 — jogou
   fora a busca que a carta faria E pôs uma parede de 100 de DEF, perdendo as
   duas coisas de uma vez. O perfil ganhou `GanhaAoInvocar`, e quem o tem sai da
   lista de setáveis (mesmo tratamento que o Mago do Tempo e o casulo já tinham).
2. **A trava de "uma carta por cadeia" matava o corpo de graça.** O Magician of
   Dark Illusion só pode sair da mão quando **o próprio NPC** ativa uma
   magia/armadilha **no turno do oponente** (`Duel.IsTurnPlayer(1-tp) and
   rp==tp`): ele chega SEMPRE na mesma cadeia da carta que abriu a janela. A
   regra criada para não gastar dois Trap Hole no mesmo monstro o descartava toda
   vez — 2100 de ATK parados na mão a partida inteira. Hoje a trava não vale para
   quem se Invoca Especialmente, e só quando o campo não está na frente.

Teste: `duel-server.exe --test-magos` — 34 checagens, com o deck "Poder dos
Magos" inteiro. As duas acima têm par de controle (a Mystical Elf 800/2000, sem
gatilho, continua sendo setada; e com o campo na frente a trava da cadeia volta
a valer) e foram conferidas DESLIGANDO a correção: falham com a mesma linha que
apareceu no log do duelo.

### Cartas de compra — reconhecidas pelo EFEITO, não por id

O NPC conhecia **uma** carta de compra: o Pote da Ganância, por id. Graceful
Charity, Dark World Dealings, Trade-In, Jar of Greed — todas ficavam paradas na
mão o duelo inteiro, e cada carta nova exigiria uma linha nova no cérebro.

Quem responde "esta carta compra?" agora é o próprio jogo, em
`DatabaseManager.Perfil`, cruzando **duas fontes**:

| o que se quer saber | de onde sai | por quê |
|---|---|---|
| compra? | `category & 0x100` no `cards.cdb` **e** `Duel.Draw` no Lua da carta | a categoria é a classificação do próprio motor; o Lua limpa os falsos positivos |
| custa descarte? | `DiscardHand` / `REASON_DISCARD` / (`SendtoGrave` + `LOCATION_HAND`) no Lua | **a categoria não registra isto** |
| reanima do cemitério? | `SpecialSummon` **e** `LOCATION_GRAVE` no Lua | a categoria não separa "do cemitério" de "da mão" |

⚠️ **O bit de compra é `0x100` — e isso NÃO é o que o `constant.lua` deste core
diz.** Lá `0x100` é `CATEGORY_SUMMON` e `CATEGORY_DRAW` é `0x10000`: o `cards.cdb`
foi escrito com a tabela ANTIGA de categorias. Não deduza pelo `constant.lua`;
foi medido contra o banco — Pot of Greed, Graceful Charity, Jar of Greed,
Trade-In, Card Destruction e Dark World Dealings têm todos `0x100`, e Raigeki
(destruir) tem `0x1`. São 794 cartas com o bit, e só 13 não têm `Duel.Draw` no
próprio script (a compra vem de outro efeito) — daí exigir os dois sinais.

⚠️ **A categoria não conta o descarte.** Graceful Charity e Dark World Dealings
são `0x100` e nada mais, embora as duas mandem descartar. Sem ler o Lua, as duas
passariam por compra limpa e o NPC jogaria a mão fora achando que era de graça.

As duas regras que saem disso (`Decide`, logo depois da busca específica):

- **0.1 compra limpa** (compra e não cobra): antes de qualquer invocação. Mais
  carta na mão é mais jogada, e nada se perde no caminho;
- **0.15 compra com descarte**: só quando vale, e o log diz qual dos dois casos
  foi — **(a)** não tenho o que pôr em campo (nem monstro invocável, nem corpo
  já em campo), então a mão que eu guardo parada não vale nada; **(b)** o
  descarte é **ganho**: tenho um corpo grande preso na mão (Nv5+) e uma carta
  que o traz de volta do cemitério, na mão ou já baixada. Aí o descarte é atalho
  para pôr o grandão em campo de graça.

> A busca específica continua **antes** da compra: comprar às cegas pode trazer
> justamente a carta que a busca traria, e aí a busca vira carta morta. O
> Summoner's Art é a exceção de ordem — ele tem regra própria (5.36) com
> condição de alvo e mora depois; `BUSCA_ESPECIFICA` é o conjunto das buscas
> incondicionais.

Teste: `duel-server.exe --test-compra` — 22 checagens. O duelo real no fim está
lá porque a leitura do Lua depende de achar o arquivo no disco: com o caminho
errado o perfil vem vazio, **nada** é reconhecido como compra e nenhuma regra
acusa — o sintoma seria só "ele nunca mais usou o Pote".

### O Gate Guardian: cartas que o NPC não pode gastar

O deck do Para & Dox tem uma peça que **não volta de lugar nenhum**. O Gate
Guardian (3750/3400, Nv11) só existe por Invocação Especial tributando Sanga +
Kazejin + Suijin em campo; sem ter sido corretamente invocado antes, nenhuma
reanimação o aceita de volta do cemitério. E a regra de descarte do
`DecideSelect` joga fora **o maior monstro da mão** — porque monstro grande no
cemitério é monstro grande de volta pelo Monster Reborn. Num deck qualquer isso
é certo; aqui, o maior monstro de qualquer mão é justamente o Gate Guardian, e o
descarte (o custo do Tribute to The Doomed, por exemplo) **rasgava a carta**.

Três regras, todas no mesmo lugar em que o problema nasceu:

1. `ValorDescarte` põe o Gate Guardian (−3) e as três peças (−2) **abaixo de "não
   é monstro"** (−1). Entre jogar fora uma magia e jogar fora o rei do deck, vai a
   magia. Não é proibição: obrigado a escolher entre rei e peça, sai a peça.
2. Os atalhos que cobram **um tributo** (Tribute Doll, Metamorphosis, Monster
   Gate) só saem se houver em campo um corpo que **não** seja peça
   (`TemCorpoDispensavel`). Quem escolhe o tributo é o `DecideSelect`, e com o
   campo só de peças o custo sairia de uma delas por falta de opção —
   desmontando o que o deck passou o duelo inteiro montando. Cada peça sozinha já
   é uma parede que zera o ATK de quem ataca; a fusão que o Metamorphosis traz
   (Labyrinth Tank, 2400) vale menos que isso.
3. No `DecideSelect`, o tributo prefere quem não é peça **como desempate** — o
   caso real é Kazejin e Garnecia com os mesmos 2400, onde a ordem decidia por
   acaso qual dos dois virava custo.

E o **Mausoléu do Imperador** é como as peças chegam ao campo: o deck é feito de
Nv7 preso na mão esperando dois tributos que nunca chegam, e ele paga 1000 LP por
tributo no lugar deles. Duas armadilhas aqui:

- o efeito **não** é uma invocação alternativa da carta da mão (o monstro nunca
  aparece em `summonable`): é um **efeito de ignição do próprio Mausoléu**, que
  aparece em `activatable` com o mesmo código da magia na mão. Quem separa "pôr a
  magia em campo" de "usar o efeito dela" é o **`location`** (mão 0x2 × zona de
  magia 0x8);
- a escolha de **quem sobe** chega como "escolha uma carta da mão" — a MESMA
  pergunta de um custo de descarte, querendo o oposto dela. Por isso
  `PlanoDoMausoleu` decide o alvo na hora de ativar e deixa a marca
  `_alvoDoMausoleu` para o `DecideSelect` cumprir (mesmo padrão do
  `_proximoAlvoEquipFraco`). Sem isso o NPC pagaria 2000 LP para invocar a **pior**
  carta da mão, já que a fila de descarte agora empurra as peças para o fim.

A preferência é sempre a peça que **falta em campo**, mesmo com menos ATK: o
Kazejin de 2400 completa o trio, o Garnecia de 2400 não completa nada. E a magia
de campo ajuda **os dois lados** (`EFFECT_FLAG_BOTH_SIDE`), então sem Nv5+ na mão
ela fica guardada — abrir o campo à toa é presentear o oponente.

### O preço de um tributo é o que o corpo FAZ

O custo de um tributo era medido pelo **ATK**, e só. Um Labyrinth Wall de
**0/3000 deitado** aparecia então como o corpo mais barato do campo — sendo a
única coisa que segurava o duelo. Visto num duelo real: o NPC tributou esse muro
(3200 de defesa, com o equipamento) para pôr um Garnecia de 2400 diante de um
campo de 2600.

`ValorDoMeuCorpo` passa a usar a MESMA conta que já se fazia com os monstros do
oponente (`ValorNaBatalha`): **ATK de pé, DEF deitado**, sempre pelo número de
agora. Ela entra nos três lugares que precisavam concordar entre si:

- `DecideSelect` (quem é sacrificado) — o desempate deixou de ser por ATK;
- `TributoCompensa` (o portão da invocação por tributo);
- a regra do **Tribute Doll**, que não passava por `TributoCompensa` nenhum e
  agora recusa a troca quando o corpo que sairia vale mais que o Nv7 que entra.
  O Lua ainda proíbe o recém-chegado de atacar no turno, o que torna a troca
  ruim ainda pior.

> **Uma regra que autoriza pensando num corpo e um `DecideSelect` que paga com
> outro decidem coisas diferentes.** Por isso `ValorDoTributoQueSai` repete
> exatamente a ordem do `DecideSelect` (peça por último, depois o menor valor) —
> se as duas divergirem, o log vai dizer uma coisa e o campo mostrar outra.

**A armadilha da "escolha uma carta da mão".** O Tribute Doll pergunta isso para
saber quem ele Invoca Especialmente (`Duel.SelectMatchingCard(... LOCATION_HAND
...)`) — a MESMA pergunta de um custo de descarte, querendo o oposto dela. Com a
fila de descarte empurrando as peças para o fim (regra acima), ele passou a
trazer o **Garnecia de 2400 no lugar do Sanga de 2600** que a própria regra tinha
escolhido e anunciado no log. A marca `_alvoDaInvocacaoDaMao`, posta por quem
ativa e consumida pelo `DecideSelect`, é o que faz a jogada ser a que foi
decidida — vale para o Tribute Doll e para o efeito do Mausoléu.

> Toda carta nova que **invoque da mão** cai nessa mesma pergunta. Sem pôr a
> marca, ela vai trazer o que o critério de DESCARTE escolher, e o sintoma é
> silencioso: a jogada acontece, só que com a carta errada — o log do `Why`
> continua anunciando a certa.

Teste: `duel-server.exe --test-paradox` — 36 checagens.

> **Compile com o servidor parado.** O `.exe` fica travado enquanto roda e o
> `dotnet build` falha — mas o teste seguinte roda o binário ANTIGO e parece que
> a mudança não funcionou. Use `npm run duel:build` / `npm run duel:test`, que
> derrubam o servidor antes. Pelo mesmo motivo o launcher agora escolhe o build
> **mais recente** (antes preferia Release, e subia um binário de horas atrás) e
> imprime a data do que subiu.

### Um segundo cérebro: o de Sincro (09/12/2026)

O `NpcBrain` não é mais o único. `ICerebroNpc` (`CerebroNpc.cs`) é o contrato
que o `InteractiveDuel` chama, e o deck escolhe qual cérebro o joga
(`#cerebro sincro` no `.ydk` → `npcCerebro` no `/start` → `Cerebros.Normalizar`,
que cai no padrão para nome desconhecido).

O `CerebroSincro` **embrulha** o `NpcBrain` em vez de copiá-lo: corrente,
posição, batalha e as perguntas de número/atributo/opção são do núcleo. Dele é o
plano — *"qual Normal Summon, qual reanimação, qual busca me deixa a uma Sincro
que vale mais que os materiais?"* — e a escolha dos materiais. Tudo lido do Lua
(receita, níveis, quem volta sozinho do Cemitério, quem revive ao ser invocado),
nenhuma carta por id. Ritual, fusão e Toon ficam de fora de propósito: o pedido
foi o núcleo genérico, e um deck de Sincro não tem essas cartas.

> **O núcleo continua vivo por baixo.** Quando o plano não tem jogada, a
> pergunta desce para o `NpcBrain.Decide` — então toda regra genérica dele
> (compra, remoção, trava, campo) continua valendo para o deck do Yusei.

Teste: `duel-server.exe --test-cerebro-sincro` — 35 checagens; detalhes no
`memory_claude/backend.md`.

## 2. Como rodar

**Atalho (Windows):** duplo clique em `classic-duels.exe` na raiz — sobe os dois
servidores, confere 200 OK em cada um, abre a página e fecha sozinho.
`classic-duels-stop.exe` encerra tudo de forma limpa. Se os exes não existirem,
`npm run launcher:build`. Fonte em `launcher/` (um `Program.cs` gera os dois).

Na mão:
```bash
# 1) front estático (raiz do repo)
npm run dev                       # http://localhost:8080

# 2) servidor de duelo (noutro terminal)
cd duel-server
dotnet run -- --serve             # http://localhost:8770

# abrir: http://localhost:8080/web/duel.html  (ou Home → opção 5 "Treino de duelo")
```
Requisitos: .NET SDK 8, Node >=18, **Windows x64** (a `ocgcore.dll`/`sqlite3.dll` são
nativas Win-x64, ficam em `duel-server/native/`).

**Encerramento limpo:** `POST /shutdown` no duel-server (libera a memória nativa do
ocgcore via `Dispose` antes de sair) e `POST /__shutdown` no front (só aceita de
localhost). É o que o `classic-duels-stop.exe` usa; o kill por PID é só o último
recurso, se o servidor não responder em 8s.

Modos do exe: sem args = demo no console; `--serve` = servidor web; `--selfplay` =
harness de diagnóstico que joga sozinho e despeja as mensagens do motor (foi assim
que o protocolo abaixo foi decifrado — use pra achar novos formatos).

## 3. Arquitetura

**C# (`duel-server/src/`):**
- `YgoCoreAPI.cs` — P/Invoke da `ocgcore.dll` (edo9300).
- `DatabaseManager.cs` — lê `cards.cdb` (SQLite P/Invoke) no callback de carta.
- `ScriptManager.cs` — serve os `.lua` no callback; **e pré-carrega os globais**.
- `DuelSession.cs` — cria o duelo, **pré-carrega `constant.lua`+`utility.lua`**,
  **embaralha o deck** (o ocgcore NÃO embaralha), injeta, inicia. `Step()`/`Respond()`.
- `InteractiveDuel.cs` — **o coração**: `Advance()` dá passos até a SUA decisão,
  resolve o oponente (auto-passa) e as correntes (-1), e parseia as mensagens em
  eventos + a "pergunta pendente". `Respond(action,arg)` codifica a jogada.
- `WebServer.cs` — HttpListener, modelo **RPC**: `POST /start {deck,seed?,flags?}` e
  `POST /respond {action,arg}` → `{events:[...], question:{...}|null, ended}`.
  Default `flags = NO_HAND_LIMIT (0x1000000)`.
- `SelfPlay.cs` — harness de diagnóstico do protocolo.

**Web (`web/duel.html`):** carrega o deck escolhido, desenha o campo (zonas M/S/F dos
2 lados, cemitério clicável, LP), traduz eventos→estado e mostra as ações da carta
selecionada (Invocar/Utilizar/Setar).

### A barra do topo: informação, e um botão só

Ela guarda **informação** (conexão e turno) e **um** botão: `desistir`. Os
CONTROLES desceram para a mesa — botões de fase e modo das correntes são caixas
posicionáveis no editor de campo, fases e LP moram na `mid`, e o nome/efeito da
carta no inspetor à esquerda.

Saíram os botões que repetiam algo ou não serviam no meio de um duelo:
`encerrar turno` (o `⏭ End Phase` da caixa de fases faz o mesmo), `novo duelo`
(a tela de fim já oferece) e o seletor de deck — o duelo passou a usar sempre o
deck **ativo**, escolhido no Deck Builder, que é um lugar só em vez de dois que
podiam discordar.

**`desistir` é a única saída, e isso é a regra**: ela encerra o duelo direito
(registra a derrota no servidor, fecha a partida online) e só então a tela de
fim oferece `[novo duelo]` ou `[voltar para a home]`. O `← home` que existia
solto na barra pulava esse encerramento e deixava duelo pendurado. No online,
"novo duelo" leva ao matchmaking em vez de reabrir a sala que acabou de fechar.

### Inspetor: a carta sob o mouse (`web/duel.html`)

O painel do Tag Force / YGOPro, fixo à esquerda: passou o mouse, leu a carta —
sem clique, sem janela. Vale para a mão, o campo dos dois, o cemitério, o Extra
e as janelas de seleção/corrente.

- **A regra de sigilo é o próprio dado.** `espiar(el, code)` só é ligado onde o
  código é conhecido de direito, e o código da carta virada do OPONENTE chega ao
  front como `0` (a `Projetar` do servidor apaga na saída, uma vez por
  espectador). A sua carta virada chega inteira — e mostrá-la não é vantagem, é
  memória. Não há decisão de sigilo na tela: ela mostra o que recebeu.
- **O texto do efeito exige o banco completo** (~14 MB); o índice enxuto já traz
  nome, tipo, ATK/DEF, nível, atributo e raça. O `duel.html` carrega o completo
  em SEGUNDO PLANO no boot e o entrega à janela de detalhes
  (`configureCardDetail({ full })`) — sem isso a mesma página carregaria os
  mesmos 14 MB duas vezes, uma para o inspetor e outra no primeiro toque longo.
- **O Extra Deck consultável** (`openExtra`) não vem do motor: ele nunca manda o
  conteúdo do Extra, e faz bem — para o oponente aquilo é informação escondida.
  Quem sabe é a tela, que carregou o deck no `/start`; daí em diante
  `extraCards` acompanha o `move` nas duas direções (quem é invocada sai, quem
  volta entra). Só o SEU Extra abre; o do oponente continua fechado.

### Ritmo e correntes (`web/duel.html`)

Duas coisas que mudam o *como se joga*, não o que é jogado:

- **Concorrência: uma visão de cada vez** (`web/js/filavisoes.js`). No modo NPC
  a visão chega como retorno da própria jogada; no MULTIPLAYER ela chega por
  canal, a qualquer momento. Enquanto aplicar era instantâneo isso não
  incomodava — passou a incomodar quando o `apply` começou a ESPERAR por dentro
  (o aviso de fase). Duas aplicações se sobrepunham e a mais VELHA terminava por
  último, escrevendo `question` do estado antigo por cima do novo: a janela de
  corrente sumia da tela e o duelo travava esperando uma resposta impossível
  (aconteceu em 17/08/2026, com 1,15 s entre a End Phase e a janela da Aegis).
  As TRÊS entradas (`/start`, `/respond` e a visão da ponte) passam pela fila.
  9 testes em Node, incluindo um que prova que **sem** a fila o bug acontece.
- **O aviso de fase segura o duelo.** `avisoFase()` é `await`-ado dentro do laço
  de eventos do `apply()`, que roda com `busy = true` — enquanto a faixa está na
  tela, nenhum clique passa pelo `act()`. Com visão ESPERANDO na fila ele deixa
  de segurar (só aparece): aí a pausa não é mais ritmo, é atraso — quem espera
  passa a ser o duelo inteiro, não o jogador olhando a tela. Antes era um `setTimeout` solto: os
  eventos continuavam entrando por baixo e a rajada de fim de turno
  (turno → draw → standby → main) passava numa piscada, sem dar tempo de ler.
  Os tempos estão em **`AVISO_MS`** (turno 1500 ms, fase 1100 ms, carta 1200 ms) —
  é o botão de volume do ritmo, e é de propósito que seja um lugar só.
- **A carta ativada aparece grande no meio da tela** (`revelarAtivacao`), no
  mesmo espírito do Tag Force: acende na zona, vem ao centro por um instante, e
  só então o efeito resolve. Não pede clique — quem segura o duelo é o mesmo
  `await` do laço de eventos. O gatilho é o evento **`chaining`** (MSG_CHAINING),
  e não o `move`: o `move` só existe para a carta que TROCA de lugar, então
  armadilha já baixada e efeito de monstro em campo não acendiam nada e a jogada
  do oponente passava sem o jogador ver a causa, só o resultado.
- **Modo das correntes** (`web/js/correntes.js`, preferência em
  `ygo:chainMode`, caixa no TABULEIRO — zona de UI `correntes`, posicionável no
  editor de campo como os botões de fase). Nasceu de uma Forgotten Temple of
  the Deep perguntando a cada fase, todo turno, enquanto houvesse monstro em
  campo. Os três modos são **os do Master Duel/EDOPro**, com o mesmo sentido —
  e **nenhum deles ativa carta por você**: em jogo nenhum de Yu-Gi-Oh existe
  "encadeia sozinho" (encadear na hora errada perde duelo). O que muda é QUANDO
  o jogo pergunta:

  | modo | equivalente | o que faz |
  |---|---|---|
  | `off` | MD "OFF" / EDOPro "Chain: OFF" | não pergunta por efeito opcional nenhum |
  | `auto` | MD "Auto" (**padrão** lá e aqui) | pergunta nos 4 momentos que importam |
  | `on` | MD "ON" / EDOPro "Chain: ON" | pergunta em toda janela que o motor abrir |

  Os quatro momentos do `auto`: **invocação** e **ativação** saem do
  `chainTrigger*` que o motor já manda; o **ataque declarado** vem do evento
  `attack` (é o único que não está na própria pergunta, por isso o
  `ataqueDeclarado` no `duel.html`, zerado a cada turno e a cada janela
  respondida); e a **End Phase do oponente**, a hora clássica do MST baixado.

  A janela **obrigatória** (`chainForced`) ignora o modo e sempre pergunta — ali
  não existe passar, e responder sozinho escolheria a carta pelo jogador. Quem
  responde é o `apply()`, junto das outras auto-respostas, porque só lá a trava
  de `busy` já foi solta. Regra sem DOM e com 16 testes:
  `node web/js/correntes.test.mjs`. `manual` era o nome antigo do `on` e é
  migrado por `normalizarModo`.
- A janela de corrente diz **por que abriu**: o gatilho (`chainTrigger*`, o mesmo
  que o `NpcBrain` usa para decidir a negação) vira "Seu oponente ativou X"; sem
  gatilho, foi a mudança de fase, e o texto é "Seu oponente está indo para a
  Battle Phase — deseja ativar uma carta?". **`chainTriggerPlayer` nomeia jogador**,
  então entrou em `CAMPOS_DE_JOGADOR` (`web/js/ponte.js`): sem espelhar, o
  segundo jogador do multiplayer leria a frase com os lados trocados.
- **A DECLARAÇÃO DE ATAQUE virou gatilho** (`chainTriggerKind = "attack"`), e era
  o último momento sem nome: a janela mais importante do duelo — Mirror Force,
  Waboku, Negate Attack, Sakuretsu — caía na frase da fase, *"seu oponente está
  indo para a Battle Step"*, no exato instante em que um monstro dele vinha para
  cima do seu. O código sai do `_board` (o MSG_ATTACK não traz nenhum).
  Para o `NpcBrain` isso **não muda nada, de propósito**: `ValeNegar` só sabe
  medir invocação, magia e armadilha, então um ataque cai no *"gatilho que não
  sei avaliar"* e ele continua sem gastar negação ali — o mesmo desfecho de
  quando o gatilho vinha vazio.
- `atkCtrl` e `defCtrl` (MSG_ATTACK) **também** entraram em `CAMPOS_DE_JOGADOR`,
  e nunca tinham estado lá: são por eles que a seta acha as duas zonas e a faixa
  da batalha nomeia as duas cartas. Sem espelhar, o segundo jogador via a seta
  sair da carta errada — e no ataque **direto** ela apontava para a própria mão.

## 4. Protocolo ocgcore (edo9300, DLL 11.0) — DECIFRADO empiricamente

Buffer de `OCG_DuelGetMessage`: sequência de `[int32 len][byte type][payload]`.
`OCG_DuelProcess` retorna 0=END, 1=AWAITING, 2=CONTINUE.

**SELECT_IDLECMD (11):** `type(1) player(1)` + **6 listas** nesta ordem:
summon, spsummon, **reposition**, mset (set monstro), sset (set magia/arm), activate.
Depois **3 bytes de flag** (to_bp, to_ep, shuffle).
- Resposta = `(índice << 16) | comando`. Comandos: **0** summon · **1** spsummon ·
  **2** mudar posição · **3** mset · **4** sset · **5** ativar · **6** ir pra Battle ·
  **7** End Phase. No `SELECT_BATTLECMD`: **0** atacar · **1** ativar · **2** ir pra
  Main 2 · **3** End Phase.
- Entradas de mão (summon/spsummon/mset/sset) = **10 bytes**: `code(4) ctrl(1) loc(1) seq(4)`.

> **As regras de "quando pode virar" são do motor, não nossas.** Um monstro
> invocado neste turno simplesmente não entra na lista `reposition`; uma
> armadilha baixada agora não entra em `activatable`, e uma magia normal entra.
> Basta desenhar o que o motor ofereceu — reimplementar isso do lado de fora
> seria duplicar regra e errar.
- Entradas de **reposition = 7 bytes** (`seq` de 1 byte, é carta no campo) ⚠️ (bug já
  corrigido — ler repos como 10 desalinhava tudo do turno 3 em diante).
- Entradas de **activate = 19 bytes**: `code(4) ctrl(1) loc(1) seq(4) description(8)
  client_mode(1)`. ⚠️ O `client_mode` é fácil de esquecer: com 18 bytes a lista
  desalinha a partir da **segunda** carta, e o sintoma é "só a primeira magia da mão
  pode ser ativada" — sem erro nenhum. Confirmado na fonte e medido com `--probe-idle`.

> **Como medir isso sem chutar:** a mensagem termina em 3 bytes de flag, então o
> cursor tem de parar exatamente em `fim - 3`. `--probe-idle` testa as combinações
> de tamanho e diz qual fecha a conta; ele só é conclusivo quando as listas em
> questão não estão vazias (por isso ele joga, em vez de só passar o turno).
> O `ParseIdle` agora faz essa verificação sozinho e grita no log se desalinhar.
- Resposta = **int32 `(índice << 16) | comando`**: 0=Normal Summon, 3=set monstro,
  4=set magia/arm, 5=ativar, **7=encerrar turno**, 6=ir pra Battle (provável).

**FLIPSUMMONING (64) / FLIPSUMMONED (65) — a Invocação-Virar.** Ela **não** emite
MSG_POS_CHANGE (53): o core troca `current.position` para `POS_FACEUP_ATTACK` e
só então escreve o 64, com `code(4) + get_info_location(4)` — `ctrl(1) loc(1)
seq(1) pos(1)`, os mesmos 9 bytes do MSG_SUMMONING (60). O 65 é vazio, como o
SUMMONED (61): só fecha a janela de negação.
> **Não traduzir o 64 é o defeito perfeito deste protocolo**: a mensagem é
> pulada em silêncio (o buffer é `[len][type][payload]`, então nada desalinha), o
> duelo anda no servidor e a TELA fica parada com a carta de costas. O clique
> seguinte, que o cliente ainda acha ser uma virada, cai no reposition de verdade
> e deita o monstro em DEFESA face-up. O relato do jogador foi *"clico e não
> acontece nada; no turno seguinte ele vira pra cima em defesa"* — as duas
> metades do mesmo buraco. `--test-flip` guarda isso, com o par controle.

**SELECT_PLACE (18):** `player(1) count(1) flag(4)`. No flag, bits 0-4 = zonas de
monstro proibidas, **bits 8-12 = zonas de magia/armadilha**. Zona de campo = SZONE
`seq=5`. Resposta = **3 bytes** `[player, location, sequence]` (loc 0x4=MZONE, 0x8=SZONE).

**Seleção de cartas — SELECT_CARD (15), SELECT_TRIBUTE (20), SELECT_SUM (23):**
resposta `[int32 tipo][uint32 quantidade][índices…]`.
`tipo` 0 = índices uint32, 1 = uint16, 2 = uint8, 3 = bitfield, **-1 = cancelar**.
> **O prefixo de tipo era o que faltava.** Sem ele o motor devolve MSG_RETRY para
> qualquer buffer, por mais correto que o resto pareça — foi por isso que as 8
> tentativas anteriores (e mais 30 minhas) falharam. Fonte: `parse_response_cards`
> em `playerop.cpp` do edo9300/ygopro-core. `returns.at<T>(i)` indexa por
> ELEMENTO, então os índices sempre começam no byte 8, seja qual for a largura.

Mensagem dos três: `type(1) player(1) cancelable(1) min(4) max(4) count(4)` +
entradas. Entrada = 10 bytes no SELECT_CARD, **11** no SELECT_TRIBUTE (o byte
extra é quantos tributos a carta vale), **14** no SELECT_CARD de alvo de ataque
(as 10 usuais + posição) e **18** no SELECT_SUM (`code(4) + info_location(10) +
sum_param(4)`). **Deduza o tamanho pelo comprimento da mensagem** em vez de
assumir — ele varia com o contexto, como a lista acima mostra.

> **O byte 10 só é "release" no SELECT_TRIBUTE.** Nas entradas de 14 bytes do
> SELECT_CARD o mesmo byte é a **posição** (deck = `0x8`, mão = `0xa`, campo
> aberto = `0x1`/`0x4`) — e ela nunca é zero. Ler os dois do mesmo jeito
> (`entry >= 11 ? d[p+10] : 1`, que foi o que `ParseSelectCards` fez até
> 14/08/2026) faz **toda** seleção de carta chegar ao `NpcBrain` parecendo um
> tributo, e num tributo ele sacrifica o mais FRACO. O sintoma é exatamente o
> da armadilha do começo desta seção: nenhum erro, nenhum log, só a jogada
> errada — o Summoner's Art buscava o Parrot Dragon (2000) em vez do Ryu-Ran
> (2200) enquanto o log dizia 2200, e as prioridades de busca do Toon World e
> do Cocoon nunca rodavam num duelo de verdade (o ramo do tributo vinha antes
> delas). Guarda de regressão: `--test-pegasus`.

**SELECT_UNSELECT_CARD (26):** o seletor incremental do core novo — é ele que o
tributo usa de fato. Escolhe-se UMA carta por vez e o motor repergunta.
Mensagem: `type(1) player(1) finishable(1) cancelable(1) min(4) max(4)` +
`count(4)`+entradas de **14 bytes** (selecionáveis) + `count(4)`+entradas (já
escolhidas, para desmarcar).
Resposta: **`[int32 1][int32 índice]`** — o primeiro campo tem que ser
**exatamente 1**; `0` ou `>1` devolve RETRY. `[int32 -1]` encerra/cancela.

> **Os MATERIAIS de uma Sincro chegam por aqui também** (`Synchro.Target`, em
> `proc_synchro.lua`, usa `Group.SelectUnselect`). Medido com o deck do Yusei: a
> lista só traz continuações VÁLIDAS (a carta já escolhida sai dela), a fase do
> tuner vem primeiro e nunca deixa encerrar, e o `finishable` liga assim que a
> soma fecha. **`-1` com nada escolhido CANCELA a invocação inteira** — por isso
> o NPC só manda `-1` com `finishable` (`NpcUnselect`, em `InteractiveDuel`).
> Até 09/12/2026 o host respondia a 26 do NPC sozinho, sempre a primeira carta.

**SELECT_SUM (23):** ritual. As cartas escolhidas têm de **somar exatamente** o
`acc` pedido (nível), descontando as obrigatórias. Precisa de subconjunto-soma,
não de escolha gulosa. Entrada da mensagem = 18 bytes (`code(4) +
info_location(10) + sum_param(4)`), e o `sum_param` é o nível que a carta soma.

Quem escolhe os tributos é o **jogador**: a pergunta vai para o front com o nível
de cada carta e um contador de "somados / alvo". Só resolvemos sozinho quando há
uma única combinação possível — aí perguntar seria uma etapa sem decisão.

**SELECT_BATTLECMD (10):** `type(1) player(1)` + lista de **ativáveis** (19 bytes,
igual ao idle) + lista de **atacantes** (**8 bytes**: `code(4) ctrl(1) loc(1)
seq(1) podeAtacarDireto(1)`) + **2 flags** (pode Main 2, pode End).
⚠️ Como a lista de ativáveis vem primeiro, **ativar é o comando 0 e ATACAR é o 1**
— o contrário do que a intuição sugere. Atacar com `0` dá RETRY silencioso.

Fluxo do ataque: `attack (índice<<16|1)` → o motor pede o **alvo** num
`SELECT_CARD (15)` (entradas de **14 bytes** aqui: as 10 usuais + posição) →
responde-se com o formato normal de seleção → o combate resolve.

**MSG_ATTACK (110):** atacante`{ctrl(1)loc(1)seq(4)pos(4)}` + alvo`{...}`. É a
**DECLARAÇÃO**, e não traz código nenhum — só as duas zonas. Quem sabe qual carta
está em cada uma é o modelo de campo do parser (`_board`), e é de lá que sai o
código do atacante para o gatilho da janela (`MarcaGatilhoDoAtaque`).
**MSG_BATTLE (111):** por lado, `loc(10) atk(4) def(4) destruido(1)` = 19 bytes.
Traz ATK/DEF dos dois e quem morreu — o motor já resolveu tudo, isto é só relato.
Dano, destruição e ida ao cemitério vêm de graça (MSG_DAMAGE + MSG_MOVE).

**A ETAPA DE DANO tem fronteiras, e elas são mensagens.** Três, de **1 byte**
cada, que ficaram anos sem tradução — o laço anda pelo tamanho declarado, então
mensagem sem `case` é pulada **em silêncio**:

| id | mensagem | o que é |
|---|---|---|
| 112 | `MSG_ATTACK_DISABLED` | o ataque foi **anulado** (Negate Attack, Waboku) |
| 113 | `MSG_DAMAGE_STEP_START` | abriu a Etapa de Dano |
| 114 | `MSG_DAMAGE_STEP_END` | fechou a Etapa de Dano |

A sequência abaixo é MEDIDA (`--probe-battle` e `--test-etapa-dano`), não
suposta — e é ela que dá ritmo à tela:

```
contra monstro virado:  110 attack → 113 → MSG_POS_CHANGE (o alvo ABRE)
                                   → 111 battle → 114
ataque direto:          110 attack → 113 → 111 battle → 91 damage → 114
ataque anulado:         110 attack → [SELECT_CHAIN] → 112, e nada mais
```

Três coisas que só aparecem quando se olha o buffer cru:

- **o alvo virado abre DENTRO da etapa de dano**, entre o 113 e o MSG_BATTLE.
  Não é detalhe de regra: é a única chance de a tela mostrar a carta antes do
  golpe;
- **o ataque DIRETO também manda MSG_BATTLE**, com o lado do defensor **zerado**.
  Quem desenhar o defensor só porque o evento chegou põe na tela um adversário de
  0 de ATK apanhando;
- entre o 113 e o MSG_BATTLE o core emite `MSG_HINT` com `HINT_EVENT` e os
  marcadores dos sub-passos (24, 40, 41, 42, 43, 44 — na ordem exata da etapa de
  dano oficial). Eles **não** são traduzidos: os números vêm do `strings.conf` do
  ygopro, que este projeto não tem, e batizá-los de cabeça seria inventar texto
  para a tela. As três mensagens acima já delimitam tudo o que a tela precisa.

**SELECT_CHAIN (16):** `type(1) player(1) speCount(1) forced(1) hintTiming(4)
hintOutro(4) count(4)` + entrada de **23 bytes**:
`code(4) ctrl(1) loc(1) seq(4) pos(4) description(8) flag(1)`.
Resposta `int32 -1` (não encadear).
⚠️ A `description` (offset **+14** da entrada) é a única coisa que diz **QUAL
efeito** da carta seria encadeado. Uma carta com dois efeitos é oferecida DUAS
vezes, com o mesmo `code` e a mesma arte: o Forgotten Temple of the Deep aparece
igual para "banir 1 peixe" (`str1`) e para "Invocar Especialmente o banido"
(`str2`), e sem ela o jogador ativa um achando que ativou o outro. Ela vem `0`
quando o efeito não tem texto próprio — o caso da ATIVAÇÃO de uma armadilha
comum (a Mirror Force sai com 8 bytes zerados, medido no `--probe-chain`), e aí
a tela não diz nada em vez de inventar. Quem traduz o número em frase é o
servidor (`DatabaseManager.TextoDoEfeito`, tabela `texts` do `cards.cdb`), e não
o navegador: o `cards.json` do `ygo-data` guarda `strings` **compactado**
(descarta as colunas vazias), e em 373 cartas do banco há buraco no meio — ali o
índice do motor apontaria para a descrição ERRADA, que é o defeito que este
campo existe para corrigir. Guarda de regressão: `--test-efeitos`.
⚠️ A janela lista **só as suas cartas ativáveis** — ela NÃO diz a que elas
responderiam. Quem sabe disso são as mensagens que vêm ANTES, no mesmo buffer:
**MSG_SUMMONING (60)** / **MSG_SPSUMMONING (62)** (invocação em andamento) e
**MSG_CHAINING (70)** (carta que acabou de ser ativada). As três começam igual —
`code(4)` + `loc_info`, cuja **primeira posição é o controlador** —, então
`code = int32 @ +1` e `controller = byte @ +5` valem para todas, sem depender do
resto do layout (que muda entre mensagens: veja o `seq` de 1 byte do MSG_POS_CHANGE).
`InteractiveDuel` guarda esse gatilho e o entrega em `Question.chainTrigger{Kind,Code,Player}`;
ele é limpo em MSG_SUMMONED (61), MSG_SPSUMMONED (63), MSG_CHAIN_END (74) e a cada
turno novo — gatilho velho é pior que gatilho nenhum, faria o NPC "negar a
invocação do turno passado".
O MSG_CHAINING também vira **evento de tela** (`{type:"chaining", code, controller}`):
é o ÚNICO ponto em que o motor diz "esta carta foi ativada" para qualquer ativação.
O `move` não serve de substituto — uma armadilha já baixada não troca de lugar ao
ser ativada, e um efeito de monstro em campo não move nada. Coberto por
`--test-chain` (a Mirror Force ativada tem de aparecer no evento, com `controller = 0`).
**SELECT_EFFECTYN (12):** `player(1) code(4) ctrl(1) loc(1) seq(4) pos(4)
description(8)` = 24 bytes com o `type`. A `description` (offset **+16**) é a
mesma do SELECT_CHAIN: qual efeito da carta está sendo oferecido.
**SELECT_POSITION (19):** resposta `int32 posição` (POS_FACEUP_ATTACK=0x1).
**MSG_MOVE (50):** `code(4)` + prev`{ctrl(1)loc(1)seq(4)pos(4)}` + curr`{...}` + reason(4)`.
**MSG_POS_CHANGE (53):** `code(4) ctrl(1) loc(1) seq(1) posAnterior(1) posAtual(1)`.
⚠️ O `seq` aqui tem **1 byte**, ao contrário do MSG_MOVE, onde tem 4. Mudança de
posição NÃO emite MSG_MOVE — sem tratar o 53, a carta vira no motor e não na tela.
Medido com `--probe-pos`.
**MSG_DRAW (90):** `player(1) count(4)` + por carta `code(4) status(4)` (bit 0x80000000=oculta).
**MSG_DAMAGE(91)/RECOVER(92)/PAY_LPCOST(100):** `player(1) amount(4)`. LP começa 8000.
**SELECT_OPTION (14):** `player(1) count(1)` + por opção **8 bytes** (`description`,
uint64). Resposta = `int32` com o índice (0-based) na lista oferecida.
⚠️ Eram **4** aqui, e o erro era silencioso do jeito mais caro: com UMA opção o
valor sai certo (a metade baixa vem primeiro, little-endian) e nada denuncia o
problema. Com duas, a lista lida vira `[metade baixa da 1ª, metade ALTA da 1ª]` —
a segunda opção **some**, e mesmo assim a contagem de botões na tela fecha. Foi
assim que a moeda do Mago do Tempo passou a mostrar "👑 Cara" + "Opção 2" em vez
de "Cara" + "Coroa". Medido pelo `len` da mensagem: **11** bytes para uma opção
(1+1+1+8), **19** para duas.

> **A descrição é de 64 bits porque o `aux.Stringid` deste core é
> `(indice & 0xfffff) | code << 20`** (`scripts/core/utility.lua`) — e não o
> `code * 16 + indice` dos cores antigos. O deslocamento de 20 bits joga
> qualquer id de carta real para fora dos 32. Isso é o que permite ao NPC
> escolher a opção pelo que ela SIGNIFICA: o Mausoléu do Imperador manda
> `0x4D2C3BD00001` ("pago 1000 por 1 tributo") e `…0002` ("2000 por 2"), e sem
> ler isso a resposta fixa "índice 0" invocaria sempre o corpo menor.

**MSG_TOSS_COIN (115):** `player(1) count(1) res(count bytes)` (1 = Cara / Heads, 0 = Coroa / Tails). Emitido em efeitos como o Mago do Tempo.
**MSG_TOSS_DICE (116):** `player(1) count(1) res(count bytes)` (resultados de 1 a 6).
**MSG_ANNOUNCE_NUMBER (143):** `player(1) count(1)` + por valor **8 bytes** (uint64).
Resposta = `int32` com o ÍNDICE do valor (o core o troca pelo número). Medido com a
Card Advance: len **43** para os valores 1..5. `AnnounceNumberRange` e `AnnounceLevel`
passam por aqui.
**MSG_ANNOUNCE_ATTRIB (141):** `player(1) count(1) disponiveis(4)` — a MÁSCARA dos
atributos aceitos (EARTH 0x1 … DIVINE 0x40). Medido com o Genex Ally Changer: len **7**,
`disponiveis=0x5f` (todos menos o DARK dele — o `AnnounceAnotherAttribute` do
utility.lua tira o atributo do grupo de alvos). Resposta = `int32` com a **MÁSCARA** dos
declarados — ⚠️ NÃO o índice, ao contrário da 143: com exatamente `count` bits, todos
dentro da oferecida, senão RETRY. A pergunta chega na ATIVAÇÃO (função de alvo), e o
MSG_CHAINING já chegou antes dela: quem pergunta é o último elo ativado
(`QuemPergunta`), não o `_resolvendo`. Coberto por `--test-genex-changer`.
**MSG_SORT_CHAIN (21):** a ordem de dois gatilhos do MESMO jogador que disparam
juntos (Toll + Toll Hike no mesmo ataque). Sem `case` ela caía em "não suportada"
e o duelo acabava ali, para o NPC e para quem joga. Hoje o `Advance` responde
sozinho com `{0xff}` ("a ordem do motor serve"), nos dois lados (17/12/2026).

**MSG_SORT_CARD (25):** `player(1) count(4)` + por carta **13 bytes**:
`code(4) ctrl(1) loc(4) seq(4)` — ⚠️ NÃO é o `loc_info` de 10 das outras perguntas
(loc em 4 bytes, sem posição). Medido: len **45** para 3 cartas. No topo do deck a
PRIMEIRA da lista é a de cima (seq 34/33/32 num deck de 35). Resposta = **1 byte por
carta**, na ordem da lista, com o LUGAR que ela vai ocupar (0 = em cima) — o
`tc[returns[i]] = select_cards[i]` do core. É a INVERSA da fila de cliques da tela:
mandar a fila crua é aceito e deixa o deck fora da ordem pedida, em silêncio. Lugar
repetido → RETRY. Coberto por `--test-card-advance`.
**MSG_CHAIN_SOLVING (72):** `ct(1)` — o elo que começou a resolver (1 = o primeiro
ativado). Com os códigos guardados no MSG_CHAINING (70), diz QUAL carta faz a
pergunta que chega no meio da resolução (o `askCode` de 143 e 25).
**MSG_ANNOUNCE_CARD (142):** `player(1) count(1) filtro(8×count)` — MEDIDO na Primite
Howl: len 19, filtro `[0x10, 0x4000010200000000]` = `{TYPE_NORMAL, OPCODE_ISTYPE}`. O
filtro é a pilha RPN que o script passou ao `Duel.AnnounceCard`; cada item tem 8 bytes
porque os OPCODE_* passam de 32 bits. Resposta: o CÓDIGO da carta declarada (int32);
fora do filtro, RETRY. O host avalia o filtro sobre o cards.cdb (`DeclararCarta.cs`) e
manda à tela só os códigos aceitos. Coberto por `--test-primite-howl` (18/12/2026).
**Declaração 140 (raça):** ainda sem tradução (a 141, atributo, ganhou a dela em
07/12/2026 — acima; a 142, carta, em 18/12/2026). Até 13/09/2026
caíam FORA da faixa do "não suportada" (10..30) e o duelo morria em RETRY no
`[guard]`, sem aviso; hoje aparecem na faixa da tela. O 30 (CONFIRM_DECKTOP) é aviso
e saiu da faixa.
NEW_TURN=40, NEW_PHASE=41 (int16), SUMMONING=60, SUMMONED=61.

**Constantes (`.../YGODemo/script/constant.lua`):** LOCATION_MZONE=0x4, SZONE=0x8,
HAND=0x2, GRAVE=0x10, FZONE=0x100; POS_FACEUP_ATTACK=0x1, FACEDOWN_DEFENSE=0x8;
PHASE_MAIN1=0x4, BATTLE=0x80, END=0x200.

### Descobertas-chave (não óbvias, custaram caro)
1. **Efeitos só funcionam se pré-carregar `constant.lua` e `utility.lua`** — a DLL
   NÃO os pede pelo callback; sem eles `aux`/constantes ficam nil e os efeitos das
   cartas falham ao se registrar (a carta fica só *setável*, nunca *ativável*).
2. **O ocgcore não embaralha o deck** — a seed não muda a mão. Embaralhamos nós.
3. **RNG usa 4 seeds** (seed0..3) — derivadas via splitmix64.
4. **Deck de teste precisa de monstros Nv≤4** (Nv5+ exige tributo → nada invocável
   no turno 1). Vanilla Nv4: Battle Ox 5053103, Mystical Elf 15025844, La Jinn 97590747.

## 5. O que FUNCIONA (validado)

- Criar duelo com o deck do jogador, **mão aleatória** por partida.
- **Invocar** monstro (clicar carta → Invocar → escolher zona), regra "1 summon/turno"
  aplicada pelo motor.
- **Setar** monstro (deita, horizontal) e magia/armadilha (em pé, vertical).
- **Utilizar** magia da mão quando a condição está OK (o motor decide) → resolve o
  efeito. Ex.: **Pot of Greed compra 2**, **Tremendous Fire tira 1000/500 de LP**.
- **Zona de campo**, **cemitério** (pilha clicável mostrando as cartas).
- **LP** dos dois lados (8000 → atualiza no dano; log diz quem venceu).
- **Turnos rodam sem travar** (NO_HAND_LIMIT evita o descarte por limite de mão).
- **Parse correto do turno 3+** (bug do reposition 7-byte corrigido).
- Erros de JS agora aparecem numa barra vermelha (não trava mais em silêncio).

## 6. O que FALTA / bugs conhecidos (prioridade)

1. **Replicar a batalha para o NPC** — hoje ele invoca e defende, mas nunca ataca.
   A decisão vai no `NpcBrain`, na mesma forma das outras regras.
2. **Tela de vitória** — falta achar o id do `MSG_WIN`; hoje o fim é detectado
   pelo status END e o vencedor é inferido pelos LP.
3. **`SELECT_YESNO/EFFECTYN/OPTION` (12/13/14)** — hoje "não suportado"; quando
   aparecer (efeitos opcionais), tratar.
4. **Ativar magia/armadilha JÁ SETADA no campo** (hoje só ativa da mão).
5. **Cartas customizadas do usuário** (Kuriboh etc.) — precisam de Lua manual
   (Estágio 2, ver `continue.md`); as cartas da **Lista 1** são reais e já funcionam.

### Resolvido (era o item 2 e 3 desta lista)

**Invocação por TRIBUTO e RITUAL funcionam.** O bloqueio era o formato de resposta
da seleção de cartas, agora decifrado (seção 4) a partir da fonte do ocgcore em vez
de tentativa e erro. Com isso vieram juntos o descarte por limite de mão e a base
para cartas com alvo — todos usam o mesmo `parse_response_cards`.

Teste de aceitação: `duel-server.exe --test-summons` (6 checagens; joga de verdade
pelo `InteractiveDuel`, confirma que os tributos vão ao cemitério e que o monstro
entra em campo). As sondas `--probe-tribute` e `--brute-tribute` ficaram no
repositório para quando aparecer a próxima mensagem desconhecida.

> Lição: **força bruta contra biblioteca nativa não presta.** Depois de ~785
> respostas malformadas o ocgcore estourou com SEHException — ou seja, o estado
> dele já estava corrompido e os RETRYs anteriores não eram confiáveis. Ler a
> fonte resolveu em duas consultas o que a busca não resolveria nunca.

## 6.1. Onde os decks moram (mudou)

Decks agora são **arquivos `.ydk` em `decks/`**, versionados no git — não mais
localStorage. `decks/npc/<npcId>/*.ydk` para os adversários, `decks/player/*.ydk`
para os seus. Metadados nossos (nome, npc, carta que dropa) vão em comentários
`#chave valor`, que qualquer parser de `.ydk` ignora — o arquivo segue válido no
EDOPro.

A gravação é feita pelo servidor de desenvolvimento (`/__decks/save`, só
localhost, só `.ydk` dentro de `decks/`). Sem ele no ar, o Deck Builder baixa o
arquivo para você mover na mão. `web/js/projectdecks.js` é a camada cliente;
`web/js/npcs.js` hidrata um cache em memória com `loadNpcDecks()` no boot, para
os consumidores seguirem síncronos.

No `localStorage` restaram só preferências locais: qual deck de cada NPC está
ativo, e os decks do jogador em edição. Decks antigos que ficaram presos no
navegador aparecem na página de NPCs com um botão **"migrar para o projeto"**.

## 7. Onde mexer

- Novo tipo de pergunta do motor não tratado → aparece como "unsupported" no front.
  Rode `duel-server.exe --selfplay` (ou adicione o tipo ao dump em `SelfPlay.cs`),
  ache o formato de resposta, e trate em `InteractiveDuel.Parse()` + `Advance()`.
- A Lista 1 (pool jogável) está em `web/js/lista1.js`. Todas são cartas reais com
  script no ocgcore — funcionam sem Lua custom.

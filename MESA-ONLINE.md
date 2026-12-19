# Mesa do Mestre online: o desenho

> O pedido (14/12/2026): levar a Mesa do Mestre (`tools/prototipo-mesa.html`)
> para dentro do jogo, **online**: *"as informações têm que ser salvas e
> scriptadas para evitar manipulação"*. A entrada na home aparece para todo
> mundo já na primeira versão.
>
> **O público é o celular pela URL** (o modo Jogar no Servidor: front no GitHub
> Pages + Supabase; a arena no Render para o motor). O `.exe` agora é
> praticamente só do dono: este desenho não gasta nada com paridade com o Game
> Local, e só cita o `.exe` onde algo quebraria lá. O layout de celular
> (412x915) do protótipo já está aprovado.
>
> **Estado: M0 ESCRITA (15/12/2026), nada aplicado.** O módulo de regras, os
> testes, as ferramentas, a migration 0065/0066, a Edge Function e o conferidor
> existem (ver "[M0]" logo abaixo); a migration não foi aplicada e a Edge não foi
> publicada. Os números do jogo citados são os do protótipo em 14/12/2026, e os
> do mapa foram **medidos** rodando o gerador do protótipo (§3.1).

## [M0] O que a implementação obrigou a mudar (15/12/2026)

Onde o texto abaixo diz outra coisa, vale esta lista.

- **Onde está cada peça.** Regras: `web/js/mesa/batalha.js` e `luta.js` (com
  `novaLuta`, `podeDe`, `aplicar`, `tipoDoInimigo`); testes:
  `web/js/mesa/luta.test.mjs` e `conferidor.test.mjs` (`npm run mesa:test`).
  O protótipo e o `mapa-batalha.html` leem `tools/prototipo-mesa-batalha.js`, que
  agora é **GERADO** do módulo por `node tools/mesa-classico.mjs` (file:// não
  importa ESM); a demo (`montar-demo-mesa.mjs`) embrulha o módulo na hora. A tela
  de luta do protótipo chama `aplicar()` e só anima os `turnos` (cada um traz a
  foto dos dois lados em `depois`).
- **`CFG_DO_PROTOTIPO`** (em `batalha.js`): a vida por nível, a poção e as
  raridades para o protótipo offline. Online a verdade é `conteudo/mesa`; o
  `mesa:check` AVISA quando os dois divergem. O UR ficou `nv_max: 12` (o
  protótipo não tinha teto) e `atk_min: 0` não confere ATK (o "?" é -2).
- **O gerador NÃO virou `web/js/mesa/tabuleiro.js`** (D5). Ele continua no
  protótipo, e `tools/mesa-autoria.mjs` o executa de lá, sem cópia. `--exportar`
  grava os mapas em `tools/mesa-autoria/bosque-1.sql` (SEGREDO, no `.gitignore`:
  o repositório é público) e a `0066_mesa_monstros.sql`. A ferramenta refaz a
  tabela do §3.1, idêntica.
- **O hash do mapa** é o mesmo nos dois lados: `larg:alt:inicio:saida:` + o texto
  do jsonb das casas (`mesa_hash_mapa` no banco, `hashDoMapa` na ferramenta;
  conferido igual). O gatilho de `mesa_mapas` valida e CALCULA o hash, então o
  insert direto do SQL Editor também é validado. O conferidor lê só os hashes,
  por `mesa_mapas_hashes()` (pública, sem casa nenhuma).
- **`conteudo/mesa-monstros`** é `{monstros: [[id, nome, raca, attr, nv, atk,
  def]…], sorteaveis: [ids]}`: só os Normais entram no sorteio (como no
  protótipo); os do bosque e os chefes têm stats para lutar.
- **`conteudo/mesa`**: o baú dá `pocao` 60 / `vigor` 40 (D7); `morte.premio_carregar`
  (`{item: 'vigor', n: 1}`, D2) no lugar de `premio_resgate_fichas`; `lutas_por_hora`;
  as 8 sortes viraram dado (`efeito`: revela, recua, vida, fichas, stamina,
  bencao, item).
- **Tabela nova `mesa_resgates`** (quem resgatou quem, nos dois modos): os
  limites de D3 e o vigor de D2 valem na hora de PEGAR o corpo, antes de existir
  um `fim` em `mesa_corpos`.
- **D2 na prática**: o vigor sai quando o corpo é PEGO (cada pegada conta nos
  limites de D3, e um corpo se pega no máximo 3 vezes).
- **RPCs**: os parâmetros são `int` (não `smallint`), para chamar do SQL sem
  cast. `mesa_beber_pocao(p_seq, p_item default 'pocao')` também bebe o `vigor`.
  O `duelos_abrir` do desenho virou `duelos_antes_de_abrir(uid)`: só o "abandona
  o aberto + 60 por hora", que `iniciar_duelo` passou a chamar (substituição de
  texto); o `insert` continua em cada um.
- **A Edge `mesa-luta`**: `[]` numa luta já aberta só devolve a porta, sem gravar;
  recusa do módulo é HTTP 422 sem gravar nada; `GET` devolve `{regras_versao,
  protocolo}` (o conferidor). O deploy é com `--no-verify-jwt`: o JWT é conferido
  dentro da função, no Auth. O workflow de deploy (§2.4) NÃO foi feito.
- **Fora da M0 escrita** (fica para a próxima rodada): o campo `evento` no editor
  de NPCs e o filtro único das listas, a página da Mesa no admin, o workflow.

## [M1] A tela ligada ao servidor (15/12/2026)

- **`web/mesa.html` nasceu de `tools/prototipo-mesa.html`** (cópia com os trechos
  "de mentira" trocados por pedidos ao servidor). Daqui em diante os dois andam
  separados: o protótipo continua sendo a BANCADA (a oficina do chão, a vitrine
  das vitórias, as músicas, `#batalha`), e o que se aprova lá vem para cá à mão.
  O gerador e as sementes dos mapas NÃO vieram: ficam em `tools/`.
- **`web/js/mesa/servidor.js`** é o único caminho da tela até o banco: um
  `rpc/mesa_*` por ação, com o `seq`, e a luta na Edge `mesa-luta`. A falha de
  rede repete UMA vez o mesmo pedido (o `seq` não deixa valer duas). `MOTIVOS`
  traduz cada recusa do banco numa frase do Mestre.
- **O relevo (0068)**: `mesa_estado_de` manda o TERRENO de todas as casas
  (`area.relevo`), para o bosque ser pintado inteiro como no protótipo. O que
  tem em cada casa continua só nas vistas. **Troca consciente:** quem lê a rede
  vê o labirinto (onde é mata, água e trilha), não o que tem nele nem onde fica
  a saída. Sem a 0068, o que não se viu é desenhado como mata.
- **As peças**: a casa que o servidor acaba de contar ganha as peças na hora
  (`trocarPecas`); os outros jogadores e os corpos são refeitos a cada estado
  (`montarOutros`), e a cada 30 s a tela pergunta quem está por aqui
  (`mesa_outros`). O apelido entra por `textContent`.
- **O chefe**: `mesa_chefe_iniciar` → `duel.html?npc=<chefe>&duelo=<id>&meu=<deck
  do evento>&volta=mesa`. O `duel.html` pula `iniciar_duelo`, lê o deck do evento
  dos decks do NPC `mesa_decks`, só roda NA ARENA (no `.exe` ele avisa), e no
  fim a única saída é voltar para a mesa. O "Iniciando batalha" virou popup com
  "Cancelar e tentar mais tarde", para todo duelo na arena.
- **O admin**: o editor de NPCs tem "Evento" e "Lugar no evento" (`mesa_chefe_1`
  a 10 e `mesa_decks`): o nome é livre, o id é o lugar. `npcsDoJogo()`
  (`npcs.js`) tira os de evento da Trilha, do Adversário, da Cidade, do
  ordenar e da lista de campanhas.
- **A home** tem a faixa do evento (a opção A da bancada), para todo mundo.
- **Os arquivos** da tela em `web/mesa/`: os 4 tiles da Clareira, o dado e os
  ambientes, e a música; os efeitos de luta são os de `web/sons/`.
- **Fora da M1**: a página de configuração da Mesa no admin (§8.4; até lá, SQL
  Editor) e o workflow de deploy da Edge.
- **Só a luta de dados no ar (0070)**: o duelo do chefe e o baú grande ficam
  desligados por chave (`chefe_duelo.ligado`, `decks_evento.ligado`); os decks do
  evento vão ser outros, baseados no Game Master.
- **A segunda rodada (0071, o dono aprovou a prévia `#premios` do protótipo)**:
  - **eventos ao andar**: 12% em casa vazia, só na primeira vez que se pisa nela
    (a casa fica limpa); os 10 da lista estão em `conteudo/mesa.eventos`;
  - **um motor de efeitos só** (`mesa_efeito`), usado pela sorte das casas e pelos
    eventos: vida, fichas, stamina, névoa, recuar, item, bênção, e os novos dado do
    Mestre, pegadas e emboscada (uma luta na casa vazia, com DP de primeira vez);
  - na tela, todo evento tem o balão do Mestre, um efeito e o popup, e o HUD só
    muda no meio do efeito (`contarEvento`); SEM SOM por enquanto, menos o dado;
  - **o prêmio da vitória** é a placa (a opção A);
  - **sortear de novo, uma vez** (`mesa_resortear`), só antes do primeiro passo;
  - **o reset de 15/12/2026**: as campanhas abertas acabaram com `motivo_fim =
    'reset'` (nada apagado, D8), e `mesa_comecar` ignora essas ao decidir se é
    "campanha nova em breve".
- **Os monstros renascem (0074)**: uma hora depois da última vitória na casa
  (`renasce_min`), contada por `mesa_lutas.fechada_em`; só o monstro comum (o
  mímico e os baús, não). Cada vitória paga (`luta:<id>` no extrato), 5 DP.
- **As ondas (0075)**: o evento "Emboscada em ondas", de 2 a 5 monstros da área na
  MESMA luta, 20 DP cada. A fila mora em `mesa_lutas.inicio.ondas`; a vitória com
  gente na fila não fecha a luta (`mesa_luta_gravar` → `mesa_proxima_onda`), e a
  Edge abre a próxima com o `[]` de sempre: nem as regras nem a Edge mudaram. Fugir
  custa 4 de vigor e 3 casas para trás (`mesa_recuar`, pelo caminho já visto). Na
  tela, a abertura mostra a ARTE dos monstros (nunca a carta inteira, pedido do
  dono), e a luta tem a faixa "Ondas · N de M" e o aviso "Lá vem mais um!".
- **O deck base (0084, 18/12/2026)**: toda campanha tem o mesmo, com as 23 cartas que o
  dono definiu (apoio a Monstro Normal) mais **3 cópias do Game Master** da conta. Mora
  em `decks_npc` como `mesa_decks`/`base` (edita no Deck Builder); as 3 cópias não estão
  no .ydk, quem as põe é `mesa_ydk_do_deck`, lida pela tela (`campanha.deck`) e pela
  arena. As cartas que o jogador vai achar pelo bosque o dono ainda vai definir. O duelo
  do chefe continua desligado.
- **Deck inválido expulsa (18/12/2026)**: abaixo de 40 cartas o deck do bosque está
  inválido (`deckVale`, `web/mesa.html`). O botão Deck da barra de baixo mostra isso, e
  quem pisa na casa do chefe ouve a ameaça dele, é empurrado uma casa para trás
  (`mesa_chefe_recuar`) e ouve o Mestre mandar explorar atrás de suportes. Ao LIGAR o
  duelo do chefe, `mesa_chefe_iniciar` ainda precisa recusar deck com menos de 40: hoje só
  a tela confere, e quem barra é a chave desligada. Prévia: `node tools/demo-mesa-deck.mjs`.
- **A fogueira devolve stamina (0087, 19/12/2026)**: pisar nela enche a vida e dá mais 1
  de stamina, até o máximo (`stamina.fogueira` em conteudo/mesa). A resposta da casa traz
  `stamina` (o que entrou), e é dela que a tela tira o "+1". O descanso (`descansar`, em
  `web/mesa.html`) segura o estado novo até as brasas chegarem nos medidores. Prévia:
  `node tools/demo-mesa-deck.mjs`, `#fogueira`.
- **A Moldura e o chefe nos dados (0088, 19/12/2026)**:
  - **a Moldura** (`itens.moldura`) é rara: quem vence uma luta pode gastar uma e desenhar o
    inimigo, e 1 cópia dele entra no deck da campanha (`mesa_campanhas.desenhos`), até 3 por
    carta. Só logo depois da vitória: `a_desenhar` guarda quem caiu, e o próximo passo no mapa
    apaga. Quem gasta e põe é `mesa_desenhar`; quem soma ao deck é `mesa_ydk_do_deck`, a mesma
    conta da tela e da arena. Sai de um lugar só: 1 garantida ao vencer o chefe da área
    (`moldura.chefe` em conteudo/mesa), nos dados ou no duelo (`mesa_chefe_caiu`). A tela só fala
    da Moldura para quem já teve uma;
  - **o chefe nos dados** está pronto e DESLIGADO (o dono ainda não quer liberar): com
    `chefe_dados.ligado` falso ele segue empurrando, e `mesa_chefe_dados` recusa. Para abrir, é só
    essa chave; `chefe_dados.areas` diz qual chefe é de cada área. Os golpes moram em
    `web/js/mesa/chefes.js` (couraça, Golpe do Rei, Fúria), dentro das regras que a Edge
    `mesa-luta` roda: mudou um número ali, `node tools/mesa-classico.mjs` e deploy de novo. Com ele
    ligado, o deck de 40 cartas deixa de ser a porta daquela área;
  - **o equilíbrio** (1.500 lutas simuladas por caso, Game Master de nível 4): só atacando 0%;
    jogando bem, 17% com 1 poção, 51% com 3, 73% com 5. Serpente Marinha (2%) e Peixe (20%)
    ficam para trás: rever antes de ligar;
  - perder para ele é a regra de morte (§6), mas o corpo fica na casa de FORA: na do chefe, quem
    viesse resgatar seria empurrado. Prévia com ele ligado: `node tools/demo-mesa-deck.mjs`.
- **Os nomes são SLUG (0069)**: os NPCs do evento são `mesa_chefe_1` a
  `mesa_chefe_10` e `mesa_decks`, e o nível do deck do evento vai com sublinhado
  (`insetos_2`, que é o que o Deck Builder grava para "Insetos 2"). A primeira
  versão usava hífen, e o caminho do deck de NPC (`npcDeckPath`, que passa tudo
  por `slugify`) gravava o deck do primeiro chefe noutro nome. Este documento foi
  corrigido inteiro para o sublinhado.

## O que mudou nesta revisão (14/12/2026, decisões do dono; e em 15/12 as últimas: ver §12)

As decisões do dono valem mais que as recomendações da primeira versão. No
texto, o que mudou está marcado com **[rev.]**.

1. **Campanha nova fica "[em breve]"** (desligada). A primeira campanha da conta
   começa sozinha, com o sorteio, e não existe recomeçar nem sortear de novo.
   (Substitui a antiga D2.)
2. **Morte e resgate**, mecânica nova e social, no lugar da queda do protótipo
   (voltar à fogueira): quem cai fica CAÍDO na casa, e o corpo aparece para os
   outros. Ele volta se outro jogador gastar um REVIVER nele, se outro jogador
   CARREGAR o corpo até uma **fogueira** (o ponto de controle, decidido) ou,
   sem ajuda, depois de 1 DIA, com 1 de vida (§6).
3. **Itens, stamina e recursos escassos.** O loot é PROVISÓRIO, configurável no
   banco sem migration (§9.3). A stamina já vai ligada, com números escassos
   (§9.2).
4. **Vencer um inimigo dá 25 DP na conta**, pelo escritor único da carteira,
   com o livro-razão impedindo pagar a mesma casa duas vezes (§9.1).
5. **O chefe é um duelo de Yu-Gi-Oh de verdade**, pela arena, já na primeira
   versão que vai ao ar (§7). O antigo M3 entrou na M1.
6. **O admin cria os NPCs do evento e monta os decks do evento** reaproveitando
   o editor de NPCs, os decks de NPC e o Deck Builder (§8).
7. **Deck do evento só no evento**, com a trava no servidor (§8.3).
8. O alvo é o celular pela URL (já estava).

Saíram da lista de decisões em aberto: a política de campanha nova (1), o prêmio
do chefe (agora é a configuração do NPC, §7.4), o chefe simulado (5) e o ponto
de controle (a fogueira).

## Resumo (as decisões que mandam) [rev.]

1. **O cliente não decide nada que valha alguma coisa.** Dado, sorteio, dano,
   prêmio, o que tem em cada casa, a stamina, o relógio, quem caiu e quem
   resgatou são todos do servidor. A tela desenha e anima o que ele devolveu.
2. **Mapa, campanha, morte, resgate e carteira moram no BANCO** (RPCs
   `security definer` em plpgsql, como toda a economia do jogo hoje).
3. **A luta contra monstros roda numa Edge Function (`mesa-luta`)**, com o
   **mesmo módulo de regras** que o protótipo e o simulador usam (decisão D1,
   ainda aberta).
4. **O chefe é duelo de verdade na arena**, montado pelo banco
   (`arena_montar_duelo` ganha o caminho da Mesa). O C# da arena não muda. A
   vitória é provada pela arena, e o prêmio sai pelo `premiar_vitoria` de
   sempre, com o que o admin configurou no NPC do chefe.
5. **Os NPCs e os decks do evento reaproveitam o que existe**: o editor de NPCs
   com um campo novo `evento: 'mesa'`, e os decks pelo Deck Builder, como decks
   de NPC. Nada de tabela de deck nova.
6. **Deck do evento nunca vira deck do jogador**: ele mora em `decks_npc`, não
   em `decks_jogador`, e as cartas dele nunca entram na Coleção. Por isso
   nenhuma outra tela o enxerga, e o único lugar que o aceita é o duelo do chefe.
7. **Morte e resgate**: o corpo é uma linha em `mesa_corpos`. Quem acorda em 1
   dia é calculado na leitura, sem `cron`. O corpo carregado nunca teletransporta
   o caído: ou ele chega a uma fogueira que o caído já viu, ou volta para onde
   caiu.
8. **25 DP por inimigo**, por um livro-razão (`mesa_extrato`) cuja chave é por
   CONTA e por casa da edição, não por campanha. Ligar a campanha nova um dia
   não reabre a fazenda. O evento inteiro paga no máximo **4.450 DP** por conta
   (178 inimigos medidos).
9. **Uma sequência (`seq`) por campanha** em toda chamada que muda algo: o
   reenvio do 4G devolve a mesma resposta, e chamada fora de ordem volta com o
   estado atual.
10. **Os mapas viram DADO** com semente secreta, numa tabela que a API não lê; a
    névoa é aplicada no servidor.
11. **A primeira versão jogável (M1)** leva tudo isso junto: campanha
    automática, mapa, lutas, os 25 DP, a morte e o resgate, e o chefe-duelo.
    Depende de a arena estar no ar no Render (§11).

---

## 0. O protótipo hoje, e quem passa a decidir cada coisa [rev.]

Tudo abaixo é decidido no navegador e salvo em `localStorage`
(`mesa-prototipo:bosque-grande`). Online, cada linha muda de dono:

| decisão | onde está no protótipo | quem decide online |
|---|---|---|
| sorteio do Game Master | `abrirSorteio` → `sortearRaridade` + `Math.random` (≈ linha 4321) | banco, uma vez por conta, em `mesa_comecar` |
| o mapa de cada área | `gerarTabuleiro(A, a)` com `semente(a * 31337 + 7)` (linha 1063) | dado publicado em `mesa_mapas` |
| andar, vizinha, névoa | `tocarCasa`, `vizinhas`, `revelar`, `visto` | banco (`mesa_andar`) |
| stamina e recarga | `recarregar()` com `Date.now()` do aparelho | banco, com o `now()` dele |
| baú, sorte, mímico, fogueira, pergaminho, chave, baú grande | `chegar()`, `bau()`, `sorte()`, `bauDeck()` | banco, na mesma transação do passo |
| cada jogada da luta | `jogada(de, em, tipo, d6)` (linha 2777) | Edge Function, com o mesmo módulo |
| o que o inimigo vai fazer | `plano(l, antes, sorte = Math.random)` | Edge Function |
| a ORDEM do turno, defender + poção, atordoado, Volta da cova | **na tela**: `minhaVez`, `vezDele`, `meuTurno`, `acabou` dentro de `lutar()` (linhas 3079–3180) | Edge Function, depois de sair da tela para o módulo |
| prêmio da luta | `vitoria()`: fichas e carta com 25% | banco: **25 DP** na conta e fichas da campanha |
| vida zerada | `cair()`: volta à fogueira (`regras.queda`) | **[rev.]** banco: o jogador fica CAÍDO (§6) |
| fugir | botão Fugir (−2 de stamina, volta uma casa) | banco |
| chefe | `chefe()` + `simular()`, chance pela força do deck | **[rev.]** duelo de verdade na arena (§7) |
| Troca de fichas | `TROCA` (poção, recarga, pacote, DP, ícone) | banco, só itens da campanha |
| outros jogadores | inventados em `OUTROS` | banco, do progresso real, com os corpos |

> **O que erra calado aqui:** a regra da luta não mora só em "a batalha: as
> regras". Uma parte está escondida na TELA: defender e poção cabem na mesma vez
> (`meuTurno`), o atordoado perde a vez (`minhaVez`/`vezDele`), o inimigo que
> planejou magia e perdeu a energia para o Dreno ataca no lugar (`vezDele`,
> linha 3115), e a poção cura 8 (o clique de `[data-m=pocao]`). Se só o bloco
> das regras for para o servidor, essas quatro ficam no navegador, e a luta
> online parece certa até alguém mexer numa delas. **Tudo isso vai para o
> módulo**, numa função `aplicar(estado, comandos, rng)`.

---

## 1. Onde cada coisa mora [rev.]

| peça | mora em | por quê |
|---|---|---|
| campanha, sorteio, mapa, névoa, andar, casas, stamina, Troca, outros jogadores | **banco**: tabelas `mesa_*` + RPCs `security definer` | dado e regra simples que encostam na carteira e precisam da mesma transação. É como a economia do jogo já funciona (`abrir_pacote`, `premiar_vitoria`) |
| **morte e resgate** [rev.] | **banco** (`mesa_corpos`) | envolve DUAS campanhas (quem caiu e quem ajuda) numa transação, com trava de linha nas duas |
| prêmios que entram na conta (os 25 DP) | **banco**, por `mesa_creditar` e o livro-razão `mesa_extrato` | uma implementação da economia, e um pagamento por casa |
| as regras da luta contra monstros | **Edge Function `mesa-luta`**, com o módulo `web/js/mesa/luta.js` | a parte rica e ainda em balanceamento; roda em JS, a mesma fonte do simulador e dos testes (§2, D1) |
| **o chefe** [rev.] | **arena** (duel-server no Render), montada e paga pelo banco | só ali existe o motor, e só a arena prova a vitória (`arena_encerrar_duelo`) |
| **NPCs do chefe e decks do evento** [rev.] | `conteudo/npcs` + `decks_npc` + `npc-drops`, os de sempre | reaproveitar os editores que o admin já usa (§8) |
| números que o banco também usa (vida por nível, poção, sorteio, loot, stamina, morte, DP) | **`conteudo/mesa`** (leitura pública, escrita só admin) | o banco lê; a Edge recebe dentro do estado da luta. O "5 por nível" escrito no SQL e no JS seriam duas verdades |
| números que só a luta usa (dados por ATK/DEF, energia, magia, vantagem, recarga, círculos, habilidades) | **o módulo** (`web/js/mesa/batalha.js`, sucessor de `prototipo-mesa-batalha.js`) | conversam com o código das habilidades e mudam junto com ele, no mesmo commit |
| desenhar, animar, a porta | **cliente** | a tela recebe pronto o que pode ser tocado (`pode`, `vizinhas`, `acoes_no_corpo`) |

### O que o cliente NUNCA decide

- nenhum número de dado, nem a ordem dos dados;
- o monstro sorteado, nem a hora do sorteio (não existe sortear de novo);
- o que tem numa casa que ele ainda não viu, nem o terreno dela;
- se uma casa é vizinha, livre ou selada (ele mostra; quem aceita é o banco);
- a stamina, o tempo que passou, a vida, as fichas, os itens;
- o que o inimigo vai fazer, o dano, a cura, quem caiu;
- **[rev.]** quando o caído acorda, se o resgate vale, onde o caído levanta;
- **[rev.]** qual deck o chefe aceita e quem venceu o duelo (é a arena);
- quem são os outros jogadores, onde eles estão e onde estão os corpos.

**A porta continua existindo** (o vizinho aceso, o botão apagado), para não
prometer o que o servidor vai recusar. Só que ela não é recalculada no
navegador: vem pronta na resposta, então a porta e a fechadura não podem
discordar.

> **No `.exe`:** andar e lutar funcionam igual, porque ele fala com o mesmo
> Supabase e a mesma Edge. **O chefe não**: no `.exe` o duelo roda no motor
> local, e o banco recusa desfecho de duelo da Mesa que não venha da arena
> (§8.3). Para o dono isso significa que o chefe só se testa pela URL.

---

## 2. A decisão central: onde rodam as regras da luta (D1, ainda aberta)

*(Sem mudança de fundo nesta revisão. A morte agora acontece no banco, quando a
Edge reporta `derrota`.)*

### 2.1 Por que o servidor tem de calcular cada jogada

Duas ideias baratas não fecham:

- **"o cliente calcula, o servidor confere no fim"**: o cliente precisaria da
  semente do dado. Com ela, simula Atacar, Magia e Habilidade antes de tocar e
  escolhe sempre o ramo bom. Nem aparece no log: toda jogada é legal.
- **"o servidor manda os dados, o cliente aplica"**: o cliente pode mentir
  sobre o efeito, e para conferir o servidor precisa das regras do mesmo jeito.

Então o futuro do dado fica secreto, e **cada comando é uma ida ao servidor**.

### 2.2 As opções

Conferido no projeto em 14/12/2026: **não há nenhuma Edge Function** no
repositório (`supabase/` só tem `migrations/`); **não há CLI do Supabase**
configurado (as migrations são coladas à mão no SQL Editor,
`supabase/README.md`), e o `apply_migration` pelo MCP é barrado no auto mode. O
banco é Postgres 17, e a lista de extensões disponíveis **não tem `plv8`**
(que rodaria o mesmo JS dentro do banco). Tem `pgcrypto` instalado (dado seguro
em SQL), e `pgtap` e `pg_cron` disponíveis, mas não instalados.

| critério | **plpgsql** (RPC) | **Edge Function** com o módulo compartilhado | **duel-server C#** (arena) |
|---|---|---|---|
| fonte única das regras | reescrita em SQL; o JS do protótipo e do simulador vira uma 2ª cópia | **o mesmo arquivo** roda na Edge, nos testes em Node, no protótipo e no simulador | 3ª linguagem |
| custo de fazer | alto: 21 habilidades, 14 estados e a ordem do turno em plpgsql (~700 linhas), testados por `DO … raise exception` ou pgTAP (que o projeto não usa) | médio: o módulo já é puro (o dado chega por parâmetro, a jogada devolve `passos`); falta tirar a ordem do turno da tela, escrever a função (~150 linhas) e o deploy | alto, e preso ao Render |
| infra nova | nenhuma | Edge Functions, mais um deploy (pela Action, §2.4) | nenhuma, mas ela dorme |
| latência por jogada no celular | 1 ida e volta | 1 ida e volta + 2 chamadas Edge→banco (poucos ms, se a função rodar na região do banco: **a conferir**) + partida a frio ocasional | ~1 min se dormiu; depois, ~130 ms até Virginia |
| atomicidade | total | otimista: lê com `seq`, grava exigindo o mesmo `seq` | otimista |
| como diverge | alguém mexe no protótipo achando que mexeu no jogo | deploy esquecido: fechado pela Action no mesmo push, com `regras_versao` gravada em cada luta | nenhum ganho |

### 2.3 A recomendação: Edge Function só para a luta

A regra para separar é uma frase: **o que usa as regras da luta roda na Edge
com o módulo; o que usa o mapa, os corpos e a carteira roda no banco.**

- **O módulo é a fonte.** `prototipo-mesa-batalha.js` e o bloco "a batalha: as
  regras" viram ESM em `web/js/mesa/`:
  - `batalha.js`: TIPOS, ATRIBUTOS, PARENTE, `dadosDe`, `recargaDe`, a energia,
    o custo da magia e a vantagem. Sai dele o que o banco também usa
    (RARIDADES, a vida por nível, a cura da poção), que vai para `conteudo/mesa`
    e chega ao módulo pelo `cfg` do estado da luta;
  - `luta.js`: `lutador`, `comecaTurno`, `levanta`, `motivos`, `rolagem`,
    `HABILIDADE`, `jogada`, `plano`, e o que hoje está na tela, na função
    **`aplicar(estado, comandos, rng)`**. Ela devolve `{estado, turnos, pode,
    desfecho}`;
  - `rng` é **sempre** injetado. Nenhum `Math.random` dentro do módulo: sai o
    default de `plano(…, sorte = Math.random)`.
- **O cliente só anima.** No protótipo, `faz()` já chama `jogada()` uma vez e
  anima os `passos`. Online, `jogada()` vira `await servidor.jogar(comandos)`.
- **O protótipo e o `mapa-batalha.html` importam o mesmo módulo** (M0): o que o
  dono balanceia é o que roda no servidor.
- **O banco continua dono da economia e da morte.** A Edge só grava o estado e
  o desfecho por uma RPC de serviço (`mesa_luta_gravar`). As fichas, os 25 DP e
  o corpo são decididos pelo banco, na transação que fecha a luta.

Se o dono preferir não ter Edge Function nenhuma, a alternativa honesta é a
luta inteira em plpgsql **e** o simulador passando a chamar uma RPC de admin
(`mesa_simular`), com o JS do protótipo aposentado no mesmo commit. O que não
pode é a luta em plpgsql enquanto o protótipo continua balanceando em JS.

### 2.4 Como não ter duas cópias que divergem

- **Deploy no mesmo push.** Um workflow novo (`.github/workflows/mesa-luta.yml`,
  irmão do `pages.yml`) publica a função quando muda `web/js/mesa/**` ou
  `supabase/functions/**`. O dono cria uma vez o `SUPABASE_ACCESS_TOKEN` nos
  segredos do GitHub. Se o empacotador do Supabase não aceitar import relativo
  de fora de `supabase/functions/` (**não conferido**), o workflow copia o
  módulo para `supabase/functions/_shared/mesa/` na hora do deploy. Essa cópia
  é gerada pela máquina, fica no `.gitignore` e nunca é editada.
- **`regras_versao`**: o hash de `luta.js` + `batalha.js`, embutido na função,
  devolvido em toda resposta e **gravado em cada luta**.
- **`protocolo`**: um inteiro que só muda quando o formato da chamada muda.
  Desigual, a tela diz "atualize a página" em vez de mandar um comando
  desconhecido.
- **O cliente nunca calcula a porta**: `pode` vem na resposta.

### 2.5 A latência por jogada, e como o celular não sente

O dado do protótipo já gira por cerca de um segundo (`rolarDado(d, final)`).
Online ele **começa a girar no toque** e para no número que chegou, então a
rede se esconde dentro de uma animação que já existia. A entrada da luta ("X
apareceu!", 1 s) cobre a primeira chamada. **Defender + poção vão juntos numa
chamada** quando o jogador escolhe os dois. A região do projeto Supabase não foi
conferida.

---

## 3. Os mapas: de semente a dado

1. **[M0: o gerador ficou no protótipo, rodado por `tools/mesa-autoria.mjs`; ver o topo.]**
   **O gerador vira ferramenta de AUTORIA**, puro, em `web/js/mesa/tabuleiro.js`.
   Uma página de admin na Área de Teste gera a área com uma **semente nova e
   aleatória**, mostra a prévia e publica por `mesa_publicar_mapa`.
2. **A verdade é a saída da ferramenta**, não a semente. Ela é gravada em
   `mesa_mapas`, que **a API não lê**, e a semente fica ali só para reproduzir,
   nunca no git. O motivo: o Pages publica `web/` inteiro, e o repositório é
   público (`SAIR-DO-EXE.md`, F2). Gerador público com semente pública é mapa
   público, e a névoa vira enfeite. **[rev. 2] Decisão do dono (D5):** fica SÓ o mapa do protótipo por enquanto; ele é gravado em `mesa_mapas` como está, e o gerador e as sementes ficam em `tools/`, fora do que o Pages publica (o protótipo nunca foi ao git).
3. **Uma fonte para validar e desenhar.** O banco valida o passo contra
   `mesa_mapas`, e o cliente desenha o que o banco devolve: `larg`, `alt` e só as
   casas vistas (`[i, terreno, tipo, id]`). A casa não vista ele pinta como mata
   genérica debaixo da névoa, e cada passo devolve as casas que acabaram de
   abrir. **Custo no front:** `montarMesa(a)` hoje pinta o terreno inteiro de
   uma vez e passa a pintar por casa revelada.
4. **Edição imutável**: `bosque-1`. A campanha joga até o fim na edição em que
   nasceu.

> **O que erra calado:** `vistas`, `limpas`, `pos`, `fogueira` e **a casa de
> cada corpo** são ÍNDICES de casa. Republicar o mapa de uma edição em uso não
> dá erro: só faz cada índice apontar para outra casa. Por isso `mesa_mapas`
> recusa `update`/`delete` de edição em uso (gatilho), e mapa novo é **edição
> nova**.

### 3.1 O tamanho medido dos mapas do protótipo [rev.]

Medido em 14/12/2026, rodando o `gerarTabuleiro` do protótipo com as sementes de
hoje:

| área | tamanho | casas abertas | menor caminho início→saída | monstros + mímicos | baús | sorte | fogueiras |
|---|---|---|---|---|---|---|---|
| 1 | 13×19 | 134 | 30 | 12 + 1 | 6 | 4 | 2 |
| 2 | 13×19 | 143 | 24 | 13 + 1 | 6 | 4 | 2 |
| 3 | 13×19 | 140 | 20 | 13 + 1 | 6 | 4 | 2 |
| 4 | 15×21 | 164 | 28 | 15 + 1 | 7 | 5 | 2 |
| 5 | 15×21 | 168 | 24 | 15 + 1 | 8 | 5 | 2 |
| 6 | 15×21 | 171 | 22 | 16 + 2 | 8 | 5 | 2 |
| 7 | 17×23 | 210 | 38 | 19 + 2 | 9 | 6 | 2 |
| 8 | 17×23 | 230 | 24 | 21 + 2 | 10 | 7 | 2 |
| 9 | 17×23 | 221 | 34 | 20 + 2 | 10 | 7 | 2 |
| 10 | 17×23 | 216 | 30 | 19 + 2 | 10 | 6 | 2 |
| **total** | | **1.797** | | **178** | **80** | 53 | 20 |

Como o mapa é o do protótipo (D5), estes números são os do lançamento, porque a forma do labirinto vem de
`TAMANHOS` e das proporções do gerador. **O conferidor `mesa:check` refaz esta
tabela a cada edição publicada**, e é dela que saem o teto de DP e o loot
esperado.

---

## 4. As tabelas [rev.]

Todas com RLS ligada e **nenhum `insert/update/delete` pela API** (`revoke` de
`anon, authenticated`): só funções `security definer` escrevem, como em
`carteiras` desde a 0004.

### `mesa_mapas`: o mapa de cada área, por edição (conteúdo secreto)

`edicao text` + `area smallint` (PK) · `larg`, `alt`, `inicio`, `saida`
(smallint) · `casas jsonb` (`[terreno, tipo, id]` por casa) · `semente bigint` ·
`hash text` · `publicado_em`. Sem leitura para `anon`/`authenticated` (só admin,
para a prévia). Gatilho: recusa mudar ou apagar edição em uso.

### `mesa_campanhas`: no máximo uma por conta, por enquanto [rev.]

| coluna | tipo | nota |
|---|---|---|
| `id` | uuid PK | |
| `usuario_id` | uuid → `auth.users` | |
| `edicao` | text | a edição em que nasceu |
| `heroi` | jsonb | **retrato** do Game Master no sorteio: `id, nome, raca, attr, nv, atk, def, rar, max` |
| `hp` | smallint | a vida fora da luta |
| `stamina`, `stamina_em` | smallint, timestamptz | recarga calculada na leitura (§10.4) |
| `fichas` | int | moeda DA CAMPANHA |
| `itens` | jsonb | **[rev.]** `{pocao: 1, reviver: 1, …}`, os itens escassos da campanha |
| `bencao` | smallint | |
| `decks` | jsonb | decks do evento ganhos: `{insetos: 1}` (nome do deck e nível) |
| `area`, `liberadas` | smallint | |
| `encontro` | jsonb null | o que está pendente: `{tipo: 'luta', luta_id}` ou `{tipo: 'chefe', duelo_id?}`. Com ele preenchido, ninguém anda |
| `seq`, `ultima`, `ultima_em` | int, jsonb, timestamptz | §10.2 e §10.3 |
| `iniciada_em`, `encerrada_em`, `motivo_fim` | | |

Índices únicos: `(usuario_id) where encerrada_em is null` e, **[rev.]** enquanto
`nova_campanha.ligada = false`, a própria `mesa_comecar` recusa conta que já
teve campanha. **Quem caiu e quem carrega NÃO são colunas daqui**: moram em
`mesa_corpos`, uma verdade num lugar só.

### `mesa_progresso`: cada área numa campanha

`campanha_id` + `area` (PK) · `pos`, `anterior`, `fogueira` (smallint) ·
`vistas smallint[]` · `limpas smallint[]` · `pergaminho`, `chave`, `chefe`
(boolean) · `atualizado_em` (é o "parou aqui há 20 minutos" dos outros). Sem
leitura direta: tudo sai por `mesa_estado` e `mesa_outros`.

### `mesa_lutas`: no máximo uma luta aberta por campanha

`id uuid` · `campanha_id`, `area`, `casa` · `monstro_id`, `mimico` · `inicio
jsonb` (o retrato da largada: herói com hp, max e a bênção; o monstro com os
stats de `conteudo/mesa-monstros`; o `cfg`) · `estado jsonb null` (os dois
`lutador` serializados, `vem`, `vez`, `turno`) · `regras_versao` · `aberta_em`,
`fechada_em` · `desfecho` (`vitoria`, `derrota`, `fuga`, `abandono`) · `premio
jsonb`. Índice único: `(campanha_id) where fechada_em is null`.

### `mesa_lances`: o rastro de cada jogada

`luta_id, seq` (PK) · `comandos text[]` · `dados smallint[]` (todo número
rolado, na ordem) · `turnos jsonb` · `em`. É rastro, não prova, como o da 0018.
Leitura: o dono da luta e o admin. Retenção: D8.

### `mesa_corpos`: quem caiu, onde, e quem carrega [rev., nova]

| coluna | tipo | nota |
|---|---|---|
| `id` | uuid PK | |
| `campanha_id`, `usuario_id` | | quem caiu |
| `edicao`, `area`, `casa` | | **onde caiu** (a casa do monstro que o derrubou) |
| `anterior` | smallint | de onde ele tinha vindo: é onde ele levanta (§6.2) |
| `luta_id` | uuid | a luta perdida |
| `caiu_em`, `acorda_em` | timestamptz | `acorda_em = caiu_em + morte.espera_h` |
| `carregador` | uuid null → `mesa_campanhas` | a campanha que está com o corpo nas costas |
| `carregado_em`, `passos_carregado`, `pegadas` | | os limites contra segurar o corpo (§6.4) |
| `fim` | text null | `reviveu`, `fogueira`, `acordou` |
| `resgatador` | uuid null | a conta que reviveu ou entregou |
| `fim_em`, `fim_casa` | | onde ele levantou |

Índices únicos parciais: `(campanha_id) where fim is null` (um corpo por
campanha) e `(carregador) where fim is null and carregador is not null` (um
corpo por carregador). Leitura: nenhuma direta; o corpo aparece por `mesa_outros`
e `mesa_estado`. **Ninguém apaga** esta tabela: ela é o rastro de quem resgata
quem, de onde sai a varredura contra a segunda conta (§6.5).

### `mesa_extrato`: o livro-razão do que entrou na conta [rev., substitui `mesa_conquistas`]

| coluna | tipo | nota |
|---|---|---|
| `usuario_id` | uuid | PK com `origem` |
| `origem` | text | `luta:<edicao>:<area>:<casa>`. Chave por CONTA e por CASA DA EDIÇÃO, **não por campanha** |
| `dp` | int | 25 hoje |
| `cartas` | jsonb | vazio na M1 |
| `em` | timestamptz | |

É a trava do pagamento: `mesa_creditar` faz `insert … on conflict do nothing`
e **só credita a carteira se a linha entrou**. Uma luta fechada duas vezes por
um bug, um reenvio, ou uma campanha nova no futuro na mesma edição não pagam a
mesma casa de novo. Leitura: o dono.

### `duelos`: três colunas novas [rev.]

`origem text` (`'mesa'` ou nulo) · `mesa_campanha uuid` · `mesa_area smallint`.
A Mesa abre o duelo do chefe na tabela de sempre, e é por ela que a arena, o
`premiar_vitoria` e o `encerrar_duelo` sabem que é a Mesa (§7, §8.3).

### Conteúdo (`conteudo`, leitura pública, escrita só admin) [rev.]

- **`conteudo/mesa`**: a configuração viva, que muda **sem migration e sem
  Release**. Os números da M1 (os marcados PROVISÓRIO são do dono definir):

```json
{
  "edicao_atual": "bosque-1",
  "nova_campanha": { "ligada": false },
  "stamina": { "ligada": true, "max": 30, "recarga_min": 10, "passo": 1, "carregando": 2, "fuga": 2 },
  "vida_por_nivel": 5,
  "pocao_cura": 8,
  "inicio": { "pocao": 1, "reviver": 1 },
  "dp_por_inimigo": 25,
  "fichas_luta": [1, 3], "fichas_mimico_extra": 3,
  "bau_PROVISORIO": [
    { "chance": 45, "fichas": [2, 4] },
    { "chance": 25, "item": "pocao" },
    { "chance": 10, "item": "reviver" },
    { "chance": 20, "vazio": true }
  ],
  "troca_PROVISORIO": [
    { "item": "pocao", "preco": 10 },
    { "item": "reviver", "preco": 25 },
    { "item": "recarga", "stamina": 10, "preco": 15 }
  ],
  "morte": { "espera_h": 24, "acorda_vida": 1, "reviver_vida_pct": 50,
             "carregar_max_passos": 40, "carregar_max_min": 30, "pegadas_max": 3,
             "resgates_por_dia": 5, "mesmo_par_dias": 7, "conta_min_dias": 7,
             "premio_resgate_fichas": 3 },
  "raridades": [ { "cod": "UR", "chance": 4, "nv_min": 7, "nv_max": 8, "atk_min": 2000 }, "…" ],
  "sortes": [ "…as 8 do protótipo…" ],
  "areas": [ { "nome": "A Clareira", "entra": "…", "monstros": [58192742, 12472242, 89091579],
               "chefe": { "npc": "mesa_chefe_1", "deck": "…" }, "deck_evento": "insetos", "selada": false } ]
}
```

- **`conteudo/mesa-monstros`**: os stats `[id, nome, raca, attr, nv, atk, def]`
  de todo monstro que a Mesa usa (os 667 Normais sorteáveis de
  `prototipo-mesa-normais.js`, os do bosque e o mímico), gerados do
  `ygo-data/data/cards.json` por uma ferramenta, nunca à mão. O
  `FICHA_DO_INIMIGO` escrito à mão no protótipo sai.
- **`conteudo/npcs`**: os chefes ganham `evento: 'mesa'` (§8).

**Onde se ajusta, e como:** é uma linha de `conteudo`. Na M1 o admin edita num
formulário simples da Área de Teste (a página da Mesa no admin, §8.4). Até ele
existir, edita pelo SQL Editor (`update conteudo set dados = jsonb_set(…)
where chave = 'mesa'`). O banco lê a configuração a cada chamada, e o
`cfg` da luta é retratado no começo dela (§10.8).

---

## 5. As RPCs [rev.]

Convenção: toda função que muda algo recebe **`p_seq`**. Recusa de porta (casa
longe, sem stamina, caído, `seq` velho) **não levanta exceção**: devolve
`{ok: false, motivo, estado}`, para o celular se ressincronizar na mesma ida e
volta. Exceção fica para erro de programa ou de autenticação.

### Do jogador (`authenticated`)

```
mesa_estado() returns jsonb
```
Tudo de que a tela precisa, numa chamada. A campanha (ou `null`, e então a tela
abre o sorteio); o herói, `hp`, stamina **agora** e os segundos até a próxima,
fichas e itens; a área atual com `larg`, `alt` e as **casas vistas**, `pos`,
`fogueira`, a saída **só** com o pergaminho, `selada`; as vizinhas tocáveis;
**[rev.]** o **corpo** dele, se caiu (`caido: {casa, acorda_em, carregado_por,
apelido}`); os outros jogadores e os corpos da área (como `mesa_outros`); as
ações possíveis na casa em que ele está (`acoes_no_corpo: ['reviver',
'carregar']`); o `encontro` e a luta aberta (estado e `pode`); **[rev.]** o
duelo do chefe em andamento ou já decidido; `seq`; a parte pública de
`conteudo/mesa`. É também o **retomar**: quem fechou o app no meio de uma luta,
de um duelo ou de um carregamento volta direto nele. **[rev.]** Ela também
**concilia** o que venceu sozinho: o corpo cujo `acorda_em` passou e o duelo do
chefe que a arena já encerrou.

```
mesa_comecar() returns jsonb                                      [rev.]
```
Substitui `mesa_nova_campanha`. Recusa se a conta já teve qualquer campanha
(enquanto `nova_campanha.ligada = false`). **Sorteia na mesma transação** a
raridade (`conteudo/mesa.raridades`) e o monstro entre os elegíveis de
`conteudo/mesa-monstros`, grava o retrato do herói (`max = nv × vida_por_nivel`)
com os itens de `inicio`, e cria o progresso da área 0 no início da
`edicao_atual`. Devolve `{sorteio: {rar, heroi}, estado}`. **O sorteio já está
gravado quando a carta vira**: fechar o app antes da revelação não sorteia de
novo. A tela anima os degraus até a raridade que chegou. O botão "Campanha nova"
existe na tela, apagado, com "[em breve]".

```
mesa_andar(p_seq int, p_casa smallint) returns jsonb
```
Valida nesta ordem: campanha ativa; **[rev.]** não está caído; sem `encontro`
pendente; `p_casa` é uma das 4 vizinhas de `pos`; já está vista; não é
bloqueio; chefe numa área selada sem chave é recusado; stamina ≥ custo
(**[rev.]** `passo`, ou `carregando` se há corpo nas costas); ritmo; **[rev.]**
os limites do carregamento (§6.4). Aplica: `anterior = pos`, `pos = p_casa`,
abre a névoa em raio 1, desconta a stamina, grava `atualizado_em`, `seq + 1`, e
**resolve a casa na mesma transação**:

| casa | o que o banco faz |
|---|---|
| vazia, início | nada |
| fogueira | `hp = max`, `fogueira = casa`; **[rev.]** com corpo nas costas numa fogueira que o caído já viu: **entrega** (§6.3) |
| baú | sorteia por `bau_PROVISORIO` (fichas, poção, reviver ou vazio); marca `limpas` |
| sorte | uma de `sortes[]`, aplicada (a de espinhos nunca deixa a vida abaixo de 1) |
| pergaminho, chave | marca, e o pergaminho devolve a saída |
| baú grande | o deck do evento da área (§8.2) em `decks`; de novo, o nível seguinte se o admin o montou |
| monstro, mímico não resolvidos | consome a bênção, cria a `mesa_lutas` e grava `encontro` |
| chefe não vencido | grava `encontro = {tipo: 'chefe'}` |

**Não há RPC separada para abrir baú, sorte, mímico, pergaminho, chave ou
fogueira**, e é de propósito: chegar é abrir. Uma chamada a mais abriria a
janela de "chego, vejo o que é e decido se abro".

```
mesa_trocar_area(p_seq int, p_area smallint) returns jsonb
mesa_beber_pocao(p_seq int) returns jsonb
mesa_trocar(p_seq int, p_item text) returns jsonb
```
Trocar de área: `p_area < liberadas`, sem encontro, **[rev.]** sem corpo nas
costas e sem estar caído. Poção fora da luta: `itens.pocao ≥ 1`, `hp < max`.
Troca: fichas por item de `troca_PROVISORIO`, com o preço lido de lá (nunca do
pedido). **[rev.]** Só itens da campanha: o DP e o pacote de cartas da Troca do
protótipo saíram, porque a conta só recebe pelos 25 DP por inimigo e pelo
prêmio do chefe.

```
mesa_resgatar(p_seq int, p_corpo uuid, p_modo text) returns jsonb   [rev., nova]
mesa_largar_corpo(p_seq int) returns jsonb                           [rev., nova]
```
O resgate (§6). `p_modo`: `'reviver'` ou `'carregar'`. Largar devolve o corpo
para onde ele caiu.

```
mesa_chefe_iniciar(p_seq int, p_deck text) returns jsonb            [rev., nova]
mesa_chefe_recuar(p_seq int) returns jsonb                          [rev., nova]
```
O chefe-duelo (§7). `iniciar` devolve o `duelo` que a tela leva para a arena.
`recuar` volta uma casa e limpa o encontro. Substituem o `mesa_chefe` simulado.

```
mesa_outros(p_area smallint) returns jsonb
```
**[rev.]** Três listas da área, de campanhas ativas da mesma edição:
- **jogadores**: até 8, os mexidos nos últimos 7 dias, `{apelido
  (perfis.usuario), heroi_id, casa, quando, carregando: apelido?}`. Saem a
  própria conta, quem venceu o chefe da área (a última casa dele é a saída) e,
  por D6, quem está numa casa que quem pergunta não viu;
- **corpos**: todos os caídos da área com `acorda_em > now()`, `{id, apelido,
  heroi_id, casa, desde, acorda_em, carregado_por?}`. Pela recomendação D4, o
  corpo aparece **mesmo debaixo da névoa**, como um sinal, sem o terreno em
  volta: é um pedido de ajuda e precisa ser visto. O corpo carregado aparece na
  casa de quem carrega;
- **o total** ("N por aqui").

Não há tempo real: a lista atualiza ao entrar na área, ao reabrir e na resposta
de cada passo. É o mesmo pseudo-online do protótipo: a última casa de cada um.

### A luta (Edge Function `mesa-luta`)

```
POST /functions/v1/mesa-luta
Authorization: Bearer <JWT>
{ "seq": 41, "comandos": ["defender", "pocao"], "protocolo": 1 }
```

`comandos`: `[]` (abrir ou retomar), `["atacar"]`, `["magia"]`, `["hab"]`,
`["defender"]`, `["pocao"]`, `["defender","pocao"]` (em qualquer ordem),
`["encerrar"]`, `["fugir"]`.

A função confere o JWT, lê por `mesa_luta_ler(sub)`, monta a luta com o módulo
se o `estado` for `null`, valida cada comando pelo `pode` (Atacar, Magia e
Habilidade só com a vez intacta e gastam a vez; Defender uma vez por vez e não
preso no Redemoinho; poção uma vez por vez, com `itens.pocao ≥ 1` e vida
abaixo do máximo; Fugir só com a vez intacta e com stamina para a fuga), roda
`aplicar(estado, comandos, rng)` e grava por `mesa_luta_gravar`. O `rng` é
`crypto.getRandomValues`, com rejeição para o d6 não sair enviesado. Devolve
`{seq, turnos, estado, pode, desfecho?, premio?, caido?, regras_versao,
protocolo}`. A luta em repouso está sempre esperando o jogador (ou acabou), e
fechar o app não faz o inimigo jogar sozinho.

### Só do serviço (`grant` só a `service_role`, como `arena_*` na 0063)

```
mesa_luta_ler(p_usuario uuid) returns jsonb
mesa_luta_gravar(p_usuario uuid, p_luta uuid, p_seq int, p_hash text,
                 p_estado jsonb, p_lance jsonb, p_consumo jsonb,
                 p_desfecho text, p_regras text) returns jsonb
```
`gravar`, numa transação com `for update` na campanha: `seq` igual ao esperado
(senão `fora_de_ordem` e a Edge devolve 409); o consumo de poção não deixa item
negativo; grava estado, lance e `ultima`; `seq + 1`; confere a coerência barata
(`hp ≤ max`, nenhum contador negativo). Com desfecho, fecha por
`mesa_fechar_luta`:
- **vitória**: `limpas`, o `hp` volta à campanha, as fichas (`fichas_luta`, +3
  no mímico, com o dado do BANCO) e **[rev.]** `mesa_creditar(uid,
  'luta:<edicao>:<area>:<casa>', dp_por_inimigo)`. O mímico também é inimigo e
  também paga;
- **[rev.] derrota**: cria o **corpo** (§6.1). Não há mais `queda`;
- **fuga**: desconta `stamina.fuga` e volta para `anterior`.

```
mesa_chefe_resultado(p_duelo uuid, p_resultado text) returns jsonb   [rev., nova]
```
Chamada **de dentro** de `arena_encerrar_duelo` quando `duelos.origem =
'mesa'` (§7.3). Nunca do navegador.

### Só do admin (`eh_admin()` dentro)

```
mesa_publicar_mapa(p_edicao text, p_area smallint, p_mapa jsonb, p_semente bigint) returns jsonb
mesa_ver_mapa(p_edicao text, p_area smallint) returns jsonb
```
Publicar valida a forma (tamanho = `larg × alt`, um início, uma saída com o
chefe, a chave só em área selada, toda casa aberta alcançável) e recusa edição
em uso. **[rev.]** Os NPCs e os decks do evento não têm RPC nova: usam os
caminhos de sempre (§8).

### Mudanças em funções que já existem [rev.]

Todas pela técnica da 0053: **substituição de texto sobre a definição viva**,
falhando inteira se o trecho não for achado, em vez de reescrever a função.

| função | o que ganha |
|---|---|
| `arena_montar_duelo` | o caminho `origem = 'mesa'`: o deck do jogador sai de `decks_npc` (o NPC dos decks do evento), conferido contra `mesa_campanhas.decks`, e **nunca** de `decks_jogador` (§8.3) |
| `arena_encerrar_duelo` | depois do prêmio, chama `mesa_chefe_resultado` quando a origem é a Mesa, na mesma transação |
| `iniciar_duelo` | recusa NPC com `evento` (para quem não é admin): o chefe não se enfrenta fora da Mesa |
| `premiar_vitoria` | recusa NPC com `evento` se o duelo não tem `origem = 'mesa'` e `modo = 'arena'` |
| `encerrar_duelo` | recusa qualquer desfecho de duelo com `origem = 'mesa'`. Quem encerra é só a arena |
| `cartas_obteniveis` | nada na M1: os drops do chefe já estão no ramo de `npc-drops` (0048). Ganha um ramo só quando houver carta no loot (D7) |

### Internas (sem `grant` nenhum)

`mesa_d6()` e `mesa_sorte()` (com `extensions.gen_random_bytes`, nunca
`random()`), `mesa_cfg()`, `mesa_stamina_agora(…)`, `mesa_revelar(…)`,
`mesa_vizinhas(…)`, `mesa_fechar_luta(…)`, `mesa_creditar(uid, origem, dp,
cartas)` (§9.1), `mesa_levantar(corpo, modo)` (§6.2), e `duelos_abrir(uid, npc,
deck, deck_npc, origem…)`: o "abandona o duelo aberto + teto de 60 por hora" de
`iniciar_duelo`, extraído para que `mesa_chefe_iniciar` use a MESMA regra, e
não uma cópia dela.

---

## 6. Morte e resgate [rev., nova]

> O pedido do dono (14/12/2026): quando a vida zera, o jogador fica CAÍDO na
> casa, o corpo aparece para os outros, e ele volta por um Reviver gasto por
> outro jogador, por outro jogador que carregue o corpo até um ponto de
> controle, ou sozinho depois de 1 dia, com 1 de vida. **O ponto de controle é a
> FOGUEIRA** (decidido pelo dono). Substitui a queda do protótipo.

### 6.1 Cair

Quando a Edge reporta `derrota` (a vida zerou e a Volta da cova não levantou),
`mesa_fechar_luta`, na mesma transação:

- fecha a luta (o monstro continua lá, com a vida cheia na próxima);
- cria a linha em `mesa_corpos`: `casa` = a casa do monstro (é onde a luta
  aconteceu), `anterior` = de onde ele veio, `acorda_em = now() + 24 h`;
- deixa `hp = 0` na campanha.

**Perder o duelo do chefe não mata**: é um duelo de cartas, a vida da Mesa não
entra nele. Perder ali volta uma casa, como no protótipo. **A sorte não mata**:
os espinhos param em 1.

### 6.2 Onde o caído levanta, em cada um dos três jeitos

| como | quem faz | onde ele levanta | com quanta vida |
|---|---|---|---|
| **Reviver** | outro jogador, parado na casa do corpo, gasta 1 `reviver` dos itens DELE | na casa `anterior` (de onde ele veio) | `reviver_vida_pct` do máximo (50%) |
| **Carregar até a fogueira** | outro jogador pega o corpo, anda com ele e entra numa fogueira | **naquela fogueira**, que vira a fogueira dele na área | cheia (é uma fogueira) |
| **Esperar** | ninguém: passou `acorda_em` | na casa `anterior` | `acorda_vida` (1) |

Por que `anterior` e não a casa do corpo: a casa do corpo é a do monstro que o
derrubou, que continua lá. Levantar em cima dele seria abrir a mesma luta com
metade da vida, ou com 1. Levantar um passo atrás é o "fugir" que ele não teve.

**Esperar não precisa de relógio no servidor.** O corpo com `acorda_em <= now()`
já não aparece para os outros (`mesa_outros` filtra), e a próxima chamada do
caído fecha a linha (`fim = 'acordou'`) antes de qualquer outra coisa.
`pg_cron` não é necessário.

### 6.3 Carregar

- **Pegar**: o resgatador está na casa do corpo, o corpo está no chão (não está
  carregado e não acabou), e ele não carrega outro. O corpo passa a ter
  `carregador`, e `pegadas + 1`.
- **Andar com ele**: cada passo custa `stamina.carregando` (2, o dobro, porque
  carregar pesa). O corpo não tem posição gravada enquanto está nas costas: ele
  está onde o carregador está, e os outros o veem na casa de quem carrega.
- **Entregar**: o carregador entra numa **fogueira da mesma área que o caído já
  viu** (está nas `vistas` dele). A entrega é automática, na transação do passo.
  A fogueira que o caído nunca viu não conta, e a tela diz isso antes ("ele
  ainda não conhece esta fogueira"). É o que impede o carregamento de virar
  atalho: uma segunda conta levando o corpo da primeira até a fogueira perto da
  saída.
- **O caído não pode ser entregue onde não conhece**, então quem morreu antes de
  ver qualquer fogueira da área só volta pelo Reviver ou pela espera. É a regra
  funcionando, não uma falha.

### 6.4 Os limites (contra segurar o corpo de alguém)

O corpo **volta para onde caiu** (sem custo para ninguém) quando:

- o carregador larga (`mesa_largar_corpo`);
- passam `carregar_max_min` (30 min) ou `carregar_max_passos` (40) desde que ele
  pegou, conferido em cada passo e em cada leitura;
- o carregador troca de área, cai numa luta ou fica sem campanha.

E mais:

- **um corpo pode ser pego no máximo `pegadas_max` (3) vezes**;
- **o relógio de 1 dia nunca para**: carregar não atrasa o acordar. O pior que
  alguém consegue de propósito é segurar o corpo por 3 × 30 min dentro de um dia
  que corre de qualquer jeito. Enquanto o corpo está nas costas, ninguém o
  revive (o Reviver só vale no corpo caído no chão), e é isso que o limite
  encurta.

### 6.5 Contra a segunda conta (resgatar a si mesmo)

O que uma segunda conta compraria é **no máximo um dia de espera**. A trava é
proporcional a isso:

- **o resgatador anda na MESMA edição e área**, com a campanha DELE. Para chegar
  ao corpo na área 6, a segunda conta tem de ter vencido os cinco chefes antes
  (cinco duelos de verdade na arena) com a stamina escassa. É a barreira mais
  forte, e já vem de graça;
- conta com menos de `conta_min_dias` (7) não resgata (`auth.users.created_at`);
- o mesmo par (resgatador → caído) só vale uma vez a cada `mesmo_par_dias` (7);
- no máximo `resgates_por_dia` (5) por resgatador;
- a mesma conta nunca resgata o próprio corpo (`usuario_id` diferente);
- **o rastro fica**: `mesa_corpos` guarda quem resgatou quem, e um par que se
  resgata toda semana aparece numa consulta. É o mesmo princípio de "tornar
  visível" da 0018.

### 6.6 O que o caído pode fazer enquanto espera

- **na Mesa**: ver o tabuleiro (só leitura), ver onde está o corpo dele, quem
  está carregando e quanto falta para acordar. Não anda, não luta, não troca de
  área, não usa a Troca e **não usa o próprio Reviver** (o item é para os
  outros; usado em si mesmo, viraria um "voltar" comprado);
- **fora da Mesa**: o resto do jogo inteiro (Trilha, Loja, Deck Builder). A
  queda tranca só o evento;
- um botão de **"pedir ajuda"** aos amigos pelo canal de notificações e amizades
  (0034/0040) fica para depois da M1. Não conferi se o formato de lá serve.

### 6.7 O que o resgatador gasta e ganha

- **gasta**: o Reviver (escasso: ~8 em todo o loot esperado de um jogador,
  §9.3), ou a stamina dobrada do carregamento, e o tempo de ir até o corpo
  (passando pelo monstro que o derrubou, que está na mesma casa);
- **ganha** (D2): a recomendação é **reconhecimento e moeda da campanha, nunca
  DP**. O número de resgates aparece na ficha dele na Mesa (contado de
  `mesa_corpos`, sem coluna nova) e ele recebe `premio_resgate_fichas` (3).
  Dar DP por resgate cria a fazenda óbvia: duas contas, uma morre de propósito
  e a outra cobra.

### 6.8 Concorrência

Dois jogadores tentando reviver o mesmo corpo ao mesmo tempo: `mesa_resgatar`
trava as DUAS campanhas (a do resgatador e a do caído) com `for update`, **em
ordem de `id`**, para que dois resgates cruzados nunca se esperem um ao outro
(deadlock). O primeiro leva, e o segundo recebe "ele já levantou", sem gastar
o item.

### 6.9 Como os outros veem (o pseudo-online)

Como os jogadores hoje: a última casa de cada um, sem tempo real. O corpo é um
marcador próprio (a carta do Game Master dele deitada, o apelido e "acorda em
5 h"), visível debaixo da névoa (D4). O corpo carregado aparece nas costas de
quem carrega, na última casa dele. Tocar num corpo de longe mostra quem é, há
quanto tempo e o que dá para fazer **quando chegar lá**. O caído vê, pela
`mesa_estado`, "Corvo77 está te carregando" e, quando levanta, quem o ajudou.

---

## 7. O chefe é um duelo de verdade, na primeira versão [rev., nova]

### 7.1 O que impede, e o que não impede

**Nada no desenho impede.** A arena já faz o duelo inteiro a partir de um id
(`/start {duelo}`, `SAIR-DO-EXE.md` §4), e **o C# não precisa mudar**: ele
recebe de `arena_montar_duelo` os dois `.ydk`, o nível, o campo e as cartas do
Card Builder, sem saber de onde vieram. Toda a mudança é SQL e tela.

O que tem de estar pronto, e **não foi conferido**:

1. **a arena no ar no Render.** Em 10/12/2026 o código da F2 estava todo no
   repositório, e o que faltava era de painel e do dono: criar o serviço e
   colar a chave de serviço (`SAIR-DO-EXE.md` §F2). Sem a arena no ar, não há
   chefe;
2. **o duelo jogável no celular em pé.** O "duelo em pé" existe desde
   11/12/2026 (`retrato.js`), mas não conferi uma partida inteira só no toque. O
   `duel.html` ainda tem 10 pontos de arrastar do HTML5 e nenhum
   `pointerdown`, que o plano da F3 diz não serem confiáveis com o dedo. O dono
   confere jogando pela URL;
3. **o `duel.html` aceitar um duelo já aberto** (`duel.html?duelo=<id>&volta=mesa`)
   em vez de chamar `iniciar_duelo`, e voltar para a Mesa no fim.

**A alternativa, se o item 1 ou o 2 não estiver pronto na data:** o evento vai
ao ar com o chefe aparecendo e o botão "Duelar" apagado, com "o chefe acorda em
breve". Quem chega na saída da área 1 para ali. Não recomendo voltar ao chefe
simulado: seria uma regra de prêmio a mais, aposentada logo depois.

### 7.2 O fluxo

1. `mesa_andar` entra na casa do chefe (não selada) e grava `encontro =
   {tipo: 'chefe'}`.
2. A tela mostra os decks do evento que a campanha tem (`decks`). Sem nenhum, o
   chefe não aceita (o baú grande da área tem um).
3. `mesa_chefe_iniciar(p_seq, p_deck)` confere o encontro, que o deck está em
   `decks` e qual é o chefe da área (`areas[a].chefe`: o NPC e o deck dele).
   Abre o duelo por `duelos_abrir` (o mesmo "abandona o aberto + 60 por hora"
   de `iniciar_duelo`), com `origem = 'mesa'`, `mesa_campanha`, `mesa_area`,
   `npc` = o chefe, `deck` = o nome do deck do evento e `deck_npc` = o deck do
   chefe. Grava `encontro.duelo_id` e devolve o id.
4. A tela abre `duel.html?duelo=<id>`. "Acordando o servidor…" (~1 min se a
   arena dormiu, aceitável para um chefe). `/start {duelo}`. A arena chama
   `arena_montar_duelo`, que pega o caminho da Mesa (§8.3).
5. O duelo acaba. A arena chama `arena_encerrar_duelo`, que paga pelo
   `premiar_vitoria` de sempre e chama `mesa_chefe_resultado`.

### 7.3 O resultado na Mesa

`mesa_chefe_resultado(p_duelo, p_resultado)`, idempotente:
- **vitória**: `chefe = true`, `liberadas = a + 2` (ou a campanha completa, na
  área 10), `limpas`, e o encontro limpo;
- **derrota, empate ou abandono**: volta uma casa (`anterior`) e o encontro
  limpo. O chefe continua lá para tentar de novo.

Se o jogador fechou o app no meio do duelo, o adeus da arena (`sendBeacon`)
encerra como `abandono`. Se a arena caiu, o próximo duelo da conta marca o
aberto como `abandonado` (é o que `iniciar_duelo` já faz), e `mesa_estado`
concilia: encontro de chefe com o duelo já encerrado se resolve pela regra
acima.

### 7.4 O prêmio do chefe é a configuração do NPC

O chefe é um NPC de verdade (§8.1), então o prêmio dele é o que o admin já sabe
configurar: o DP (`rewardDp`), os drops por raridade (`npc-drops`, com o pool
por deck) e o **bônus de primeira vitória** da 0050, que paga uma vez por conta
(por NPC e por deck). Sai pelo mesmo `premiar_vitoria`, com o mínimo de 30 s e o
"uma vez por duelo". Como cada chefe só se vence uma vez por campanha e não há
campanha nova, **não há fazenda**. E as cartas dos drops já entram em
`cartas_obteniveis()` pelo ramo de `npc-drops` (0048): a invariante "o que o
jogo entrega, o jogo aceita" vale sem código novo.

---

## 8. Admin: os NPCs e os decks do evento [rev., nova]

### 8.1 Os chefes são NPCs, no editor de sempre

O que já existe: o **editor de NPCs** (`npcs.html` + `web/js/npcs.js`:
`createNpc(name, theme, {campaign, board, level})` grava `conteudo/npcs`), os
**decks de NPC** montados no **Deck Builder** do admin (`npc/<npc>/<deck>.ydk`,
publicados em `decks_npc` por `saveProjectDeck` → `publicarDeckNpc`), a
**configuração de drops** que o próprio Deck Builder grava (`npc-drops`, em
`builder.js`), e o DP do NPC (`rewardDp`). O tabuleiro do chefe (a Forest do
protótipo) é o `board` do NPC, que a arena já lê.

**Reaproveitar tudo, com UM campo novo:** `evento: 'mesa'` no NPC, um seletor
"Evento: nenhum / Mesa do Mestre" no editor. Com ele:

- **o chefe some das listas de NPC do jogo** (a porta): Trilha (`trilha.js`
  agrupa por `campaign`, então sem o filtro o chefe apareceria lá), Adversário,
  Cidade e Mundo. Um filtro único em `npcs.js` (`npcsDoJogo()`, que tira os de
  `evento`), usado por todas, em vez de quatro `filter` iguais;
- **a fechadura é o banco**: `iniciar_duelo` recusa NPC com `evento` para quem
  não é admin, e `premiar_vitoria` recusa NPC com `evento` fora de duelo da Mesa
  na arena (§5). Sem isso, um `iniciar_duelo('mesa_chefe_3')` pelo console seria
  um duelo contra o chefe fora do evento, com o bônus de primeira vitória.
- `conteudo/mesa.areas[a].chefe = {npc, deck}` diz qual NPC guarda cada saída.

### 8.2 Os decks do evento são decks de um NPC do evento

**Proposta: um NPC "baú do evento"** (id `mesa_decks`, `evento: 'mesa'`, que
nunca é adversário), criado no mesmo editor, cujos decks são os decks do evento.
O admin os monta no Deck Builder como monta o deck de qualquer NPC:
`npc/mesa_decks/insetos.ydk`. O baú grande da área dá `areas[a].deck_evento`. Se
o admin montar `insetos_2`, achar o mesmo deck de novo sobe para ele (é a "força"
do protótipo, agora como um deck melhor de verdade). Se não montar, o baú
repetido não dá nada além do que já deu.

**Por que não os Decks Estruturais**, que parecem o encaixe óbvio: o estrutural
é exatamente o contrário do deck do evento. Ele é **vendido** e **entra na
Coleção**. Reaproveitar a tabela obrigaria a ensinar a exceção a quatro lugares
que hoje tratam todo estrutural como de quem compra: a Loja, o
`comprar_deck_estrutural`, o gatilho da 0025 (que credita na Coleção de quem
comprou quando o deck muda) e o ramo de `cartas_obteniveis()` da 0048 (que
contaria as cartas do deck do evento como "obteníveis" e as soltaria na lista
permitida, **calado**). O deck de NPC não tem nenhum desses quatro: nunca vai
para a Coleção, nunca é vendido, e `cartas_obteniveis()` não o lê. E a arena já
sabe ler `decks_npc` (`ydk_do_deck_npc`).

### 8.3 A trava: deck do evento só no evento

Três camadas, e só a última é fechadura:

1. **onde o deck mora**: em `decks_npc`, nunca em `decks_jogador`. O Deck
   Builder do jogador, a lista de decks, a Trilha, o PvP (`criar_sala` lê
   `decks_jogador`) e o duelo normal da arena (`arena_montar_duelo` lê
   `decks_jogador` pelo nome) **não têm como achá-lo**. A campanha guarda só a
   referência (`decks: {insetos: 1}`), nunca as cartas;
2. **as cartas nunca entram na Coleção**: o deck é emprestado, então
   `salvar_deck` (que confere a posse de cada carta) recusa montar um deck
   normal com elas;
3. **quem monta o duelo do chefe só aceita deck do evento**: no caminho
   `origem = 'mesa'`, `arena_montar_duelo` exige que `duelos.deck` esteja em
   `mesa_campanhas.decks` daquela campanha e lê o `.ydk` de `decks_npc`
   (`mesa_decks`). **Nunca** cai para `decks_jogador`, nem por nome igual. Fora
   da Mesa, o caminho de sempre nunca lê `mesa_decks`. E `encerrar_duelo` recusa
   desfecho de duelo da Mesa: no `.exe`, onde o motor é local, o chefe não conta.

> **O que erra calado:** se o caminho da Mesa em `arena_montar_duelo` caísse
> para `decks_jogador` quando o nome não bate ("para não travar o jogador"), um
> jogador com um deck próprio chamado `insetos` enfrentaria o chefe com ele, e
> nada daria erro. O teste da trava precisa desse caso: o deck pessoal com o
> nome de um deck do evento tem de ser recusado no duelo da Mesa, e o controle é
> o mesmo nome no duelo normal, onde ele abre.

O deck do evento passa pelas checagens de admin ao ser publicado (o tamanho, as
cartas existindo, as do Card Builder com `motor`), e não pela banlist da conta
do jogador: é conteúdo do admin, como o deck do NPC.

### 8.4 A página da Mesa no admin

Uma página na Área de Teste, nascida no Supabase (a regra da memória do
projeto): gerar e publicar os mapas (§3), editar `conteudo/mesa` (o loot, a
stamina, a morte, as áreas e qual NPC é o chefe de cada uma), e um atalho para
o editor de NPCs e para o Deck Builder já filtrados em `evento: 'mesa'`. Não há
editor de deck novo.

---

## 9. Prêmios, itens e economia [rev.]

### 9.1 Os 25 DP por inimigo

- **Quando**: a luta fecha com `vitoria`, num monstro ou num mímico.
- **Como**: `mesa_creditar(uid, 'luta:<edicao>:<area>:<casa>', 25)`. O
  `insert` em `mesa_extrato` com `on conflict do nothing` é a trava, e a
  carteira só é tocada se a linha entrou: relê `carteiras.dados` com
  `for update`, soma o `dp` e grava uma vez.
- **Por que não há fazenda**: a casa vencida fica em `limpas` (o inimigo
  continua vencido na campanha), não há campanha nova, e **a chave do
  livro-razão é por conta e por casa da edição, não por campanha**. No dia em
  que a campanha nova for ligada, a mesma casa da mesma edição não paga de novo.
  Um bug que feche a mesma luta duas vezes também não paga duas.
- **O teto, medido**: 178 inimigos em `bosque-1` (§3.1) × 25 = **4.450 DP**
  por conta, no evento inteiro. Mais o DP dos chefes, que o admin configura em
  cada NPC.

> **O que erra calado:** duas funções que leem a carteira, mexem e gravam na
> mesma transação apagam o crédito uma da outra sem erro. A 0050 registrou
> isso (os itens de `premiar_vitoria` vêm depois de gravar a carteira porque
> `entregar_estrutural` credita por conta própria). Na Mesa, nada escreve
> `carteiras` direto: tudo passa por `mesa_creditar`, uma vez por transação. O
> chefe paga pelo `premiar_vitoria`, numa transação separada (a da arena).

### 9.2 Stamina escassa (proposta; ajusta em `conteudo/mesa.stamina`)

| | valor | o que significa |
|---|---|---|
| máximo | 30 | uma barra cheia anda 30 casas |
| recarga | 1 a cada 10 min | 144 por dia, a barra cheia em 5 h |
| passo | 1 | |
| carregando um corpo | 2 por passo | carregar é caro de propósito |
| fuga | 2 | |

Medido (§3.1): o menor caminho do início até a saída vai de 20 a 38 casas, e a
área tem de 134 a 230 casas abertas. Uma área se atravessa com uma barra se o
jogador souber o caminho (o pergaminho ajuda). Explorá-la com a volta pelos
becos custa várias barras. **Estimativa, não medida**: algo como uma área por
dia de quem joga ativo, e o bosque em semanas. É o "escasso" do pedido. Se o
teste com o pessoal mostrar que travou demais, o primeiro ajuste é a recarga
(1 a cada 5 min), sem mexer no máximo.

### 9.3 O loot provisório dos baús (o dono define o definitivo)

**PROVISÓRIO**, e a chave carrega o nome (`bau_PROVISORIO`, `troca_PROVISORIO`)
para ninguém o tomar como decidido:

| sai do baú | chance | esperado no bosque inteiro (80 baús) |
|---|---|---|
| fichas (2 a 4) | 45% | ~36 baús, ~108 fichas |
| poção | 25% | ~20 |
| reviver | 10% | **~8** |
| vazio ("alguém passou antes") | 20% | ~16 |

Mais o começo (1 poção e 1 reviver, para cada jogador ter um para dar logo), as
fichas das lutas (1 a 3, +3 no mímico) e a Troca (poção 10, reviver 25, recarga
de 10 de stamina por 15). As 8 sortes do protótipo ficam como estão. **Nada de
carta e nada de DP no loot** na M1 (D7): a conta recebe só pelos 25 DP por
inimigo e pelo chefe.

### 9.4 Moeda da campanha × o que entra na conta

| é da CAMPANHA | entra na CONTA |
|---|---|
| fichas, poção, reviver, bênção, stamina, decks do evento (emprestados), a vida, as áreas | os 25 DP por inimigo (`mesa_extrato`); o prêmio do chefe (`premiar_vitoria`, a configuração do NPC) |

Com a campanha nova desligada, "morre com a campanha" ainda não acontece. A
divisão está aqui para que ligá-la um dia não exija redesenho.

---

## 10. Antimanipulação [rev.]

### 10.1 Aleatoriedade só no servidor
No banco, `gen_random_bytes` do `pgcrypto` (já instalado); na Edge,
`crypto.getRandomValues`. O cliente nunca envia número de dado, id de carta ou
preço. Cada número rolado numa luta fica em `mesa_lances.dados`.

### 10.2 Sequência e idempotência
- toda chamada que muda algo leva o `seq` que o cliente viu por último;
- `p_seq = seq`: aplica, `seq + 1`, guarda a resposta em `ultima` com o hash do
  pedido;
- `p_seq = seq − 1` **com o mesmo hash**: é a mesma chamada repetida (a resposta
  se perdeu no 4G). Devolve a `ultima` sem aplicar de novo;
- qualquer outro caso: `fora_de_ordem` com o estado atual. Cobre também a conta
  aberta em dois aparelhos;
- **[rev.]** o resgate mexe em duas campanhas: confere o `seq` do resgatador e
  trava as duas em ordem de `id` (§6.8). O `seq` do caído também sobe, e a tela
  dele se ressincroniza.

### 10.3 Ritmo
Intervalo mínimo entre ações da mesma campanha (~150 ms, abaixo do passo animado
de 320 ms), teto de lutas abertas por hora (~120) e, **[rev.]** com a stamina
ligada desde o começo, ela é o ritmo de verdade. Os resgates têm os tetos
próprios (§6.5).

### 10.4 Stamina com o relógio do servidor
`(stamina, stamina_em)`, calculada na leitura com o `now()` do banco:
`least(max, stamina + floor((now() − stamina_em) / recarga))`. Trocar o relógio
do celular não muda nada. Acima do máximo (a Recarga da Troca pode passar dele),
não recarrega. Desligar (`ligada: false`) zera os custos pelo MESMO caminho de
código.

### 10.5 Fechar no meio
- **da luta**: ela mora em `mesa_lutas`. `mesa_andar` recusa enquanto houver
  `encontro`, e `mesa_estado` reabre nela. Sem timeout e sem vitória do inimigo
  por ausência; fugir é a única saída;
- **[rev.] do duelo do chefe**: o adeus da arena encerra como abandono, e a
  `mesa_estado` concilia (§7.3);
- **[rev.] de um carregamento**: o corpo continua nas costas até o limite de
  tempo, e então volta para onde caiu (§6.4).

### 10.6 Os efeitos de turno no estado do servidor
O `estado` é o `lutador` serializado dos dois lados (`energia, recarga, escudo,
queima, veneno, raizes, preso, blindado, cego, impulso, bolha, espelho,
atordoado, confuso, cova, covaUsada, flat`), mais `vem`, `vez` e `turno`. A
**Volta da cova** (`cova`/`covaUsada`) roda em `aplicar()` depois de cada passo
que zera uma vida, uma vez por luta. É ela que decide se houve derrota, ou seja,
se nasce um corpo. O **atordoado** perde a vez na mesma chamada. **Queima,
veneno, raízes, bolha, blindagem e preso** são cobrados por `comecaTurno()` e
devolvidos como passos.

### 10.7 A névoa e a informação
`mesa_mapas` não é lido pela API, a semente não está no repositório,
`mesa_estado` entrega só as casas vistas e a saída só com o pergaminho.
`mesa_outros` não entrega a casa de quem venceu a área. **[rev.]** O corpo
aparece debaixo da névoa como sinal, sem o terreno (D4). O plano do inimigo é
público de propósito; o futuro do dado, não.

### 10.8 Retrato, nunca referência viva
O herói é retratado no sorteio; o monstro e o `cfg`, no começo da luta. O admin
pode mexer em `conteudo/mesa` com gente jogando sem mudar uma luta no meio.

### 10.9 A cópia local
A tela pode guardar o último `mesa_estado` para pintar na hora, mas **só a
resposta do servidor substitui o que está na tela**. Sem rede, a Mesa diz "sem
conexão" em vez de inventar estado. O progresso do protótipo (`mesa-prototipo:*`)
**não migra** para a conta: nasceu com regras abertas e com ferramentas de
teste ("Mais 20 fichas", "Passar 1 hora").

---

## 11. Fases de entrega [rev.]

### M0: fundação (nada novo para o jogador)

- os módulos puros em `web/js/mesa/` (`batalha.js`, `luta.js` com `aplicar()`,
  `tabuleiro.js`), e o protótipo e o `mapa-batalha.html` passando a importá-los;
- os testes em Node do módulo, com dado fixo e par controle (§13);
- a ferramenta que gera `conteudo/mesa-monstros` do `ygo-data`;
- a migration `00xx_mesa`: as tabelas, as RPCs, a `conteudo/mesa` semeada, as
  colunas novas de `duelos` e as cinco mudanças por substituição de texto
  (§5). É aplicada à mão no SQL Editor;
- a Edge Function e o workflow de deploy;
- o campo `evento` no editor de NPCs e o filtro único das listas;
- a página da Mesa no admin, com a edição `bosque-1` publicada.

**O que é do dono antes do lançamento** (não é código): criar o serviço da
arena no Render e colar a chave de serviço, se ainda não fez (F2); criar o
`SUPABASE_ACCESS_TOKEN` nos segredos do GitHub; aplicar a migration; criar no
editor os 10 chefes e o NPC `mesa_decks`, e montar no Deck Builder os decks dos
chefes e os do evento.

**Ordem de publicação:** migration → Edge → front (Pages). A entrada na home vem
por último, para todo mundo.

### M1: a primeira versão jogável (o lançamento) [rev.]

- **a primeira campanha começa sozinha**, com o sorteio do Game Master;
  "Campanha nova [em breve]", apagado;
- as 10 áreas de `bosque-1`, com a névoa no servidor;
- andar com a **stamina escassa ligada**;
- baús com o **loot provisório**, sorte, fogueira, pergaminho, chave, baú grande
  (o deck do evento);
- lutas contra monstros e mímicos na Edge, com defender + poção e fuga;
- **25 DP por inimigo vencido**;
- **morte e resgate**: o corpo, o Reviver, o carregar até a fogueira, o acordar
  em 1 dia, e os corpos visíveis para os outros;
- **o chefe como duelo de Yu-Gi-Oh na arena**, com os decks do evento e o prêmio
  configurado no NPC;
- outros jogadores reais;
- a Troca só com itens da campanha.

**Fica de fora da M1, de propósito:** a campanha nova (e com ela o reroll);
carta e DP no loot dos baús (D7); o "pedir ajuda" aos amigos; tempo real dos
outros jogadores; o dado de movimento (o modo `anda: 'dado'` do protótipo);
edições novas.

**Se a arena ou o duelo em pé não estiverem prontos na data**, a M1 vai ao ar
com o chefe trancado ("o chefe acorda em breve", §7.1). O resto do evento não
depende dele.

### M2: depois do teste com o pessoal

O loot definitivo (o dono define); carta no loot, com o ramo novo em
`cartas_obteniveis()` (D7); "pedir ajuda"; a campanha nova, que já nasce sem
fazenda pela chave do `mesa_extrato`, mas precisa de uma regra contra o reroll
do Game Master; e edições novas do bosque como temporadas.

---

## 12. Decisões do dono (15/12/2026): não sobra nenhuma em aberto [rev. 2]

| # | o que o dono decidiu |
|---|---|
| **D1** | **A luta roda FORA do navegador do jogador** ("as battle têm que rodar fora do navegador"). Segue a recomendação: **Edge Function** com o módulo de regras compartilhado (§2) |
| **D2** | **Quem CARREGA o corpo até a fogueira ganha uma poção de VIGOR** (enche a stamina), entregue no começo (na hora do resgate), mais o contador de resgates na ficha. Quem revive com o item não ganha nada além do contador. **DP nunca** |
| **D3** | Os limites sugeridos: **conta com 7 dias, o mesmo par uma vez a cada 7 dias, 5 resgates por dia** |
| **D4** | **Sim:** o corpo aparece debaixo da névoa como sinal, sem o terreno em volta |
| **D5** | **Fica SÓ este mapa por enquanto** (o do protótipo, que o dono já viu), com a próxima campanha "[em breve]". Para a névoa continuar valendo, o **gerador e as sementes NÃO vão para o jogo** (`web/` é público no Pages): ficam na ferramenta de autoria em `tools/`, e só o banco conhece as casas. O cliente recebe só o que já viu |
| **D6** | **Sim:** jogadores vivos só nas casas que você já viu, com o total "N por aqui" à parte |
| **D7** | **Por ora, os baús dão poção de VIDA e poção de VIGOR** (nada de carta nem DP no loot). O loot definitivo o dono define depois, em `conteudo/mesa` |
| **D8** | **O registro é PERMANENTE**, como qualquer outro registro do Supabase hoje: `mesa_lances` não é apagado (nada de `pg_cron` nem limpeza) |

**E uma decisão nova, que vale também para as batalhas que o jogo JÁ tem**: a arena
do Render dorme e leva até ~1 minuto para acordar. Antes de um duelo (o chefe da
Mesa, a Trilha e os outros duelos pela URL), abre um **popup "Iniciando batalha,
aguarde. Pode levar até 1 minuto"**, com **[Cancelar e tentar mais tarde]**. Cancelar
não gasta nada nem deixa duelo pendurado no banco. Quem implementar: procure onde a
tela de hoje já espera a arena ("acordando o servidor…") e troque por este popup,
nos dois caminhos.

Os números provisórios (a Troca, a stamina) **não são decisão pendente**: vão ao ar
como estão em §9, e o dono ajusta em `conteudo/mesa` quando quiser, sem migration.

---

## 13. O que erra calado, e como provar (para quem for implementar) [rev.]

**Erra calado:**

- **Regra escondida na tela** (§0): a ordem do turno, defender + poção, o
  atordoado, o Dreno que derruba a Magia, a cura da poção.
- **Índices de casa** (§3): republicar a edição em uso desloca `vistas`,
  `limpas`, `pos` e a casa de cada corpo.
- **Carteira lida e gravada duas vezes** na mesma transação (§9.1).
- **A chave do livro-razão por campanha** em vez de por edição: funciona hoje e
  abre a fazenda no dia em que a campanha nova for ligada.
- **O deck pessoal com o nome de um deck do evento** aceito no duelo da Mesa
  (§8.3).
- **O deck do evento guardado como estrutural**: as cartas dele virariam
  "obteníveis" na lista permitida (§8.2).
- **Duelo da Mesa encerrado pelo navegador**: se `encerrar_duelo` não recusar
  `origem = 'mesa'`, um duelo aberto que nunca foi à arena (`modo` nulo) aceita
  "vitoria" do console.
- **O corpo carregado levantando onde o carregador está**: teletransporta o
  caído para casa que ele nunca viu. Ele só levanta na fogueira que ele viu, ou
  na casa `anterior`.
- **Número do jogo em dois lugares**: a vida por nível, a poção e as chances
  do sorteio moram em `conteudo/mesa`. Uma constante igual no JS "por
  conveniência" é a segunda verdade.
- **`Math.random` sobrando no módulo** (o default de `plano`): o dado escapa do
  rastro, e o teste com dado fixo deixa de ser fixo.
- **"Não sei" virando "não tem"**: sem rede, a Mesa não mostra campanha vazia,
  herói padrão, vida cheia, nem "ninguém por aqui".

**Como provar, cada regra com o seu par controle:**

- **o módulo** (Node, dado fixo): defender + poção na mesma vez passa, e o
  controle (atacar + poção) é recusado; a Volta da cova levanta uma vez, e o
  controle (a segunda queda) fica no chão e **gera derrota**; o atordoado perde
  a vez, e o controle sem atordoar joga; o inimigo sem energia troca Magia por
  Atacar, e o controle com energia usa a Magia;
- **as RPCs** (o método do projeto: `DO` com `set_config('request.jwt.claims',
  …, true)` terminando em `raise exception`, que desfaz tudo): andar para a
  vizinha passa e duas casas é recusado; o mesmo `seq` repetido devolve a mesma
  resposta sem rolar, e o `seq` velho com outro pedido é recusado; a vitória
  paga 25 DP, e a MESMA casa fechada de novo não paga; reviver um corpo no chão
  levanta, e o controle (corpo nas costas de alguém) é recusado; entregar na
  fogueira que o caído viu levanta, e o controle (uma fogueira que ele não viu)
  não; o corpo com `acorda_em` passado some da lista dos outros, e o controle
  (um minuto antes) aparece; a mesma conta resgatando o próprio corpo é recusada;
- **a trava do deck**: o deck do evento abre o duelo da Mesa, e o controle (o
  deck pessoal de mesmo nome) é recusado; o chefe por `iniciar_duelo` é
  recusado, e o controle (um NPC sem `evento`) abre;
- **o conferidor `mesa:check`** (a duplicação legítima, cujo trabalho é
  discordar): o hash de cada `mesa_mapas` contra o que a ferramenta gera com a
  semente guardada; a tabela de §3.1 refeita (e o teto de DP dela); todo
  monstro de `areas[]` com stats em `conteudo/mesa-monstros`; todo chefe de
  `areas[]` existindo em `conteudo/npcs` com `evento: 'mesa'` e com o deck em
  `decks_npc`; todo `deck_evento` existindo em `decks_npc` (`mesa_decks`); a
  `regras_versao` publicada igual ao hash do repositório. **Ele tem de
  reconhecer o caso ruim**: um mapa com uma casa trocada, um chefe sem
  `evento`, um deck do evento que não existe, e um monstro sem stats têm de
  acusar.

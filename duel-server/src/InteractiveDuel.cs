using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// Duelo interativo (modelo RPC): dá passos no motor, acumula os eventos de
    /// exibição, resolve sozinho o oponente e as correntes, e PARA quando é a sua
    /// vez de decidir (idle / place / battle do player 0). O front chama Advance()
    /// e depois Respond(...) a cada jogada. Protocolo decifrado em [[ocgcore-protocolo]].
    /// </summary>
    public sealed class InteractiveDuel : IDisposable
    {
        const int END = 0, AWAITING = 1, CONTINUE = 2;
        /// <summary>
        /// O jogador que está nesta máquina no modo de sempre (contra o NPC). No
        /// MULTIPLAYER os dois são humanos e esta constante deixa de mandar — use
        /// <see cref="EhHumano"/>, nunca compare com ela direto.
        /// </summary>
        const byte HUMAN = 0;

        /// <summary>Liga o despejo hexadecimal das mensagens ainda em investigação.</summary>
        public static bool DebugSelect = false;
        /// <summary>Liga o log de TODO tipo de mensagem bruto que passa por Parse()
        /// (tipo + tamanho), pra achar empiricamente onde um mecanismo novo aparece
        /// no protocolo sem precisar adivinhar. Ver [[ocgcore-protocolo]].</summary>
        public static bool DumpAllTypes = false;
        static bool _dumpedUnselect;

        readonly DuelSession _s;
        Question _pending;
        readonly int[] _lp = { 8000, 8000 }; // pontos de vida dos 2 jogadores
        bool _gameOver;                      // MSG_WIN visto: o host TEM de parar
        int _winByte = -1;                   // player do MSG_WIN (0/1 vencedor, 2 empate)

        // Campo: monstros na zona de monstro, por (jogador, sequência).
        /// <summary>
        /// As zonas onde esta' um corpo CONDENADO — invocado por Instant/Ready
        /// Fusion: nao pode atacar e e' destruido na End Phase deste turno.
        ///
        /// Por ZONA e nao por codigo, e alimentado pelo que ACONTECEU (a carta que
        /// resolveu + o monstro que chegou do Extra logo depois): o mesmo monstro
        /// pode vir da Polymerization na jogada seguinte e ficar em campo de vez.
        /// </summary>
        readonly HashSet<(int player, int seq)> _condenadas = new();

        /// <summary>Quem acabou de ativar uma carta que condena; -1 = ninguem.</summary>
        int _condenaProximoDoExtra = -1;

        /// <summary>
        /// As zonas com um corpo que MORRE NA END PHASE mas ataca (a Swing of
        /// Memories). Separado de `_condenadas` de propósito: aquela tira o corpo
        /// da conta de batalha; esta só diz ao cérebro que equipamento nele some
        /// junto (16/12/2026). Mesmo ciclo de vida: marca no que ACONTECEU, sai
        /// quando o monstro sai da zona, zera na virada do turno.
        /// </summary>
        readonly HashSet<(int player, int seq)> _morremNoFim = new();
        int _morreProximo = -1;

        /// <summary>
        /// As zonas com um monstro ROUBADO ATÉ O FIM DO TURNO (Change of Heart,
        /// Eye of Illusion): ele volta ao dono na End Phase. Para quem o roubou é
        /// o tributo mais barato da mesa e não recebe equipamento (17/12/2026).
        /// Marca no que ACONTECEU — o monstro trocando de lado enquanto resolve
        /// uma carta de `RoubaAteOFim` —, sai quando ele sai da zona, zera na
        /// virada do turno.
        /// </summary>
        readonly HashSet<(int player, int seq)> _voltaAoDono = new();

        /// <summary>De quem é o turno (MSG_NEW_TURN); −1 antes do primeiro.</summary>
        int _vezDe = -1;
        int _turnos;   // quantos turnos já começaram (o cérebro zera o que vale por um)
        // A BATALHA em curso (do MSG_ATTACK até o fim do Damage Step): quem ataca
        // quem. O `CerebroDarklord` precisa das duas pontas para saber se o Dark
        // Honest vale — a janela de corrente só diz o código do atacante.
        internal readonly record struct Batalha(bool Ativa, int AtkCtrl, int AtkSeq, int DefCtrl, int DefSeq, bool Direto);
        Batalha _batalhaAtual;

        /// <summary>
        /// O que AINDA ESTÁ no deck e no Extra do NPC — a lista de construção
        /// menos o que foi comprado ou saiu de lá, mais o que voltou. É o que diz
        /// que uma carta morreu DE VEZ: a Polymerization com o Extra vazio, o Black
        /// Illusion Ritual com o Relinquished já gasto (16/12/2026). A lista de
        /// construção sozinha (`ListaDoDeck`) não sabe nada disso.
        /// </summary>
        readonly List<uint>[] _deckRestante = { new(), new() };
        readonly List<uint>[] _extraRestante = { new(), new() };

        // Alimentado pelo MSG_MOVE — é o que a IA do NPC usa para "ver" a mesa.
        readonly Dictionary<(int player, int seq), (uint code, int pos)> _board = new();

        // A última linha de ATK/DEF que o front já recebeu, por zona de monstro.
        // O código entra na comparação porque a zona é reaproveitada: sem ele, um
        // monstro novo com o mesmo ATK do anterior herdaria o "isso eu já contei".
        readonly Dictionary<(int player, int seq),
            (uint code, int pos, int atk, int baseAtk, int def, int baseDef)> _statsDitos = new();

        // Mão de cada jogador e quantas zonas de magia/armadilha (SZONE) estão
        // ocupadas — a IA usa para achar o Reborn na mão e não afogar as magias
        // com armadilhas setadas. Alimentados pelo MSG_DRAW e pelo MSG_MOVE.
        readonly List<uint>[] _hand = { new(), new() };
        /// <summary>
        /// **O que eu VI ir para a mão dele** — buscado do deck, recuperado do
        /// cemitério ou resgatado das banidas. Pelas regras, uma carta adicionada
        /// à mão por efeito é mostrada ao adversário, então isto é PÚBLICO: um
        /// humano do outro lado da mesa lembraria da mesma coisa.
        ///
        /// Sai da lista quando a carta deixa a mão — a memória responde "o que
        /// eu sei que está na mão dele AGORA", e não um histórico. Guardar o que
        /// já foi jogado faria o NPC apostar num corpo que ele viu entrar em
        /// campo.
        /// </summary>
        readonly List<uint>[] _vistosNaMao = { new(), new() };
        readonly int[] _st = { 0, 0 };
        // Modelo da zona de magia/armadilha, por (jogador, sequência), com a
        // POSIÇÃO. Serve para duas perguntas que o NPC precisa fazer: "o
        // oponente tem carta setada?" (vale gastar remoção) e "ele tem uma
        // contínua aberta?" (ex.: Call of the Haunted, que ao ser destruída leva
        // junto o monstro revivido). Alimentado pelo MSG_MOVE e pelo POS_CHANGE.
        readonly Dictionary<(int player, int seq), (uint code, int pos)> _stBoard = new();

        const byte LOCATION_MZONE = 0x4;
        const byte LOCATION_EXTRA = 0x40;
        const byte LOCATION_HAND = 0x2;
        const byte LOCATION_SZONE = 0x8;
        const byte LOCATION_DECK = 0x1;
        const byte LOCATION_GRAVE = 0x10;
        const byte LOCATION_REMOVED = 0x20;

        /// <summary>
        /// A carta está OCULTA para <paramref name="espectador"/>? Virada
        /// (pos &amp; 0xa = face-down) e de OUTRO jogador. O front nunca deve receber
        /// o código dela — senão dá para espiar o que o adversário setou. Confia no
        /// core: é ele que diz a posição. (O código real fica só no `_board`, para
        /// a IA enxergar.)
        ///
        /// O parâmetro `espectador` existe porque num duelo entre DOIS HUMANOS a
        /// mesma jogada tem duas leituras: o que está virado para um está aberto
        /// para o outro. Antes isto era `ctrl != HUMAN`, com `HUMAN` fixo em 0 —
        /// o que só funciona enquanto o jogador 1 for um robô que não recebe tela.
        /// </summary>
        static bool Oculta(int pos, int ctrl, int espectador) =>
            (pos & 0xa) != 0 && ctrl != espectador;
        const int POS_FACEUP = 0x1 | 0x4;   // ataque OU defesa com a face para cima

        /// <summary>
        /// Quem decide pelo NPC. Era sempre o `NpcBrain`; desde 09/12/2026 é
        /// quem o DECK pedir (`#cerebro`) — ver <see cref="Cerebros"/>. O host só
        /// conhece a interface.
        /// </summary>
        readonly ICerebroNpc _npc;
        readonly bool _npcEnabled;

        /// <summary>A DECKLIST com que o NPC entrou no duelo — ver <see cref="ListaDoDeck"/>.</summary>
        readonly uint[] _npcDeckList;

        /// <summary>
        /// O EXTRA DECK com que o NPC entrou no duelo — a mesma ideia da
        /// `_npcDeckList`: o que ele pôs, não o que sobrou. É dele que o
        /// `CerebroSincro` tira as receitas para planejar ("se eu invocar este
        /// Tuner, que Sincro sai?") — o motor só lista o que é invocável AGORA.
        /// </summary>
        readonly uint[] _npcExtraList;

        /// <summary>
        /// **O CEMITÉRIO de cada jogador**, por código, alimentado pelo MSG_MOVE.
        /// É informação PÚBLICA (o cemitério fica aberto na mesa), então não passa
        /// pelo `npcLeitura`. Entrou com o `CerebroSincro`: o Junk Synchron revive
        /// um Nível ≤ 2 do cemitério, o Quillbolt Hedgehog volta de lá sozinho, e
        /// planejar a Sincro sem saber o que está lá é planejar no escuro.
        /// </summary>
        readonly List<uint>[] _grave = { new(), new() };

        /// <summary>
        /// MULTIPLAYER: os dois lados são gente, e ninguém joga por ninguém.
        ///
        /// É o único interruptor do modo. O adversário NPC continua existindo
        /// exatamente como antes — multiplayer é uma opção À PARTE, e lá dentro é
        /// só humano contra humano. Sem este campo ligado, nada muda.
        /// </summary>
        readonly bool _doisHumanos;

        /// <summary>
        /// Este jogador tem alguém de carne e osso decidindo por ele?
        ///
        /// Se NÃO, o motor responde no lugar dele (NpcBrain, ou auto-passe quando a
        /// IA está desligada). Se SIM, a pergunta sobe para a tela e o motor espera.
        /// Toda a diferença entre "duelo contra o NPC" e "duelo entre dois humanos"
        /// mora aqui — nunca num `if` espalhado pelas regras.
        /// </summary>
        bool EhHumano(int player) => _doisHumanos || player == HUMAN;
        List<object> _events;   // para o NPC registrar o que fez
        uint? _pendingFieldSpellEvent; // Bônus de Campo injetado antes do 1º Advance()
        byte _fieldSpellController;    // de quem é esse Bônus de Campo (0 jogador, 1 NPC)

        /// <summary>Gancho de diagnóstico do SELECT_CHAIN cru (só o --probe-chain liga).</summary>
        public static Action<byte[], int, int> ChainProbe;

        // ---- o que abriu a janela de corrente (ver Question.chainTrigger*) ----
        // Só o CÓDIGO e o CONTROLADOR são lidos das mensagens de gatilho: os dois
        // ficam nos primeiros 6 bytes (code(4) + controller(1) do loc_info), a
        // parte do layout que não muda entre versões do core. O resto (posição,
        // desc, tamanho da corrente) não interessa aqui, e ler menos é justamente
        // o que evita o desalinhamento silencioso que o handoff descreve.
        string _gatilhoKind = "";
        uint _gatilhoCode;
        int _gatilhoPlayer = -1;

        // Os ELOS da corrente em montagem (o codigo de cada carta ativada, na
        // ordem) e a carta cujo elo esta' RESOLVENDO agora. Alimentados pelo
        // MSG_CHAINING (70) e pelo MSG_CHAIN_SOLVING (72), zerados no
        // MSG_CHAIN_END (74).
        //
        // Existem para dizer QUEM esta' perguntando: "declare um numero" e
        // "ordene estas cartas" chegam no meio de uma resolucao sem codigo de
        // carta nenhum, e sem isto a tela pede um numero sem dizer para que. O
        // gatilho acima nao serve: ele e' a ULTIMA carta ativada, e numa corrente
        // de dois elos quem resolve primeiro e' justamente a outra.
        readonly List<uint> _elos = new();
        uint _resolvendo;

        void MarcaGatilho(string kind, byte[] d, int o)
        {
            _gatilhoKind = kind;
            _gatilhoCode = BitConverter.ToUInt32(d, o + 1) & 0x7FFFFFFF;
            _gatilhoPlayer = d[o + 5] <= 1 ? d[o + 5] : -1;
        }

        /// <summary>
        /// O gatilho da DECLARACAO DE ATAQUE — o unico que nao sai da propria
        /// mensagem.
        ///
        /// O MSG_ATTACK nao traz codigo nenhum: sao dois `loc_info`
        /// (`ctrl loc seq pos`), e so'. Quem sabe QUAL carta esta' naquela zona
        /// e' o modelo de campo que este parser ja' mantem (`_board`), entao o
        /// codigo vem de la'.
        ///
        /// Sem isto a janela de resposta ao ataque chegava ao front SEM gatilho,
        /// e a unica frase honesta que sobrava era a da mudanca de fase: *"Seu
        /// oponente esta' indo para a Battle Step — deseja ativar uma carta?"*,
        /// no exato momento em que um monstro dele vinha para cima do seu. E'
        /// a janela mais importante do duelo (Mirror Force, Waboku, Negate
        /// Attack, Sakuretsu) e era a unica sem nome.
        ///
        /// Para o `NpcBrain` isto NAO muda nada de proposito: `ValeNegar` so'
        /// sabe medir invocacao, magia e armadilha, entao um gatilho de ataque
        /// cai no "nao sei avaliar" e ele continua sem gastar negacao ali —
        /// exatamente o que ja' acontecia quando o gatilho vinha vazio.
        /// </summary>
        void MarcaGatilhoDoAtaque(byte atkCtrl, int atkSeq)
        {
            _gatilhoKind = "attack";
            _gatilhoCode = _board.TryGetValue((atkCtrl, atkSeq), out var quem) ? quem.code : 0u;
            _gatilhoPlayer = atkCtrl <= 1 ? atkCtrl : -1;
        }

        /// <summary>
        /// A janela fechou (invocação concluída, corrente resolvida, turno novo):
        /// esquece o gatilho. Um gatilho velho é pior que gatilho nenhum — faria
        /// o NPC negar "a invocação do turno passado".
        /// </summary>
        void LimpaGatilho()
        {
            _gatilhoKind = ""; _gatilhoCode = 0; _gatilhoPlayer = -1;
        }

        public sealed class Question
        {
            public string kind;                  // idle | place | battle | position | chain | unknown
            public int player;
            public List<Act> summonable = new();
            // Invocação Especial disponível AGORA vinda do Extra Deck (Sincro/Xyz
            // com material já em campo). location vem 0x40 (LOCATION_EXTRA).
            public List<Act> spSummonable = new();
            public List<Act> settable = new();   // monstros setáveis (facedown defense)
            public List<Act> settableST = new(); // magias/armadilhas setáveis
            public List<Act> activatable = new();// cartas ativáveis AGORA (condição ok)
            // Cartas em campo que podem MUDAR DE POSIÇÃO agora. Quem decide se
            // pode é o motor: monstro invocado neste turno não entra na lista,
            // e é assim que a regra "só vira no turno seguinte" se aplica sozinha.
            public List<Act> repositionable = new();
            public bool canBattle, canEnd;
            public bool canMain2;                // battle: dá para ir à Main Phase 2
            public List<int> zones = new();      // place: zonas livres
            public string zoneType = "m";        // "m" = monstro, "s" = magia/armadilha
            public List<Act> attackers = new();  // battle
            public int selMin, selMax, selCount; // select_card: quantas escolher / total
            public bool cancelable;
            public bool canFinish;               // selectunselect: já dá para encerrar
            public int sumNeeded;                // selectsum: quanto ainda falta somar
            public bool sumOverflow;             // selectsum: soma "OU MAIS" (ritual) vs exata
            public bool chainForced;             // chain: TEM de ativar algo (não pode recusar)
            // chain: o `speCount` do cabeçalho do SELECT_CHAIN — a marca que o
            // PRÓPRIO motor põe na janela (medido em `--test-gatilhos`):
            //   0x7f = ESCOLHA DE GATILHOS. Dois ou mais efeitos de gatilho
            //          opcionais dispararam juntos ("quando for Invocado por
            //          Sincro: compre 1" + o Arrive in Light; o Stardust Synchron
            //          + os Stardust Trail do Cemitério). Passar é PERDÊ-LOS — o
            //          mesmo gatilho sozinho chega como `yesno` (EFFECTYN).
            //   1..n = há efeito no momento dele (um gatilho da MÃO, uma
            //          resposta à ativação).
            //   0    = rotina: livre encadeamento numa troca de fase.
            // É o `select_trigger = (specount == 0x7f)` dos clientes do YGOPro/
            // EDOPro, que nunca passam essa janela sozinhos.
            public int chainSpeCount;
            // O QUE abriu esta janela de corrente. O SELECT_CHAIN só lista as
            // MINHAS cartas ativáveis — ele não diz a que elas estariam
            // respondendo. Sem isto o NPC decidiria uma negação no escuro
            // (pagar metade dos LP para negar um Pote da Ganância). Vem das
            // mensagens que o motor manda ANTES da janela: MSG_SUMMONING /
            // MSG_SPSUMMONING (invocação em andamento) e MSG_CHAINING (carta
            // que acabou de ser ativada).
            public string chainTriggerKind = "";  // "summon" | "activation" | "attack" | ""
            public uint chainTriggerCode;         // a carta invocada/ativada
            public int chainTriggerPlayer = -1;   // de quem é (−1 = não sei)
            // chain: DE QUEM É O TURNO (MSG_NEW_TURN; −1 = não sei). A Eye of
            // Illusion só rouba no turno do oponente, e a janela de corrente é a
            // mesma nos dois turnos — sem isto o NPC não tem como saber qual é.
            public int turnPlayer = -1;
            public uint askCode;                 // yesno (EFFECTYN) / position: carta em questão; announcenumber / sortcard: a carta RESOLVENDO; announceattrib: a que pergunta, resolvendo OU sendo ativada (ver QuemPergunta) (0 = não sei)
            // yesno (EFFECTYN): QUAL efeito da carta esta' sendo oferecido.
            public ulong askDesc; public string askText;
            public byte posMask;                 // position: posições que o motor aceita
            // selectoption: ids de texto do motor. 64 bits porque a descrição de
            // uma carta é `code << 20 | indice` (ver ParseSelectOption) — em 32
            // ela não cabe. Os ids de sistema (60/61, a moeda) continuam
            // pequenos, então a tela compara com eles do mesmo jeito.
            public List<ulong> options = new();
            /// <summary>
            /// O texto de cada opção, na MESMA ordem de <see cref="options"/> —
            /// null onde o motor usa um texto de sistema, que não mora no
            /// cards.cdb. Sem ele a tela só sabia numerar ("Opção 1", "Opção 2"),
            /// que é justamente o que não se pode escolher às cegas.
            /// </summary>
            public List<string> optionTexts = new();
            public List<Sel> choices = new();    // cartas oferecidas na seleção
            public int rawType;                  // tipo bruto da mensagem (p/ "unsupported")
            // announcecard: os CÓDIGOS que o filtro do script deixa declarar (ver
            // ParseAnnounceCard). Nulo nas outras perguntas.
            public List<uint> declaraveis;
            // announcecard: o filtro cru, a pilha de OPCODE. Fica no servidor: os
            // opcodes passam de 2^53 e chegariam tortos ao JS.
            [System.Text.Json.Serialization.JsonIgnore]
            public List<ulong> filtro;
        }
        /// <summary>
        /// Uma opção do idle. `location`/`sequence` dizem ONDE a carta está —
        /// sem isso o front não consegue ligar a opção à zona certa do tabuleiro
        /// (a mão casa por código, mas o campo precisa da posição exata).
        /// </summary>
        public struct Act
        {
            public uint code; public int index;
            public byte controller, location; public int sequence;
            public bool canDirect;   // battlecmd: pode atacar direto (campo vazio)
            // QUAL efeito desta carta esta' sendo oferecido (ver DescricaoDoEfeito).
            // Uma carta com dois efeitos ativaveis aparece DUAS vezes na lista,
            // com o mesmo codigo e a mesma arte — so' o `desc` as separa.
            public ulong desc; public string descText;
        }

        /// <summary>Carta oferecida num SELECT_CARD / SELECT_TRIBUTE.</summary>
        public struct Sel
        {
            public uint code; public int index;
            public byte controller, location; public int sequence;
            public byte release;   // quantos tributos esta carta vale
            public int param;      // select_sum: quanto esta carta soma (nível)
            public bool hidden;    // carta virada do oponente: código omitido (code=0)
            // Corrente: QUAL efeito da carta seria encadeado (ver DescricaoDoEfeito).
            public ulong desc; public string descText;
        }

        public sealed class Result
        {
            /// <summary>
            /// Eventos com a informação COMPLETA — inclusive o código de carta que
            /// está virada. Isto NUNCA vai para a rede como está.
            ///
            /// `JsonIgnore` é a trava: quem serializar um `Result` direto manda um
            /// objeto sem `events` e percebe na hora. Sem ela, esquecer de projetar
            /// num caminho novo entregaria ao jogador o código do que o adversário
            /// baixou — e ninguém veria erro nenhum, só alguém "adivinhando" o
            /// Mirror Force antes de atacar.
            /// </summary>
            [System.Text.Json.Serialization.JsonIgnore]
            public List<object> events = new();

            public Question question;            // null se acabou
            public bool ended;

            /// <summary>
            /// COMO acabou, para quem grava o desfecho (a arena, `WebServer.Arena`):
            /// o vencedor (0/1, ou -1 empate) quando o motor declarou o fim, e
            /// `travou` quando quem encerrou foi a guarda do laço — aí não há
            /// vencedor nenhum, e ler o `winner` de um evento que não o tem daria 0,
            /// isto é, uma VITÓRIA do jogador num duelo que simplesmente parou.
            /// Fora da rede pelo mesmo motivo do `events`: a página já recebe o fim
            /// pelo evento `end`.
            /// </summary>
            [System.Text.Json.Serialization.JsonIgnore]
            public int? vencedor;
            [System.Text.Json.Serialization.JsonIgnore]
            public bool travou;

            /// <summary>
            /// A resposta pronta para UM jogador: os mesmos eventos, com o que ele
            /// não pode ver apagado. Chame uma vez por espectador.
            /// </summary>
            public object Para(byte espectador) => new
            {
                // `Where(!= null)`: alguns eventos não são "apagados", são
                // SUPRIMIDOS — o `stats` de um monstro virado não existe para quem
                // não é o dono dele.
                events = events.Select(e => Projetar(e, espectador))
                               .Where(e => e != null).ToList(),

                // A pergunta é de UM jogador. Mandá-la para o outro entregaria a
                // jogada que ele está montando (os alvos oferecidos dizem muito) e
                // ainda deixaria os dois com botão para clicar na mesma decisão.
                // Quem não é o perguntado recebe `null` e simplesmente espera.
                question = question != null && question.player == espectador ? question : null,

                ended,
            };

            /// <summary>
            /// Apaga de UM evento o que <paramref name="espectador"/> não pode ver.
            ///
            /// Quatro tipos carregam segredo:
            ///   `move` / `pos` — carta virada no campo de outro jogador;
            ///   `draw`         — a compra é sempre do dono, ninguém mais vê o quê;
            ///   `stats`        — ATK/DEF de um monstro VIRADO diz o que ele é, então
            ///                    o evento inteiro é suprimido para quem não é o dono.
            /// O resto passa intacto: LP, fase, corrente e batalha são públicos, e
            /// é assim que o duelo é jogado na mesa também.
            ///
            /// Devolver `null` = o evento não existe para este espectador.
            /// </summary>
            static object Projetar(object ev, byte espectador)
            {
                var t = ev.GetType();
                string tipo = t.GetProperty("type")?.GetValue(ev) as string;

                if (tipo == "stats")
                {
                    // Sem `pos` no evento (o `stats` do MSG_EQUIP), a carta é
                    // necessariamente aberta — equipamento não mira carta virada.
                    var pProp = t.GetProperty("pos");
                    if (pProp != null)
                    {
                        int p = Convert.ToInt32(pProp.GetValue(ev) ?? 0);
                        int c = Convert.ToInt32(t.GetProperty("controller")?.GetValue(ev) ?? 0);
                        if (Oculta(p, c, espectador)) return null;
                    }
                    return ev;
                }

                if (tipo == "move" || tipo == "pos")
                {
                    int pos = Convert.ToInt32(t.GetProperty("pos")?.GetValue(ev) ?? 0);
                    int ctrl = Convert.ToInt32(t.GetProperty("controller")?.GetValue(ev) ?? 0);
                    if (!Oculta(pos, ctrl, espectador)) return ev;

                    var d = Campos(ev, t);
                    d["code"] = 0u;
                    d["hidden"] = true;
                    return d;
                }

                if (tipo == "draw")
                {
                    int dono = Convert.ToInt32(t.GetProperty("player")?.GetValue(ev) ?? 0);
                    if (dono == espectador) return ev;

                    // Compra do adversário: ele comprou N cartas, e é só o que se vê.
                    var d = Campos(ev, t);
                    if (d.TryGetValue("cards", out var cs) && cs is System.Collections.IEnumerable lista)
                    {
                        var anon = new List<object>();
                        foreach (var _ in lista) anon.Add(new { code = 0u, hidden = true });
                        d["cards"] = anon;
                    }
                    return d;
                }

                return ev;
            }

            /// <summary>Objeto anônimo → dicionário, para poder reescrever um campo.</summary>
            static Dictionary<string, object> Campos(object ev, Type t)
            {
                var d = new Dictionary<string, object>();
                foreach (var p in t.GetProperties()) d[p.Name] = p.GetValue(ev);
                return d;
            }
        }

        /// <param name="npcLeitura">
        /// NPC **avançado**: enxerga a mão do jogador e as cartas baixadas dele.
        /// É o único ponto onde a dificuldade existe — e é de encanamento, não de
        /// regra: um NPC **iniciante** recebe a visão honesta (só o que está com a
        /// face para cima) e, sem conhecer as cartas, todas as regras de leitura
        /// do `NpcBrain` simplesmente não têm o que avaliar e não disparam. Os
        /// dois sabem jogar igual; só um deles sabe o que você tem.
        /// </param>
        /// <param name="doisHumanos">
        /// MULTIPLAYER. Liga o modo em que ninguém joga por ninguém: as perguntas
        /// dos DOIS jogadores sobem para quem chamou, e o duelo espera. Desliga o
        /// NPC junto — no multiplayer é humano contra humano, e um robô decidindo
        /// pelo jogador 1 no meio seria pior que não ter modo nenhum.
        /// </param>
        public InteractiveDuel(string streamingAssets, uint[] deck, ulong seed,
                               ulong flags = 0, bool npc = true, uint[] npcDeck = null,
                               uint[] extra = null, uint[] npcExtra = null, uint? fieldSpell = null,
                               bool npcLeitura = false, bool doisHumanos = false,
                               int fieldSpellController = 0, CartaCustom[] cartasCustom = null,
                               uint[] maoInicial = null, int tamanhoMao = DuelSession.TAMANHO_MAO_PADRAO,
                               string npcCerebro = null)
        {
            // Sem `npcDeck` o oponente joga com o SEU deck; o Extra segue a mesma
            // regra, senão ele duelaria com o seu main e o extra de outro deck.
            _s = new DuelSession(streamingAssets, deck, npcDeck ?? deck, seed, flags,
                                 extra, npcDeck != null ? npcExtra : (npcExtra ?? extra), fieldSpell,
                                 fieldSpellController, cartasCustom, maoInicial, tamanhoMao);
            _doisHumanos = doisHumanos;
            _npcEnabled = npc && !doisHumanos;
            // Sem `npcDeck` o oponente joga com o SEU deck — a mesma regra da
            // linha acima, e por isso a lista tem de seguir a mesma escolha.
            _npcDeckList = npcDeck ?? deck ?? Array.Empty<uint>();
            // O Extra segue a MESMA escolha que a `DuelSession` fez acima.
            _npcExtraList = (npcDeck != null ? npcExtra : (npcExtra ?? extra)) ?? Array.Empty<uint>();
            _deckRestante[1 - HUMAN].AddRange(_npcDeckList);
            _extraRestante[1 - HUMAN].AddRange(_npcExtraList);
            var nucleo = new NpcBrain(_s.Cards, FaceUpMonsters, m => Log.Info($"[npc] {m}"),
                                npcLeitura ? HandOf : HandHonesta,
                                StCountOf, FaceUpMonstersPos, SetStCountOf, FaceUpStOf, LpOf,
                                npcLeitura ? AllMonstersPos : MonstrosHonestos,
                                npcLeitura ? SetStOf : SetStHonesto,
                                // ATK/DEF ao vivo dos DOIS lados. Não é leitura
                                // escondida (não depende do `npcLeitura`): o
                                // bônus de um Equip/magia de campo está com a
                                // face para cima na mesa, um humano também o vê.
                                StatsEmCampo,
                                // As zonas com corpo CONDENADO (Instant/Ready
                                // Fusion). Como o ATK ao vivo, nao e' leitura
                                // escondida: o corpo esta' com a face para cima e
                                // um humano tambem sabe que ele some na End Phase.
                                CorpoCondenado,
                                // A decklist do PRÓPRIO NPC. Também não depende
                                // do `npcLeitura`: ninguém precisa de permissão
                                // para saber o que pôs no próprio deck.
                                ListaDoDeck,
                                // O que QUALQUER UM sabe sobre uma carta virada:
                                // que ela está ali, e quantos tributos ela custou.
                                // Ver `ViradosDele`.
                                ViradosDele,
                                // E o que ele viu ir para a mão dele — a memória
                                // com que se aposta em qual carta foi setada.
                                VistosNaMaoDele,
                                // O que AINDA resta no deck e no Extra do NPC, e os
                                // corpos que morrem na End Phase (16/12/2026).
                                deckRestanteOf: DeckRestante,
                                extraRestanteOf: ExtraRestante,
                                morreNoFimOf: MorreNoFim,
                                cemiterioOf: CemiterioDe,
                                // O monstro roubado até o fim do turno (17/12/2026).
                                voltaAoDonoOf: VoltaAoDono);
            // O cérebro do DECK. O de Sincro não substitui o núcleo: ele decide o
            // que é dele (planejar e invocar Sincro) e pergunta ao núcleo o resto —
            // batalha, corrente, posição, armadilha a baixar.
            string cerebro = Cerebros.Normalizar(npcCerebro);
            _npc = cerebro == Cerebros.SINCRO
                ? new CerebroSincro(nucleo, _s.Cards, m => Log.Info($"[npc] {m}"),
                                    // Campo dos dois lados: o próprio inteiro, o do
                                    // jogador com a mesma honestidade do núcleo.
                                    npcLeitura ? AllMonstersPos : MonstrosHonestos,
                                    npcLeitura ? HandOf : HandHonesta,
                                    CemiterioDe, ExtraDoDeck, StatsEmCampo)
                : cerebro == Cerebros.MAJESTIC
                ? new CerebroMajestic(nucleo, _s.Cards, m => Log.Info($"[npc] {m}"),
                                      npcLeitura ? AllMonstersPos : MonstrosHonestos,
                                      npcLeitura ? HandOf : HandHonesta,
                                      CemiterioDe, ExtraDoDeck, StatsEmCampo,
                                      // A decklist de construção: o que ainda pode
                                      // estar no deck para o tutor e a Illumination.
                                      ListaDoDeck)
                : cerebro == Cerebros.DARKLORD
                ? new CerebroDarklord(nucleo, _s.Cards, m => Log.Info($"[npc] {m}"),
                                      npcLeitura ? AllMonstersPos : MonstrosHonestos,
                                      npcLeitura ? HandOf : HandHonesta,
                                      CemiterioDe, DeckRestante, FaceUpStOf, SetStOf, StatsEmCampo, LpOf,
                                      VoltaAoDono, () => _turnos, () => _batalhaAtual)
                : nucleo;
            Log.Info($"[npc] nivel: {(npcLeitura ? "AVANCADO (le a mao e as cartas baixadas)" : "iniciante (so' o que esta com a face para cima)")}");
            Log.Info($"[npc] cerebro: {(_npc is CerebroDarklord ? "darklord (rouba, varre com o Zerato e reanima as Darklord)" : _npc is CerebroMajestic ? "majestic (planeja o Majestic Star Dragon sobre o de Sincro)" : _npc is CerebroSincro ? "sincro (planeja Invocacao-Sincro; o resto e' o nucleo)" : "padrao (NpcBrain)")}");
            // `DuelSession` já colocou a carta no motor (antes de OCG_StartDuel),
            // mas isso não gera MSG_MOVE — o front só sabe de campo por evento.
            // Sem isto, o Bônus de Campo funciona (o motor aplica o efeito) mas
            // a tela nasce com a zona de campo vazia, como se não tivesse nada.
            _pendingFieldSpellEvent = fieldSpell;
            _fieldSpellController = (byte)(fieldSpellController == 1 ? 1 : 0);
        }

        /// <summary>O monstro nesta zona e' um corpo CONDENADO? (ver `_condenadas`).</summary>
        internal bool CorpoCondenado(int player, int seq) => _condenadas.Contains((player, seq));

        /// <summary>Cartas na mão de um jogador (para a IA achar Reborn/dragões).</summary>
        IReadOnlyList<uint> HandOf(int player) =>
            player >= 0 && player <= 1 ? _hand[player] : (IReadOnlyList<uint>)Array.Empty<uint>();

        /// <summary>
        /// A mão do ADVERSÁRIO, para o raio-x de diagnóstico do admin — e SÓ
        /// quando o adversário é um NPC.
        ///
        /// A trava não é formalidade: num duelo entre dois humanos quem hospeda
        /// roda o motor e este processo tem a mão do OUTRO jogador na memória
        /// (ver `web/js/ponte.js`). Devolvê-la seria transformar um diagnóstico
        /// de cérebro de NPC numa trapaça contra uma pessoa. Contra o NPC não há
        /// ninguém do outro lado para enganar: a mão dele é decidida pelo mesmo
        /// processo que a está mostrando.
        ///
        /// Devolve `null` — não uma lista vazia — quando não se aplica: "não
        /// posso mostrar" e "ele está sem cartas" são respostas diferentes, e a
        /// tela precisa saber qual das duas é.
        /// </summary>
        public IReadOnlyList<uint> MaoDoNpc() =>
            _npcEnabled && !_doisHumanos ? _hand[1 - HUMAN] : null;

        /// <summary>
        /// A mão do JOGADOR — para as suítes, e só.
        ///
        /// Ela não vai para lugar nenhum pela rede (a do jogador já está na tela
        /// dele; o que precisava de guarda é a do NPC, e essa é a `MaoDoNpc`).
        /// Existe porque um teste que monta uma situação de mão precisa PROVAR
        /// que a montou: sem isto, um embaralhamento que não deu a carta certa é
        /// indistinguível de um motor que não oferece a jogada — e as duas
        /// coisas se parecem exatamente com "a carta não funciona". Foi assim
        /// que a primeira versão de `--test-synthesis` acusou um bug que era
        /// dela mesma.
        /// </summary>
        internal IReadOnlyList<uint> MaoDoJogador() => _hand[HUMAN];

        // ---- visão HONESTA (NPC iniciante) ----
        //
        // O recorte é sempre o mesmo: do lado do JOGADOR, só o que ele mesmo
        // mostraria; do próprio lado, tudo — ninguém "esquece" as próprias
        // cartas. Sem os códigos do outro lado, as regras de leitura do
        // NpcBrain não têm o que avaliar e ficam quietas sozinhas.

        /// <summary>Mão: a do jogador some, a do próprio NPC continua.</summary>
        IReadOnlyList<uint> HandHonesta(int player) =>
            player == HUMAN ? Array.Empty<uint>() : HandOf(player);

        /// <summary>Campo: do lado do jogador, só os monstros com a face para cima.</summary>
        IReadOnlyList<(uint code, int pos, int seq)> MonstrosHonestos(int player) =>
            player != HUMAN
                ? AllMonstersPos(player)
                : AllMonstersPos(player).Where(m => (m.pos & POS_FACEUP) != 0).ToList();

        /// <summary>
        /// **Os monstros VIRADOS de um lado, e o que qualquer um sabe deles.**
        ///
        /// Uma carta com a face para baixo esconde QUAL carta ela é — não que
        /// ela existe, e não o que ela custou para entrar. Quem está na mesa viu
        /// o outro setar; viu se ele tributou, e quantos. E isso LIMITA o nível:
        ///
        ///   sem tributo   → nível ≤ 4
        ///   1 tributo     → nível 5 ou 6
        ///   2 tributos    → nível ≥ 7
        ///
        /// O nível vem do nível REAL da carta, e isso não é leitura escondida —
        /// é o caminho curto para o mesmo fato: um monstro de nível 4 foi posto
        /// sem tributo, necessariamente. O que sai daqui é só a FAIXA, nunca a
        /// carta: `código` não viaja, e quem recebe não tem como voltar dela
        /// para o monstro. Rastrear os tributos pelos eventos daria o mesmo
        /// número por um caminho mais longo e com mais chance de errar.
        ///
        /// É por isso que vale para os DOIS níveis de NPC: o iniciante também
        /// tem direito a esta conta, porque ela é pública.
        /// </summary>
        /// <summary>
        /// As cartas que eu VI irem para a mão dele (`_vistosNaMao`), para o
        /// cérebro apostar em qual foi setada. Público — ver o campo.
        /// </summary>
        IReadOnlyList<uint> VistosNaMaoDele(int player) =>
            player >= 0 && player <= 1 ? _vistosNaMao[player] : (IReadOnlyList<uint>)Array.Empty<uint>();

        IReadOnlyList<(int seq, int nivelMax)> ViradosDele(int player) =>
            AllMonstersPos(player)
                .Where(m => (m.pos & POS_FACEUP) == 0)
                .Select(m => (m.seq, nivelMax: FaixaDeNivel(_s.Cards.Stats(m.code).Level)))
                .ToList();

        /// <summary>O teto de nível que os tributos pagos denunciam.</summary>
        static int FaixaDeNivel(int nivel) => nivel <= 4 ? 4 : nivel <= 6 ? 6 : 12;

        /// <summary>Magias/armadilhas viradas: as do jogador somem (ele só sabe
        /// que existe alguma coisa ali, o que `SetStCountOf` já conta).</summary>
        IReadOnlyList<uint> SetStHonesto(int player) =>
            player == HUMAN ? Array.Empty<uint>() : SetStOf(player);

        /// <summary>
        /// **A decklist do PRÓPRIO NPC** — o que ele pôs no deck, não o que
        /// sobrou dentro dele.
        ///
        /// Não passa pelo `npcLeitura` e nem por isso é leitura escondida: todo
        /// jogador conhece o próprio deck, e é com isso que se decide adiantar um
        /// Foolish Burial ("o meu deck tem três Monster Reborn"). Do lado do
        /// JOGADOR devolve vazio, sempre — a decklist do outro é a única coisa
        /// aqui que nem o NPC avançado pode ver, porque não existe mesa nenhuma
        /// de onde ela se deduza.
        /// </summary>
        IReadOnlyList<uint> ListaDoDeck(int player) =>
            player == HUMAN ? Array.Empty<uint>() : _npcDeckList;

        /// <summary>O Extra Deck de CONSTRUÇÃO do NPC — mesma regra da `ListaDoDeck`.</summary>
        IReadOnlyList<uint> ExtraDoDeck(int player) =>
            player == HUMAN ? Array.Empty<uint>() : _npcExtraList;

        /// <summary>O que ainda resta no deck / no Extra do NPC (ver `_deckRestante`).</summary>
        IReadOnlyList<uint> DeckRestante(int player) =>
            player == HUMAN || player < 0 || player > 1 ? Array.Empty<uint>() : _deckRestante[player];
        IReadOnlyList<uint> ExtraRestante(int player) =>
            player == HUMAN || player < 0 || player > 1 ? Array.Empty<uint>() : _extraRestante[player];

        /// <summary>O monstro nesta zona morre na End Phase (ver `_morremNoFim`).</summary>
        internal bool MorreNoFim(int player, int seq) => _morremNoFim.Contains((player, seq));

        /// <summary>O monstro nesta zona foi roubado e volta ao dono na End Phase (ver `_voltaAoDono`).</summary>
        internal bool VoltaAoDono(int player, int seq) => _voltaAoDono.Contains((player, seq));

        /// <summary>O cemitério de um jogador, por código (ver `_grave`). Público.</summary>
        internal IReadOnlyList<uint> CemiterioDe(int player) =>
            player >= 0 && player <= 1 ? _grave[player] : (IReadOnlyList<uint>)Array.Empty<uint>();

        /// <summary>Zonas de magia/armadilha ocupadas de um jogador.</summary>
        int StCountOf(int player) => player >= 0 && player <= 1 ? _st[player] : 0;

        /// <summary>
        /// LP de um jogador. O NPC precisa disto para as armadilhas de contra que
        /// se pagam em vida (Solemn Judgment cobra METADE, Seven Tools cobra 1000):
        /// sem olhar o próprio LP ele negaria uma invocação qualquer e se mataria.
        /// </summary>
        int LpOf(int player) => player >= 0 && player <= 1 ? _lp[player] : 0;

        /// <summary>
        /// Monstros com a face para cima de um jogador. Só face para cima de
        /// propósito: o NPC não deve "ler" o ATK de uma carta setada, que ele não
        /// teria como conhecer.
        /// </summary>
        IReadOnlyList<uint> FaceUpMonsters(int player)
        {
            var list = new List<uint>();
            foreach (var kv in _board)
                if (kv.Key.player == player && (kv.Value.pos & POS_FACEUP) != 0)
                    list.Add(kv.Value.code);
            return list;
        }

        /// <summary>
        /// Os mesmos monstros, mas COM a posição.
        ///
        /// Sem isto o NpcBrain não distinguia ataque de defesa e atacava uma
        /// Mystical Elf (800/2000) deitada com um Battle Ox (1700): ele comparava
        /// com os 800 de ATK, quando a batalha real é contra 2000 de DEF.
        /// </summary>
        IReadOnlyList<(uint code, int pos)> FaceUpMonstersPos(int player)
        {
            var list = new List<(uint, int)>();
            foreach (var kv in _board)
                if (kv.Key.player == player && (kv.Value.pos & POS_FACEUP) != 0)
                    list.Add((kv.Value.code, kv.Value.pos));
            return list;
        }

        /// <summary>
        /// TODOS os monstros do jogador, inclusive os VIRADOS, com a posição.
        ///
        /// É informação que um humano não teria — e é de propósito. O NPC "lê" o
        /// campo baixado do adversário para medir o risco de cada ataque em vez
        /// de se jogar às cegas contra uma parede de 2000 de DEF. As regras que
        /// medem AMEAÇA continuam usando só o que está com a face para cima
        /// (`FaceUpMonsters`): um monstro deitado não ataca ninguém, então
        /// contá-lo como ameaça só deixaria o NPC medroso à toa.
        /// </summary>
        /// A `sequence` vai junto porque é por ela que o motor identifica a zona
        /// numa mudança de posição (`repositionable`): sem ela, com dois monstros
        /// iguais em campo o NPC deitaria o errado.
        IReadOnlyList<(uint code, int pos, int seq)> AllMonstersPos(int player)
        {
            var list = new List<(uint, int, int)>();
            foreach (var kv in _board)
                if (kv.Key.player == player) list.Add((kv.Value.code, kv.Value.pos, kv.Key.seq));
            return list;
        }

        /// <summary>
        /// As magias/armadilhas VIRADAS do jogador, com o código real — o
        /// complemento de `FaceUpStOf`. É o que deixa o NPC saber que existe uma
        /// Mirror Force esperando, em vez de só saber que "tem alguma coisa ali".
        /// </summary>
        IReadOnlyList<uint> SetStOf(int player)
        {
            var list = new List<uint>();
            foreach (var kv in _stBoard)
                if (kv.Key.player == player && (kv.Value.pos & 0xa) != 0 && kv.Value.code != 0)
                    list.Add(kv.Value.code);
            return list;
        }

        /// <summary>
        /// Quantas magias/armadilhas do jogador estão VIRADAS (setadas).
        ///
        /// É a informação que falta para o NPC não queimar uma remoção de
        /// magia/armadilha à toa: destruir uma magia que já está resolvendo não
        /// impede nada, então a carta só vale contra o que ainda está baixado.
        /// </summary>
        int SetStCountOf(int player)
        {
            int n = 0;
            foreach (var kv in _stBoard)
                if (kv.Key.player == player && (kv.Value.pos & 0xa) != 0) n++;   // 0x2/0x8 = virada
            return n;
        }

        /// <summary>
        /// Magias/armadilhas do jogador que estão ABERTAS (face para cima), com o
        /// código. É informação pública — qualquer humano as vê. Serve para o NPC
        /// reconhecer alvos que valem uma remoção mesmo sem estarem setados, como
        /// o Call of the Haunted: destruí-lo mata junto o monstro que ele reviveu.
        /// </summary>
        IReadOnlyList<uint> FaceUpStOf(int player)
        {
            var list = new List<uint>();
            foreach (var kv in _stBoard)
                if (kv.Key.player == player && (kv.Value.pos & POS_FACEUP) != 0 && kv.Value.code != 0)
                    list.Add(kv.Value.code);
            return list;
        }

        /// <summary>Vencedor do duelo: 0/1, ou -1 para empate. LP zerado manda; se
        /// ninguém zerou (ex.: deckout), usa o player do MSG_WIN (2 = empate).</summary>
        int Winner()
        {
            bool p0dead = _lp[0] <= 0, p1dead = _lp[1] <= 0;
            if (p1dead && !p0dead) return 0;
            if (p0dead && !p1dead) return 1;
            return _winByte == 0 || _winByte == 1 ? _winByte : -1;
        }

        /// <summary>
        /// **Entrega a pergunta ao humano — varrendo o campo uma última vez.**
        ///
        /// Dentro do laço a `VarrerStats` só roda quando aquela volta trouxe
        /// mensagem (`r.events.Count != antes`), e a guarda é necessária: sem ela
        /// a varredura rodaria nas milhares de voltas mudas, a duas consultas
        /// nativas por monstro. Só que a volta que POSA A PERGUNTA normalmente
        /// não traz evento nenhum — e é justamente nela que o campo já está no
        /// estado final.
        ///
        /// O sintoma era esse: o jogador equipava a espada e o ATK na carta só
        /// subia duas interações depois, quando alguma outra mensagem finalmente
        /// destravasse a varredura ("só mudou quando fui pra Battle Phase"). Com
        /// magia de campo parecia instantâneo por acaso — a ativação dela produz
        /// mensagens depois do ajuste, e a varredura pegava carona.
        ///
        /// Aqui a varredura roda uma vez por ENTREGA, que é O(1) por resposta e
        /// acontece no único instante que importa: quando a tela vai desenhar.
        /// Coberto por `--test-equip` (o `stats` tem de chegar na MESMA resposta
        /// em que o equipamento entra em campo).
        /// </summary>
        Result Entregar(Result r, Question q)
        {
            VarrerStats(r.events);
            r.question = q;
            return r;
        }

        /// <summary>Avança até a sua vez de decidir (ou o fim). Resolve oponente/correntes.</summary>
        public Result Advance()
        {
            var r = new Result();
            _events = r.events;   // o NPC anexa aqui o que decidiu

            // Sintético, só na 1ª chamada: avisa o front que o Bônus de Campo já
            // está na zona (mesmo formato de um MSG_MOVE — fromLoc 0 = "veio do
            // nada", igual a carta nasceu ali).
            if (_pendingFieldSpellEvent.HasValue)
            {
                r.events.Add(new
                {
                    type = "move", code = _pendingFieldSpellEvent.Value,
                    fromCtrl = (byte)0, fromLoc = (byte)0, fromSeq = 0,
                    // O `controller` tem de ser o MESMO do `InjectField`, senão a
                    // tela desenha a carta na zona de campo do lado errado — e o
                    // jogador vê um bônus que na verdade está trabalhando contra
                    // ele. `duel.html` já sabe desenhar os dois lados (seq 5).
                    controller = _fieldSpellController, loc = (byte)0x8, seq = 5, pos = 1,
                });
                _pendingFieldSpellEvent = null;
            }
            for (int guard = 0; guard < 5000; guard++)
            {
                int status = YgoCoreAPI.OCG_DuelProcess(_s.Handle);
                int antes = r.events.Count;
                DrainInto(r.events);
                // Só varre quando o motor de fato disse alguma coisa: ATK/DEF não
                // mudam sozinhos, e a varredura custa duas consultas nativas por
                // monstro em campo. Sem esta guarda ela rodaria a cada volta do laço,
                // inclusive nas milhares que não trazem mensagem nenhuma.
                if (r.events.Count != antes) VarrerStats(r.events);

                // O ocgcore avisa o fim pelo MSG_WIN (não por um status de END quando
                // o LP zera no meio da fase). Ao vê-lo, o host TEM de parar — senão o
                // duelo segue com o LP travado em 0, sem nunca encerrar.
                if (status == END || _gameOver)
                {
                    r.vencedor = Winner();
                    r.events.Add(new { type = "end", winner = r.vencedor.Value });
                    r.ended = true; return r;
                }
                if (status != AWAITING) continue;

                var q = _pending;
                if (q == null) { _s.Respond(I32(-1)); continue; }         // desconhecido: recusa

                // A ORDEM dos efeitos OBRIGATÓRIOS que entram juntos (Toll + Toll
                // Hike cobrando o mesmo ataque, dois gatilhos forçados): um byte -1
                // aceita a ordem do motor. Era "pergunta não suportada" — o duelo
                // PARAVA ali, do NPC e do jogador (17/12/2026).
                if (q.kind == "sortchain") { _s.Respond(new byte[] { 0xff }); continue; }

                // Enquanto uma cadeia está sendo MONTADA só aparecem janelas de
                // corrente; qualquer outra pergunta significa que ela já resolveu.
                // É esse o sinal que zera a memória do NPC de "já encadeei" —
                // sem ele, ele encadearia uma vez e nunca mais.
                if (q.kind != "chain") _npc.ResetCadeia();

                // Corrente (SELECT_CHAIN): janela sem nada some sozinha; com opções,
                // o NPC decide pela sua regra e o humano decide na tela.
                if (q.kind == "chain")
                {
                    if (q.choices.Count == 0) { _s.Respond(I32(-1)); continue; }
                    if (!EhHumano(q.player)) { _s.Respond(NpcChain(q)); continue; }
                    return Entregar(r, q);
                }

                // Ordenar UMA carta, declarar entre UM numero, ou declarar tantos
                // atributos quantos o motor oferece (1 de 1) nao e' decisao:
                // perguntar seria so' uma etapa a mais na tela.
                if (q.kind == "sortcard" && q.choices.Count == 1) { _s.Respond(EncodeSort(new[] { 0 })); continue; }
                if (q.kind == "announcenumber" && q.options.Count == 1) { _s.Respond(I32(0)); continue; }
                if (q.kind == "announceattrib" && q.options.Count == q.selMin) { _s.Respond(I32(MascaraDosPrimeiros(q))); continue; }
                if (q.kind == "announcecard" && q.declaraveis?.Count == 1) { _s.Respond(I32((int)q.declaraveis[0])); continue; }

                // Sem gente do outro lado, o motor joga por ele (NPC ou auto-passe).
                // Com gente, a pergunta sobe e o duelo ESPERA — inclusive quando é a
                // vez do jogador 1, que antes nunca chegava até aqui.
                if (!EhHumano(q.player)) { AutoPass(q); continue; }

                // Alvos de carta são sempre uma decisão visível do jogador. Mesmo
                // com um único alvo legal (ex.: uma Equip Spell e um monstro), o
                // front precisa mostrar qual carta receberá o efeito, em vez de
                // equipar silenciosamente. Tributos continuam automáticos quando
                // não há escolha real.
                if (q.kind == "selectcard") { return Entregar(r, q); }
                if (q.kind == "selecttribute")
                {
                    if (HasRealChoice(q)) { return Entregar(r, q); }
                    _s.Respond(AutoSelect(q));
                    continue;
                }

                // Soma de níveis (ritual): quem escolhe os tributos é o jogador.
                // Só resolvemos sozinho quando existe uma única combinação possível
                // — aí perguntar seria só uma etapa a mais sem decisão nenhuma.
                if (q.kind == "selectsum")
                {
                    if (SomaTemEscolha(q)) { return Entregar(r, q); }
                    _s.Respond(AutoSum(q));
                    continue;
                }

                // Seletor incremental: uma carta por vez. Se já dá para encerrar e
                // não sobrou escolha, encerra; senão devolve pro front escolher.
                if (q.kind == "selectunselect")
                {
                    if (q.choices.Count == 0) { _s.Respond(I32(-1)); continue; }
                    if (q.choices.Count == 1 && !q.canFinish)
                    {
                        _s.Respond(PickOne(q.choices[0].index));  // escolha única: não pergunta
                        continue;
                    }
                    return Entregar(r, q);
                }
                // SELECT_POSITION: quem escolhe é o JOGADOR. Invocação-Ritual (e
                // qualquer Invocação-Especial) pode entrar em ataque OU em defesa
                // com a face para cima — não é Set, é escolha de posição. Antes
                // respondíamos 0x1 aqui e o ritual sempre caía em ataque, sem a
                // pergunta jamais chegar à tela.
                if (q.kind == "position" && EhHumano(q.player)) { return Entregar(r, q); }
                // pergunta que não sei responder: devolve pro front avisar (em vez de
                // travar). O usuário começa um novo duelo.
                if (q.kind == "unsupported") { return Entregar(r, q); }

                // idle / place / battle de um humano -> devolve pro front
                return Entregar(r, q);
            }
            // Estourar o guard significa laço fechado: o motor pede algo que
            // respondemos sempre igual e ele nunca avança. Dizer QUAL pergunta
            // ficou pendente é a diferença entre depurar em minutos ou em horas.
            string travou = _pending == null ? "null" : $"{_pending.kind} p{_pending.player} raw={_pending.rawType}";
            Log.Err($"[guard] laco fechado — pergunta pendente: {travou}");
            r.events.Add(new { type = "end", reason = "guard", stuck = travou });
            r.travou = true;
            r.ended = true;
            return r;
        }

        /// <summary>
        /// Turno do NPC. Com a IA desligada ele só passa o turno (comportamento
        /// antigo, útil para treinar sozinho); ligada, joga pelas regras do
        /// NpcBrain e registra a jogada como evento para o front mostrar.
        /// </summary>
        byte[] NpcIdle(Question q)
        {
            if (!_npcEnabled) return I32(7);

            var play = _npc.Decide(q, q.player);
            _events?.Add(new { type = "npc", action = play.Action, why = play.Why });
            Log.Info($"[npc] {play.Action} -> {play.Why}");

            return play.Action switch
            {
                "activate" => I32((play.Index << 16) | 5),
                "summon" => I32(play.Index << 16),
                "spsummon" => I32((play.Index << 16) | 1),   // Invocacao Especial (Sincro/Xyz/Toon)
                "setmonster" => I32((play.Index << 16) | 3),
                "setspell" => I32((play.Index << 16) | 4),   // seta magia/armadilha
                // Mudar de posição (comando 2). Sem esta linha a jogada caía no
                // `_ =>` lá embaixo e virava "encerra o turno" — o NPC decidia
                // deitar um monstro e o motor recebia End Phase, sem erro nenhum.
                "reposition" => I32((play.Index << 16) | 2),
                "battle" => I32(6),   // vai para a Battle Phase
                _ => I32(7),   // encerra o turno
            };
        }

        /// <summary>Seleção do NPC (tributo/alvo/descarte/reborn) pela regra do brain.</summary>
        /// <summary>
        /// A seleção do NPC, com a REDE DE SEGURANÇA do tamanho.
        ///
        /// O motor pede um número exato de cartas (`selMin`). Respondendo menos,
        /// ele recusa a resposta e repete a mesma pergunta — e o duelo TRAVA sem
        /// erro nenhum, com a tela parada esperando algo que nunca vem. Foi o que
        /// aconteceu com a Graceful Charity (compra 3, descarta 2): uma regra de
        /// escolha dirigida do brain respondia UMA carta para um pedido de duas.
        ///
        /// A causa foi corrigida lá (as escolhas dirigidas só valem para pedido
        /// de uma carta), mas o buraco continuaria aberto para a próxima regra
        /// nova. Aqui a resposta curta é COMPLETADA com as opções que sobraram —
        /// jogada pior, nunca duelo travado — e o log grita, porque uma escolha
        /// completada assim é sempre um erro de regra a corrigir.
        /// </summary>
        byte[] NpcSelect(Question q)
        {
            var idx = _npcEnabled ? _npc.DecideSelect(q, q.player) : null;
            if (idx == null || idx.Count == 0) return AutoSelect(q);

            int precisa = Math.Max(1, q.selMin);
            if (idx.Count < precisa)
            {
                Log.Err($"[npc] a regra devolveu {idx.Count} carta(s) para um pedido de " +
                        $"{precisa} (kind={q.kind}) — completando para o duelo nao travar");
                foreach (var c in q.choices)
                {
                    if (idx.Count >= precisa) break;
                    if (!idx.Contains(c.index)) idx.Add(c.index);
                }
            }
            // A escolha do NPC vira EVENTO, como já viravam a jogada, o ataque
            // e a corrente. Sem isto, decidir QUAL carta ele pega era a única
            // decisão do cérebro que só existia no `Log.Info` — invisível para o
            // registro do duelo na tela e, pior, impossível de conferir num
            // teste de duelo real, que é onde as escolhas dirigidas erram.
            //
            // Os códigos saem de `q.choices`, que o host já projetou: a carta
            // virada do outro lado chega ali com o código zerado, então nada
            // escondido vaza por este caminho.
            _events?.Add(new
            {
                type = "npc",
                action = "select",
                why = "escolhe " + string.Join(", ", idx.Select(i =>
                {
                    var c = q.choices.FirstOrDefault(x => x.index == i);
                    return c.code != 0 ? c.code.ToString() : "(virada)";
                })),
                // Os códigos à parte, para a tela mostrar o NOME da carta em vez
                // do número. `0` é a carta virada, que o host já mascarou.
                codes = idx.Select(i => q.choices.FirstOrDefault(x => x.index == i).code).ToArray(),
            });
            return EncodeSelect(idx);
        }

        /// <summary>
        /// SELECT_UNSELECT_CARD do NPC — o seletor incremental, por onde o motor
        /// pede os MATERIAIS de uma Sincro e os tributos, uma carta por vez.
        ///
        /// Até 09/12/2026 o host respondia aqui por dentro: sempre a primeira
        /// carta. O `NpcBrain` continua fazendo isso (`DecideUnselect`); o
        /// `CerebroSincro` escolhe o material de menor valor e encerra assim que
        /// o motor deixa.
        ///
        /// A REDE DE SEGURANÇA é a mesma ideia da `NpcSelect`: o cérebro nunca é a
        /// última palavra. Encerrar (−1) sem o motor permitir CANCELA a invocação
        /// inteira (o `cancel` do Synchro.Target com nada escolhido) ou vira
        /// RETRY — então −1 só passa com `canFinish` ou sem opção nenhuma, e um
        /// índice que não está na lista vira a primeira carta.
        /// </summary>
        byte[] NpcUnselect(Question q)
        {
            if (q.choices.Count == 0) return I32(-1);
            int idx = _npcEnabled ? _npc.DecideUnselect(q, q.player) : q.choices[0].index;
            if (idx < 0)
            {
                if (q.canFinish) return I32(-1);
                Log.Err("[npc] o cerebro quis encerrar uma selecao que o motor ainda nao deixa — " +
                        "escolhendo a primeira para a invocacao nao ser cancelada");
                idx = q.choices[0].index;
            }
            if (!q.choices.Any(c => c.index == idx)) idx = q.choices[0].index;
            var esc = q.choices.First(c => c.index == idx);
            if (_npcEnabled)
            {
                // Ao contrário do SELECT_CARD, esta pergunta NÃO chega projetada
                // (`ParseSelectUnselect` não mascara nada). Carta virada do outro
                // lado vai como 0 — senão o evento entregaria à tela o que o
                // jogador baixou.
                bool oculta = esc.location == LOCATION_MZONE && esc.controller != q.player
                    && _board.TryGetValue((esc.controller, esc.sequence), out var bi)
                    && Oculta(bi.pos, esc.controller, HUMAN);
                uint code = oculta || esc.location == LOCATION_SZONE && esc.controller != q.player ? 0u : esc.code;
                _events?.Add(new { type = "npc", action = "select",
                                   why = "escolhe " + (code != 0 ? code.ToString() : "(virada)"),
                                   codes = new[] { code } });
            }
            return PickOne(idx);
        }

        /// <summary>
        /// Soma do ritual (SELECT_SUM) para o NPC: prefere alimentar o cemitério com
        /// o monstro de MAIOR nível, então ordena as opções por nível decrescente
        /// antes de procurar a combinação — assim o dragão grande entra como material.
        /// </summary>
        byte[] NpcSum(Question q)
        {
            if (!_npcEnabled) return AutoSum(q);
            var ordenado = q.choices.OrderByDescending(c => c.param).ToList();
            List<int> pick = null;
            EnumeraSomas(ordenado, q.sumNeeded, q.selMin, q.selMax, q.sumOverflow,
                         p => { pick = p; return false; });
            return pick != null && pick.Count > 0 ? EncodeSelect(pick) : AutoSum(q);
        }

        /// <summary>
        /// Turno do NPC na Battle Phase. Desligada a IA, encerra o combate (I32(3));
        /// ligada, o NpcBrain decide se ataca (comando 1, índice do atacante) ou
        /// encerra. O motor volta a perguntar por atacante, então cada chamada
        /// resolve um ataque.
        /// </summary>
        byte[] NpcBattle(Question q)
        {
            if (!_npcEnabled) return I32(3);

            var play = _npc.DecideBattle(q, q.player);
            // ATIVAR na Battle Phase (Urgent Tuning). Índice fora da lista não
            // vira resposta: o motor recusaria e o laço fecharia no `[guard]`.
            if (play.Ativar && play.Index >= 0 && play.Index < q.activatable.Count)
            {
                _events?.Add(new { type = "npc", action = "activate", why = play.Why });
                Log.Info($"[npc] activate (battle) -> {play.Why}");
                return I32(play.Index << 16);   // battlecmd, comando 0 = ativar
            }
            // MAIN PHASE 2 — só quando o cérebro pede (17/12/2026). O `NpcBrain`
            // nunca pede: para ele o fim da batalha continua sendo a End Phase.
            if (play.Main2 && !play.Attack && q.canMain2)
            {
                _events?.Add(new { type = "npc", action = "main2", why = play.Why });
                Log.Info($"[npc] main2 -> {play.Why}");
                return I32(2);
            }
            _events?.Add(new { type = "npc", action = play.Attack ? "attack" : "endbattle", why = play.Why });
            Log.Info($"[npc] {(play.Attack ? "attack" : "endbattle")} -> {play.Why}");

            return play.Attack ? I32((play.Index << 16) | 1) : I32(3);
        }

        /// <summary>
        /// Corrente do NPC (SELECT_CHAIN com opções). O NpcBrain diz qual índice
        /// ativar (ou -1 para recusar). Registra o que ativou para o front mostrar.
        /// </summary>
        byte[] NpcChain(Question q)
        {
            int idx = _npcEnabled ? _npc.DecideChain(q, q.player) : -1;
            if (idx >= 0 && idx < q.choices.Count)
            {
                var c = q.choices[idx];
                string why = _npc.PorqueDaCadeia ?? $"ativa {c.code} em resposta";
                _events?.Add(new { type = "npc", action = "chain", code = c.code, why });
                Log.Info($"[npc] chain -> {why} (idx {idx})");
            }
            return I32(idx);
        }

        /// <summary>Há mais candidatos do que o necessário? Só então vale perguntar.</summary>
        static bool HasRealChoice(Question q)
        {
            if (q.choices.Count == 0) return false;
            return q.choices.Count > Math.Max(1, q.selMin) || q.selMax > q.selMin;
        }

        /// <summary>
        /// Quais ações fazem sentido para cada pergunta pendente.
        ///
        /// Isto não é preciosismo: os buffers de resposta são apenas bytes, e um
        /// buffer válido para uma pergunta costuma ser válido — com outro
        /// significado — para outra. Um "attack" respondido a um SELECT_PLACE
        /// vira `01 00 00 00`, que o motor lê como `[jogador 1, ...]` e entrega a
        /// carta ao OPONENTE. Recusar aqui é mais barato que caçar o efeito.
        /// </summary>
        static readonly Dictionary<string, string[]> AcoesValidas = new()
        {
            ["idle"] = new[] { "summon", "spsummon", "reposition", "setmonster", "setspell",
                               "activate", "battle", "endturn" },
            ["place"] = new[] { "place" },
            ["battle"] = new[] { "attack", "battleactivate", "tomain2", "endbattle" },
            ["selectcard"] = new[] { "select" },
            ["selecttribute"] = new[] { "select" },
            ["selectsum"] = new[] { "select" },
            ["selectunselect"] = new[] { "pick", "finishselect" },
            ["position"] = new[] { "position" },
            ["chain"] = new[] { "chain" },
            ["yesno"] = new[] { "yesno" },
            ["option"] = new[] { "option" },
            ["announcenumber"] = new[] { "number" },
            ["announceattrib"] = new[] { "attrib" },
            ["announcecard"] = new[] { "card" },
            ["sortcard"] = new[] { "sort" },
        };

        /// <summary>Aplica a jogada do player e avança de novo.</summary>
        /// <param name="porJogador">
        /// Quem está mandando a jogada. `null` = não confere (é o modo de sempre,
        /// em que só existe um humano e a pergunta é sempre dele).
        ///
        /// No multiplayer isto NÃO é opcional: sem conferir, o jogador 1 responde a
        /// pergunta do jogador 0 e joga o turno do adversário. Não é nem preciso má
        /// intenção — duas telas abertas e um clique atrasado bastam.
        /// </param>
        public Result Respond(string action, int arg, IReadOnlyList<int> args = null,
                              byte? porJogador = null)
        {
            if (porJogador.HasValue && _pending != null && _pending.player != porJogador.Value)
            {
                Log.Err($"[respond] jogador {porJogador} tentou responder a pergunta " +
                        $"do jogador {_pending.player} — recusado");
                var naoEhSuaVez = new Result { question = _pending };
                naoEhSuaVez.events.Add(new { type = "refused", action, reason = "nao e' sua vez" });
                return naoEhSuaVez;
            }

            string esperada = _pending?.kind;
            if (esperada != null && AcoesValidas.TryGetValue(esperada, out var ok)
                && Array.IndexOf(ok, action) < 0)
            {
                Log.Err($"[respond] acao '{action}' nao combina com a pergunta " +
                        $"pendente '{esperada}' — ignorada (esperado: {string.Join("/", ok)})");
                var recusa = new Result { question = _pending };
                recusa.events.Add(new { type = "refused", action, expected = esperada });
                return recusa;
            }

            // A ordem chega da TELA, e uma permutacao torta (lugar repetido, carta
            // faltando) o motor recusa com RETRY. Recusar aqui devolve a MESMA
            // pergunta, e o jogador pode mandar de novo.
            if (action == "sort" && !OrdemValida(args, _pending?.choices.Count ?? 0))
            {
                Log.Err($"[respond] ordem invalida para {_pending?.choices.Count ?? 0} carta(s): " +
                        $"[{(args == null ? "" : string.Join(",", args))}] — recusada");
                var torta = new Result { question = _pending };
                torta.events.Add(new { type = "refused", action, reason = "ordem invalida" });
                return torta;
            }

            // O atributo declarado tambem chega da TELA, e o core so' aceita a
            // mascara com EXATAMENTE a quantidade pedida, so' com atributos que ele
            // ofereceu — fora disso e' RETRY e a tela ficaria parada. Recusar aqui
            // devolve a MESMA pergunta.
            if (action == "attrib" && !AtributoValido(arg, _pending))
            {
                Log.Err($"[respond] atributo invalido 0x{arg:x} para a pergunta " +
                        $"[{string.Join(",", _pending?.options ?? new List<ulong>())}] " +
                        $"x{_pending?.selMin ?? 0} — recusado");
                var fora = new Result { question = _pending };
                fora.events.Add(new { type = "refused", action, reason = "atributo invalido" });
                return fora;
            }

            // A carta declarada tambem: fora do filtro do script o core responde
            // RETRY. Recusar aqui devolve a MESMA pergunta, com o motivo.
            if (action == "card" && !CartaDeclaravel(arg, _pending))
            {
                Log.Err($"[respond] carta {arg} nao passa no filtro da declaracao " +
                        $"({_pending?.declaraveis?.Count ?? 0} declaraveis) — recusada");
                var fora = new Result { question = _pending };
                fora.events.Add(new { type = "refused", action, reason = "carta invalida" });
                return fora;
            }

            _s.Respond(action switch
            {
                "select" => EncodeSelect(args ?? new[] { arg }),  // lista de uma vez
                "sort" => EncodeSort(args),                        // o lugar de cada carta
                "pick" => PickOne(arg),                            // seletor incremental
                "finishselect" => I32(-1),                         // encerra a seleção
                _ => Encode(action, arg),
            });
            return Advance();
        }

        byte _placeLoc = 0x4; // lembra se o place atual é MZONE(0x4) ou SZONE(0x8)

        // Comandos do SELECT_IDLECMD: (índice << 16) | comando.
        //   0 summon · 1 spsummon · 2 reposição · 3 mset · 4 sset
        //   5 ativar · 6 ir pra Battle · 7 End Phase
        // Comandos do SELECT_BATTLECMD:
        //   0 atacar · 1 ativar · 2 ir pra Main2 · 3 End Phase
        byte[] Encode(string action, int arg) => action switch
        {
            "summon" => I32(arg << 16),               // idle, comando 0 = Normal Summon
            "spsummon" => I32((arg << 16) | 1),       // idle, comando 1 = Invocação Especial (Sincro/Xyz)
            "reposition" => I32((arg << 16) | 2),     // idle, comando 2 = mudar posição
            "setmonster" => I32((arg << 16) | 3),     // idle, comando 3 = Set (monstro)
            "setspell" => I32((arg << 16) | 4),       // idle, comando 4 = Set (magia/armadilha)
            "activate" => I32((arg << 16) | 5),       // idle, comando 5 = Ativar
            "battle" => I32(6),                       // idle, ir pra Battle Phase
            "endturn" => I32(7),                      // idle, End Phase
            // Zona escolhida. O 1o byte e' DE QUEM e' a zona — no multiplayer isso
            // deixa de ser sempre 0, senao o jogador 1 colocaria a carta no campo do
            // adversario (e o core aceitaria, porque foi o que pedimos).
            "place" => new byte[] { (byte)(_pending?.player ?? HUMAN), _placeLoc, (byte)arg },
            // ⚠ No battlecmd a lista de ATIVÁVEIS vem antes da de atacantes, então
            // ativar é o comando 0 e atacar é o 1 — o contrário do que parece.
            "battleactivate" => I32(arg << 16),       // battlecmd, comando 0 = ativar
            "attack" => I32((arg << 16) | 1),         // battlecmd, comando 1 = atacar
            "tomain2" => I32(2),                      // battlecmd, comando 2 = ir pra Main2
            "endbattle" => I32(3),                    // battlecmd, comando 3 = End Phase
            "chain" => I32(arg),                      // corrente: índice a ativar, ou -1 recusa
            "yesno" => I32(arg),                      // sim/não: 1 = sim, 0 = não
            "option" => I32(arg),                      // SELECT_OPTION: índice da opção escolhida
            "number" => I32(arg),                      // ANNOUNCE_NUMBER: índice do número declarado
            "attrib" => I32(arg),                      // ANNOUNCE_ATTRIB: a MÁSCARA dos atributos declarados — não um índice
            "card" => I32(arg),                        // ANNOUNCE_CARD: o CÓDIGO da carta declarada — nem índice, nem máscara
            // Posição escolhida: 0x1 ataque, 0x4 defesa com a FACE PARA CIMA.
            // Faltava aqui: "position" já constava em AcoesValidas, mas caía no
            // `_ => I32(-1)` e o motor recusava tudo. Passou despercebido porque
            // o host respondia a posição por dentro, sem usar este Encode.
            "position" => I32(arg),
            _ => I32(-1),
        };

        void AutoPass(Question q)
        {
            switch (q.kind)
            {
                case "idle": _s.Respond(NpcIdle(q)); break;
                case "battle": _s.Respond(NpcBattle(q)); break;   // ataca pelas regras (ou encerra)
                case "place":
                    // A localização TEM de acompanhar o tipo de zona pedido: uma
                    // magia vai para a zona de magia (0x8), não para a de monstro.
                    // Fixar 0x4 aqui fazia o motor recusar em laço fechado quando o
                    // NPC ativava o Pote da Ganância.
                    _s.Respond(new byte[]
                    {
                        (byte)q.player,
                        (byte)(q.zoneType == "s" ? 0x8 : 0x4),
                        (byte)(q.zones.Count > 0 ? q.zones[0] : 0),
                    });
                    break;
                case "position":
                    // Statline decide, com o campo do outro lado podendo desmentir
                    // (ver DecidePosicao): parede que atropela o campo dele entra
                    // de pé. Com a IA desligada, mantém o ataque de antes.
                    _s.Respond(I32(_npcEnabled ? _npc.DecidePosicao(q.askCode, q.posMask, q.player) : 0x1));
                    break;
                case "yesno":
                {
                    // Efeito opcional (ex.: Dust Tornado setar da mão): o NPC aceita —
                    // menos quando o sim cobraria um monstro que ele precisa (ver
                    // NpcBrain.DecideSimNao).
                    var (sim, porque) = _npcEnabled ? _npc.DecideSimNao(q.askCode, q.player) : (true, "aceita o efeito opcional");
                    _events?.Add(new { type = "npc", action = "yesno", why = porque });
                    _s.Respond(I32(sim ? 1 : 0));
                    break;
                }
                case "option":
                    // O motor espera o índice, não o identificador textual da opção
                    // — mas os identificadores VÊM na pergunta, e é por eles que o
                    // brain reconhece a escolha que importa (o Mausoléu pergunta
                    // "1000 LP por 1 tributo ou 2000 por 2?", e a primeira opção,
                    // que era a resposta fixa daqui, é a que invoca o corpo menor).
                    // Sem reconhecer nada, ele devolve 0: o comportamento de antes.
                    _s.Respond(I32(_npcEnabled ? _npc.DecideOption(q, q.player) : 0));
                    break;
                case "selectcard":
                case "selecttribute": _s.Respond(NpcSelect(q)); break;
                case "selectunselect": _s.Respond(NpcUnselect(q)); break;
                case "selectsum": _s.Respond(NpcSum(q)); break;   // ritual: prefere nível alto
                case "announcenumber":
                {
                    int i = _npcEnabled ? _npc.DecideNumber(q, q.player) : 0;
                    if (i < 0 || i >= q.options.Count) i = 0;
                    _events?.Add(new { type = "npc", action = "number", why = $"declara {q.options[i]}" });
                    _s.Respond(I32(i));
                    break;
                }
                case "announceattrib":
                {
                    int m = _npcEnabled ? _npc.DecideAttribute(q, q.player) : MascaraDosPrimeiros(q);
                    // Resposta fora do que o core aceita vira RETRY e laco no
                    // `[guard]`: a regra do NPC nunca e' a ultima palavra aqui.
                    if (!AtributoValido(m, q)) m = MascaraDosPrimeiros(q);
                    _events?.Add(new { type = "npc", action = "attrib", why = $"declara o atributo 0x{m:x}" });
                    _s.Respond(I32(m));
                    break;
                }
                case "announcecard":
                {
                    uint c = _npcEnabled ? _npc.DecideCard(q, q.player) : q.declaraveis[0];
                    // Mesma trava da tela: a regra do NPC nunca e' a ultima palavra.
                    if (!CartaDeclaravel((int)c, q)) c = q.declaraveis[0];
                    _events?.Add(new { type = "npc", action = "card", why = $"declara {_s.Cards.Nome(c)}" });
                    _s.Respond(I32((int)c));
                    break;
                }
                case "sortcard":
                    // Sem regra de ordem: devolve como o motor listou. Nunca o -1
                    // de "desistir" — esse e' o formato que so' vale para quem nao
                    // pode escolher, e uma ordem explicita e' o que o core le sempre.
                    _events?.Add(new { type = "npc", action = "sort", why = "mantem a ordem das cartas" });
                    _s.Respond(EncodeSort(Enumerable.Range(0, q.choices.Count).ToList()));
                    break;
                default: _s.Respond(I32(-1)); break;
            }
        }

        // ---- parse das mensagens em eventos + pergunta pendente ----

        void DrainInto(List<object> events)
        {
            IntPtr p = YgoCoreAPI.OCG_DuelGetMessage(_s.Handle, out uint len);
            if (p == IntPtr.Zero || len == 0) return;
            byte[] d = new byte[len];
            Marshal.Copy(p, d, 0, (int)len);

            int off = 0;
            while (off < d.Length)
            {
                int mlen = BitConverter.ToInt32(d, off); off += 4;
                if (mlen <= 0 || off + mlen > d.Length) break;
                try { Parse(d, off, mlen, events); }
                catch (Exception ex) { Log.Err($"[parse] type={d[off]} len={mlen}: {ex.Message}"); }
                off += mlen;
            }
        }

        void Parse(byte[] d, int o, int mlen, List<object> ev)
        {
            byte type = d[o];
            if (DumpAllTypes)
                Log.Info($"[raw] type={type} len={mlen} : " +
                         BitConverter.ToString(d, o, Math.Min(mlen, 40)).Replace("-", " "));
            switch (type)
            {
                case 1: // MSG_RETRY — o motor recusou a última resposta
                {
                    // Sem isto o RETRY é invisível: a tela simplesmente não reage
                    // e parece que o clique não funcionou. Foi assim que uma
                    // seleção de ritual com soma errada passou por "não consigo
                    // usar esta carta".
                    Log.Err($"[retry] o motor recusou a resposta anterior " +
                            $"(pergunta pendente: {_pending?.kind ?? "nenhuma"})");
                    ev.Add(new { type = "retry", question = _pending?.kind });
                    break;
                }
                case 90: // DRAW
                {
                    byte pl = d[o + 1];
                    int count = (int)BitConverter.ToUInt32(d, o + 2);
                    var cards = new List<object>();
                    int p = o + 6;
                    for (int i = 0; i < count; i++)
                    {
                        uint c = BitConverter.ToUInt32(d, p); p += 8;
                        bool hidden = (c & 0x80000000) != 0;
                        uint real = c & 0x7FFFFFFF;
                        cards.Add(new { code = real, hidden });
                        if (pl <= 1) _hand[pl].Add(real);   // a IA precisa saber a mão do NPC
                        if (pl <= 1) _deckRestante[pl].Remove(real);
                    }
                    ev.Add(new { type = "draw", player = pl, cards });
                    break;
                }
                case 5: // MSG_WIN — o duelo ACABOU. player(1)=vencedor (2=empate), reason(1).
                    _gameOver = true;
                    _winByte = d[o + 1];
                    break;
                case 93: ParseEquip(d, o, mlen, ev); break; // MSG_EQUIP
                case 40:
                    ev.Add(new { type = "turn", player = d[o + 1] });
                    _vezDe = d[o + 1] <= 1 ? d[o + 1] : -1;
                    _turnos++;
                    _batalhaAtual = default;
                    _voltaAoDono.Clear();
                    LimpaGatilho();
                    // Virou o turno: o corpo condenado ja' morreu na End Phase que
                    // passou. Marca velha aqui e' pior que marca nenhuma — ela
                    // faria o cerebro tratar um corpo permanente como descartavel.
                    _condenadas.Clear();
                    _condenaProximoDoExtra = -1;
                    _morremNoFim.Clear();
                    _morreProximo = -1;
                    break;
                case 41: ev.Add(new { type = "phase", phase = (int)BitConverter.ToInt16(d, o + 1) }); break;
                case 60: ev.Add(new { type = "summoning", code = BitConverter.ToUInt32(d, o + 1) & 0x7FFFFFFF });
                    MarcaGatilho("summon", d, o); break;
                case 62: ev.Add(new { type = "spsummoning", code = BitConverter.ToUInt32(d, o + 1) & 0x7FFFFFFF });
                    MarcaGatilho("summon", d, o); break; // MSG_SPSUMMONING (Sincro/Xyz)
                // MSG_SUMMONED (61) / MSG_SPSUMMONED (63): a invocação passou —
                // não há mais nada a negar. Não gera evento para a tela: existe só
                // para o NPC saber a QUE está respondendo (ver Question.chainTrigger*).
                case 61: case 63: LimpaGatilho(); break;
                // MSG_CHAIN_END (74): a corrente resolveu. Vira evento de tela
                // desde 13/12/2026: é o que solta a MIRA dos alvos (o `alvo`,
                // abaixo) quando o efeito não chegou a mexer no alvo — negado,
                // ou um efeito que só olha a carta. Sem ele os cantos ficariam
                // em volta da carta até o turno acabar.
                case 74: LimpaGatilho(); _elos.Clear(); _resolvendo = 0; ev.Add(new { type = "fimcorrente" }); break;
                // MSG_BECOME_TARGET (83): estas cartas ACABARAM de virar alvo de
                // um efeito (o `Duel.SetTargetCard` do Lua). Layout: count(4) +
                // `loc_info` de 10 bytes por carta — ctrl(1) loc(1) seq(4) pos(4),
                // o mesmo do MSG_MOVE. Medido em `--test-alvo-tela`, que confere
                // também o TAMANHO da mensagem: um layout diferente desalinha o
                // resto do buffer sem erro nenhum.
                //
                // Vai só o LUGAR, nunca o código: o alvo é público (na mesa todo
                // mundo vê para onde o dedo aponta), a carta virada não. Quem
                // mira é o último `chaining`, que a tela já conhece.
                case 83:
                {
                    int n = mlen >= 5 ? BitConverter.ToInt32(d, o + 1) : 0;
                    var alvos = new List<object>();
                    for (int i = 0, p = o + 5; i < n && p + 10 <= o + mlen; i++, p += 10)
                        alvos.Add(new { controller = d[p], loc = d[p + 1], seq = BitConverter.ToInt32(d, p + 2), pos = BitConverter.ToInt32(d, p + 6) });
                    if (alvos.Count > 0) ev.Add(new { type = "alvo", alvos });
                    break;
                }
                // MSG_CHAIN_SOLVING (72): o elo `ct` (1 = o primeiro ativado)
                // comecou a resolver. Um byte so'; tamanho diferente e' layout que
                // nao conheco, e ai' "nao sei quem pergunta" (0) e' a resposta
                // honesta — nunca o codigo de outra carta.
                case 72:
                {
                    int ct = mlen == 2 ? d[o + 1] : 0;
                    _resolvendo = ct >= 1 && ct <= _elos.Count ? _elos[ct - 1] : 0u;
                    break;
                }
                // MSG_FLIPSUMMONING (64) — a Invocacao-Virar. Ela NAO emite
                // MSG_POS_CHANGE: o core vira a carta (`current.position =
                // POS_FACEUP_ATTACK`) e so' depois escreve esta mensagem, entao
                // era o UNICO jeito de a tela saber que a carta abriu. Sem ela o
                // duelo saia do lugar no servidor e ficava parado na tela: o
                // jogador clicava "Virar para Ataque", nada acontecia, e no turno
                // seguinte o mesmo clique (que o cliente ainda achava ser uma
                // virada) caia no reposition de verdade e deitava o monstro em
                // DEFESA face-up. O sintoma era "a flip-summon nao funciona".
                //
                // Layout: code(4) + get_info_location(4) = ctrl(1) loc(1) seq(1)
                // pos(1) — os mesmos 9 bytes do MSG_SUMMONING (60).
                case 64:
                {
                    uint fcode = BitConverter.ToUInt32(d, o + 1) & 0x7FFFFFFF;
                    byte fctrl = d[o + 5], floc = d[o + 6], fseq = d[o + 7];
                    // A posicao vem da propria mensagem — quem decide o resultado
                    // de uma Invocacao-Virar e' o motor, nao a gente. So' quando
                    // ela chega impossivel (mensagem curta, ou ainda com bit de
                    // carta virada) e' que sobra o unico valor que ela pode ter.
                    int fpos = mlen >= 9 ? d[o + 8] : 0;
                    if (fpos == 0 || (fpos & 0xa) != 0) fpos = 0x1;   // POS_FACEUP_ATTACK
                    ev.Add(new
                    {
                        type = "pos", code = fcode, hidden = false,
                        controller = fctrl, loc = floc, seq = (int)fseq,
                        pos = fpos, prevPos = 0x8, flip = true,
                    });
                    if (floc == LOCATION_MZONE && fctrl <= 1)
                        _board[(fctrl, fseq)] = (fcode, fpos);
                    // A virada abre janela de corrente como qualquer invocacao —
                    // e' o que o NPC precisa saber para decidir se nega.
                    MarcaGatilho("summon", d, o);
                    break;
                }
                // MSG_FLIPSUMMONED (65): a virada passou, nao ha mais o que negar.
                case 65: LimpaGatilho(); break;
                // MSG_CHAINING (70): uma carta ACABOU de ser ativada e a corrente
                // vai abrir. Além do gatilho do NPC, isto vira evento de TELA: é o
                // único ponto em que o motor diz "esta carta foi ativada" para
                // QUALQUER ativação — magia da mão, armadilha baixada, efeito de
                // monstro que já estava em campo. O `move` só cobre a carta que
                // TROCA de lugar, então o efeito ativado em campo não acendia nada
                // e a jogada do oponente passava sem o jogador ver o que foi.
                //
                // Saem daqui o código, o controlador e ONDE a carta está (`loc`,
                // `seq`): é o começo do layout, a parte que não muda entre versões
                // do core (ver o comentário do MarcaGatilho). O lugar é o que faz a
                // carta certa levantar na mesa. `controller` é −1 quando o motor
                // não disse de quem é; o front trata como desconhecido.
                //
                // Ativar carta é público (é assim na mesa também), então a
                // `Projetar` deixa passar inteiro para os dois espectadores.
                case 70:
                    MarcaGatilho("activation", d, o);
                    _elos.Add(_gatilhoCode);
                    // A carta que ACABOU de ser ativada traz um corpo CONDENADO
                    // (Instant Fusion, Ready Fusion: nao ataca e morre na End
                    // Phase)? Entao o proximo monstro que chegar do Extra e' ele.
                    // Marcar aqui, pelo que ACONTECEU, e' o que separa este corpo
                    // de um que veio da Polymerization e FICA — adivinhar pelo
                    // tipo da carta (`TYPE_FUSION`) trataria os dois igual, e o
                    // NPC jogaria fora o melhor corpo do campo achando que ele ia
                    // sumir sozinho.
                    if (_gatilhoPlayer >= 0 && _s.Cards.Perfil(_gatilhoCode).TrazCorpoCondenado)
                        _condenaProximoDoExtra = _gatilhoPlayer;
                    if (_gatilhoPlayer >= 0 && _s.Cards.CorpoMorreNoFimDoTurno(_gatilhoCode))
                        _morreProximo = _gatilhoPlayer;
                    ev.Add(new { type = "chaining", code = _gatilhoCode, controller = _gatilhoPlayer, loc = d[o + 6], seq = BitConverter.ToInt32(d, o + 7) });
                    break;
                case 50: // MOVE
                {
                    int p = o + 1;
                    uint code = BitConverter.ToUInt32(d, p) & 0x7FFFFFFF; p += 4;
                    byte pc = d[p++], pl = d[p++]; int ps = BitConverter.ToInt32(d, p); p += 4; int ppo = BitConverter.ToInt32(d, p); p += 4;
                    byte cc = d[p++], cl = d[p++]; int cs = BitConverter.ToInt32(d, p); p += 4; int cpo = BitConverter.ToInt32(d, p); p += 4;
                    // POR QUE a carta se moveu (os REASON_* do motor: 0x1 destruída, 0x2
                    // tributo, 0x20 batalha, 0x40 efeito). É o que deixa a tela quebrar a
                    // carta destruída e não a magia que só foi usada.
                    int motivo = BitConverter.ToInt32(d, p); p += 4;
                    // O código REAL viaja aqui dentro. Quem apaga a carta virada é
                    // `Result.Projetar`, na SAÍDA, uma vez por espectador — porque
                    // com dois humanos a mesma jogada tem duas leituras.
                    ev.Add(new { type = "move", code, hidden = false, fromCtrl = pc, fromLoc = pl, fromSeq = ps, controller = cc, loc = cl, seq = cs, pos = cpo, motivo });

                    // O corpo CONDENADO chegando do Extra. A marca e' por ZONA, e
                    // nao por codigo: o mesmo monstro pode vir da Polymerization
                    // (e ficar) na jogada seguinte.
                    if (_condenaProximoDoExtra == cc && pl == LOCATION_EXTRA && cl == LOCATION_MZONE)
                    {
                        _condenadas.Add((cc, cs));
                        _condenaProximoDoExtra = -1;
                    }
                    // Saiu da zona: a marca vai junto. Sem isto, o proximo monstro
                    // a ocupar aquela zona herdaria a condenacao — e seria
                    // tributado de graca por uma regra que acha que ele some
                    // sozinho.
                    if (pl == LOCATION_MZONE) _condenadas.Remove((pc, ps));
                    if (pl == LOCATION_MZONE) _morremNoFim.Remove((pc, ps));
                    if (pl == LOCATION_MZONE) _voltaAoDono.Remove((pc, ps));
                    // O monstro ROUBADO: troca de lado (zona de monstro para zona
                    // de monstro, controlador diferente) enquanto resolve uma carta
                    // que o devolve na End Phase.
                    if (pl == LOCATION_MZONE && cl == LOCATION_MZONE && pc != cc && cc <= 1
                        && _resolvendo != 0 && _s.Cards.RoubaAteOFim(_resolvendo))
                        _voltaAoDono.Add((cc, cs));
                    // O corpo da Swing chegando (de qualquer lugar menos o Extra).
                    if (_morreProximo == cc && cl == LOCATION_MZONE && pl != LOCATION_EXTRA)
                    {
                        _morremNoFim.Add((cc, cs));
                        _morreProximo = -1;
                    }
                    // O que resta no deck e no Extra (ver `_deckRestante`).
                    if (code != 0 && pc <= 1 && pl == LOCATION_DECK) _deckRestante[pc].Remove(code);
                    if (code != 0 && cc <= 1 && cl == LOCATION_DECK) _deckRestante[cc].Add(code);
                    if (code != 0 && pc <= 1 && pl == LOCATION_EXTRA) _extraRestante[pc].Remove(code);
                    if (code != 0 && cc <= 1 && cl == LOCATION_EXTRA) _extraRestante[cc].Add(code);

                    // O ATK/DEF de quem acabou de chegar NÃO é emitido aqui. Quem
                    // emite é a `VarrerStats`, que roda logo depois desta leva de
                    // mensagens e olha o campo inteiro — inclusive este monstro,
                    // com o `_board` já atualizado logo abaixo. Um lugar só.

                    // Mantém o modelo de campo em dia (com o código REAL) para a IA.
                    if (pl == LOCATION_MZONE) _board.Remove((pc, ps));
                    if (cl == LOCATION_MZONE) _board[(cc, cs)] = (code, cpo);
                    // Mão e zonas de magia/armadilha do NPC (código real).
                    if (pl == LOCATION_HAND && pc <= 1) _hand[pc].Remove(code);
                    if (cl == LOCATION_HAND && cc <= 1) _hand[cc].Add(code);
                    // Cemitério (público). Igualdade EXATA com 0x10: material de Xyz
                    // vem com o bit de overlay junto e não está no cemitério.
                    if (pl == LOCATION_GRAVE && pc <= 1) _grave[pc].Remove(code);
                    if (cl == LOCATION_GRAVE && cc <= 1 && code != 0) _grave[cc].Add(code);

                    // **A MEMÓRIA DO QUE FOI MOSTRADO.** Carta que vai para a mão
                    // vinda do DECK, do CEMITÉRIO ou das BANIDAS foi BUSCADA,
                    // RECUPERADA ou RESGATADA — e pelas regras do jogo isso é
                    // mostrado ao adversário. Comprar não conta (a compra é
                    // secreta, e ela nem passa por aqui: é MSG_DRAW).
                    //
                    // Isto NÃO é leitura escondida, e é a diferença que importa:
                    // um humano do outro lado da mesa também viu, e é com isso
                    // que ele aposta em qual carta o outro acabou de setar.
                    if (cl == LOCATION_HAND && cc <= 1
                        && (pl == LOCATION_DECK || pl == LOCATION_GRAVE || pl == LOCATION_REMOVED))
                    {
                        _vistosNaMao[cc].Add(code);
                    }
                    // Saiu da mão: some da memória. Ela responde "o que eu SEI
                    // que está na mão dele AGORA" — guardar o que já foi jogado
                    // faria o NPC apostar num corpo que ele viu ir para o campo.
                    if (pl == LOCATION_HAND && pc <= 1) _vistosNaMao[pc].Remove(code);
                    if (pl == LOCATION_SZONE && pc <= 1 && _st[pc] > 0) _st[pc]--;
                    if (cl == LOCATION_SZONE && cc <= 1) _st[cc]++;
                    if (pl == LOCATION_SZONE && pc <= 1) _stBoard.Remove((pc, ps));
                    if (cl == LOCATION_SZONE && cc <= 1) _stBoard[(cc, cs)] = (code, cpo);
                    break;
                }
                case 53: // MSG_POS_CHANGE
                {
                    // type(1) code(4) ctrl(1) loc(1) seq(1) posAnterior(1) posAtual(1)
                    // Medido com --probe-pos; repare que o `seq` aqui tem 1 byte,
                    // ao contrário do MSG_MOVE, onde tem 4.
                    uint code = BitConverter.ToUInt32(d, o + 1) & 0x7FFFFFFF;
                    byte ctrl = d[o + 5], loc = d[o + 6], seq = d[o + 7];
                    byte anterior = d[o + 8], atual = d[o + 9];
                    // Idem: código real aqui, `Projetar` decide na saída.
                    ev.Add(new
                    {
                        type = "pos", code, hidden = false,
                        controller = ctrl, loc, seq = (int)seq, pos = (int)atual, prevPos = (int)anterior,
                    });
                    if (loc == LOCATION_MZONE && _board.TryGetValue((ctrl, seq), out var antes))
                        _board[(ctrl, seq)] = (antes.code, atual);
                    // Magia/armadilha que DESVIRA (foi ativada) deixa de contar
                    // como setada — senão o NPC continuaria guardando remoção
                    // para uma carta que já está aberta. O código só chega
                    // preenchido quando ela abre, que é justamente quando passa
                    // a interessar saber QUAL é.
                    if (loc == LOCATION_SZONE && ctrl <= 1)
                    {
                        _stBoard.TryGetValue((ctrl, seq), out var antesSt);
                        _stBoard[(ctrl, seq)] = (code != 0 ? code : antesSt.code, atual);
                    }
                    break;
                }
                case 110: // MSG_ATTACK — a DECLARAÇÃO: quem ataca quem
                {
                    // atacante{ctrl(1)loc(1)seq(4)pos(4)} + alvo{...}
                    byte atkCtrl = d[o + 1];
                    int atkSeq = BitConverter.ToInt32(d, o + 3);
                    ev.Add(new
                    {
                        type = "attack",
                        atkCtrl, atkLoc = d[o + 2], atkSeq,
                        defCtrl = d[o + 11], defLoc = d[o + 12],
                        defSeq = BitConverter.ToInt32(d, o + 13),
                        direct = d[o + 12] == 0,   // sem localização = ataque direto
                    });
                    // A janela de resposta que abre DEPOIS desta mensagem está
                    // respondendo a este ataque — e era a única sem nome.
                    MarcaGatilhoDoAtaque(atkCtrl, atkSeq);
                    _batalhaAtual = new Batalha(true, atkCtrl, atkSeq, d[o + 11],
                                                BitConverter.ToInt32(d, o + 13), d[o + 12] == 0);
                    break;
                }
                // MSG_ATTACK_DISABLED (112) — o ataque foi ANULADO (Negate
                // Attack, Waboku, um monstro que impede a batalha). Um byte só.
                //
                // Sem ele o ataque anulado é indistinguível, na tela, de um
                // ataque que ninguém declarou: a seta some, o MSG_BATTLE nunca
                // chega, nenhum LP muda e o duelo segue. Quem gastou a carta não
                // vê nada acontecer, e quem foi impedido não sabe por quê.
                case 112:
                    ev.Add(new { type = "attackcancel" });
                    LimpaGatilho();
                    _batalhaAtual = default;
                    break;
                // MSG_DAMAGE_STEP_START (113) / MSG_DAMAGE_STEP_END (114) — a
                // ETAPA DE DANO, medida com `--probe-battle`: um byte cada, e o
                // 113 chega DEPOIS da janela de resposta à declaração.
                //
                // São elas que separam os dois momentos que a tela juntava. É
                // dentro deste par que o alvo virado abre (o `pos`), que o
                // MSG_BATTLE traz o cálculo e que o MSG_DAMAGE cobra o LP —
                // então uma janela de corrente aqui dentro NÃO é mais a resposta
                // à declaração, e prometer que é seria mentir na hora de decidir.
                case 113: ev.Add(new { type = "damagestep", etapa = "inicio" }); break;
                case 114:
                    ev.Add(new { type = "damagestep", etapa = "fim" });
                    LimpaGatilho();
                    _batalhaAtual = default;
                    break;
                case 111: // MSG_BATTLE — o CÁLCULO DE DANO, já resolvido
                {
                    // Cada lado: loc(10) + atk(4) + def(4) + destruido(1) = 19 bytes.
                    // O motor já resolveu tudo; aqui é só para a tela contar o que houve.
                    int a = o + 1, b = a + 19;
                    ev.Add(new
                    {
                        type = "battle",
                        atkAtk = BitConverter.ToInt32(d, a + 10),
                        atkDef = BitConverter.ToInt32(d, a + 14),
                        atkDestroyed = d[a + 18] != 0,
                        defAtk = BitConverter.ToInt32(d, b + 10),
                        defDef = BitConverter.ToInt32(d, b + 14),
                        defDestroyed = d[b + 18] != 0,
                    });
                    break;
                }
                case 91: LpChange(d, o, -1, ev, "dano"); break; // MSG_DAMAGE: perde LP
                case 92: LpChange(d, o, +1, ev, "cura"); break; // MSG_RECOVER: ganha LP
                case 100: LpChange(d, o, -1, ev, "custo"); break; // MSG_PAY_LPCOST: paga LP
                case 115: // MSG_TOSS_COIN: player(1) count(1) res(count)
                {
                    byte player = d[o + 1];
                    byte count = d[o + 2];
                    var results = new List<int>();
                    for (int i = 0; i < count && (o + 3 + i) < (o + mlen); i++)
                        results.Add(d[o + 3 + i]);
                    ev.Add(new { type = "coin", player, results });
                    break;
                }
                case 116: // MSG_TOSS_DICE: player(1) count(1) res(count)
                {
                    byte player = d[o + 1];
                    byte count = d[o + 2];
                    var results = new List<int>();
                    for (int i = 0; i < count && (o + 3 + i) < (o + mlen); i++)
                        results.Add(d[o + 3 + i]);
                    ev.Add(new { type = "dice", player, results });
                    break;
                }
                case 11: _pending = ParseIdle(d, o, mlen); break;
                case 18: _pending = ParsePlace(d, o); break;
                case 10: _pending = ParseBattle(d, o, mlen); break;
                case 19: _pending = ParsePosition(d, o, mlen); break;
                // MSG_SELECT_EFFECTYN (12) e MSG_SELECT_YESNO (13): pergunta de
                // sim/não. Ex.: Dust Tornado, após destruir, oferece "setar 1 magia/
                // armadilha da mão?". Resposta = int32 (1=sim, 0=não). O 12 traz o
                // código da carta cujo efeito é oferecido; o 13 é um sim/não puro.
                // O 12 tem `player(1) code(4) ctrl(1) loc(1) seq(4) pos(4) desc(8)`:
                // a description no fim diz QUAL efeito da carta está sendo
                // oferecido — sem ela a pergunta é só "ativar o efeito de X?",
                // que não distingue os dois efeitos de uma carta que tem dois.
                // Lida sob guarda de tamanho: mensagem menor é layout diferente.
                case 12:
                {
                    ulong descYn = mlen >= 24 ? BitConverter.ToUInt64(d, o + 16) : 0;
                    _pending = new Question
                    {
                        kind = "yesno",
                        player = d[o + 1],
                        askCode = BitConverter.ToUInt32(d, o + 2) & 0x7FFFFFFF,
                        askDesc = descYn,
                        askText = DescricaoDoEfeito(descYn),
                    };
                    break;
                }
                case 13: _pending = new Question { kind = "yesno", player = d[o + 1] }; break;
                // MSG_SELECT_OPTION: player(1), quantidade(1), ids de texto uint32.
                // A resposta é int32 com o índice (0-based). O Time Wizard chega
                // aqui ao pedir para declarar cara ou coroa antes de lançar a moeda.
                case 14: _pending = ParseSelectOption(d, o, mlen); break;
                case 16:
                    ChainProbe?.Invoke(d, o, mlen);   // diagnóstico do layout (--probe-chain)
                    _pending = ParseSelectChain(d, o, mlen);
                    break;
                case 15: _pending = ParseSelectCards(d, o, mlen, "selectcard"); break;
                case 20: _pending = ParseSelectCards(d, o, mlen, "selecttribute"); break;
                case 26: _pending = ParseSelectUnselect(d, o, mlen); break;
                case 23: _pending = ParseSelectSum(d, o, mlen); break;
                // MSG_SORT_CARD (25): ORDENAR um grupo de cartas. E' o
                // `Duel.SortDecktop`/`SortDeckbottom` da Card Advance e de outras
                // ~80 cartas ("olhe as N de cima e devolva na ordem que quiser").
                case 25: _pending = ParseSortCard(d, o, mlen); break;
                // MSG_SORT_CHAIN (21): a ordem dos efeitos obrigatórios simultâneos.
                // Mesmo layout do 25; quem responde é o laço do `Advance`.
                case 21: _pending = new Question { kind = "sortchain", player = d[o + 1], rawType = type }; break;
                // MSG_ANNOUNCE_NUMBER (143): DECLARAR um numero entre os que o
                // script oferece (`AnnounceNumber`, `AnnounceNumberRange`, `AnnounceLevel`).
                // A Card Advance pede "quantas cartas do topo olhar".
                case 143: _pending = ParseAnnounceNumber(d, o, mlen); break;
                // MSG_ANNOUNCE_ATTRIB (141): DECLARAR atributo(s) — o Genex Ally
                // Changer ("declare 1 Atributo"), por `Duel.AnnounceAttribute` ou
                // pelo `AnnounceAnotherAttribute` do utility.lua.
                case 141: _pending = ParseAnnounceAttrib(d, o, mlen); break;
                // MSG_ANNOUNCE_CARD (142): DECLARAR o nome de uma carta — a Primite
                // Howl ("declare 1 Monstro Normal"), a Prohibition, a Mind Crush, por
                // `Duel.AnnounceCard`. Era "nao suportada", e o duelo do jogador
                // parava ali (18/12/2026).
                case 142: _pending = ParseAnnounceCard(d, o, mlen); break;
                default:
                    // qualquer PERGUNTA que ainda não trato: marca como não suportada
                    // em vez de deixar o _pending velho travar tudo em silêncio.
                    //
                    // As perguntas sao 10..29 e as DECLARACOES 140..143 (raca,
                    // atributo, carta, numero). A faixa era 10..30, e as duas bordas
                    // estavam erradas: o 30 (MSG_CONFIRM_DECKTOP) e' so' aviso — o
                    // Monster Gate o manda ao revelar o topo — e virava "nao
                    // suportada" a' toa; e as declaracoes ficavam FORA, entao o
                    // `_pending` velho respondia por elas. O motor recusava, o host
                    // respondia igual, e o duelo morria em 5000 RETRY no `[guard]`.
                    // Foi exatamente a Card Advance (a 143 respondida com o -1 de
                    // uma janela de corrente).
                    // A 141 (atributo), a 142 (carta) e a 143 (numero) ja' tem
                    // traducao acima; sobra a 140 (raca).
                    if ((type >= 10 && type <= 29) || (type >= 140 && type <= 143))
                    {
                        _pending = new Question { kind = "unsupported", player = d[o + 1], rawType = type };
                        Log.Info($"[unsupported select type={type} len={mlen}]");
                    }
                    break;
            }
        }

        /// <summary>
        /// MSG_SELECT_OPTION: player(1), quantidade(1), e **8 bytes por opção**.
        ///
        /// Eram 4 aqui, e o erro era silencioso do jeito mais caro: com UMA
        /// opção o valor sai certo (a metade baixa vem primeiro, little-endian)
        /// e nada denuncia o problema. Com duas, a lista lida vira
        /// [metade baixa da 1a, metade ALTA da 1a] — a segunda opção some, e
        /// mesmo assim a contagem de botões na tela fecha. Foi assim que a moeda
        /// do Mago do Tempo virou "👑 Cara" + "Opção 2" em vez de "Coroa".
        ///
        /// São 8 porque a descrição é de 64 bits neste core: o `aux.Stringid` do
        /// `utility.lua` monta `(indice & 0xfffff) | code &lt;&lt; 20`, e o
        /// deslocamento de 20 bits joga qualquer id de carta real para fora dos
        /// 32. O `len` da mensagem confirmou: 11 bytes para uma opção (1+1+1+8),
        /// 19 para duas.
        /// </summary>
        Question ParseSelectOption(byte[] d, int o, int mlen)
        {
            var q = new Question { kind = "option", player = d[o + 1] };
            int count = d[o + 2];
            int p = o + 3;
            if (p + count * 8 > o + mlen)
                throw new InvalidOperationException($"SELECT_OPTION truncado: {count} opcoes em {mlen} bytes");
            for (int i = 0; i < count; i++, p += 8)
            {
                ulong opt = BitConverter.ToUInt64(d, p);
                q.options.Add(opt);
                q.optionTexts.Add(DescricaoDoEfeito(opt));
            }
            Log.Info($"[select option] p={q.player} n={count} len={mlen} opcoes=[{string.Join(",", q.options)}]");
            return q;
        }

        /// <summary>
        /// MSG_ANNOUNCE_NUMBER (143) — "declare um numero".
        ///
        ///   type(1) player(1) quantidade(1) + um valor por opcao
        ///
        /// O tamanho do valor e' DEDUZIDO do `len` (8 neste core, 4 no antigo),
        /// pela mesma licao do SELECT_OPTION: com UMA opcao os dois tamanhos leem
        /// o mesmo numero, e so' com duas ou mais o errado aparece — como uma
        /// lista plausivel de valores trocados.
        ///
        /// A resposta e' um int32 com o INDICE do valor escolhido, nao o valor: o
        /// core troca o indice pelo numero antes de devolve-lo ao script.
        /// </summary>
        Question ParseAnnounceNumber(byte[] d, int o, int mlen)
        {
            int count = d[o + 2];
            int corpo = mlen - 3;
            int entrada = count > 0 && corpo % count == 0 ? corpo / count : 0;
            if (entrada != 8 && entrada != 4)
                return LayoutDesconhecido(d, o, mlen, "announce number");

            var q = new Question { kind = "announcenumber", player = d[o + 1], askCode = _resolvendo };
            for (int i = 0, p = o + 3; i < count; i++, p += entrada)
                q.options.Add(entrada == 8 ? BitConverter.ToUInt64(d, p) : BitConverter.ToUInt32(d, p));
            Log.Info($"[announce number] p={q.player} de={q.askCode} len={mlen} valores=[{string.Join(",", q.options)}]");
            return q;
        }

        /// <summary>
        /// MSG_ANNOUNCE_ATTRIB (141) — "declare N atributo(s)".
        ///
        ///   type(1) player(1) quantidade(1) disponiveis(4)
        ///
        /// `disponiveis` e' a MASCARA dos atributos que o script aceita (EARTH 0x1
        /// … DIVINE 0x40, os do constant.lua). A pergunta sobe com UM bit por
        /// opcao em `options`, na ordem dos bits, e a quantidade em
        /// `selMin`/`selMax`: a tela desenha um botao por atributo sem decodificar
        /// mascara nenhuma.
        ///
        /// A resposta, ao contrario da 143, NAO e' um indice: e' a mascara dos
        /// declarados, com EXATAMENTE `quantidade` bits e todos dentro da
        /// oferecida — fora disso o core devolve RETRY (ver `AtributoValido`).
        ///
        /// O tamanho e' conferido EXATO, e o que nao fechar vira "nao suportada"
        /// na hora, com os bytes no log: a licao do SELECT_OPTION e' que um layout
        /// errado devolve uma lista plausivel, e ninguem acusa. Medido no Genex
        /// Ally Changer (`--test-genex-changer`): len 7.
        /// </summary>
        Question ParseAnnounceAttrib(byte[] d, int o, int mlen)
        {
            const uint ATTRIBUTE_ALL = 0x7F;
            if (mlen != 7) return LayoutDesconhecido(d, o, mlen, "announce attrib");
            int count = d[o + 2];
            uint disponiveis = BitConverter.ToUInt32(d, o + 3);
            if (count < 1 || disponiveis == 0 || (disponiveis & ~ATTRIBUTE_ALL) != 0)
                return LayoutDesconhecido(d, o, mlen, "announce attrib");

            var q = new Question
            {
                kind = "announceattrib", player = d[o + 1], askCode = QuemPergunta(),
                selMin = count, selMax = count,
            };
            for (uint bit = 0x1; bit <= 0x40; bit <<= 1)
                if ((disponiveis & bit) != 0) q.options.Add(bit);
            if (q.options.Count < count) return LayoutDesconhecido(d, o, mlen, "announce attrib");
            Log.Info($"[announce attrib] p={q.player} de={q.askCode} len={mlen} " +
                     $"quantos={count} disponiveis=0x{disponiveis:x}");
            return q;
        }

        /// <summary>
        /// MSG_ANNOUNCE_CARD (142) — "declare o nome de uma carta".
        ///
        ///   type(1) player(1) quantidade(1) + um item do FILTRO por vez
        ///
        /// Os itens sao a pilha que o script passa ao `Duel.AnnounceCard` (a Primite
        /// Howl manda `{TYPE_NORMAL, OPCODE_ISTYPE}`), e cada um tem 8 bytes neste
        /// core: os OPCODE_* do constant.lua passam de 32 bits. Conferido EXATO
        /// (o que nao fechar vira "nao suportada" com os bytes no log), pela licao do
        /// SELECT_OPTION: layout errado devolve uma lista plausivel, e ninguem acusa.
        /// Medido na Primite Howl (`--test-primite-howl`).
        ///
        /// O filtro NAO sobe para a tela. Quem o avalia e' o servidor
        /// (`DeclararCarta`), carta a carta do cards.cdb como o motor faria, e a
        /// pergunta leva o que se pode declarar em `declaraveis`. A resposta e' o
        /// CODIGO da carta (int32), conferido por `CartaDeclaravel` antes de ir ao
        /// motor, que recusaria o resto com RETRY.
        /// </summary>
        Question ParseAnnounceCard(byte[] d, int o, int mlen)
        {
            int count = d[o + 2];
            if (mlen != 3 + count * 8) return LayoutDesconhecido(d, o, mlen, "announce card");
            var filtro = new List<ulong>(count);
            for (int i = 0, p = o + 3; i < count; i++, p += 8) filtro.Add(BitConverter.ToUInt64(d, p));

            var q = new Question
            {
                kind = "announcecard", player = d[o + 1], askCode = QuemPergunta(),
                filtro = filtro, declaraveis = _s.Cards.Declaraveis(filtro),
            };
            string pilha = string.Join(",", filtro.Select(v => $"0x{v:x}"));
            // Ninguem no filtro: a copia do `is_declarable` divergiu do motor, ou o
            // filtro e' de um opcode que ela nao conhece. Perguntar sem opcao
            // nenhuma deixaria a tela sem resposta possivel.
            if (q.declaraveis.Count == 0)
            {
                Log.Err($"[announce card] nenhuma carta passa no filtro [{pilha}] — nao suportada");
                return new Question { kind = "unsupported", player = q.player, rawType = d[o] };
            }
            Log.Info($"[announce card] p={q.player} de={q.askCode} len={mlen} filtro=[{pilha}] " +
                     $"declaraveis={q.declaraveis.Count}");
            return q;
        }

        /// <summary>A carta declarada esta' entre as que o filtro deixa? Fora disso o core responde RETRY.</summary>
        internal static bool CartaDeclaravel(int code, Question q) =>
            q != null && q.kind == "announcecard" && code > 0 && q.declaraveis != null
            && q.declaraveis.Contains((uint)code);

        /// <summary>
        /// A carta que FAZ a pergunta. No meio da RESOLUCAO e' o elo que resolve
        /// (`_resolvendo`, do MSG_CHAIN_SOLVING) — e' o caso da Card Advance. Na
        /// ATIVACAO, onde moram as perguntas da funcao de alvo (o Genex Ally
        /// Changer declara o atributo ali), nenhum elo resolveu ainda e a carta e'
        /// a ULTIMA ativada: o MSG_CHAINING chega antes da funcao de alvo
        /// (medido no `--test-genex-changer`). Sem nenhum dos dois, 0 — "nao sei"
        /// —, nunca o codigo de outra carta.
        /// </summary>
        uint QuemPergunta() => _resolvendo != 0 ? _resolvendo : (_elos.Count > 0 ? _elos[^1] : 0u);

        /// <summary>
        /// A mascara declarada e' o que o core confere: EXATAMENTE `selMin` bits,
        /// todos entre os oferecidos. Fora disso ele responde RETRY — e o host,
        /// respondendo igual, fechava o laco do `[guard]`.
        /// </summary>
        internal static bool AtributoValido(int mascara, Question q)
        {
            if (q == null || q.kind != "announceattrib" || mascara <= 0) return false;
            ulong oferecidos = 0;
            foreach (var b in q.options) oferecidos |= b;
            if (((ulong)(uint)mascara & ~oferecidos) != 0) return false;
            return System.Numerics.BitOperations.PopCount((uint)mascara) == q.selMin;
        }

        /// <summary>Os `selMin` primeiros atributos oferecidos: a resposta de quem nao tem criterio.</summary>
        internal static int MascaraDosPrimeiros(Question q)
        {
            int m = 0;
            for (int i = 0; i < q.options.Count && i < Math.Max(1, q.selMin); i++) m |= (int)q.options[i];
            return m;
        }

        /// <summary>
        /// MSG_SORT_CARD (25) — "ordene estas cartas".
        ///
        ///   type(1) player(1) quantidade(4) + por carta: code(4) ctrl(1) loc(4) seq(4)
        ///
        /// A entrada NAO e' o `loc_info` de 10 bytes das outras perguntas: sao 13 (loc em 4
        /// bytes, sem posicao). Medido: len=45 para 3 cartas, sequencias 34/33/32 — o topo de um deck de 35. O core antigo mandava quantidade(1) e `ctrl loc seq` de 1 byte cada. Os dois layouts sao
        /// conferidos pelo tamanho EXATO, e o que nao fechar vira "nao suportada"
        /// na hora — ler 14 bytes onde vieram 7 devolve cartas que existem, nos
        /// lugares errados, e ninguem acusa.
        ///
        /// Para o topo do deck a PRIMEIRA carta da lista e' a de cima (o core
        /// percorre a pilha de tras para frente). A resposta e', para cada carta
        /// na ordem desta lista, o lugar que ela vai ocupar (0 = em cima) — ver
        /// `EncodeSort`.
        /// </summary>
        Question ParseSortCard(byte[] d, int o, int mlen)
        {
            int count = 0, header = 0, entrada = 0;
            if (mlen >= 6)
            {
                int c = BitConverter.ToInt32(d, o + 2);
                if (c > 0 && mlen - 6 == c * 13) { count = c; header = 6; entrada = 13; }
            }
            if (entrada == 0 && mlen >= 3)
            {
                int c = d[o + 2];
                if (c > 0 && mlen - 3 == c * 7) { count = c; header = 3; entrada = 7; }
            }
            if (entrada == 0) return LayoutDesconhecido(d, o, mlen, "sort card");

            var q = new Question
            {
                kind = "sortcard", player = d[o + 1], askCode = _resolvendo,
                selMin = count, selMax = count, selCount = count,
            };
            for (int i = 0; i < count; i++)
            {
                int p = o + header + i * entrada;
                q.choices.Add(new Sel
                {
                    code = BitConverter.ToUInt32(d, p) & 0x7FFFFFFF,
                    index = i,
                    controller = d[p + 4],
                    location = d[p + 5],
                    sequence = entrada == 13 ? BitConverter.ToInt32(d, p + 9) : d[p + 6],
                });
            }
            Log.Info($"[sort card] p={q.player} de={q.askCode} len={mlen} cartas=[" +
                     string.Join(",", q.choices.Select(c => $"{c.code}@{c.location:x}/{c.sequence}")) + "]");
            return q;
        }

        /// <summary>
        /// Uma pergunta cujo LAYOUT nao bateu com o medido. Vira "nao suportada"
        /// na hora, com os bytes no log: deixa-la passar manteria o `_pending`
        /// anterior, e o host responderia por ela a pergunta ERRADA — que e' o
        /// laco de RETRY que derrubava a Card Advance.
        /// </summary>
        Question LayoutDesconhecido(byte[] d, int o, int mlen, string oque)
        {
            Log.Err($"[{oque}] layout desconhecido len={mlen}: " +
                    BitConverter.ToString(d, o, Math.Min(mlen, 48)).Replace("-", " "));
            return new Question { kind = "unsupported", player = d[o + 1], rawType = d[o] };
        }

        /// <summary>
        /// Resposta do MSG_SORT_CARD: um byte por carta, na ordem em que o motor
        /// as listou, com o LUGAR que ela vai ocupar (0 = em cima). E' o
        /// `tc[returns[i]] = select_cards[i]` do core — a inversa da lista de
        /// cliques da tela, e nao a lista em si (ver `web/js/ordenar.js`).
        /// </summary>
        static byte[] EncodeSort(IReadOnlyList<int> lugares)
        {
            var b = new byte[lugares.Count];
            for (int i = 0; i < lugares.Count; i++) b[i] = (byte)lugares[i];
            return b;
        }

        /// <summary>
        /// A ordem e' uma PERMUTACAO de 0..n-1? Lugar repetido ou faltando o motor
        /// recusa com RETRY — e a tela ficaria esperando uma resposta que nunca vem.
        /// </summary>
        static bool OrdemValida(IReadOnlyList<int> lugares, int total)
        {
            if (lugares == null || total < 1 || lugares.Count != total) return false;
            var visto = new bool[total];
            foreach (int l in lugares)
            {
                if (l < 0 || l >= total || visto[l]) return false;
                visto[l] = true;
            }
            return true;
        }

        /// <summary>
        /// MSG_EQUIP traz dois loc_info de 10 bytes: a Equip Spell e o monstro.
        /// Depois que o motor confirma o vínculo, consultamos o ATK atual do alvo
        /// diretamente no core. Não tentamos inferir bônus por texto/Lua: efeitos
        /// acumulados, reduções e modificadores condicionais já estão resolvidos ali.
        /// </summary>
        void ParseEquip(byte[] d, int o, int mlen, List<object> ev)
        {
            const int locInfoSize = 10;
            if (mlen < 1 + locInfoSize * 2) return;
            int target = o + 1 + locInfoSize;
            byte controller = d[target], location = d[target + 1];
            int sequence = BitConverter.ToInt32(d, target + 2);
            if (location != LOCATION_MZONE || controller > 1) return;

            // Só o registro no log. O evento `stats` sai da `VarrerStats`, que roda
            // depois desta leva e enxerga o campo todo: um equipamento pode mexer em
            // mais de um monstro (o que perde o vínculo, por exemplo), e este ponto
            // só conhece o alvo.
            var (atk, baseAtk) = QueryAtk(controller, sequence);
            var (def, baseDef) = QueryDef(controller, sequence);
            if (atk != null)
                Log.Info($"[equip] alvo P{controller} M{sequence}: ATK {baseAtk ?? atk.Value} -> {atk.Value}" +
                         (def != null ? $", DEF {baseDef ?? def.Value} -> {def.Value}" : ""));
        }

        /// <summary>
        /// Pergunta ao motor o ATK/DEF de cada monstro em campo e emite `stats`
        /// para quem MUDOU desde a última vez.
        ///
        /// É o ÚNICO lugar que emite `stats`, e é esse o ponto. Antes havia dois, os
        /// dois presos a um evento específico: o MSG_EQUIP (equipou alguma coisa) e o
        /// MSG_MOVE (entrou em campo já com bônus em vigor). Os dois respondem "o que
        /// mudou nesta carta"; nenhum responde "o que mudou no CAMPO". Então ativar
        /// uma magia de campo — Umi, Forest — com monstros já em jogo não mexia em
        /// nada na tela: o core aplicava o bônus de verdade, ninguém perguntava por
        /// ele, e a carta seguia mostrando o valor de antes. Pelo mesmo buraco, o
        /// bônus também não SUMIA da tela quando a magia de campo saía de campo.
        ///
        /// E havia um segundo bug embutido no primeiro: monstro sem modificador
        /// nenhum não recebia `stats` nunca — e `duel.html` só desenha o rótulo de
        /// ATK quando o valor existe (`Number.isFinite(cell.atk)`). Ou seja, o
        /// tabuleiro não mostrava ATK/DEF de ninguém, exceto de quem tinha
        /// equipamento. Varrendo todo mundo, todo monstro passa a exibir os seus.
        ///
        /// Nada é inferido de Lua nem de texto de carta: quem responde é o core, que
        /// já resolveu equipamento, campo, contínuas e reduções. É a regra da casa —
        /// as regras do Yu-Gi-Oh! são o ocgcore, não este arquivo.
        ///
        /// A varredura é por ZONA OCUPADA (`_board`), não pelas 14 zonas possíveis:
        /// consultar zona vazia faz o `QueryAtk` despejar um aviso por zona, por
        /// varredura.
        /// </summary>
        void VarrerStats(List<object> ev)
        {
            // Zona que esvaziou sai do cache. Sem isto, o próximo monstro a ocupá-la
            // seria comparado com os números do anterior.
            foreach (var k in _statsDitos.Keys.Where(k => !_board.ContainsKey(k)).ToList())
                _statsDitos.Remove(k);

            foreach (var (zona, carta) in _board.ToList())
            {
                if (zona.player > 1) continue;
                var (atk, baseAtk) = QueryAtk(zona.player, zona.seq);
                if (atk == null) continue;          // o core não vê nada aqui
                var (def, baseDef) = QueryDef(zona.player, zona.seq);

                // A POSIÇÃO entra na comparação, e não é detalhe: o evento de um
                // monstro VIRADO é descartado na projeção para quem não o controla.
                // Se ele desvira sem mudar de ATK, os números continuam os mesmos e
                // sem isto nada seria reemitido — o oponente veria a carta abrir e
                // seguiria sem rótulo de ATK nenhum nela.
                var agora = (carta.code, carta.pos, atk.Value, baseAtk ?? atk.Value,
                             def ?? 0, baseDef ?? def ?? 0);
                if (_statsDitos.TryGetValue(zona, out var antes) && antes.Equals(agora)) continue;
                _statsDitos[zona] = agora;

                // `pos` vai junto para a projeção poder descartar o evento de quem
                // não controla a carta: revelar o ATK de um monstro setado entrega
                // o que o jogo não mostra. Esconder do PRÓPRIO dono seria igualmente
                // errado, e é por isso que a decisão não é tomada aqui.
                ev.Add(new
                {
                    type = "stats",
                    controller = zona.player, loc = (int)LOCATION_MZONE, seq = zona.seq,
                    pos = carta.pos,
                    atk = agora.Item3, baseAtk = agora.Item4,
                    def = agora.Item5, baseDef = agora.Item6,
                });
            }
        }

        /// <summary>
        /// ATK/DEF ATUAIS de um monstro em campo, para o <see cref="NpcBrain"/>.
        ///
        /// Existe porque o cérebro lia `DatabaseManager.Stats(code)` — o statline
        /// IMPRESSO na carta, do `cards.cdb`. Todo modificador contínuo (Equip
        /// Spell, magia de campo, efeito que sobe ATK) é invisível ali, e o
        /// sintoma era o NPC atacar um monstro do jogador que já valia mais do
        /// que ele achava: um Battle Ox 1700 se jogando contra uma Mystical Elf
        /// 800/2000 equipada, porque no banco ela continua sendo 800.
        ///
        /// Aqui quem responde é o CORE, que já resolveu tudo. Mesma fonte da
        /// `VarrerStats` — nenhum efeito é reimplementado nem inferido do Lua.
        ///
        /// Devolve `null` para zona vazia: `QueryAtk` despeja um aviso no log a
        /// cada consulta sem carta, e o cérebro pergunta a todo turno.
        /// </summary>
        internal (int atk, int def)? StatsEmCampo(int player, int seq)
        {
            if (player < 0 || player > 1 || seq < 0) return null;
            if (!_board.ContainsKey((player, seq))) return null;
            var (atk, _) = QueryAtk(player, seq);
            if (atk == null) return null;
            var (def, _) = QueryDef(player, seq);
            return (atk.Value, def ?? 0);
        }

        /// <summary>
        /// ATK atual (com todo modificador contínuo já resolvido pelo core — Equip
        /// Spell, magia de campo tipo Forest, etc.) e ATK base de um monstro na
        /// zona. Extraído do `ParseEquip` pra também servir os testes de
        /// aceitação (ex.: `TestFieldBonus`), que precisam confirmar um bônus de
        /// campo sem inferir nada do Lua — só perguntando ao motor.
        /// </summary>
        internal (int? atk, int? baseAtk) QueryAtk(int controller, int sequence)
        {
            var info = new OCG_QueryInfo
            {
                flags = 0x100 | 0x400, // QUERY_ATTACK | QUERY_BASE_ATTACK
                con = (byte)controller,
                loc = LOCATION_MZONE,
                seq = (uint)sequence,
            };
            IntPtr ptr = YgoCoreAPI.OCG_DuelQuery(_s.Handle, out uint len, ref info);
            if (ptr == IntPtr.Zero || len == 0)
            {
                Log.Warn($"[query] ATK de P{controller} M{sequence} vazio (ptr={ptr}, len={len})");
                return (null, null);
            }
            var data = new byte[len];
            Marshal.Copy(ptr, data, 0, (int)len);

            int? atk = null, baseAtk = null;
            // A DLL 11.0 distribuída pelo projeto prefixa cada campo de query
            // com uint16 (não uint32, como a API mais nova): tamanho, flag, valor.
            for (int p = 0; p + 6 <= data.Length;)
            {
                int size = BitConverter.ToUInt16(data, p);
                if (size < 4 || p + 2 + size > data.Length) break;
                uint flag = BitConverter.ToUInt32(data, p + 2);
                if (flag == 0x80000000) break; // QUERY_END
                if (size >= 8)
                {
                    int value = BitConverter.ToInt32(data, p + 6);
                    if (flag == 0x100) atk = value;
                    else if (flag == 0x400) baseAtk = value;
                }
                p += 2 + size;
            }
            return (atk, baseAtk);
        }

        /// <summary>
        /// O ATRIBUTO atual de um monstro na zona (QUERY_ATTRIBUTE, 0x40), com toda
        /// troca ja' aplicada pelo core — a do Genex Ally Changer, por exemplo.
        /// Mesmo formato de campo do `QueryAtk`. Existe para o
        /// `--test-genex-changer` perguntar ao MOTOR, e nao deduzir do Lua, se a
        /// declaracao pegou.
        /// </summary>
        internal uint? QueryAtributo(int controller, int sequence)
        {
            var info = new OCG_QueryInfo
            {
                flags = 0x40, // QUERY_ATTRIBUTE
                con = (byte)controller,
                loc = LOCATION_MZONE,
                seq = (uint)sequence,
            };
            IntPtr ptr = YgoCoreAPI.OCG_DuelQuery(_s.Handle, out uint len, ref info);
            if (ptr == IntPtr.Zero || len == 0) return null;
            var data = new byte[len];
            Marshal.Copy(ptr, data, 0, (int)len);
            for (int p = 0; p + 6 <= data.Length;)
            {
                int size = BitConverter.ToUInt16(data, p);
                if (size < 4 || p + 2 + size > data.Length) break;
                uint flag = BitConverter.ToUInt32(data, p + 2);
                if (flag == 0x80000000) break; // QUERY_END
                if (flag == 0x40 && size >= 8) return BitConverter.ToUInt32(data, p + 6);
                p += 2 + size;
            }
            return null;
        }

        /// <summary>
        /// DEF atual e DEF base de um monstro na zona — mesmo padrão do
        /// `QueryAtk` (própria consulta nativa; o equip clássico "+400 ATK /
        /// -200 DEF por atributo" da Lista 1 já reduz DEF de verdade, só nunca
        /// tinha sido mostrado na tela). Fica em método separado (em vez de
        /// juntar tudo numa consulta só) pra não arriscar quebrar o `QueryAtk`
        /// já usado pelos testes de aceitação existentes.
        /// </summary>
        internal (int? def, int? baseDef) QueryDef(int controller, int sequence)
        {
            var info = new OCG_QueryInfo
            {
                flags = 0x200 | 0x800, // QUERY_DEFENSE | QUERY_BASE_DEFENSE
                con = (byte)controller,
                loc = LOCATION_MZONE,
                seq = (uint)sequence,
            };
            IntPtr ptr = YgoCoreAPI.OCG_DuelQuery(_s.Handle, out uint len, ref info);
            if (ptr == IntPtr.Zero || len == 0)
            {
                Log.Warn($"[query] DEF de P{controller} M{sequence} vazio (ptr={ptr}, len={len})");
                return (null, null);
            }
            var data = new byte[len];
            Marshal.Copy(ptr, data, 0, (int)len);

            int? def = null, baseDef = null;
            for (int p = 0; p + 6 <= data.Length;)
            {
                int size = BitConverter.ToUInt16(data, p);
                if (size < 4 || p + 2 + size > data.Length) break;
                uint flag = BitConverter.ToUInt32(data, p + 2);
                if (flag == 0x80000000) break; // QUERY_END
                if (size >= 8)
                {
                    int value = BitConverter.ToInt32(data, p + 6);
                    if (flag == 0x200) def = value;
                    else if (flag == 0x800) baseDef = value;
                }
                p += 2 + size;
            }
            return (def, baseDef);
        }

        // Idle: parseia a lista de invocáveis e de Invocação Especial (início,
        // entradas de 10 bytes) e lê os flags do FIM da mensagem (3 bytes: to_bp,
        // to_ep, shuffle). repos/set/activate vêm depois, cada um com seu próprio
        // tamanho de entrada.
        Question ParseIdle(byte[] d, int o, int mlen)
        {
            int limit = o + mlen;
            var q = new Question { kind = "idle", player = d[o + 1] };
            int p = o + 2;
            q.summonable = ReadActs(d, ref p, limit);       // summon (entradas de 10 bytes)
            // special summon (Sincro/Xyz com material já em campo, vindo do Extra
            // Deck). Assume o mesmo tamanho de entrada (10 bytes) que summon/mset/
            // sset — não confirmado empiricamente até este ponto, então o guard de
            // alinhamento logo abaixo ("sobra != 3") é quem denuncia se estiver
            // errado, em vez de desalinhar em silêncio.
            q.spSummonable = ReadActs(d, ref p, limit);
            q.repositionable = ReadActs(d, ref p, limit, 7); // reposition — 7 bytes (seq 1 byte)!
            q.settable = ReadActs(d, ref p, limit);         // mset — monstro setável
            q.settableST = ReadActs(d, ref p, limit);       // sset — magia/armadilha setável
            q.activatable = ReadActsDesc(d, ref p, limit);  // activate — condição já atendida

            // Rede de segurança: a mensagem termina em 3 bytes de flag, então o
            // cursor TEM de parar exatamente aqui. Se não parar, algum tamanho de
            // entrada está errado e as listas acima saíram corrompidas — o que já
            // aconteceu e se manifesta como "só a primeira magia é ativável",
            // sem erro nenhum. Melhor gritar.
            int sobra = limit - p;
            if (sobra != 3)
            {
                Log.Err($"[idle] desalinhado: sobraram {sobra} bytes (esperado 3). " +
                        $"summon={q.summonable.Count} spsummon={q.spSummonable.Count} " +
                        $"mset={q.settable.Count} sset={q.settableST.Count} " +
                        $"act={q.activatable.Count} — algum tamanho de entrada mudou no motor.");
            }

            q.canBattle = d[limit - 3] != 0;
            q.canEnd = d[limit - 2] != 0;

            // O que o motor oferece FORA da mão e da mesa (Cemitério, banidas,
            // Extra). É raro — e foi exatamente o que faltou no relato *"o
            // Stardust Synchron não ativa estando no GY, apenas na mão"*: o
            // motor oferecia, a tela não tinha onde desenhar, e o log não dizia
            // nenhuma das duas coisas. Uma linha só quando existe.
            var fora = q.activatable.Where(a => a.location != 0x02 && a.location != 0x04 && a.location != 0x08)
                                    .Select(a => $"{a.code}@{NomeDoLugar(a.location)}").ToList();
            if (fora.Count > 0)
                Log.Info($"[idle] p{q.player} ativavel fora da mao/mesa: {string.Join(" | ", fora)}");
            return q;
        }

        // entrySize: 10 = mão (code4+ctrl1+loc1+seq4); 7 = campo/reposition (seq de 1 byte).
        static List<Act> ReadActs(byte[] d, ref int p, int limit, int entrySize = 10)
        {
            var list = new List<Act>();
            if (p + 4 > limit) return list;
            int n = (int)BitConverter.ToUInt32(d, p); p += 4;
            for (int i = 0; i < n && p + entrySize <= limit; i++)
            {
                list.Add(new Act
                {
                    code = BitConverter.ToUInt32(d, p),
                    index = i,
                    controller = d[p + 4],
                    location = d[p + 5],
                    sequence = entrySize >= 10 ? BitConverter.ToInt32(d, p + 6) : d[p + 6],
                });
                p += entrySize;
            }
            return list;
        }

        /// <summary>
        /// Lista de ativação. Entrada = **19 bytes**:
        ///   code(4) ctrl(1) loc(1) seq(4) description(8) client_mode(1)
        ///
        /// O `client_mode` é fácil de esquecer — com 18 bytes a leitura desalinha
        /// a partir da SEGUNDA carta, e o efeito prático é que só a primeira magia
        /// da mão aparece como ativável. Confirmado na fonte do ocgcore e medido
        /// com `--probe-idle`.
        /// </summary>
        const int ACT_ENTRY = 19;

        List<Act> ReadActsDesc(byte[] d, ref int p, int limit)
        {
            var list = new List<Act>();
            if (p + 4 > limit) return list;
            int n = (int)BitConverter.ToUInt32(d, p); p += 4;
            for (int i = 0; i < n && p + ACT_ENTRY <= limit; i++)
            {
                ulong desc = BitConverter.ToUInt64(d, p + 10);
                list.Add(new Act
                {
                    code = BitConverter.ToUInt32(d, p),
                    index = i,
                    controller = d[p + 4],
                    location = d[p + 5],
                    sequence = BitConverter.ToInt32(d, p + 6),
                    desc = desc,
                    descText = DescricaoDoEfeito(desc),
                });
                p += ACT_ENTRY;
            }
            return list;
        }

        /// <summary>
        /// O texto da `description` que veio na pergunta — "Banish 1 Fish, Sea
        /// Serpent, or Aqua you control", não o nome da carta.
        ///
        /// Existe porque uma carta com mais de um efeito é oferecida mais de uma
        /// vez, com o MESMO código e a mesma arte: na janela de corrente o
        /// Forgotten Temple of the Deep aparece igual para banir e para Invocar
        /// Especialmente de volta, e sem esta frase o jogador escolhe no escuro.
        /// Quem resolve é o `DatabaseManager` (a tabela `texts` do cards.cdb,
        /// com o índice preservado); aqui só se protege de banco fechado.
        /// </summary>
        string DescricaoDoEfeito(ulong desc)
        {
            if (desc == 0) return null;
            try { return _s?.Cards?.TextoDoEfeito(desc); }
            catch { return null; }   // texto é enfeite: nunca derruba o duelo
        }

        /// <summary>
        /// MSG_SELECT_POSITION (19): `type(1) player(1) code(4) posicoesPermitidas(1)`.
        ///
        /// A máscara diz o que o motor aceita — 0x1 ataque, 0x2 ataque virado,
        /// 0x4 defesa, 0x8 defesa virada. Uma Invocação-Ritual costuma vir com
        /// 0x5 (ataque OU defesa, ambas com a face para cima), e é justamente
        /// essa escolha que antes nunca chegava à tela.
        ///
        /// Lê defensivamente: se a mensagem for menor do que o layout supõe,
        /// devolve só ataque em vez de estourar. O `--test-ritual-pos` confere
        /// que o código lido bate com a carta invocada — é o que prova o layout.
        /// </summary>
        Question ParsePosition(byte[] d, int o, int mlen)
        {
            var q = new Question { kind = "position", player = d[o + 1] };
            if (mlen >= 7)
            {
                q.askCode = BitConverter.ToUInt32(d, o + 2) & 0x7FFFFFFF;
                q.posMask = d[o + 6];
            }
            if (q.posMask == 0) q.posMask = 0x1;   // sem máscara legível: ataque
            return q;
        }

        Question ParsePlace(byte[] d, int o)
        {
            var q = new Question { kind = "place", player = d[o + 1] };
            // d[o+2] = count; d[o+3..] = flag (bit=1 => zona proibida).
            // bits 0..4 = zonas de monstro; bits 8..12 = zonas de magia/armadilha.
            uint flag = BitConverter.ToUInt32(d, o + 3);
            var freeM = new List<int>(); var freeS = new List<int>();
            for (int z = 0; z < 5; z++) if ((flag & (1u << z)) == 0) freeM.Add(z);
            // 6 e não 5: a sequência 5 do grupo de magia é a ZONA DE CAMPO.
            // Sem ela, Magia de Campo não tem onde ser colocada.
            for (int z = 0; z < 6; z++) if ((flag & (1u << (8 + z))) == 0) freeS.Add(z);
            if (freeM.Count > 0) { q.zoneType = "m"; q.zones = freeM; _placeLoc = 0x4; }
            else { q.zoneType = "s"; q.zones = freeS; _placeLoc = 0x8; }
            return q;
        }

        // MSG_DAMAGE/RECOVER/PAY_LPCOST: player(1) + amount(4). sign -1 perde, +1 ganha.
        //
        // `como` diz QUAL das três foi, e `por` o código da carta cujo elo da
        // corrente estava resolvendo (0 fora de corrente: a batalha, por exemplo).
        // Os dois existem para a tela achar a carta CONTÍNUA que age sem ativar
        // (13/12/2026): a Bad Reaction to Simochi transforma a cura do outro em
        // dano e o motor manda só o MSG_DAMAGE, sem dizer por quê. Um dano durante
        // a resolução de uma carta de CURA, com a Simochi aberta, foi ela.
        void LpChange(byte[] d, int o, int sign, List<object> ev, string como)
        {
            byte player = d[o + 1];
            if (player > 1) return;
            int amount = BitConverter.ToInt32(d, o + 2);
            _lp[player] = Math.Max(0, _lp[player] + sign * amount);
            ev.Add(new { type = "lp", player, lp = _lp[player], delta = sign * amount, como, por = _resolvendo });
        }

        /// <summary>
        /// SELECT_CARD (15) e SELECT_TRIBUTE (20) compartilham o layout:
        ///   type(1) player(1) cancelable(1) min(4) max(4) count(4)
        /// e depois uma entrada por carta. No SELECT_CARD a entrada tem 10 bytes
        /// (code, ctrl, loc, seq); no SELECT_TRIBUTE tem 11 — o byte extra é
        /// quantos tributos a carta vale. Deduzimos o tamanho pelo comprimento
        /// da mensagem em vez de assumir, porque isso já mordeu antes.
        /// </summary>
        /// <summary>
        /// SELECT_CHAIN (16). Cabeçalho de 16 bytes:
        ///   type(1) player(1) speCount(1) forced(1) hintTiming(4) hintOutro(4) count(4)
        /// e uma entrada de 23 bytes por carta ativável:
        ///   code(4) ctrl(1) loc(1) seq(4) pos(4) desc(8) flag(1).
        /// O `desc` diz QUAL efeito da carta seria encadeado — ver
        /// <see cref="DescricaoDoEfeito"/>. Só é lido quando a entrada tem os 22
        /// bytes que ele exige: entrada menor significa layout diferente, e ali
        /// ler os 8 bytes seria inventar um número.
        /// Medido com --probe-chain (Mirror Force setada + ataque do NPC). count 0 =
        /// janela sem nada para encadear. Deduzo o tamanho da entrada pelo
        /// comprimento, como no SELECT_CARD, para não desalinhar em silêncio.
        /// </summary>
        Question ParseSelectChain(byte[] d, int o, int mlen)
        {
            var q = new Question
            {
                kind = "chain",
                player = d[o + 1],
                chainForced = d[o + 3] != 0,
                chainSpeCount = d[o + 2],
                // A que esta janela está respondendo (ver MarcaGatilho). Fica no
                // Question de propósito: assim o NpcBrain continua sendo uma
                // função pura da pergunta, e os testes montam a situação na mão.
                chainTriggerKind = _gatilhoKind,
                chainTriggerCode = _gatilhoCode,
                chainTriggerPlayer = _gatilhoPlayer,
                turnPlayer = _vezDe,
            };
            const int header = 16;
            int count = mlen >= 16 ? BitConverter.ToInt32(d, o + 12) : 0;
            int rest = mlen - header;
            if (count > 0 && rest >= count)
            {
                int entry = rest / count;
                for (int i = 0; i < count; i++)
                {
                    int p = o + header + i * entry;
                    if (p + 10 > o + mlen) break;
                    ulong desc = (entry >= 22 && p + 22 <= o + mlen)
                               ? BitConverter.ToUInt64(d, p + 14) : 0;
                    q.choices.Add(new Sel
                    {
                        code = BitConverter.ToUInt32(d, p),
                        controller = d[p + 4],
                        location = d[p + 5],
                        sequence = BitConverter.ToInt32(d, p + 6),
                        index = i,
                        desc = desc,
                        descText = DescricaoDoEfeito(desc),
                    });
                }
                // Uma linha por janela que OFERECE alguma coisa (a janela vazia
                // nem chega aqui). E' o unico lugar onde se ve qual EFEITO o
                // motor esta' oferecendo — duas linhas com o mesmo codigo e
                // descricoes diferentes sao os dois efeitos da mesma carta.
                //
                // O `@lugar` e o `spe=` entraram em 09/12/2026: o relato *"o
                // Stardust Trail nao entra quando tributo monstro"* tinha a
                // janela certinha no log — `63184227#1 "Special Summon"` — e
                // nenhum dos dois dados que diziam POR QUE a tela a passou
                // sozinha (os Trail estavam no Cemiterio, numa escolha de
                // gatilhos `spe=127`). Sem eles a pergunta "de onde?" so' se
                // responde reproduzindo o duelo.
                Log.Info($"[chain] p{q.player} spe={q.chainSpeCount} " + string.Join(" | ", q.choices.ConvertAll(
                    c => $"{c.code}#{c.index}@{NomeDoLugar(c.location)} desc={c.desc}" +
                         (c.descText != null ? $" \"{c.descText}\"" : ""))));
            }
            return q;
        }

        /// <summary>
        /// O lugar de uma carta, para o LOG (os `LOCATION_*` do constant.lua).
        /// Escrito por extenso porque é lido por gente caçando bug, não por código.
        /// </summary>
        internal static string NomeDoLugar(byte loc) => loc switch
        {
            0x01 => "deck",
            0x02 => "mao",
            0x04 => "campo",
            0x08 => "magia",
            0x10 => "cemiterio",
            0x20 => "banidas",
            0x40 => "extra",
            0x80 => "material",
            _ => $"0x{loc:x}",
        };

        Question ParseSelectCards(byte[] d, int o, int mlen, string kind)
        {
            var q = new Question
            {
                kind = kind,
                player = d[o + 1],
                cancelable = d[o + 2] != 0,
                selMin = BitConverter.ToInt32(d, o + 3),
                selMax = BitConverter.ToInt32(d, o + 7),
                selCount = BitConverter.ToInt32(d, o + 11),
                // QUEM está perguntando (o elo resolvendo, ou o último ativado —
                // ver `QuemPergunta`). Entrou com o `CerebroSincro`: "escolha 1
                // monstro do cemitério" é a mesma pergunta para o Junk Synchron
                // e para uma remoção, e só a carta que pergunta as separa. A tela
                // não usa este campo no selectcard; 0 = não sei.
                askCode = QuemPergunta(),
            };

            const int header = 15;
            int rest = mlen - header;
            if (q.selCount > 0 && rest >= q.selCount)
            {
                int entry = rest / q.selCount;
                for (int i = 0; i < q.selCount; i++)
                {
                    int p = o + header + i * entry;
                    if (p + entry > o + mlen) break;
                    uint rawCode = BitConverter.ToUInt32(d, p);
                    byte cc = d[p + 4], cl = d[p + 5];
                    int cseq = BitConverter.ToInt32(d, p + 6);
                    // Alvo de ataque virado do oponente: o SELECT_CARD não traz a
                    // posição, então consulto o _board (que o core mantém). Sem isto,
                    // o overlay de seleção mostrava a arte real da carta setada.
                    // A pergunta JA' nasce enderecada (`q.player`), entao aqui nao ha'
                    // projecao a fazer: basta ocultar do ponto de vista de quem esta'
                    // sendo perguntado, seja ele o jogador 0 ou o 1.
                    bool oculta = cl == LOCATION_MZONE && cc != q.player
                        && _board.TryGetValue((cc, cseq), out var bi) && Oculta(bi.pos, cc, q.player);
                    q.choices.Add(new Sel
                    {
                        code = oculta ? 0u : rawCode,
                        hidden = oculta,
                        index = i,
                        controller = cc,
                        location = cl,
                        sequence = cseq,
                        // `release` (quantos tributos a carta vale) só existe no
                        // MSG_SELECT_TRIBUTE. No MSG_SELECT_CARD o byte em p+10 é
                        // a POSIÇÃO (deck = 0x8, mão = 0xa, campo aberto = 0x1/0x4),
                        // e ela nunca é zero — então TODA seleção de carta chegava
                        // ao NpcBrain parecendo um tributo, e num tributo ele
                        // sacrifica o mais FRACO. Sintoma: a busca do Summoner's Art
                        // trazia o Parrot Dragon (2000) em vez do Ryu-Ran (2200), e a
                        // prioridade do Toon World na busca nunca rodava num duelo de
                        // verdade — nenhum erro, nenhum log, só a jogada errada.
                        // É a armadilha do DUEL-TRAINING-HANDOFF: campo/tamanho
                        // errado no parse não falha, só muda a decisão.
                        release = kind == "selecttribute"
                            ? (entry >= 11 ? d[p + 10] : (byte)1)
                            : (byte)0,
                    });
                }
            }
            return q;
        }

        /// <summary>
        /// Resposta de seleção de cartas, no formato que o ocgcore realmente lê
        /// (`parse_response_cards`, playerop.cpp):
        ///   [int32 tipo][uint32 quantidade][índices...]
        /// tipo 0 = índices uint32, 1 = uint16, 2 = uint8, 3 = bitfield, -1 = cancelar.
        ///
        /// O prefixo de tipo é o detalhe que faltava: sem ele o motor devolve
        /// MSG_RETRY para qualquer buffer, por mais correto que o resto pareça.
        /// </summary>
        /// <summary>
        /// SELECT_UNSELECT_CARD: escolhe UMA carta. Formato [int32 1][int32 índice].
        ///
        /// O primeiro campo tem que valer exatamente 1 — o motor recusa 0 e
        /// qualquer valor maior que 1 (`returns.at&lt;int32_t&gt;(0) == 0 || > 1`
        /// devolve MSG_RETRY). -1 encerra/cancela a seleção.
        /// </summary>
        static byte[] PickOne(int index)
        {
            var b = new byte[8];
            BitConverter.GetBytes(1).CopyTo(b, 0);
            BitConverter.GetBytes(index).CopyTo(b, 4);
            return b;
        }

        public static byte[] EncodeSelect(IReadOnlyList<int> indices)
        {
            var b = new byte[8 + indices.Count * 4];
            BitConverter.GetBytes(0).CopyTo(b, 0);                  // tipo 0 = uint32
            BitConverter.GetBytes((uint)indices.Count).CopyTo(b, 4);
            for (int i = 0; i < indices.Count; i++)
                BitConverter.GetBytes((uint)indices[i]).CopyTo(b, 8 + i * 4);
            return b;
        }

        /// <summary>
        /// SELECT_UNSELECT_CARD (26) — o seletor incremental do core novo, usado
        /// nos tributos: em vez de mandar a lista pronta, escolhe-se UMA carta por
        /// vez e o motor repergunta, até dar "encerrar".
        ///
        ///   type(1) player(1) finishable(1) cancelable(1) min(4) max(4)
        ///   count(4) + entradas   (cartas selecionáveis)
        ///   count(4) + entradas   (cartas já escolhidas, para desmarcar)
        ///
        /// Resposta: [int32 0][int32 índice] escolhe; [int32 -1] encerra.
        /// O tamanho da entrada é deduzido do comprimento da mensagem — assumir
        /// já custou caro antes.
        /// </summary>
        Question ParseSelectUnselect(byte[] d, int o, int mlen)
        {
            var q = new Question
            {
                kind = "selectunselect",
                player = d[o + 1],
                cancelable = d[o + 3] != 0,
                canFinish = d[o + 2] != 0,
                selMin = BitConverter.ToInt32(d, o + 4),
                selMax = BitConverter.ToInt32(d, o + 8),
            };

            if (DebugSelect && !_dumpedUnselect)
            {
                _dumpedUnselect = true;
                var slice = new byte[Math.Min(mlen, 96)];
                Array.Copy(d, o, slice, 0, slice.Length);
                Log.Info($"[26 raw len={mlen}] {BitConverter.ToString(slice).Replace("-", " ")}");
            }

            const int header = 12;
            int c1 = BitConverter.ToInt32(d, o + header);
            int after1 = o + header + 4;
            int bytesForEntries = mlen - header - 8;    // tira os dois contadores
            int c2 = 0, entry = 0;
            if (c1 > 0)
            {
                // (c1 + c2) * entry = bytesForEntries. Tenta os tamanhos plausíveis.
                foreach (int e in new[] { 14, 10, 12, 8, 11 })
                {
                    if (bytesForEntries % e != 0) continue;
                    int total = bytesForEntries / e;
                    if (total < c1) continue;
                    entry = e; c2 = total - c1; break;
                }
            }

            if (entry > 0)
            {
                for (int i = 0; i < c1; i++)
                {
                    int p = after1 + i * entry;
                    if (p + entry > o + mlen) break;
                    q.choices.Add(new Sel
                    {
                        code = BitConverter.ToUInt32(d, p),
                        index = i,
                        controller = d[p + 4],
                        location = d[p + 5],
                        sequence = entry >= 10 ? BitConverter.ToInt32(d, p + 6) : 0,
                        release = 1,
                    });
                }
            }
            q.selCount = q.choices.Count;
            return q;
        }

        /// <summary>
        /// SELECT_SUM (23) — usado pelo ritual: escolher cartas cujos níveis SOMEM
        /// exatamente o valor pedido. A resposta usa o mesmo formato do
        /// SELECT_CARD (`parse_response_cards`), o que muda é a mensagem:
        ///
        ///   type(1) player(1) semMax(1) acc(4) min(4) max(4)
        ///   mustCount(4)   + entradas de 18 bytes  (obrigatórias, já contam)
        ///   selectCount(4) + entradas de 18 bytes  (as que podemos escolher)
        ///
        /// Entrada = code(4) + info_location(10) + sum_param(4).
        /// </summary>
        Question ParseSelectSum(byte[] d, int o, int mlen)
        {
            var q = new Question { kind = "selectsum", player = d[o + 1] };
            // Byte de modo (medido: 0x17 00 [modo] [acc..]). modo=1 → "soma OU MAIS"
            // (ritual "nível 8 ou mais"); modo=0 → soma exata. Ignorar isto fazia
            // o ritual falhar sempre que os tributos não somavam o valor cravado.
            q.sumOverflow = d[o + 2] != 0;
            int acc = BitConverter.ToInt32(d, o + 3);
            q.selMin = BitConverter.ToInt32(d, o + 7);
            q.selMax = BitConverter.ToInt32(d, o + 11);

            const int entry = 18;
            int p = o + 15;
            int mustCount = BitConverter.ToInt32(d, p); p += 4;

            // As cartas obrigatórias já entram na conta; o que sobra é o alvo.
            int mustSum = 0;
            for (int i = 0; i < mustCount && p + entry <= o + mlen; i++)
            {
                mustSum += BitConverter.ToInt32(d, p + 14) & 0xffff;
                p += entry;
            }

            int selCount = p + 4 <= o + mlen ? BitConverter.ToInt32(d, p) : 0; p += 4;
            for (int i = 0; i < selCount && p + entry <= o + mlen; i++)
            {
                q.choices.Add(new Sel
                {
                    code = BitConverter.ToUInt32(d, p),
                    index = i,
                    controller = d[p + 4],
                    location = d[p + 5],
                    sequence = BitConverter.ToInt32(d, p + 6),
                    param = BitConverter.ToInt32(d, p + 14) & 0xffff,
                });
                p += entry;
            }
            q.selCount = q.choices.Count;
            q.sumNeeded = acc - mustSum;
            return q;
        }

        /// <summary>
        /// Enumera as combinações de tributos VÁLIDAS de um SELECT_SUM, chamando
        /// `aceita` para cada uma (devolve false para parar a busca). As listas são
        /// pequenas (campo + mão), então busca exaustiva basta.
        ///
        /// Dois modos, decididos pelo byte de modo do motor:
        ///   • exato    → a soma tem de bater `target` cravado.
        ///   • ou mais  → ritual ("nível 8 OU MAIS"): a soma passa de `target`, mas
        ///                sem carta dispensável — tirar a de MENOR nível já derruba
        ///                abaixo de `target` (`soma - menor &lt; target`). É a mesma
        ///                regra que o EDOPro aplica: não deixa sobrar tributo.
        /// </summary>
        static void EnumeraSomas(List<Sel> items, int target, int min, int max,
                                 bool overflow, Func<List<int>, bool> aceita)
        {
            var cur = new List<int>();   // posições em items

            int Soma() { int s = 0; foreach (int p in cur) s += Math.Max(1, items[p].param); return s; }

            bool Valida(int soma)
            {
                if (cur.Count < Math.Max(1, min)) return false;
                if (max > 0 && cur.Count > max) return false;
                if (!overflow) return soma == target;
                int menor = int.MaxValue;
                foreach (int p in cur) menor = Math.Min(menor, Math.Max(1, items[p].param));
                return soma >= target && soma - menor < target;
            }

            // devolve false = "pare tudo" (aceita pediu para encerrar).
            bool Rec(int i)
            {
                int soma = Soma();
                if (Valida(soma))
                    return aceita(cur.ConvertAll(p => items[p].index)); // achou; não estende (superset é inválido)
                if (soma >= target || i >= items.Count) return true;    // não dá para crescer útil
                if (max > 0 && cur.Count >= max) return true;

                cur.Add(i);
                if (!Rec(i + 1)) return false;
                cur.RemoveAt(cur.Count - 1);
                return Rec(i + 1);
            }
            Rec(0);
        }

        /// <summary>
        /// Há mais de uma combinação de tributos válida? Só então vale perguntar ao
        /// jogador — para uma decisão única, resolver sozinho poupa um clique.
        /// </summary>
        static bool SomaTemEscolha(Question q)
        {
            if (q.choices.Count == 0) return false;
            int achadas = 0;
            EnumeraSomas(q.choices, q.sumNeeded, q.selMin, q.selMax, q.sumOverflow,
                         _ => { achadas++; return achadas < 2; });
            return achadas >= 2;
        }

        /// <summary>Resolve o SELECT_SUM sozinho quando não há escolha interessante.</summary>
        byte[] AutoSum(Question q)
        {
            List<int> pick = null;
            EnumeraSomas(q.choices, q.sumNeeded, q.selMin, q.selMax, q.sumOverflow,
                         p => { pick = p; return false; });
            if (pick == null || pick.Count == 0)
            {
                // Nenhuma combinação válida: manda o mínimo e deixa o motor reclamar,
                // em vez de travar o duelo em silêncio.
                Log.Err($"[selectsum] nenhuma combinacao {(q.sumOverflow ? ">=" : "==")} " +
                        $"{q.sumNeeded} entre {q.choices.Count} cartas");
                pick = new List<int>();
                for (int i = 0; i < Math.Max(1, q.selMin) && i < q.choices.Count; i++)
                    pick.Add(q.choices[i].index);
            }
            return EncodeSelect(pick);
        }

        /// <summary>Escolha automática: pega as primeiras cartas até satisfazer o mínimo.</summary>
        static byte[] AutoSelect(Question q)
        {
            int need = Math.Max(1, q.selMin);
            var idx = new List<int>();

            // No tributo cada carta pode valer mais de um; soma até bater o pedido.
            if (q.choices.Count > 0 && q.choices[0].release > 0)
            {
                int sum = 0;
                foreach (var c in q.choices)
                {
                    if (sum >= need) break;
                    idx.Add(c.index);
                    sum += Math.Max(1, (int)c.release);
                }
            }
            else
            {
                for (int i = 0; i < need && i < Math.Max(q.selCount, need); i++) idx.Add(i);
            }
            return EncodeSelect(idx);
        }

        /// <summary>
        /// SELECT_BATTLECMD (10): `type(1) player(1)` + lista de ATIVÁVEIS
        /// (19 bytes cada, igual ao idle) + lista de ATACANTES (8 bytes:
        /// `code(4) ctrl(1) loc(1) seq(1) podeAtacarDireto(1)`) + 2 flags
        /// (pode ir pra Main 2, pode ir pra End Phase).
        ///
        /// Medido com `--probe-battle`. A verificação do cursor no fim é a mesma
        /// rede de segurança do idle: se sobrar diferente de 2, algum tamanho
        /// mudou e as listas saíram corrompidas.
        /// </summary>
        Question ParseBattle(byte[] d, int o, int mlen)
        {
            int limit = o + mlen;
            var q = new Question { kind = "battle", player = d[o + 1] };
            int p = o + 2;

            q.activatable = ReadActsDesc(d, ref p, limit);
            q.attackers = ReadAttackers(d, ref p, limit);

            int sobra = limit - p;
            if (sobra != 2)
            {
                Log.Err($"[battlecmd] desalinhado: sobraram {sobra} bytes (esperado 2). " +
                        $"ativ={q.activatable.Count} atk={q.attackers.Count}");
            }
            q.canMain2 = d[limit - 2] != 0;
            q.canEnd = d[limit - 1] != 0;
            return q;
        }

        /// <summary>Atacantes: entrada de 8 bytes, com a flag de ataque direto.</summary>
        static List<Act> ReadAttackers(byte[] d, ref int p, int limit)
        {
            var list = new List<Act>();
            if (p + 4 > limit) return list;
            int n = (int)BitConverter.ToUInt32(d, p); p += 4;
            for (int i = 0; i < n && p + 8 <= limit; i++)
            {
                list.Add(new Act
                {
                    code = BitConverter.ToUInt32(d, p),
                    index = i,
                    controller = d[p + 4],
                    location = d[p + 5],
                    sequence = d[p + 6],
                    canDirect = d[p + 7] != 0,
                });
                p += 8;
            }
            return list;
        }

        static byte[] I32(int v) => BitConverter.GetBytes(v);

        public void Dispose() => _s.Dispose();
    }
}

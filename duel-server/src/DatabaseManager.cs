using System;
using System.IO;
using System.Runtime.InteropServices;
using DuelServer;   // BonusDeCampo — esta classe ficou no namespace global (porte do Unity)
using YGO;

// Portado de duel_academy/Assets/Scripts/YGO/DatabaseManager.cs
// Mudancas para console app .NET 8:
//   - UnityEngine.Debug   -> Log
//   - Application.streamingAssetsPath -> caminho injetado no construtor
public class DatabaseManager : IDisposable
{
    private IntPtr db;

    /// <summary>
    /// O resolvedor de bibliotecas nativas mora em <see cref="DuelServer.Nativas"/>.
    ///
    /// Ele ficava AQUI, num construtor estatico, e isso escondia dois furos: o
    /// construtor so' roda quando alguem toca no banco (a `ocgcore` e' carregada
    /// antes, no boot), e o .NET aceita um resolvedor por assembly — entao a
    /// casca nao conseguia registrar o dela sem estourar
    /// "A resolver is already set for the assembly". Continua sendo chamado por
    /// aqui para quem usar o `DatabaseManager` direto num teste.
    /// </summary>
    static DatabaseManager()
    {
        DuelServer.Nativas.Ligar();
    }

    // ----- P/Invoke Direto para a SQLite3.dll Nativa -----
    [DllImport("sqlite3", EntryPoint = "sqlite3_open", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_open(string filename, out IntPtr ppDb);

    [DllImport("sqlite3", EntryPoint = "sqlite3_close", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_close(IntPtr ppDb);

    [DllImport("sqlite3", EntryPoint = "sqlite3_prepare_v2", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_prepare_v2(IntPtr db, string zSql, int nByte, out IntPtr ppStmt, IntPtr pzTail);

    [DllImport("sqlite3", EntryPoint = "sqlite3_step", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_step(IntPtr pStmt);

    [DllImport("sqlite3", EntryPoint = "sqlite3_column_int", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_column_int(IntPtr pStmt, int iCol);

    [DllImport("sqlite3", EntryPoint = "sqlite3_column_int64", CallingConvention = CallingConvention.Cdecl)]
    private static extern long sqlite3_column_int64(IntPtr pStmt, int iCol);

    [DllImport("sqlite3", EntryPoint = "sqlite3_finalize", CallingConvention = CallingConvention.Cdecl)]
    private static extern int sqlite3_finalize(IntPtr pStmt);

    /// <summary>
    /// Coluna de TEXTO. Devolve um ponteiro para UTF-8 do proprio SQLite — que
    /// so' vale ate' o `sqlite3_step`/`finalize` seguinte, entao a string tem de
    /// ser copiada na hora (`PtrToStringUTF8`) e nunca guardada como IntPtr.
    /// </summary>
    [DllImport("sqlite3", EntryPoint = "sqlite3_column_text", CallingConvention = CallingConvention.Cdecl)]
    private static extern IntPtr sqlite3_column_text(IntPtr pStmt, int iCol);

    /// <summary>Onde moram o banco e os scripts — o `Perfil` precisa dos dois.</summary>
    private readonly string _sa;

    public DatabaseManager(string streamingAssetsPath)
    {
        _sa = streamingAssetsPath;
        string dbPath = Path.Combine(streamingAssetsPath, "YGODemo/cards.cdb");

        try
        {
            int rc = sqlite3_open(dbPath, out db);
            if (rc != 0)
            {
                Log.Err($"[DatabaseManager] Falha ao abrir SQLite (Erro {rc}). A sqlite3.dll oficial nao foi encontrada na pasta Plugins.");
            }
            else
            {
                Log.Info($"<color=green>[DatabaseManager]</color> Banco SQLite conectado usando P/Invoke Nativo puro (Sem bibliotecas velhas)!");
            }
        }
        catch (DllNotFoundException)
        {
            Log.Err("[DatabaseManager] ERRO CRITICO: sqlite3.dll nao esta na pasta Plugins/YGO! Baixe ela no site oficial.");
        }
    }

    /// <summary>
    /// As cartas do **Card Builder** deste duelo, por código (ver
    /// <see cref="CartaCustom"/>). Elas não moram no `cards.cdb`: chegam no
    /// `/start` e são registradas ANTES de o duelo existir, porque o motor pede os
    /// dados de cada carta já na injeção do deck.
    ///
    /// Todo leitor por código desta classe consulta aqui primeiro — o
    /// `CardReaderCallback` (o motor), o `Stats` (o NPC), o `Nome` e o Lua do
    /// `Perfil`. Um leitor que esquecesse faria o NPC decidir por uma carta de
    /// 0/0 sem tipo enquanto o motor a joga com os números certos.
    /// </summary>
    private readonly System.Collections.Generic.Dictionary<uint, CartaCustom> _custom = new();

    public void RegistrarCustom(System.Collections.Generic.IEnumerable<CartaCustom> cartas)
    {
        if (cartas == null) return;
        foreach (var c in cartas)
        {
            if (c == null || !CartaCustom.EhDoBuilder(c.Code)) continue;
            _custom[c.Code] = c;
            _statsCache.Remove(c.Code);
            _nomeCache.Remove(c.Code);
            _luaCache.Remove(c.Code);
            _perfilCache.Remove(c.Code);
        }
    }

    /// <summary>Stats de uma carta, para a IA do NPC decidir a jogada.</summary>
    public readonly struct CardStats
    {
        public readonly uint Code, Type, RawLevel;
        public readonly int Atk, Def;
        /// <summary>
        /// Raça (RACE_*) e atributo (ATTRIBUTE_*) do monstro, direto do
        /// `cards.cdb`. Magia/armadilha vem 0 nos dois — a restrição de um
        /// equipamento ("só em Dragão") mora no Lua dele, não no banco.
        ///
        /// Existem para o `NpcBrain` casar equipamento com alvo sem chumbar a
        /// raça de cada monstro do jogo: só a exigência do EQUIPAMENTO precisa
        /// de tabela; de quem recebe, o banco responde.
        /// </summary>
        public readonly uint Race, Attribute;

        /// <summary>
        /// A `category` do `cards.cdb` — a classificação que o PRÓPRIO motor faz
        /// do que o efeito da carta fez (destruir, comprar, invocar…). É o que
        /// permite reconhecer "esta carta compra" sem manter uma lista de IDs.
        /// </summary>
        public readonly uint Category;

        public CardStats(uint code, uint type, uint rawLevel, int atk, int def,
                         uint race = 0, uint attribute = 0, uint category = 0)
        {
            Code = code; Type = type; RawLevel = rawLevel; Atk = atk; Def = def;
            Race = race; Attribute = attribute; Category = category;
        }

        public bool IsMonster => (Type & 0x1) != 0;
        public bool IsSpell => (Type & 0x2) != 0;
        public bool IsTrap => (Type & 0x4) != 0;
        /// <summary>O campo `level` empacota escalas de Pêndulo nos bits altos.</summary>
        public int Level => (int)(RawLevel & 0xff);
        /// <summary>ATK "?" é gravado como -2; para decidir jogada vale 0.</summary>
        public int AtkValue => Atk == -2 ? 0 : Atk;
        public int DefValue => Def == -2 ? 0 : Def;
    }

    private readonly System.Collections.Generic.Dictionary<uint, CardStats> _statsCache = new();

    /// <summary>Consulta stats (com cache) — a IA pergunta a mesma carta muitas vezes.</summary>
    public CardStats Stats(uint code)
    {
        if (_statsCache.TryGetValue(code, out var hit)) return hit;

        // Carta do Card Builder: os números vêm do /start, não do cards.cdb.
        // Categoria 0 — ela não existe fora do banco; o `Perfil` lê o Lua.
        if (_custom.TryGetValue(code, out var cc))
            return _statsCache[code] = new CardStats(code, cc.Type, cc.Level, cc.Atk, cc.Def,
                                                     (uint)cc.Race, cc.Attribute);

        var s = new CardStats(code, 0, 0, 0, 0);
        if (db != IntPtr.Zero)
        {
            string query = $"SELECT type, level, atk, def, race, attribute, category FROM datas WHERE id = {code}";
            if (sqlite3_prepare_v2(db, query, -1, out IntPtr stmt, IntPtr.Zero) == 0)
            {
                if (sqlite3_step(stmt) == 100)
                {
                    s = new CardStats(
                        code,
                        (uint)sqlite3_column_int(stmt, 0),
                        (uint)sqlite3_column_int(stmt, 1),
                        sqlite3_column_int(stmt, 2),
                        sqlite3_column_int(stmt, 3),
                        (uint)sqlite3_column_int(stmt, 4),
                        (uint)sqlite3_column_int(stmt, 5),
                        (uint)sqlite3_column_int(stmt, 6));
                }
                sqlite3_finalize(stmt);
            }
        }
        _statsCache[code] = s;
        return s;
    }

    // ================= o TEXTO de um efeito (a descricao) =================
    //
    // Toda pergunta do motor que envolve UM efeito carrega uma `description`
    // de 64 bits, montada pelo proprio script em `aux.Stringid(code, i)`:
    //
    //     (i & 0xfffff) | code << 20
    //
    // ou seja, QUAL carta e QUAL das descricoes dela (`str1`..`str16` da tabela
    // `texts` do cards.cdb, com `i = 0` sendo a `str1`). E' o unico jeito de
    // saber qual dos efeitos de uma carta esta' em jogo: o Forgotten Temple of
    // the Deep aparece na janela de corrente com o mesmo nome e a mesma arte
    // para "banir 1 peixe" (str1) e para "Invocar Especialmente o banido"
    // (str2), e sem esta linha o jogador ativa um achando que ativou o outro.
    //
    // Quem resolve e' o SERVIDOR, e nao o navegador, porque a fonte certa e' a
    // tabela `texts` **com o indice preservado**: o `cards.json` do `ygo-data`
    // guarda `strings` compactado (descarta as vazias), e em 373 cartas do
    // banco ha' buraco no meio — ali o indice do motor apontaria para a
    // descricao ERRADA, que e' exatamente o problema que este campo existe para
    // resolver.
    //
    // Descricao de SISTEMA (o motor tem uma tabela propria de textos genericos,
    // que nao mora no cards.cdb) sai como `code == 0` e devolve null: a tela
    // simplesmente nao mostra frase nenhuma, em vez de mostrar uma inventada.

    private readonly System.Collections.Generic.Dictionary<ulong, string> _textoCache = new();

    private readonly System.Collections.Generic.Dictionary<uint, string> _nomeCache = new();

    /// <summary>
    /// O NOME da carta, direto da tabela `texts` do `cards.cdb`.
    ///
    /// O motor nunca precisou dele para jogar — decide por statline, categoria e
    /// Lua —, e por isso ele não existia aqui. Passou a existir para as
    /// FERRAMENTAS: um relatório de cobertura que lista "10012614" carta por
    /// carta não é lido por ninguém, e a pergunta que ele responde ("o NPC sabe
    /// usar isto?") é feita por gente que pensa em nomes.
    ///
    /// Devolve o próprio código como texto quando não acha — nunca vazio: uma
    /// linha sem identificação nenhuma é pior que uma com o número.
    /// </summary>
    public string Nome(uint code)
    {
        if (_nomeCache.TryGetValue(code, out string hit)) return hit;
        if (_custom.TryGetValue(code, out var cc))
            return _nomeCache[code] = string.IsNullOrWhiteSpace(cc.Nome) ? code.ToString() : cc.Nome.Trim();

        string nome = null;
        if (db != IntPtr.Zero)
        {
            string query = $"SELECT name FROM texts WHERE id = {code}";
            if (sqlite3_prepare_v2(db, query, -1, out IntPtr stmt, IntPtr.Zero) == 0)
            {
                if (sqlite3_step(stmt) == 100)
                {
                    IntPtr raw = sqlite3_column_text(stmt, 0);
                    string s = raw == IntPtr.Zero ? null : Marshal.PtrToStringUTF8(raw);
                    if (!string.IsNullOrWhiteSpace(s)) nome = s.Trim();
                }
                sqlite3_finalize(stmt);
            }
        }

        nome ??= code.ToString();
        _nomeCache[code] = nome;
        return nome;
    }

    /// <summary>
    /// O texto da descricao de um efeito (`aux.Stringid`), ou null quando nao
    /// da' para saber (descricao vazia, texto de sistema, carta sem `str`).
    /// </summary>
    public string TextoDoEfeito(ulong desc)
    {
        if (desc == 0) return null;
        if (_textoCache.TryGetValue(desc, out string hit)) return hit;

        uint code = (uint)(desc >> 20);
        int i = (int)(desc & 0xfffff);
        string texto = null;

        if (code != 0 && i >= 0 && i < 16 && db != IntPtr.Zero)
        {
            string query = $"SELECT str{i + 1} FROM texts WHERE id = {code}";
            if (sqlite3_prepare_v2(db, query, -1, out IntPtr stmt, IntPtr.Zero) == 0)
            {
                if (sqlite3_step(stmt) == 100)
                {
                    IntPtr raw = sqlite3_column_text(stmt, 0);
                    string s2 = raw == IntPtr.Zero ? null : Marshal.PtrToStringUTF8(raw);
                    if (!string.IsNullOrWhiteSpace(s2)) texto = s2.Trim();
                }
                sqlite3_finalize(stmt);
            }
        }

        _textoCache[desc] = texto;
        return texto;
    }

    // ================= o que o EFEITO de uma carta faz =================
    //
    // O NPC precisava saber "esta carta compra?" sem uma lista de IDs escrita à
    // mão — uma lista assim envelhece a cada carta nova e é justamente o tipo de
    // regra que não deveria morar fora do motor. As duas fontes abaixo são do
    // próprio jogo:
    //
    //   • a coluna `category` do `cards.cdb`, que é a classificação que o motor
    //     faz do efeito. **O bit de compra é 0x100** — e isso NÃO é o que o
    //     `constant.lua` deste core diz (lá 0x100 é CATEGORY_SUMMON e
    //     CATEGORY_DRAW é 0x10000): o banco foi escrito com a tabela ANTIGA.
    //     Conferido contra o banco, não deduzido: Pot of Greed, Graceful
    //     Charity, Jar of Greed, Trade-In, Card Destruction e Dark World
    //     Dealings têm todos 0x100, e Raigeki (destruir) tem 0x1;
    //
    //   • o Lua da própria carta, para o que a categoria não distingue. São 794
    //     cartas com o bit de compra e 13 delas não têm `Duel.Draw` no próprio
    //     script (a compra vem de outro efeito), então exigir os DOIS sinais
    //     limpa esses falsos positivos. E o custo de descarte a categoria
    //     simplesmente não registra — Graceful Charity e Dark World Dealings são
    //     `0x100` e nada mais, embora as duas mandem descartar.
    // Os outros bits, medidos do mesmo jeito (uma carta conhecida de cada classe,
    // conferida contra o banco):
    //
    //   0x1      destrói MONSTRO ......... Raigeki, Dark Hole, Thousand Knives
    //   0x2      destrói MAGIA/ARMADILHA . Mystical Space Typhoon, Heavy Storm,
    //                                      Dust Tornado, Dark Magic Attack
    //   0x220    BUSCA no deck ........... Summoner's Art, Reinforcement of the
    //                                      Army, Sangan, Magician's Rod, Terraforming
    //   0x100000 INVOCAÇÃO ESPECIAL ...... Monster Reborn, Ancient Rules, Dark
    //                                      Magic Veil, Magician Navigation,
    //                                      Call of the Haunted, Magician's Circle
    //   0x800000 FUSÃO ................... Polymerization, The Eye of Timaeus
    //
    // Carta fora da tabela (De-Spell e Fissure saem com `0`) simplesmente não é
    // reconhecida — e o silêncio é o erro barato: o NPC deixa de usar uma carta,
    // em vez de usar errado uma que ele não entendeu.
    const uint CATEGORY_DESTROI_MONSTRO = 0x1;
    const uint CATEGORY_DESTROI_ST = 0x2;
    const uint CATEGORY_BUSCA = 0x200;
    const uint CATEGORY_DRAW = 0x100;
    const uint CATEGORY_SP_SUMMON = 0x100000;
    const uint CATEGORY_FUSAO = 0x800000;
    /// <summary>`CATEGORY_TOGRAVE` — manda para o cemitério (o Foolish Burial sai 0x4).</summary>
    const uint CATEGORY_PRO_CEMITERIO = 0x4;

    /// <summary>Bits de "esta carta FICA em campo" no `type` (os mesmos do ocgcore).</summary>
    const uint TYPE_CONTINUO = 0x20000, TYPE_CAMPO = 0x80000, TYPE_EQUIP = 0x40000;

    /// <summary>
    /// **Esta magia/armadilha FICA na zona depois de resolver?** Contínua,
    /// equipamento ou de campo ficam; a NORMAL vai embora sozinha.
    ///
    /// A distinção decide se vale gastar uma remoção nela. Uma Normal com a face
    /// para CIMA na zona de magia é, por definição, uma carta que está resolvendo
    /// AGORA — banir ou destruir ali não impede o efeito (o motor já a ativou) e
    /// ainda queima a remoção numa carta que ia para o cemitério de qualquer
    /// jeito. Foi o relato: o NPC baniu a **Summoner's Art** do jogador, uma
    /// busca de uso único, no meio da própria resolução.
    /// </summary>
    public bool FicaEmCampo(uint code)
    {
        var st = Stats(code);
        return !st.IsMonster
            && (st.Type & (TYPE_CONTINUO | TYPE_CAMPO | TYPE_EQUIP)) != 0;
    }

    /// <summary>
    /// Os tipos que NUNCA voltam do cemitério por conta própria — ver
    /// <see cref="VoltaDoCemiterio"/>. É regra do jogo, não do script: um Ritual
    /// e os três do Extra Deck só podem ser Invocados Especialmente do cemitério
    /// se tiverem sido corretamente invocados antes.
    /// </summary>
    const uint TYPE_FUSAO = 0x40, TYPE_RITUAL = 0x80, TYPE_SINCRO = 0x2000,
               TYPE_XYZ = 0x800000, TYPE_LINK = 0x4000000;

    /// <summary>O que o efeito de uma carta faz, do ponto de vista de quem decide jogá-la.</summary>
    public readonly struct PerfilDeEfeito
    {
        /// <summary>Compra carta(s) para quem ativou.</summary>
        public readonly bool Compra;
        /// <summary>Tira carta da MÃO (custo de descarte, ou descarte forçado).</summary>
        public readonly bool Descarta;
        /// <summary>Traz um monstro de volta do CEMITÉRIO.</summary>
        public readonly bool ReanimaDoCemiterio;
        /// <summary>Destrói monstro do outro lado.</summary>
        public readonly bool DestroiMonstro;
        /// <summary>Destrói magia/armadilha do outro lado.</summary>
        public readonly bool DestroiSt;
        /// <summary>Tira uma carta do DECK e põe na mão.</summary>
        public readonly bool Busca;
        /// <summary>Põe um monstro em campo por Invocação Especial (de onde for).</summary>
        public readonly bool InvocaEspecial;
        /// <summary>Invoca por FUSÃO, do Extra Deck.</summary>
        public readonly bool Fusao;
        /// <summary>Cobra pontos de vida.</summary>
        public readonly bool PagaLp;
        /// <summary>
        /// O efeito dispara ao ser INVOCADO — e por isso a carta nunca deve ser
        /// SETADA. Um monstro setado entra com a face para baixo: o gatilho de
        /// invocação não acontece, e a vantagem que ele traria some com a carta.
        /// </summary>
        public readonly bool GanhaAoInvocar;
        /// <summary>
        /// TRAVA: enquanto está em campo, proíbe alguma coisa aos monstros do
        /// OPONENTE — atacar (Swords of Revealing Light) ou mudar de posição
        /// depois de virados (Swords of Concealing Light).
        ///
        /// É a única classe deste perfil que a `category` não ajuda a achar: as
        /// duas Espadas vêm com `category = 0` no `cards.cdb`, porque o que elas
        /// fazem não é um EFEITO que resolve e sim uma restrição que fica de pé.
        /// Quem as identifica é o par no Lua: a proibição
        /// (`EFFECT_CANNOT_ATTACK*` / `EFFECT_CANNOT_CHANGE_POSITION`) mais o
        /// alcance `SetTargetRange(0, LOCATION_MZONE)` — "nenhuma das minhas,
        /// todas as dele".
        ///
        /// O alcance é metade da regra, não detalhe: a Gravity Bind trava os
        /// DOIS lados (`LOCATION_MZONE,LOCATION_MZONE`) e fica de fora de
        /// propósito. Um NPC de batida que ativasse aquilo prenderia o próprio
        /// campo junto e não conseguiria mais fechar o duelo.
        /// </summary>
        public readonly bool Trava;
        /// <summary>
        /// REFORCO: uma carta que FICA em campo (contínua ou de campo) e sobe o
        /// ATK/DEF dos MEUS monstros — Yellow Luster Shield, Banner of Courage.
        ///
        /// Como a Trava, não há categoria para cruzar (vêm 0 no banco): o sinal é
        /// `EFFECT_UPDATE_ATTACK`/`_DEFENSE` mais o alcance
        /// `SetTargetRange(LOCATION_MZONE, 0)` — "todas as minhas, nenhuma das
        /// dele". O alcance é metade da regra: `(LOCATION_MZONE, LOCATION_MZONE)`
        /// reforça os DOIS lados e `(0, LOCATION_MZONE)` reforça só o dele.
        ///
        /// Exige ficar em campo de propósito. Um reforço de uma vez só (Rise of
        /// the Snake Deity, Union Attack) depende de escolher o TURNO certo, e
        /// disso o cérebro não sabe nada; um reforço permanente é bom no instante
        /// em que existe monstro para receber.
        /// </summary>
        public readonly bool ReforcoMeuCampo;
        /// <summary>
        /// Manda um monstro do DECK direto para o cemitério (Foolish Burial).
        ///
        /// Sozinha é perda de carta — o valor está no PAR: enterrar o corpo
        /// grande e reanimá-lo. Por isso quem decide usá-la olha a mão à procura
        /// de uma reanimação (<see cref="ReanimaDoCemiterio"/>).
        /// </summary>
        public readonly bool EnterraDoDeck;
        /// <summary>
        /// Embaralha os MEUS monstros virados (Shifting Shadows, Magical Hats) —
        /// desfaz o que o outro lado já sabia sobre qual carta está em qual zona.
        /// </summary>
        public readonly bool EmbaralhaViradas;
        /// <summary>
        /// O CUSTO desta carta pode sair do CAMPO, não só da mão (a Dark Factory
        /// of More Production: "mande 1 monstro da mão ou do campo ao cemitério").
        ///
        /// Existe porque `Descarta` respondia "sim" para ela e isso é meia
        /// verdade: quem decide se vale ativar precisa saber que o preço pode ser
        /// um corpo que está EM JOGO. Sem essa distinção, o NPC ficava com o campo
        /// aberto para comprar 1 carta — foi o relato.
        /// </summary>
        public readonly bool CustoPodeVirDoCampo;
        /// <summary>
        /// A carta põe em campo um corpo **CONDENADO**: ele não pode atacar e é
        /// destruído na End Phase deste mesmo turno (Instant Fusion, Ready
        /// Fusion).
        ///
        /// Vale por duas coisas que o cérebro decidia errado sem saber disto: um
        /// corpo condenado é o **tributo mais barato que existe na mesa** (o preço
        /// dele já foi pago — ele some de qualquer jeito), e ele **não conta como
        /// campo** na hora de medir ameaça, porque não ataca e nem chega ao turno
        /// do oponente.
        ///
        /// A metade do ATAQUE não precisa de regra nenhuma: o `EFFECT_CANNOT_ATTACK`
        /// é do próprio motor, então o corpo nunca aparece em `attackers`.
        /// </summary>
        public readonly bool TrazCorpoCondenado;
        /// <summary>
        /// BANE DA MINHA MÃO como parte do efeito (a Common Charity: compra 2 e
        /// bane 1 Normal da mão). O banido não volta — ao contrário do descarte,
        /// em que jogar fora o maior é o atalho para reanimá-lo. Quem paga com a
        /// mão aqui tem de pagar com o PIOR (ver `DecideSelect`).
        /// </summary>
        public readonly bool BaneDaMao;
        /// <summary>
        /// TROCA ATK e DEF dos monstros em campo (o Inverse Universe). Ajuda ou
        /// atrapalha conforme quem está na mesa — a conta é `GanhoDaTrocaAtkDef`.
        /// </summary>
        public readonly bool TrocaAtkDef;

        public PerfilDeEfeito(bool compra, bool descarta, bool reanima, bool destroiMonstro,
                              bool destroiSt, bool busca, bool invocaEspecial, bool fusao,
                              bool pagaLp, bool ganhaAoInvocar, bool trava,
                              bool reforcoMeuCampo, bool enterraDoDeck, bool embaralhaViradas,
                              bool custoPodeVirDoCampo, bool trazCorpoCondenado,
                              bool baneDaMao = false, bool trocaAtkDef = false)
        {
            BaneDaMao = baneDaMao;
            TrocaAtkDef = trocaAtkDef;
            CustoPodeVirDoCampo = custoPodeVirDoCampo;
            TrazCorpoCondenado = trazCorpoCondenado;
            Compra = compra; Descarta = descarta; ReanimaDoCemiterio = reanima;
            DestroiMonstro = destroiMonstro; DestroiSt = destroiSt; Busca = busca;
            InvocaEspecial = invocaEspecial; Fusao = fusao; PagaLp = pagaLp;
            GanhaAoInvocar = ganhaAoInvocar; Trava = trava;
            ReforcoMeuCampo = reforcoMeuCampo; EnterraDoDeck = enterraDoDeck;
            EmbaralhaViradas = embaralhaViradas;
        }
    }

    private readonly System.Collections.Generic.Dictionary<uint, int> _danoEmMimCache = new();

    /// <summary>
    /// **Quanto esta carta tira do MEU proprio LP quando resolve.**
    ///
    /// O caso que trouxe isto: a **Tremendous Fire** tira 1000 do oponente e
    /// **500 de quem a ativa**. O cerebro tinha uma lista de queima (`BURN`) e
    /// uma regra so' — *"dano fixo no oponente, ativa sempre que der"* —, entao
    /// o NPC com 500 de vida ativava a carta e **se matava**. Foi o relato:
    /// o Panik em 500 usando a Tremendous Fire.
    ///
    /// Nao ha' de onde ler isso no `cards.cdb`: a `category` da carta e'
    /// `CATEGORY_DAMAGE` para os dois lados igual — ela diz que a carta causa
    /// dano, nunca **em quem**. Quem sabe e' o Lua da propria carta, onde o
    /// jogador que ativou e' sempre `tp` e o oponente e' `1-tp`:
    ///
    ///   Duel.Damage(1-tp,1000,REASON_EFFECT,true)   -- nele
    ///   Duel.Damage(tp,500,REASON_EFFECT,true)      -- em MIM
    ///
    /// Le so' a forma literal (`tp` e um numero). Dano calculado — o ATK de um
    /// monstro, uma variavel — devolve **0**, que e' a mesma resposta honesta
    /// de <see cref="BonusDeCampo"/> para um script que ele nao sabe ler: "nao
    /// sei", e o cerebro segue como antes. Chutar um valor faria o NPC guardar
    /// uma carta boa a partida inteira.
    ///
    /// `PLAYER_ALL` fica de fora de proposito: ele atinge os DOIS, e a conta de
    /// "isso me mata?" precisaria olhar tambem o LP dele para nao virar medo a'
    /// toa. Nenhuma carta do pool de hoje usa essa forma para queimar.
    /// </summary>
    public int DanoEmMim(uint code)
    {
        if (_danoEmMimCache.TryGetValue(code, out var hit)) return hit;

        int total = 0;
        string lua = LuaDaCarta(code);
        if (!string.IsNullOrEmpty(lua))
            foreach (System.Text.RegularExpressions.Match m in
                     System.Text.RegularExpressions.Regex.Matches(
                         lua, @"Duel\.Damage\(\s*tp\s*,\s*(\d+)\s*,"))
                total += int.Parse(m.Groups[1].Value);

        _danoEmMimCache[code] = total;
        return total;
    }

    private readonly System.Collections.Generic.Dictionary<uint, (uint raca, int nivel)> _exigeCache = new();

    /// <summary>
    /// **De que CORPO esta carta precisa** para poder ser ativada — a raça e o
    /// nível mínimo de um monstro MEU, com a face para cima, na zona de monstro.
    /// `raca == 0` quando a carta não exige nada disso.
    ///
    /// O caso que trouxe isto: a **Chaos Scepter Blast** só liga com um
    /// Mago (Spellcaster) de Nível 8 ou mais em campo, e aí bane 1 carta do
    /// campo **com a face para baixo** — remoção permanente. O NPC tinha na mão
    /// a Espada, o Magician of Black Chaos (Nv8 Mago) E o ritual que o traz, e
    /// pôs em campo o Black Luster Soldier (Nv8 GUERREIRO), de 3000 de ATK.
    /// Corpo maior, combo morto: a Espada ficou na mão a partida toda.
    ///
    /// O sinal é o par no Lua — a condição perguntando se existe um monstro meu
    /// (`IsExistingMatchingCard(..., tp, LOCATION_MZONE, 0, ...)`) e o filtro
    /// dela pedindo raça e nível. São 27 cartas no banco inteiro e **uma** em
    /// deck hoje; o resto do pool não é afetado.
    /// </summary>
    public (uint raca, int nivel) ExigeCorpo(uint code)
    {
        if (_exigeCache.TryGetValue(code, out var hit)) return hit;

        var achado = ((uint)0, 0);
        string lua = LuaDaCarta(code);
        if (!string.IsNullOrEmpty(lua)
            && System.Text.RegularExpressions.Regex.IsMatch(
                   lua, @"IsExistingMatchingCard\(\s*s\.\w+\s*,\s*tp\s*,\s*LOCATION_MZONE\s*,\s*0\s*,"))
        {
            uint raca = 0;
            foreach (System.Text.RegularExpressions.Match m in
                     System.Text.RegularExpressions.Regex.Matches(lua, @"IsRace\(\s*(RACE_\w+)"))
                raca |= BonusDeCampo.Constante(m.Groups[1].Value);

            var mn = System.Text.RegularExpressions.Regex.Match(lua, @"IsLevelAbove\(\s*(\d+)");
            if (raca != 0 && mn.Success) achado = (raca, int.Parse(mn.Groups[1].Value));
        }

        _exigeCache[code] = achado;
        return achado;
    }

    private readonly System.Collections.Generic.Dictionary<uint, System.Collections.Generic.HashSet<uint>> _ritualCache = new();

    /// <summary>
    /// Os monstros que esta magia-ritual NOMEIA no Lua — vazio quando ela não
    /// nomeia nenhum.
    ///
    /// Os dois formatos existem lado a lado no mesmo deck: a Black Luster Ritual
    /// é `Ritual.AddProcGreaterCode(c, 8, nil, 5405694)`, que diz exatamente
    /// quem ela invoca; o Chaos Form filtra por ARQUÉTIPO e não cita ninguém.
    ///
    /// O vazio é a resposta honesta para o segundo caso, e quem lê trata assim:
    /// ritual que nomeia só serve para os nomeados; ritual que não nomeia é
    /// candidato a qualquer um. Fingir uma lista aqui faria o cérebro escolher o
    /// ritual errado com confiança.
    /// </summary>
    public System.Collections.Generic.HashSet<uint> RitualInvoca(uint code)
    {
        if (_ritualCache.TryGetValue(code, out var hit)) return hit;

        var achados = new System.Collections.Generic.HashSet<uint>();
        string lua = LuaDaCarta(code);
        if (!string.IsNullOrEmpty(lua))
        {
            foreach (System.Text.RegularExpressions.Match m in
                     System.Text.RegularExpressions.Regex.Matches(
                         lua, @"Ritual\.AddProc\w*Code\w*\([^)]*?(\d{5,10})\s*\)"))
                if (uint.TryParse(m.Groups[1].Value, out uint c)) achados.Add(c);
        }

        _ritualCache[code] = achados;
        return achados;
    }

    private readonly System.Collections.Generic.Dictionary<uint, bool> _salvaCache = new();

    /// <summary>
    /// **Esta carta vale mais BAIXADA do que na mão**: destruída pelo oponente
    /// enquanto está na zona de magia/armadilha, ela Invoca Especialmente
    /// alguém.
    ///
    /// A Chaos Scepter Blast é o caso: destruída ali, ela traz do DECK um dos
    /// dois magos do Caos. Na mão, destruída, não faz nada — então uma carta sem
    /// uso agora não é carta parada, é uma armadilha esperando a remoção do
    /// outro lado. As três condições juntas, porque cada uma sozinha é comum:
    /// o gatilho de destruição, a exigência de ter sido S/T, e a invocação.
    /// </summary>
    public bool SalvaSeDestruida(uint code)
    {
        if (_salvaCache.TryGetValue(code, out bool hit)) return hit;
        string lua = LuaDaCarta(code);
        bool r = !string.IsNullOrEmpty(lua)
              && lua.Contains("EVENT_DESTROYED")
              && lua.Contains("IsPreviousLocation(LOCATION_SZONE)")
              && lua.Contains("SpecialSummon");
        _salvaCache[code] = r;
        return r;
    }

    private readonly System.Collections.Generic.Dictionary<uint, bool> _voltaCache = new();

    /// <summary>
    /// **Este monstro consegue voltar do CEMITÉRIO?**
    ///
    /// A pergunta nasceu do Foolish Burial: mandar um corpo do deck para o
    /// cemitério só vale se ele puder sair de lá depois. E há uma classe inteira
    /// que não pode — quem tem *limite de reanimação* ("não pode ser Invocado por
    /// Invocação-Especial, exceto por..."): um Ritual, um monstro do Extra Deck,
    /// o Gate Guardian. Todos precisam ter sido corretamente invocados ANTES, e
    /// quem foi do deck direto para o cemitério nunca foi.
    ///
    /// O erro é CALADO, e é o pior tipo: a carta vai para o cemitério, o motor
    /// está certo, e o Monster Reborn seguinte simplesmente **não a oferece**.
    /// Nada acusa — só o combo que nunca fecha.
    ///
    /// Dois sinais, e cada um pega o que o outro não pega:
    ///
    ///   • o TIPO (Ritual e os três do Extra Deck). Vale mesmo para a carta que
    ///     não tem Lua nenhum no disco, porque a restrição é do motor;
    ///   • `EnableReviveLimit` no Lua da própria carta, que é como o `ocgcore`
    ///     escreve o limite quando ele é da CARTA e não do tipo. É ele que pega o
    ///     **Gate Guardian** — que este projeto já protegia, uma carta de cada vez
    ///     e por ID (ver `ValorDescarte`, no `NpcBrain`).
    ///
    /// Carta sem script e sem tipo proibido responde SIM, que é o caso comum e o
    /// certo: a esmagadora maioria dos monstros volta. Aqui o silêncio do banco
    /// **não** é o erro barato de sempre — dizer "não volta" por falta de
    /// informação faria o cérebro recusar todo alvo bom.
    /// </summary>
    public bool VoltaDoCemiterio(uint code)
    {
        if (_voltaCache.TryGetValue(code, out bool hit)) return hit;
        var st = Stats(code);
        bool r = st.IsMonster
              && (st.Type & (TYPE_RITUAL | TYPE_FUSAO | TYPE_SINCRO | TYPE_XYZ | TYPE_LINK)) == 0
              && !LuaDaCarta(code).Contains("EnableReviveLimit");
        _voltaCache[code] = r;
        return r;
    }

    // ================= O QUE UMA REANIMACAO ACEITA TRAZER DE VOLTA =============
    //
    // "O monstro pode ser Invocado Especialmente do cemitério pelo efeito da
    // carta que o traz de volta?" Sem essa pergunta, enterrar um corpo é apostar:
    // o **Birthright** e o **Swing of Memories** só trazem monstro NORMAL, o
    // **Eternal Soul** só o Dark Magician, o **Dark Magic Veil** só Mago DARK — e
    // um Foolish Burial que enterre o corpo errado gasta a carta e o corpo, sem
    // erro nenhum na tela: a reanimação simplesmente não o oferece depois.
    //
    // Quem responde é o Lua da própria carta, e o formato é uniforme nas 20
    // reanimações do pool de hoje: uma função-filtro de UMA linha
    //
    //     function s.filter(c,e,tp)
    //         return c:IsType(TYPE_NORMAL) and c:IsCanBeSpecialSummoned(e,0,tp,false,false)
    //     end
    //
    // O `IsCanBeSpecialSummoned` é o marcador (e é ele que o motor usa para
    // aplicar o limite de reanimação — a parte que <see cref="VoltaDoCemiterio"/>
    // aproxima); o resto da linha é a exigência.

    /// <summary>Uma FORMA que a reanimação aceita. Campo em 0/vazio = não exige.</summary>
    public sealed class FormaDeReanimacao
    {
        public uint Tipo { get; init; }
        public uint Raca { get; init; }
        public uint Atributo { get; init; }
        public int NivelMax { get; init; }
        public uint[] Codigos { get; init; } = System.Array.Empty<uint>();

        public bool Serve(CardStats st) =>
            st.IsMonster
            && (Tipo == 0 || (st.Type & Tipo) != 0)
            && (Raca == 0 || (st.Race & Raca) != 0)
            && (Atributo == 0 || (st.Attribute & Atributo) != 0)
            && (NivelMax == 0 || st.Level <= NivelMax)
            && (Codigos.Length == 0 || System.Array.IndexOf(Codigos, st.Code) >= 0);
    }

    /// <summary>
    /// O que uma carta de reanimação exige do alvo. <see cref="Legivel"/> falso é
    /// a resposta HONESTA de "não sei ler este filtro" — e quem pergunta tem de
    /// tratá-la como "não conte com esta carta", nunca como "aceita tudo".
    /// </summary>
    public sealed class ExigenciaDeReanimacao
    {
        public bool Legivel { get; init; }
        public FormaDeReanimacao[] Formas { get; init; } = System.Array.Empty<FormaDeReanimacao>();

        /// <summary>Esta reanimação consegue trazer ESTE monstro de volta?</summary>
        public bool Alcanca(CardStats st)
        {
            if (!Legivel) return false;
            foreach (var f in Formas) if (f.Serve(st)) return true;
            return false;
        }
    }

    private System.Collections.Generic.Dictionary<string, long> _constantes;

    /// <summary>
    /// **As constantes nomeadas do próprio jogo** — `TYPE_NORMAL`,
    /// `RACE_SPELLCASTER`, `ATTRIBUTE_DARK`, `CARD_DARK_MAGICIAN`… — lidas dos
    /// `constant.lua` que viajam junto com os 21 mil scripts.
    ///
    /// Copiá-las para cá seria uma segunda fonte para a mesma verdade, que é o
    /// erro que este projeto já pagou: as duas se desencontram na primeira
    /// atualização do banco, e o filtro passaria a recusar a carta certa em
    /// silêncio. −1 = desconhecida, e quem pergunta trata isso como "não sei ler".
    /// </summary>
    private long Constante(string nome)
    {
        if (_constantes == null)
        {
            _constantes = new System.Collections.Generic.Dictionary<string, long>();
            foreach (string arquivo in new[]
                     { "constant.lua", "card_counter_constants.lua", "archetype_setcode_constants.lua" })
            {
                string p = Path.Combine(_sa ?? "", "YGODemo", "script", arquivo);
                if (!File.Exists(p)) continue;
                try
                {
                    foreach (System.Text.RegularExpressions.Match m in
                             System.Text.RegularExpressions.Regex.Matches(
                                 File.ReadAllText(p),
                                 @"(?m)^\s*([A-Z][A-Z0-9_]*)\s*=\s*(0[xX][0-9a-fA-F]+|\d+)\s*$"))
                    {
                        string v = m.Groups[2].Value;
                        long n = v.StartsWith("0x") || v.StartsWith("0X")
                            ? Convert.ToInt64(v.Substring(2), 16)
                            : long.Parse(v);
                        _constantes[m.Groups[1].Value] = n;
                    }
                }
                catch { /* ilegivel = as constantes daquele arquivo nao existem */ }
            }
        }
        return _constantes.TryGetValue(nome, out long hit) ? hit : -1;
    }

    /// <summary>Um número literal ou uma constante nomeada do jogo. −1 = não sei.</summary>
    private long Valor(string bruto)
    {
        string s = bruto.Trim();
        if (s.Length == 0) return -1;
        if (s.StartsWith("0x") || s.StartsWith("0X"))
            return long.TryParse(s.Substring(2), System.Globalization.NumberStyles.HexNumber,
                                 System.Globalization.CultureInfo.InvariantCulture, out long h) ? h : -1;
        if (long.TryParse(s, out long d)) return d;
        return System.Text.RegularExpressions.Regex.IsMatch(s, @"^[A-Z][A-Z0-9_]*$") ? Constante(s) : -1;
    }

    /// <summary>A função-filtro de UMA linha, que é a forma de todas as 20
    /// reanimações do pool. O `end` na linha seguinte é o que separa o filtro de
    /// um `s.target` de várias linhas — que também cita `IsCanBeSpecialSummoned`
    /// e não é filtro nenhum.</summary>
    private static readonly System.Text.RegularExpressions.Regex FILTRO_DE_UMA_LINHA =
        new(@"function\s+s\.\w+\(\s*c\b[^)]*\)\s*\r?\n[ \t]*return\s+([^\r\n]+?)\s*\r?\n[ \t]*end\b",
            System.Text.RegularExpressions.RegexOptions.Compiled);

    private readonly System.Collections.Generic.Dictionary<uint, ExigenciaDeReanimacao> _reanimaCache = new();

    /// <summary>
    /// **O que esta reanimação exige do alvo**, lido do Lua dela.
    ///
    /// Uma carta pode ter mais de uma FORMA (a Magician Navigation traz o Dark
    /// Magician por um efeito e um Mago DARK Nv≤7 por outro): servem todas, e
    /// basta o alvo casar com uma.
    ///
    /// **Qualquer termo que o leitor não conheça derruba a carta inteira para
    /// `Legivel = false`** — o Master of Chaos filtra por `s.attfilter(c)`, uma
    /// função à parte, e a Maiden of White usa `or`. Fingir que essas aceitam
    /// tudo faria o cérebro enterrar um corpo que elas nunca trariam de volta,
    /// que é exatamente o estrago que esta função existe para impedir. Aqui o
    /// silêncio é o erro barato de sempre: uma carta a menos no plano.
    ///
    /// LIMITE CONHECIDO: o leitor não distingue de ONDE cada forma invoca. A
    /// Magician Navigation traz o Dark Magician da mão ou do DECK por um efeito e
    /// só o Mago DARK vem do cemitério — a união aceita os dois. Quem já filtrou
    /// "esta carta alcança o cemitério" é o `Perfil().ReanimaDoCemiterio`, e
    /// dentro de uma carta que alcança, a folga é de uma forma a mais.
    /// </summary>
    public ExigenciaDeReanimacao ExigenciaDaReanimacao(uint code)
    {
        if (_reanimaCache.TryGetValue(code, out var hit)) return hit;

        var formas = new System.Collections.Generic.List<FormaDeReanimacao>();
        bool legivel = true;
        string lua = LuaDaCarta(code);

        foreach (System.Text.RegularExpressions.Match m in FILTRO_DE_UMA_LINHA.Matches(lua))
        {
            string expr = m.Groups[1].Value;
            if (!expr.Contains("IsCanBeSpecialSummoned")) continue;
            var forma = LerForma(expr);
            if (forma == null) { legivel = false; break; }
            formas.Add(forma);
        }

        // Nenhum filtro reconhecido numa carta que reanima = nao sei o que ela
        // traz. E' o caso do Stardust Dragon (que so' devolve a si mesmo) e de
        // toda carta cujo alvo mora dentro de um `s.target` de varias linhas.
        var r = new ExigenciaDeReanimacao
        {
            Legivel = legivel && formas.Count > 0,
            Formas = formas.ToArray(),
        };
        _reanimaCache[code] = r;
        return r;
    }

    /// <summary>Uma forma, lida da linha do `return`. `null` = termo desconhecido.</summary>
    private FormaDeReanimacao LerForma(string expr)
    {
        // Sem `or` e sem agrupamento: a estrutura tem de ser uma corrente de
        // `and`, senao o leitor estaria adivinhando a logica em vez de le-la.
        if (expr.Contains(" or ") || expr.Contains("not ")) return null;

        uint tipo = 0, raca = 0, atributo = 0;
        int nivelMax = 0;
        var codigos = new System.Collections.Generic.List<uint>();

        foreach (string bruto in System.Text.RegularExpressions.Regex.Split(expr, @"\s+and\s+"))
        {
            string termo = bruto.Trim();
            var t = System.Text.RegularExpressions.Regex.Match(termo, @"^c:(\w+)\((.*)\)$");
            if (!t.Success) return null;
            string fn = t.Groups[1].Value;
            string args = t.Groups[2].Value;

            switch (fn)
            {
                // O marcador (o motor resolve o limite de reanimacao) e os
                // termos que nao restringem NADA para quem pergunta daqui: o
                // alvo ja' e' do proprio NPC e ja' esta' no cemiterio.
                case "IsCanBeSpecialSummoned":
                case "IsControler":
                case "IsMonster":
                    break;

                case "IsRitualMonster": tipo |= (uint)Math.Max(0, Constante("TYPE_RITUAL")); break;

                case "IsType":      if (!Acumula(args, ref tipo)) return null; break;
                case "IsRace":      if (!Acumula(args, ref raca)) return null; break;
                case "IsAttribute": if (!Acumula(args, ref atributo)) return null; break;

                case "IsLevelBelow":
                {
                    long n = Valor(args);
                    if (n <= 0) return null;
                    nivelMax = nivelMax == 0 ? (int)n : Math.Min(nivelMax, (int)n);
                    break;
                }

                case "IsCode":
                {
                    foreach (string a in args.Split(','))
                    {
                        long n = Valor(a);
                        if (n <= 0) return null;   // table.unpack(...) e afins
                        codigos.Add((uint)n);
                    }
                    break;
                }

                default: return null;   // termo que eu nao sei ler
            }
        }

        return new FormaDeReanimacao
        {
            Tipo = tipo, Raca = raca, Atributo = atributo,
            NivelMax = nivelMax, Codigos = codigos.ToArray(),
        };
    }

    /// <summary>Soma os bits de `IsType(A)` / `IsType(A,B)` no acumulador.</summary>
    private bool Acumula(string args, ref uint destino)
    {
        foreach (string a in args.Split(','))
        {
            long n = Valor(a);
            if (n <= 0) return false;
            destino |= (uint)n;
        }
        return true;
    }

    /// <summary>
    /// **Esta reanimação consegue trazer este monstro de volta do cemitério?**
    /// As duas metades: o motor deixa (<see cref="VoltaDoCemiterio"/>) e o filtro
    /// do Lua dela aceita.
    /// </summary>
    public bool ReanimacaoAlcanca(uint reanimacao, uint alvo) =>
        VoltaDoCemiterio(alvo) && ExigenciaDaReanimacao(reanimacao).Alcanca(Stats(alvo));

    // ================= FILTROS AVALIADOS (and/or/not/arquétipo) ================

    /// <summary>Um número literal ou uma constante nomeada do jogo (`SET_MAJESTIC`,
    /// `CARD_STARDUST_DRAGON`…), lidos dos `constant.lua`. −1 = não sei.</summary>
    public long ValorLua(string bruto) => Valor(bruto ?? "");

    private readonly System.Collections.Generic.Dictionary<uint, ushort[]> _arquetiposCache = new();

    /// <summary>
    /// **Os arquétipos de uma carta** (o `setcode` do cards.cdb: até quatro de 16
    /// bits empilhados). É a mesma coluna que o motor recebe no
    /// <see cref="CardReaderCallback"/> — aqui para o CÉREBRO perguntar o que o
    /// `Card.IsSetCard` do Lua perguntaria. Carta do Card Builder não tem.
    /// </summary>
    public ushort[] Arquetipos(uint code)
    {
        if (_arquetiposCache.TryGetValue(code, out var hit)) return hit;
        var lista = new System.Collections.Generic.List<ushort>();
        if (db != IntPtr.Zero && !_custom.ContainsKey(code)
            && sqlite3_prepare_v2(db, $"SELECT setcode FROM datas WHERE id = {code}", -1, out IntPtr stmt, IntPtr.Zero) == 0)
        {
            if (sqlite3_step(stmt) == 100)
            {
                long sc = sqlite3_column_int64(stmt, 0);
                for (int i = 0; i < 4; i++)
                {
                    ushort s = (ushort)((sc >> (i * 16)) & 0xffff);
                    if (s != 0) lista.Add(s);
                }
            }
            sqlite3_finalize(stmt);
        }
        return _arquetiposCache[code] = lista.ToArray();
    }

    /// <summary>Todas as cartas do cards.cdb, lidas só na primeira declaração do duelo.</summary>
    private System.Collections.Generic.List<DuelServer.DeclararCarta.Dados> _todasAsCartas;

    /// <summary>
    /// **As cartas que se pode DECLARAR** sob o filtro de uma MSG_ANNOUNCE_CARD
    /// (ver <see cref="DuelServer.DeclararCarta"/>): o cards.cdb inteiro e as
    /// cartas do Card Builder deste duelo, que o motor lê pelo mesmo
    /// `CardReaderCallback`. Lido uma vez (13 mil linhas) e guardado pela vida do
    /// banco: a segunda declaração do duelo não volta ao SQLite.
    /// </summary>
    public System.Collections.Generic.List<uint> Declaraveis(System.Collections.Generic.IReadOnlyList<ulong> filtro)
    {
        if (_todasAsCartas == null)
        {
            var todas = new System.Collections.Generic.List<DuelServer.DeclararCarta.Dados>(14000);
            if (db != IntPtr.Zero
                && sqlite3_prepare_v2(db, "SELECT id, alias, type, race, attribute, setcode FROM datas", -1, out IntPtr stmt, IntPtr.Zero) == 0)
            {
                while (sqlite3_step(stmt) == 100)
                {
                    long sc = sqlite3_column_int64(stmt, 5);
                    var sets = new System.Collections.Generic.List<ushort>(4);
                    for (int i = 0; i < 4; i++)
                    {
                        ushort s = (ushort)((sc >> (i * 16)) & 0xffff);
                        if (s != 0) sets.Add(s);
                    }
                    todas.Add(new DuelServer.DeclararCarta.Dados(
                        (uint)sqlite3_column_int64(stmt, 0), (uint)sqlite3_column_int64(stmt, 1),
                        (uint)sqlite3_column_int64(stmt, 2), (ulong)sqlite3_column_int64(stmt, 3),
                        (uint)sqlite3_column_int64(stmt, 4), sets.ToArray()));
                }
                sqlite3_finalize(stmt);
            }
            _todasAsCartas = todas;
        }
        var ok = new System.Collections.Generic.List<uint>();
        foreach (var cd in _todasAsCartas)
            if (!_custom.ContainsKey(cd.code) && DuelServer.DeclararCarta.Declaravel(cd, filtro)) ok.Add(cd.code);
        foreach (var c in _custom.Values)
        {
            var cd = new DuelServer.DeclararCarta.Dados(c.Code, 0, c.Type, c.Race, c.Attribute, Array.Empty<ushort>());
            if (DuelServer.DeclararCarta.Declaravel(cd, filtro)) ok.Add(c.Code);
        }
        return ok;
    }

    /// <summary>
    /// A regra do motor para `IsSetCard(pedido)`: os 12 bits baixos são o
    /// arquétipo e os 4 altos o SUB-arquétipo — "Synchron" (0x1017) é um
    /// "Synchro" (0x17), e o contrário não.
    /// </summary>
    public static bool CasaArquetipo(long pedido, System.Collections.Generic.IEnumerable<ushort> daCarta)
    {
        foreach (ushort s in daCarta)
            if ((s & 0xfff) == (pedido & 0xfff) && (s & pedido) == pedido) return true;
        return false;
    }

    /// <summary>
    /// **Algum filtro desta carta aceita este monstro?** Avalia cada função-filtro
    /// de uma linha do Lua da carta com o <see cref="DuelServer.FiltroLua"/>
    /// (`and`/`or`/`not`, nível, arquétipo). `soInvocacao` restringe aos filtros
    /// que citam `IsCanBeSpecialSummoned` — os de QUEM a carta invoca —, deixando
    /// de fora os de condição (o "se você controla um Dragão Sincro Nv8+" do
    /// Stardust Wurm não é alvo de nada).
    ///
    /// `onde` (máscara de `LOCATION_*`, 0 = qualquer) restringe aos filtros que a
    /// carta usa NAQUELE lugar, lido das chamadas que os citam
    /// (`IsExistingTarget(s.filter,tp,LOCATION_GRAVE,…)`). É o que separa a
    /// Stardust Illumination — que invoca do DECK — de uma reanimação: as duas
    /// têm `SpecialSummon` e `LOCATION_GRAVE` no script, e o `Perfil` não as
    /// distingue.
    ///
    /// true = algum aceita; false = todos recusam; null = nenhum aceita e algum
    /// eu não sei ler (ou a carta não tem filtro de uma linha). Quem pergunta
    /// trata `null` como "não conte com esta carta".
    /// </summary>
    public bool? FiltrosAceitam(uint carta, uint alvo, bool soInvocacao, int onde = 0)
    {
        string lua = LuaDaCarta(carta);
        System.Collections.Generic.HashSet<string> nomes = null;
        if (onde != 0)
        {
            nomes = new System.Collections.Generic.HashSet<string>();
            foreach (System.Text.RegularExpressions.Match c in CHAMADA_COM_FILTRO.Matches(lua))
            {
                long locs = 0;
                bool ok = true;
                foreach (string p in c.Groups[2].Value.Split('|', '+'))
                {
                    long v = Valor(p);
                    if (v <= 0) { ok = false; break; }
                    locs |= v;
                }
                if (ok && (locs & onde) != 0) nomes.Add(c.Groups[1].Value);
            }
        }
        bool algum = false, duvida = false;
        foreach (System.Text.RegularExpressions.Match m in FILTRO_NOMEADO.Matches(lua))
        {
            if (nomes != null && !nomes.Contains(m.Groups[1].Value)) continue;
            string expr = System.Text.RegularExpressions.Regex.Replace(m.Groups[2].Value, @"\s+", " ");
            if (soInvocacao && !expr.Contains("IsCanBeSpecialSummoned")) continue;
            algum = true;
            var r = DuelServer.FiltroLua.Avaliar(expr, this, carta, alvo);
            if (r == true) return true;
            if (r == null) duvida = true;
        }
        return !algum || duvida ? null : false;
    }

    /// <summary>A função-filtro de UM `return`, COM o nome (`s.spfilter`). O
    /// `return` pode seguir em linhas que começam com `and`/`or` — é a forma da
    /// Synchro Rumble (`return (Tuner or Dragão Sincro Nv7/8)` e, embaixo,
    /// `and c:IsCanBeSpecialSummoned(...)`), que o leitor de uma linha só
    /// respondia com "não sei".</summary>
    private static readonly System.Text.RegularExpressions.Regex FILTRO_NOMEADO =
        new(@"function\s+s\.(\w+)\(\s*c\b[^)]*\)\s*\r?\n[ \t]*return\s+([^\r\n]+?(?:\s*\r?\n[ \t]+(?:and|or)\b[^\r\n]*?)*)\s*\r?\n[ \t]*end\b",
            System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>Uma chamada que procura cartas por um filtro, e ONDE (o lado de
    /// quem ativa): `Duel.SelectMatchingCard(tp,aux.NecroValleyFilter(s.spfilter),tp,LOCATION_HAND|LOCATION_GRAVE,0,…)`.</summary>
    private static readonly System.Text.RegularExpressions.Regex CHAMADA_COM_FILTRO =
        new(@"Duel\.(?:IsExistingMatchingCard|SelectMatchingCard|IsExistingTarget|SelectTarget|GetMatchingGroup|GetMatchingGroupCount)\(\s*(?:tp\s*,\s*)?(?:aux\.NecroValleyFilter\(\s*)?s\.(\w+)\s*\)?\s*,\s*tp\s*,\s*([A-Z_|+ ]+?)\s*,",
            System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>
    /// O idioma do Lua para "o efeito alcança o campo dos DOIS lados": o par de
    /// localizações numa chamada só (`LOCATION_ONFIELD,LOCATION_ONFIELD`). Quem
    /// só alcança o outro lado escreve `0,LOCATION_ONFIELD` — e é essa a
    /// diferença que decide se a carta pode virar contra quem a ativou.
    ///
    /// É o mesmo idioma que o `Trava` e o `ReforcoMeuCampo` já leem, com o
    /// `SetTargetRange`: alcance é sempre um PAR, e ler só metade dele é como o
    /// alvo errado aparece.
    /// </summary>
    private static readonly System.Text.RegularExpressions.Regex CAMPO_DOS_DOIS_LADOS =
        new(@"LOCATION_(?:ONFIELD|MZONE|SZONE)\s*,\s*LOCATION_(?:ONFIELD|MZONE|SZONE)",
            System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>
    /// **Esta carta tira uma carta do CAMPO e alcança os DOIS lados?**
    ///
    /// Existe para uma pergunta só, e ela é da janela de corrente: com o campo do
    /// oponente vazio, a única coisa que uma carta assim alcança sou EU. Foi o
    /// relato — o NPC reviveu um monstro de 2900 com o Monster Reborn, atacou com
    /// ele, e na janela seguinte baniu esse mesmo 2900 com a Chaos Scepter Blast.
    /// </summary>
    public bool TiraDoCampoDosDoisLados(uint code)
    {
        string lua = LuaDaCarta(code);
        return (lua.Contains("Duel.Remove(") || lua.Contains("Duel.Destroy("))
            && CAMPO_DOS_DOIS_LADOS.IsMatch(lua);
    }

    /// <summary>
    /// **Esta carta BANE uma carta do campo** (não destrói) — a classe que nenhum
    /// bit do <see cref="PerfilDeEfeito"/> enxerga.
    ///
    /// `DestroiMonstro`/`DestroiSt` exigem `Duel.Destroy` no script, e a Chaos
    /// Scepter Blast usa `Duel.Remove`. O resultado é que ela não entrava em regra
    /// nenhuma do Main Phase: a única coisa que chegava a ativá-la era a regra
    /// GENÉRICA da janela de corrente ("ativa em resposta"), que não tem critério
    /// nenhum — nem sobre a hora, nem sobre o alvo.
    ///
    /// Banir é mais forte que destruir (a carta não volta e nem se identifica),
    /// então ela merecia regra própria, não o reflexo de uma janela.
    /// </summary>
    public bool BaneDoCampo(uint code)
    {
        string lua = LuaDaCarta(code);
        return lua.Contains("Duel.Remove(") && CAMPO_DOS_DOIS_LADOS.IsMatch(lua);
    }

    private readonly System.Collections.Generic.Dictionary<uint, (bool recurso, bool quebra)> _aoVoltarCache = new();

    /// <summary>
    /// **O que este corpo FAZ quando volta ao campo** — além de ser um corpo.
    ///
    /// São as duas razões, fora o ATK, para preferir um alvo a outro na hora de
    /// enterrar: ele **gera recurso** (põe carta na minha mão) ou ele **quebra o
    /// campo** dele (destrói/bane). A terceira razão — virar parede — não se lê
    /// no Lua: é o statline, e mora no `NpcBrain`.
    ///
    /// A trava é `EVENT_SPSUMMON_SUCCESS`, e ela não é formalidade: o **Breaker
    /// the Magical Warrior** destrói uma magia ao ser Invocado, mas só por
    /// `EVENT_SUMMON_SUCCESS` — revivido pelo Monster Reborn ele volta MUDO, sem
    /// contador e sem efeito. Sem esta metade, o cérebro enterraria o Breaker
    /// achando que estava enterrando uma remoção.
    ///
    /// LIMITE CONHECIDO: não amarra a categoria ao efeito EXATO que o gatilho
    /// dispara. O Dark Magician of Chaos tem dois — põe uma magia do cemitério na
    /// mão (gatilho de invocação) e bane o que destrói em batalha —, e aqui ele
    /// conta como as duas coisas. O erro máximo é preferir um alvo bom a outro
    /// alvo bom; ler o grafo de efeitos do Lua para desempatar isso seria pagar
    /// um interpretador por uma preferência.
    /// </summary>
    public (bool recurso, bool quebra) AoVoltarDoCemiterio(uint code)
    {
        if (_aoVoltarCache.TryGetValue(code, out var hit)) return hit;
        string lua = LuaDaCarta(code);
        var r = lua.Contains("EVENT_SPSUMMON_SUCCESS")
            ? (recurso: lua.Contains("CATEGORY_TOHAND") || lua.Contains("Duel.Draw"),
               quebra:  lua.Contains("CATEGORY_DESTROY") || lua.Contains("CATEGORY_REMOVE"))
            : (false, false);
        _aoVoltarCache[code] = r;
        return r;
    }

    private readonly System.Collections.Generic.Dictionary<uint, BonusDeCampo> _campoCache = new();

    /// <summary>
    /// O que uma Magia de Campo faz com o ATK dos monstros — lido do Lua dela
    /// (ver <see cref="BonusDeCampo"/>). Com cache: o cérebro pergunta a mesma
    /// carta a cada decisão.
    /// </summary>
    public BonusDeCampo CampoDe(uint code)
    {
        if (_campoCache.TryGetValue(code, out var hit)) return hit;
        var b = BonusDeCampo.Ler(LuaDaCarta(code));
        _campoCache[code] = b;
        return b;
    }

    private readonly System.Collections.Generic.Dictionary<uint, PerfilDeEfeito> _perfilCache = new();

    /// <summary>
    /// Perfil do efeito, com cache. Carta sem script cai em "não faz nada
    /// disso" — o silêncio é o erro barato: o NPC deixa de usar uma carta, em
    /// vez de usar errado uma que ele não entendeu.
    /// </summary>
    public PerfilDeEfeito Perfil(uint code)
    {
        if (_perfilCache.TryGetValue(code, out var hit)) return hit;

        string lua = LuaDaCarta(code);
        var st = Stats(code);
        uint cat = st.Category;
        bool compra = (cat & CATEGORY_DRAW) != 0 && lua.Contains("Duel.Draw");
        // `DiscardHand` é o descarte direto; `REASON_DISCARD` cobre quem manda
        // para o cemitério COMO descarte; e "mandar da mão para o cemitério" é a
        // terceira forma de escrever a mesma coisa (Hand Destruction).
        bool descarta = lua.Contains("DiscardHand") || lua.Contains("REASON_DISCARD")
                     || (lua.Contains("SendtoGrave") && lua.Contains("LOCATION_HAND"));
        // Invocar Especialmente + cemitério: é o que separa o Monster Reborn e o
        // Premature Burial do Ancient Rules (que também Invoca Especialmente, mas
        // da mão). A categoria não distingue os dois — os três são `0x100000`.
        bool reanima = lua.Contains("SpecialSummon") && lua.Contains("LOCATION_GRAVE");
        // Categoria E Lua, sempre: a categoria diz a CLASSE do efeito e o script
        // confirma que ele existe mesmo naquela carta. Um sinal só erra nos dois
        // sentidos — há categoria sem o efeito no próprio script, e há script com
        // a palavra sem a carta ser daquela classe.
        bool destroiMonstro = (cat & CATEGORY_DESTROI_MONSTRO) != 0 && lua.Contains("Destroy");
        bool destroiSt = (cat & CATEGORY_DESTROI_ST) != 0 && lua.Contains("Destroy");
        // Buscar é tirar do DECK e pôr na mão. As duas metades têm de aparecer:
        // `LOCATION_DECK` sozinho pega também quem invoca direto do deck.
        bool busca = (cat & CATEGORY_BUSCA) != 0 && lua.Contains("LOCATION_DECK");
        bool invocaEspecial = (cat & CATEGORY_SP_SUMMON) != 0 && lua.Contains("SpecialSummon");
        bool fusao = (cat & CATEGORY_FUSAO) != 0;
        // "PayLP" cobre as DUAS formas que os scripts usam: o `Duel.PayLPCost`
        // antigo e o `Cost.PayLP(n)` moderno — o Dark Magic Veil usa o segundo, e
        // procurar só pelo primeiro fazia o custo dele passar despercebido.
        bool pagaLp = lua.Contains("PayLP");
        // `EVENT_SUMMON_SUCCESS` é o gatilho de "fui Invocado (com a face para
        // cima)". Quem o tem perde o efeito ao ser setado — o Magician's Rod
        // busca uma magia ao ser Invocado, e setado ele vira só um corpo de 100
        // de DEF.
        bool ganhaAoInvocar = lua.Contains("EVENT_SUMMON_SUCCESS");
        // TRAVA (ver o comentário do campo). Sem categoria nenhuma para cruzar —
        // as duas Espadas vêm com `category = 0` —, então o sinal é só o Lua, e
        // por isso ele é DUPLO: a proibição sozinha pegaria a Gravity Bind, que
        // prende o meu campo junto; o alcance sozinho pegaria qualquer efeito
        // contínuo mirado no outro lado.
        bool trava = (lua.Contains("EFFECT_CANNOT_ATTACK")
                      || lua.Contains("EFFECT_CANNOT_CHANGE_POSITION"))
                  && System.Text.RegularExpressions.Regex.IsMatch(
                         lua, @"SetTargetRange\(\s*0\s*,\s*LOCATION_MZONE\s*\)");

        // REFORCO permanente do MEU campo (ver o comentário do campo). O `Fica`
        // é o que separa o reforço permanente do de uma vez só: o segundo depende
        // de escolher o turno, e disso o cérebro não sabe nada.
        bool fica = (st.Type & (TYPE_CONTINUO | TYPE_CAMPO)) != 0;
        bool reforcoMeuCampo = fica
            && (lua.Contains("EFFECT_UPDATE_ATTACK") || lua.Contains("EFFECT_UPDATE_DEFENSE"))
            && System.Text.RegularExpressions.Regex.IsMatch(
                   lua, @"SetTargetRange\(\s*LOCATION_MZONE\s*,\s*0\s*\)");

        // ENTERRAR do deck (Foolish Burial). A categoria sozinha pegaria todo
        // efeito que manda alguma coisa para o cemitério — o `LOCATION_DECK` é o
        // que restringe à carta que tira do DECK.
        bool enterraDoDeck = (cat & CATEGORY_PRO_CEMITERIO) != 0
                          && lua.Contains("LOCATION_DECK") && lua.Contains("SendtoGrave");

        bool embaralhaViradas = lua.Contains("ShuffleSetCard");

        // O custo aceita a MAO ou o CAMPO? O idioma do Lua é o par de locais numa
        // chamada só (`LOCATION_HAND|LOCATION_MZONE`), e o `REASON_COST` é o que
        // separa "o custo" de "o efeito" — há muita carta que ALCANÇA os dois
        // lugares para fazer alguma coisa, e essa não cobra nada por isso.
        // CORPO CONDENADO (ver o comentário do campo). Os quatro sinais juntos:
        // ela invoca especialmente, o corpo não pode atacar, e ele é destruído
        // numa End Phase. Nenhum sozinho serve — `EFFECT_CANNOT_ATTACK` também
        // aparece nas magias de TRAVA (que prendem o campo DELE), e `PHASE_END`
        // aparece em tudo que tem prazo. A Polymerization, que invoca por fusão
        // um corpo que FICA, não casa: ela não tem os outros dois.
        bool trazCorpoCondenado = lua.Contains("EFFECT_CANNOT_ATTACK")
                               && lua.Contains("PHASE_END")
                               && lua.Contains("SpecialSummon")
                               && lua.Contains("Destroy");

        bool custoPodeVirDoCampo = lua.Contains("REASON_COST")
            && System.Text.RegularExpressions.Regex.IsMatch(lua,
                   @"LOCATION_HAND\s*[|+]\s*LOCATION_MZONE|LOCATION_MZONE\s*[|+]\s*LOCATION_HAND");

        // BANE DA MINHA MÃO (Common Charity): a dica de banir e a seleção na
        // MINHA mão (`LOCATION_HAND,0`) — as duas juntas, porque banir da mão
        // DELE (`0,LOCATION_HAND`) é outra carta, e a dica sozinha aparece em
        // qualquer remoção de campo.
        bool baneDaMao = lua.Contains("HINTMSG_REMOVE") && lua.Contains("Duel.Remove")
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"LOCATION_HAND\s*,\s*0\s*,");
        // TROCA ATK/DEF (Inverse Universe): o ATK final vira a DEF e a DEF final
        // vira o ATK, no mesmo efeito.
        bool trocaAtkDef = lua.Contains("EFFECT_SET_ATTACK_FINAL") && lua.Contains("EFFECT_SET_DEFENSE_FINAL")
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"SetValue\(\s*def\s*\)")
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"SetValue\(\s*atk\s*\)");

        var p = new PerfilDeEfeito(compra, descarta, reanima, destroiMonstro,
                                   destroiSt, busca, invocaEspecial, fusao, pagaLp,
                                   ganhaAoInvocar, trava,
                                   reforcoMeuCampo, enterraDoDeck, embaralhaViradas,
                                   custoPodeVirDoCampo, trazCorpoCondenado,
                                   baneDaMao, trocaAtkDef);
        _perfilCache[code] = p;
        return p;
    }

    private readonly System.Collections.Generic.Dictionary<uint, string> _luaCache = new();

    /// <summary>
    /// O script da carta, para quem precisa ler uma forma que o `Perfil` não
    /// resume — a RECEITA de uma Sincro (`Synchro.AddProcedure`) e o nível que
    /// um material declara valer (`EFFECT_SYNCHRO_LEVEL`), lidos por
    /// `CerebroSincro`. Mesma fonte e mesmo cache do `Perfil`; "" quando não há
    /// script, que é a resposta honesta de "não sei".
    /// </summary>
    internal string Lua(uint code) => LuaDaCarta(code);

    /// <summary>
    /// O script da carta, lido do disco. Busca DIRIGIDA (dois caminhos
    /// conhecidos) em vez de varrer a pasta: são 21 mil arquivos, e o
    /// ScriptManager já paga essa varredura uma vez na subida.
    /// </summary>
    /// <summary>
    /// **A ativação da carta só a ABRE** — o efeito `EFFECT_TYPE_ACTIVATE` não
    /// tem operação, custo nem alvo, e o que a carta faz mora num SEGUNDO efeito
    /// (a Dark Factory of More Production: virá-la não custa nada; o efeito
    /// rápido, que paga um monstro para comprar 1, é outra oferta, com `desc`
    /// próprio). O `Perfil` olha a carta inteira e a marca como "compra com
    /// descarte"; esta pergunta separa as duas ofertas.
    /// </summary>
    public bool AtivacaoSoAbre(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        var m = System.Text.RegularExpressions.Regex.Match(lua, @"(\w+):SetType\(EFFECT_TYPE_ACTIVATE\)");
        if (!m.Success) return false;
        string v = System.Text.RegularExpressions.Regex.Escape(m.Groups[1].Value);
        if (System.Text.RegularExpressions.Regex.IsMatch(lua, v + @":Set(Operation|Cost|Target)\(")) return false;
        // e a carta tem OUTRO efeito, senão abrir não serve para nada
        return System.Text.RegularExpressions.Regex.Matches(lua, @"Effect\.CreateEffect\(").Count >= 2;
    }

    /// <summary>
    /// **Cresce a cada ataque e não morre em batalha** (o Festiballoon, 16/12/2026):
    /// ganha ATK a cada ataque declarado — de qualquer monstro — e nem ele nem
    /// quem batalha com ele é destruído em batalha. O 0/0 impresso mente: da mão
    /// ele é peso (Nv8, dois tributos), e do cemitério, pelo Master Tao ou pelo
    /// Call of the Haunted, é a bomba do deck.
    /// </summary>
    public bool CresceACadaAtaque(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        return lua.Contains("EVENT_ATTACK_ANNOUNCE") && lua.Contains("EFFECT_INDESTRUCTABLE_BATTLE")
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"UpdateAttack\(\s*[1-9]\d*\s*\)");
    }

    /// <summary>
    /// **Monstro TORRE pelo próprio efeito** (21/12/2026, `NpcBrain.EhTorre`): ele
    /// NÃO É DESTRUÍDO em batalha ou por efeito (o The Duke of Demise do Bakura,
    /// `EFFECT_INDESTRUCTABLE_BATTLE`). O dono: *"monstros q n morrem em batalha ou
    /// por efeito (esses tb são towers)"*.
    ///
    /// O `_COUNT` (o "uma vez por turno não é destruído") fica de fora: esse cai na
    /// segunda remoção. E o efeito tem de ser do próprio corpo (`EFFECT_TYPE_SINGLE`):
    /// quem só protege os OUTROS não é a peça que se guarda. Lê EFEITO POR EFEITO, e
    /// só o INCONDICIONAL conta (sem `SetCondition`).
    ///
    /// **A trava de ataque NÃO é torre** — o Thousand-Eyes Restrict, que o dono deu
    /// de exemplo, foi medido e saiu. A trava dele ("os OUTROS monstros não atacam")
    /// pega também os do NPC: guardado, só ele ataca, para no primeiro muro, e o
    /// duelo empata no turno 25. Como torre ele custou 60 vitórias em 1000 ao
    /// Pegasus (689 contra 749); tributado, o monstro absorvido vai junto, o campo
    /// do oponente esvazia e o exército inteiro ataca. Sem a trava, 752.
    /// </summary>
    public bool TorrePorEfeito(uint code)
    {
        if (_torreLua.TryGetValue(code, out var hit)) return hit;
        if (!Stats(code).IsMonster) return _torreLua[code] = false;
        bool torre = false;
        foreach (var ef in (LuaDaCarta(code) ?? "").Split("Effect.CreateEffect"))
            if (!ef.Contains("SetCondition") && ef.Contains("EFFECT_TYPE_SINGLE")
                && System.Text.RegularExpressions.Regex.IsMatch(ef, @"EFFECT_INDESTRUCTABLE(_BATTLE|_EFFECT)?\b"))
                torre = true;
        return _torreLua[code] = torre;
    }

    private readonly System.Collections.Generic.Dictionary<uint, bool> _torreLua = new();

    /// <summary>
    /// **Destrói TODAS as outras cartas do campo**, dos dois lados (o efeito do
    /// Festiballoon a 5000+): `GetFieldGroup(tp,LOCATION_ONFIELD,LOCATION_ONFIELD)-c`
    /// seguido de `Duel.Destroy`. Leva as minhas junto — quem decide é a conta
    /// dos dois campos (`NpcBrain.VarrerCompensa`), nunca a regra genérica de remoção.
    /// </summary>
    public bool VarreOCampoMenosEle(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        return lua.Contains("Duel.Destroy(")
            && System.Text.RegularExpressions.Regex.IsMatch(lua,
                   @"GetFieldGroup\(\s*tp\s*,\s*LOCATION_ONFIELD\s*,\s*LOCATION_ONFIELD\s*\)\s*-\s*c\b");
    }

    /// <summary>
    /// **O corpo que ela traz morre na End Phase** (a Swing of Memories: invoca
    /// um Normal do cemitério e o destrói no fim do turno). Ao contrário do
    /// condenado da Instant Fusion, este ATACA — por isso não entra em
    /// `_condenadas`, que tira o corpo da conta de batalha: ele só não pode
    /// receber equipamento, que sumiria junto (ver `InteractiveDuel._morremNoFim`).
    /// </summary>
    public bool CorpoMorreNoFimDoTurno(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        return lua.Contains("SpecialSummon") && lua.Contains("Duel.Destroy(")
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"EVENT_PHASE\s*[+|]\s*PHASE_END")
            && !lua.Contains("EFFECT_CANNOT_ATTACK");
    }

    /// <summary>
    /// **A carta TOMA O CONTROLE de um monstro do oponente** (Change of Heart,
    /// Eye of Illusion, Brain Control; 17/12/2026, pedido do dono: "essencial
    /// todos os NPC saberem usar carta de roubar").
    ///
    /// Lido do Lua, os dois sinais juntos: a categoria de controle e o
    /// `Duel.GetControl` mirado em `tp` (quem ativou). A palavra sozinha não
    /// serve: a API do motor tem o `GetControler` (com um "l"), e procurar
    /// "GetControl" casava 25 cartas dos decks de NPC, de Junk Synchron a Dark
    /// Magician Girl. E `GetControl(x,1-tp)` é o contrário de roubo: dá o MEU
    /// monstro ao outro.
    /// </summary>
    public bool TomaControle(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        return lua.Contains("CATEGORY_CONTROL")
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"Duel\.GetControl\(\s*\w+\s*,\s*tp\b");
    }

    /// <summary>
    /// O roubo DEVOLVE o monstro na End Phase (`GetControl(tc,tp,PHASE_END,1)`):
    /// ele só vale no turno em que entrou, e é o tributo mais barato que existe
    /// (ver `InteractiveDuel._voltaAoDono`).
    /// </summary>
    public bool RoubaAteOFim(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        return TomaControle(code)
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"Duel\.GetControl\([^)]*PHASE_END");
    }

    /// <summary>
    /// O roubo só existe no turno do OPONENTE (a Eye of Illusion: a opção de
    /// tomar o controle pede `Duel.IsTurnPlayer(1-tp)`). Ativada no meu turno,
    /// ela só oferece as outras opções — e é assim que o Pegasus a gastava
    /// protegendo os magos em vez de roubar.
    /// </summary>
    public bool RoubaSoNoTurnoDele(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        return TomaControle(code) && lua.Contains("IsTurnPlayer(1-tp)");
    }

    /// <summary>O que um monstro de FLIP faz ao ser virado.</summary>
    public enum EfeitoDeVirar { Nada, Rouba, Destroi, Carta }

    private readonly System.Collections.Concurrent.ConcurrentDictionary<uint, EfeitoDeVirar> _aoVirar = new();

    /// <summary>
    /// O efeito de FLIP, lido do bloco do Lua que o registra (EFFECT_TYPE_FLIP):
    /// tomar o controle (Brain Jacker), destruir (Man-Eater Bug) ou render carta.
    /// </summary>
    public EfeitoDeVirar AoVirar(uint code) => _aoVirar.GetOrAdd(code, c =>
    {
        string lua = LuaDaCarta(c) ?? "";
        foreach (string bloco in lua.Split("Effect.CreateEffect").Skip(1))
        {
            int fim = bloco.IndexOf("RegisterEffect", StringComparison.Ordinal);
            string b = fim < 0 ? bloco : bloco.Substring(0, fim);
            if (!b.Contains("EFFECT_TYPE_FLIP")) continue;
            if (b.Contains("CATEGORY_CONTROL")
                || System.Text.RegularExpressions.Regex.IsMatch(lua, @"EFFECT_SET_CONTROL\)\s*\w+:SetValue\(tp\)"))
                return EfeitoDeVirar.Rouba;
            if (b.Contains("CATEGORY_DESTROY") && lua.Contains("LOCATION_MZONE")) return EfeitoDeVirar.Destroi;
            if (b.Contains("CATEGORY_DRAW") || b.Contains("CATEGORY_TOHAND")) return EfeitoDeVirar.Carta;
        }
        return EfeitoDeVirar.Nada;
    });

    private readonly System.Collections.Concurrent.ConcurrentDictionary<uint, System.Collections.Generic.HashSet<uint>> _nomesPedidos = new();

    /// <summary>
    /// Os NOMES que a condição de ativação pede abertos no MEU campo (a Elegant
    /// Egotist: `c:IsFaceup() and c:IsCode(CARD_HARPIE_LADY)`). Vazio = não pede, ou
    /// a forma é outra que este leitor não conhece.
    /// </summary>
    public System.Collections.Generic.HashSet<uint> NomesPedidosEmCampo(uint code) => _nomesPedidos.GetOrAdd(code, c =>
    {
        var nomes = new System.Collections.Generic.HashSet<uint>();
        string lua = LuaDaCarta(c) ?? "";
        var cond = System.Text.RegularExpressions.Regex.Match(lua,
            @"function s\.condition\([^)]*\)\s*return Duel\.IsExistingMatchingCard\(s\.(\w+)\s*,\s*tp\s*,\s*LOCATION_(?:ONFIELD|MZONE)\s*,[^,]+,\s*1\s*,");
        if (!cond.Success) return nomes;
        var filtro = System.Text.RegularExpressions.Regex.Match(lua,
            @"function s\." + cond.Groups[1].Value + @"\(c\)\s*return c:IsFaceup\(\) and c:IsCode\(([^)]*)\)\s*end");
        if (!filtro.Success) return nomes;
        foreach (string parte in filtro.Groups[1].Value.Split(','))
        {
            long v = Valor(parte);
            if (v > 0) nomes.Add((uint)v);
        }
        return nomes;
    });

    private readonly System.Collections.Concurrent.ConcurrentDictionary<uint, int> _reforcoAtk = new();

    /// <summary>Quanto de ATK um reforço permanente dá (Banner of Courage: 200). 0 = só DEF, ou não sei.</summary>
    public int ReforcoDeAtk(uint code) => _reforcoAtk.GetOrAdd(code, c =>
    {
        foreach (string bloco in (LuaDaCarta(c) ?? "").Split("Effect.CreateEffect").Skip(1))
        {
            if (!bloco.Contains("EFFECT_UPDATE_ATTACK")) continue;
            var m = System.Text.RegularExpressions.Regex.Match(bloco, @"SetValue\((\d+)\)");
            if (m.Success) return int.Parse(m.Groups[1].Value);
        }
        return 0;
    });

    private readonly System.Collections.Concurrent.ConcurrentDictionary<uint, bool> _custaCorpo = new();

    /// <summary>O CUSTO é um monstro meu que está em campo, e só de lá (White Elephant's Gift).</summary>
    public bool CustaCorpoMeu(uint code) => _custaCorpo.GetOrAdd(code, c =>
    {
        string lua = LuaDaCarta(c) ?? "";
        var m = System.Text.RegularExpressions.Regex.Match(lua, @"function s\.cost\([\s\S]*?\nend");
        return m.Success && m.Value.Contains("LOCATION_MZONE") && !m.Value.Contains("LOCATION_HAND")
            && (m.Value.Contains("SendtoGrave") || m.Value.Contains("Duel.Release"));
    });

    private readonly System.Collections.Concurrent.ConcurrentDictionary<uint, bool> _recupera = new();

    /// <summary>Magia que devolve cartas do MEU cemitério para a mão, sem cobrar nada (Salvage).</summary>
    public bool RecuperaDoCemiterio(uint code) => _recupera.GetOrAdd(code, c =>
    {
        string lua = LuaDaCarta(c) ?? "";
        return Stats(c).IsSpell && lua.Contains("SetCategory(CATEGORY_TOHAND)") && !lua.Contains(":SetCost(")
            && lua.Contains("Duel.SendtoHand(")
            && System.Text.RegularExpressions.Regex.IsMatch(lua, @"Duel\.Select(?:Target|MatchingCard)\([^)]*tp,\s*LOCATION_GRAVE\s*,\s*0\s*,");
    });

    private readonly System.Collections.Concurrent.ConcurrentDictionary<uint, uint> _nomeComo = new();

    /// <summary>O nome que a carta TEM em jogo: a Harpie Lady 1 é sempre tratada como "Harpie Lady".</summary>
    public uint NomeComo(uint code) => _nomeComo.GetOrAdd(code, c =>
    {
        if (db == IntPtr.Zero) return c;
        uint alias = 0;
        if (sqlite3_prepare_v2(db, $"SELECT alias FROM datas WHERE id = {c}", -1, out IntPtr stmt, IntPtr.Zero) == 0)
        {
            if (sqlite3_step(stmt) == 100) alias = (uint)sqlite3_column_int(stmt, 0);
            sqlite3_finalize(stmt);
        }
        return alias != 0 ? alias : c;
    });

    /// <summary>
    /// A magia DEPENDE DO EXTRA DECK (Polymerization, Fusion Reserve, Fusion
    /// Conscription): sem Monstro de Fusão sobrando no Extra, não há mais o que ela
    /// faça. Lido do Lua: a fusão em si (`Fusion.`/`SUMMON_TYPE_FUSION`) ou uma
    /// busca que revela/lê uma Fusão do `LOCATION_EXTRA`.
    /// </summary>
    public bool DependeDeFusaoNoExtra(uint code)
    {
        if (!Stats(code).IsSpell && (Stats(code).Type & 0x4) == 0) return false;
        string lua = LuaDaCarta(code) ?? "";
        return lua.Contains("Fusion.CreateSummonEff") || lua.Contains("Fusion.RegisterSummonEff")
            || lua.Contains("SUMMON_TYPE_FUSION")
            || (lua.Contains("LOCATION_EXTRA") && lua.Contains("TYPE_FUSION"));
    }

    /// <summary>
    /// A magia DEPENDE DE UM MONSTRO DE RITUAL na mão ou no deck (Black Illusion
    /// Ritual, Advanced Ritual Art, Pre-Preparation of Rites): sem ele, ela não
    /// tem o que invocar nem o que buscar.
    /// </summary>
    public bool DependeDeMonstroRitual(uint code)
    {
        if (!Stats(code).IsSpell) return false;
        if ((Stats(code).Type & TYPE_RITUAL) != 0) return true;
        string lua = LuaDaCarta(code) ?? "";
        return (lua.Contains("TYPE_RITUAL") || lua.Contains("IsRitualMonster")) && lua.Contains("LOCATION_DECK");
    }

    /// <summary>A carta também procura no CEMITÉRIO (a Pre-Preparation traz o monstro de ritual do deck ou dele).</summary>
    public bool ProcuraNoCemiterio(uint code) => (LuaDaCarta(code) ?? "").Contains("LOCATION_GRAVE");

    /// <summary>
    /// A carta faz uma INVOCAÇÃO-RITUAL (Renewal of the World): o corpo que ela
    /// põe custa tributo. Lido do Lua.
    /// </summary>
    public bool InvocaPorRitual(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        return lua.Contains("SUMMON_TYPE_RITUAL") || lua.Contains("ReleaseRitualMaterial")
            || lua.Contains("Ritual.Target") || lua.Contains("Ritual.AddProc");
    }

    /// <summary>
    /// O preço sai da mão ANTES da compra (a Dark Factory paga o custo; a Hand
    /// Destruction manda as duas e só então compra). A Graceful Charity é o
    /// contrário: compra 3 e descarta 2 de uma mão que ainda não existe — julgar
    /// o descarte dela pela mão de agora é julgar errado. Lido do Lua: o
    /// primeiro envio ao cemitério vem antes do `Duel.Draw`?
    /// </summary>
    public bool DescartaAntesDeComprar(uint code)
    {
        string lua = LuaDaCarta(code) ?? "";
        int compra = lua.IndexOf("Duel.Draw(", System.StringComparison.Ordinal);
        if (compra < 0) return false;
        int envio = new[] { lua.IndexOf("Duel.SendtoGrave(", System.StringComparison.Ordinal),
                            lua.IndexOf("Duel.DiscardHand(", System.StringComparison.Ordinal) }
            .Where(i => i >= 0).DefaultIfEmpty(-1).Min();
        return envio >= 0 && envio < compra;
    }

    /// <summary>
    /// Quantas cartas da MINHA mão o efeito leva de uma vez (a Hand Destruction:
    /// 2; o resto: 1). Lido do `SelectMatchingCard(...,LOCATION_HAND,0,min,max`.
    /// </summary>
    public int DescartaQuantasDaMao(uint code)
    {
        var m = System.Text.RegularExpressions.Regex.Match(LuaDaCarta(code) ?? "",
            @"LOCATION_HAND\s*,\s*0\s*,\s*(\d+)\s*,");
        return m.Success && int.TryParse(m.Groups[1].Value, out int n) && n >= 1 ? n : 1;
    }

    private string LuaDaCarta(uint code)
    {
        if (_luaCache.TryGetValue(code, out string hit)) return hit;
        // Carta do Card Builder: o script veio no /start. Sem isto o `Perfil`
        // concluiria "sem Lua, sem efeito", e o NPC nunca jogaria a carta.
        if (_custom.TryGetValue(code, out var cc)) return _luaCache[code] = cc.Lua;
        string texto = "";
        foreach (string rel in new[] { "YGODemo/script/official", "YGODemo/script" })
        {
            string p = Path.Combine(_sa ?? "", rel, $"c{code}.lua");
            if (!File.Exists(p)) continue;
            try { texto = File.ReadAllText(p); } catch { /* ilegível = desconhecida */ }
            break;
        }
        _luaCache[code] = texto;
        return texto;
    }

    /// <summary>
    /// Os ARQUÉTIPOS de cada carta, já em memória nativa, por código.
    ///
    /// Fica em cache pela vida do banco porque o `setcodes` do
    /// <see cref="OCG_CardData"/> é um PONTEIRO: a DLL o guarda e o lê depois,
    /// então uma alocação temporária viraria memória liberada sendo lida no meio
    /// do duelo. Um bloco por carta, uns 10 bytes cada — o banco inteiro não
    /// chega a 150 KB, e o `Dispose` devolve tudo.
    /// </summary>
    readonly Dictionary<uint, IntPtr> _setcodes = new();

    /// <summary>
    /// O `setcode` do cards.cdb é um inteiro de 64 bits com até QUATRO
    /// arquétipos de 16 bits empilhados; a DLL espera um vetor de 16 bits
    /// terminado em zero. Arquétipo 0 não existe — é o "sem arquétipo" —, então
    /// ele para a leitura em vez de virar uma entrada.
    /// </summary>
    IntPtr SetcodesNativos(long setcode)
    {
        var lista = new List<ushort>();
        for (int i = 0; i < 4; i++)
        {
            ushort s = (ushort)((setcode >> (i * 16)) & 0xffff);
            if (s != 0) lista.Add(s);
        }
        if (lista.Count == 0) return IntPtr.Zero;

        IntPtr bloco = Marshal.AllocHGlobal((lista.Count + 1) * sizeof(ushort));
        for (int i = 0; i < lista.Count; i++)
            Marshal.WriteInt16(bloco, i * sizeof(ushort), unchecked((short)lista[i]));
        Marshal.WriteInt16(bloco, lista.Count * sizeof(ushort), 0);   // terminador
        return bloco;
    }

    public void CardReaderCallback(IntPtr payload, uint code, IntPtr dataPtr)
    {
        OCG_CardData cardData = new OCG_CardData();
        cardData.code = code;
        cardData.setcodes = IntPtr.Zero;

        // Carta do CARD BUILDER: não existe no `cards.cdb`, e perguntar a ele
        // devolveria tipo 0 — uma carta que entra no deck e o motor nunca deixa
        // jogar, sem erro nenhum. Sem arquétipo (`setcodes` fica nulo).
        if (_custom.TryGetValue(code, out var custom))
        {
            cardData.type = custom.Type;
            cardData.level = custom.Level;
            cardData.attribute = custom.Attribute;
            cardData.race = custom.Race;
            cardData.attack = custom.Atk;
            cardData.defense = custom.Def;
            Marshal.StructureToPtr(cardData, dataPtr, false);
            return;
        }

        if (db != IntPtr.Zero)
        {
            // **O `setcode` entrou na query em 30/08/2026, e a falta dele era um
            // buraco de tamanho difícil de exagerar**: este campo ficava em
            // `IntPtr.Zero`, e é dele que sai a resposta de `Card.IsSetCard`.
            // Sem ele, TODA pergunta de arquétipo do jogo respondia `false` —
            // silenciosamente, porque um vetor vazio é uma resposta legítima
            // ("esta carta não pertence a arquétipo nenhum").
            //
            // Foi assim que duas cartas ficaram impossíveis de ativar, cada uma
            // parecendo um defeito próprio: o **Gateway to Chaos**, cuja condição
            // procura um Ritual do arquétipo "Black Luster Soldier" no deck, e a
            // **Super Soldier Synthesis**, cujo ritual filtra o monstro pelo
            // mesmo arquétipo. As duas nunca eram oferecidas, sem erro nenhum em
            // lugar nenhum. A Black Luster Ritual clássica funcionava ao lado
            // delas porque casa por CÓDIGO (`AddProcGreaterCode`), não por
            // arquétipo — e essa diferença é que apontou para cá.
            string query = $"SELECT alias, type, level, attribute, race, atk, def, setcode FROM datas WHERE id = {code}";
            IntPtr stmt;

            if (sqlite3_prepare_v2(db, query, -1, out stmt, IntPtr.Zero) == 0)
            {
                if (sqlite3_step(stmt) == 100) // 100 = SQLITE_ROW (Achou a carta)
                {
                    cardData.alias = (uint)sqlite3_column_int(stmt, 0);
                    cardData.type = (uint)sqlite3_column_int(stmt, 1);
                    cardData.level = (uint)sqlite3_column_int(stmt, 2);
                    cardData.attribute = (uint)sqlite3_column_int(stmt, 3);
                    cardData.race = (ulong)sqlite3_column_int64(stmt, 4);
                    cardData.attack = sqlite3_column_int(stmt, 5);
                    cardData.defense = sqlite3_column_int(stmt, 6);

                    if (!_setcodes.TryGetValue(code, out var bloco))
                    {
                        bloco = SetcodesNativos(sqlite3_column_int64(stmt, 7));
                        _setcodes[code] = bloco;
                    }
                    cardData.setcodes = bloco;
                }
                else
                {
                    Log.Warn($"[DatabaseManager] A carta {code} nao existe no cards.cdb!");
                }
                sqlite3_finalize(stmt);
            }
        }

        Marshal.StructureToPtr(cardData, dataPtr, false);
    }

    /// <summary>
    /// Fecha o cards.cdb AGORA, sem esperar o coletor de lixo.
    ///
    /// O finalizador sozinho nao bastava: enquanto o SQLite mantem o arquivo
    /// aberto, o auto-updater nao consegue sobrescrever o cards.cdb — e a
    /// extracao do pacote 'cards' falharia pela metade, com o jogo instalado
    /// entre duas versoes. Como ninguem sabe quando o GC roda, o duelo que
    /// abriu o banco e' quem tem de fecha-lo ao ser descartado.
    /// </summary>
    public void Dispose()
    {
        if (db != IntPtr.Zero)
        {
            sqlite3_close(db);
            db = IntPtr.Zero;
        }
        // Os arquétipos que foram para a memória nativa (ver `SetcodesNativos`).
        // A DLL já não os lê depois que o duelo acabou.
        foreach (var p in _setcodes.Values)
            if (p != IntPtr.Zero) Marshal.FreeHGlobal(p);
        _setcodes.Clear();
        GC.SuppressFinalize(this);
    }

    ~DatabaseManager()
    {
        if (db != IntPtr.Zero)
            sqlite3_close(db);
    }
}

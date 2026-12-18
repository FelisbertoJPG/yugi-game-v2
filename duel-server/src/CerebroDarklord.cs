using System;
using System.Collections.Generic;
using System.Linq;

namespace DuelServer
{
    /// <summary>
    /// **O cérebro DARKLORD** — `#cerebro darklord` no `.ydk`.
    ///
    /// Nasceu com o deck Fallen Angel do Bakura (17/12/2026). O pedido: *"é um deck
    /// focado em tomar o controle, mas em jogadas fortes pra vencer, como a de
    /// Darklord e a do Darklord Zerato"*. Embrulha o `NpcBrain` (batalha, corrente e
    /// armadilha continuam dele) e decide só o que é do deck. Nenhum outro NPC muda.
    ///
    /// O que o `--treino` mostrou com o cérebro comum, e cada bloco daqui conserta:
    ///
    ///   • o **Brain Jacker** ativou 16 vezes em 20 duelos e roubou NENHUMA: virado
    ///     por um ataque ele morre na batalha, e o Lua dele exige
    ///     `not IsStatus(STATUS_BATTLE_DESTROYED)`. Ele só rouba quando EU o viro
    ///     (`vira`);
    ///   • o efeito do **Desire** e a cópia do **Ixchel/Amdusc**: zero usos
    ///     (`desire`, `copia`);
    ///   • o monstro roubado batia e voltava para o dono: ninguém ia à Main Phase 2,
    ///     onde ele vira tributo ou compra (`mp2`);
    ///   • a **Shuffle Reborn** e a **Cards from the Sky** caíam na "compra limpa" do
    ///     núcleo — e a segunda proíbe a Battle Phase e a Invocação Especial do turno
    ///     (`ceu`, `shuffle`);
    ///   • o **Dark Honest** ia à mesa como parede em vez de esperar o Damage Step
    ///     (`honest`);
    ///   • o **The First Darklord** (4000/4000) entrava DEITADO, porque ATK = DEF
    ///     (`posicao`).
    ///
    /// Cada regra tem um nome em <see cref="Desligado"/>, para medir o que ela rende
    /// com `--treino <ydk> --sem <regra>`. Quem tem a última palavra é o motor: aqui
    /// só se escolhe entre o que o `ocgcore` ofereceu.
    /// </summary>
    public sealed class CerebroDarklord : ICerebroNpc
    {
        internal const uint ZERATO = 40921744, DESIRE = 55690251, IXCHEL = 52840267, AMDUSC = 51728779,
            UKOBACK = 92807548, CONTACT = 14517422, ENCHANTMENT = 87990236, HONEST = 26914168,
            JACKER = 40267580, SKELENGEL = 60694662, PRIMEIRO = 4167084, POLY = 24094653,
            SHUFFLE = 14816688, FACTORY = 9064354, CEU = 54977057, CAOS = 25750986,
            CRACKDOWN = 36975314, TOLL = 82003859, TOLL_HIKE = 44716890, CHANGE = 4031928,
            SANGAN = 26202165, DOMA = 16972957, ESCAPE = 31550470, ROBBIN = 88279736,
            HAND_DESTRUCTION = 74519184, JAR = 83968380;

        const byte LOC_DECK = 0x1, LOC_HAND = 0x2, LOC_MZONE = 0x4, LOC_SZONE = 0x8, LOC_GRAVE = 0x10;
        const int POS_ATAQUE = 0x1, POS_FACEUP = 0x5;
        const uint DARK = 0x20, LIGHT = 0x10, FADA = 0x4;
        const int SET_DARKLORD = 0xef;

        /// <summary>Só para o arnês (`--sem vira,desire`): desliga uma regra pelo nome.</summary>
        internal static readonly HashSet<string> Desligado = new();
        static bool Ligado(string regra) => !Desligado.Contains(regra);

        readonly NpcBrain _nucleo;
        readonly DatabaseManager _db;
        readonly Action<string> _log;
        readonly Func<int, IReadOnlyList<(uint code, int pos, int seq)>> _campoDe;
        readonly Func<int, IReadOnlyList<uint>> _maoDe, _gyDe, _deckDe, _stAbertaDe, _stViradaDe;
        readonly Func<int, int, (int atk, int def)?> _stats;
        readonly Func<int, int> _lpDe;
        readonly Func<int, int, bool> _volta;
        readonly Func<int> _turno;
        readonly Func<InteractiveDuel.Batalha> _batalha;

        internal CerebroDarklord(NpcBrain nucleo, DatabaseManager db, Action<string> log,
            Func<int, IReadOnlyList<(uint code, int pos, int seq)>> campoDe,
            Func<int, IReadOnlyList<uint>> maoDe, Func<int, IReadOnlyList<uint>> cemiterioDe,
            Func<int, IReadOnlyList<uint>> deckRestanteDe,
            Func<int, IReadOnlyList<uint>> stAbertaDe, Func<int, IReadOnlyList<uint>> stViradaDe,
            Func<int, int, (int atk, int def)?> statsEmCampo, Func<int, int> lpDe,
            Func<int, int, bool> voltaAoDono, Func<int> turno, Func<InteractiveDuel.Batalha> batalha)
        {
            _nucleo = nucleo; _db = db; _log = log ?? (_ => { });
            _campoDe = campoDe; _maoDe = maoDe; _gyDe = cemiterioDe; _deckDe = deckRestanteDe;
            _stAbertaDe = stAbertaDe; _stViradaDe = stViradaDe; _stats = statsEmCampo; _lpDe = lpDe;
            _volta = voltaAoDono; _turno = turno; _batalha = batalha;
        }

        // =================================================================
        // A mesa
        // =================================================================

        readonly struct Corpo
        {
            public readonly uint Code; public readonly int Pos, Seq, Atk, Def;
            public Corpo(uint code, int pos, int seq, int atk, int def)
            { Code = code; Pos = pos; Seq = seq; Atk = atk; Def = def; }
            public bool DePe => (Pos & POS_ATAQUE) != 0;
            public bool Aberto => (Pos & POS_FACEUP) != 0;
            /// <summary>O número que a batalha usa contra ele.</summary>
            public int Valor => DePe ? Atk : Def;
        }

        List<Corpo> Corpos(int p) => _campoDe(p).Select(m =>
        {
            var st = _db.Stats(m.code);
            var v = _stats(p, m.seq);
            return new Corpo(m.code, m.pos, m.seq, v?.atk ?? st.AtkValue, v?.def ?? st.DefValue);
        }).ToList();

        bool EhDark(uint c) => (_db.Stats(c).Attribute & DARK) != 0;
        bool EhFada(uint c) => (_db.Stats(c).Race & FADA) != 0;
        bool EhDarklord(uint c) => DatabaseManager.CasaArquetipo(SET_DARKLORD, _db.Arquetipos(c));
        string Nome(uint c) => _db.Nome(c);
        static int Ameaca(List<Corpo> deles) => deles.Where(c => c.Aberto).Select(c => c.Atk).DefaultIfEmpty(0).Max();

        /// <summary>Nomes DARK diferentes no meu cemitério — o Zerato pede 4 para subir com UM tributo.</summary>
        int NomesDark(int me) => _gyDe(me).Where(c => _db.Stats(c).IsMonster && EhDark(c)).Distinct().Count();

        /// <summary>Quantas Fadas DARK eu tenho à mão para a fusão (ela pede três).</summary>
        int FadasDark(int me) => _maoDe(me).Concat(_campoDe(me).Select(m => m.code))
            .Count(c => EhDark(c) && EhFada(c) && c != PRIMEIRO);

        /// <summary>Com a Polymerization na mão, as Fadas DARK que eu tenho não viram custo.</summary>
        bool GuardaPoly(int me) => Ligado("guardapoly") && _maoDe(me).Contains(POLY) && FadasDark(me) >= 1;

        bool PedagioDaMao(int me) => _stAbertaDe(me).Contains(TOLL_HIKE) || _stAbertaDe(1 - me).Contains(TOLL_HIKE);

        // ---- o que vale por UM turno ----
        int _turnoVisto = -1;
        uint _fonte;                 // a última carta que mandei ativar: é ela que pergunta em seguida
        uint _copiar;                // a Darklord S/T que o Ixchel/Amdusc vai copiar
        int _tributos;               // 1 = o procedimento de um tributo do Zerato/Desire; 2 = o comum
        bool _zeratoGasto;           // usou a varredura: morre na End Phase
        uint _banidoNoFim;           // o corpo da Shuffle Reborn: banido na End Phase
        bool _ceuUsada;              // Cards from the Sky: sem batalha nem Invocação Especial
        int _alvoAtaque = -1;        // a zona que o ataque do Dark Honest mira
        int _alvoRoubo = -1;         // a zona do monstro que o roubo quer

        void NovoTurno()
        {
            int t = _turno();
            if (t == _turnoVisto) return;
            _turnoVisto = t;
            _fonte = 0; _copiar = 0; _tributos = 0; _zeratoGasto = false; _banidoNoFim = 0;
            _ceuUsada = false; _alvoAtaque = -1; _alvoRoubo = -1;
        }

        /// <summary>O corpo some na End Phase de qualquer jeito (roubado, Zerato gasto,
        /// trazido pela Shuffle Reborn): gastá-lo é de graça.</summary>
        bool Some(int me, Corpo c) => _volta(me, c.Seq) || (_zeratoGasto && c.Code == ZERATO)
                                      || (_banidoNoFim != 0 && c.Code == _banidoNoFim);

        /// <summary>O que eu perco mandando este corpo MEU embora.</summary>
        int Custo(int me, Corpo c)
        {
            if (Some(me, c)) return 0;
            switch (c.Code)
            {
                case SANGAN: return 100;                           // tributado, ele busca
                case SKELENGEL: return c.Aberto ? 200 : 700;        // virada ela ainda compra
                case UKOBACK: return 300;                           // já moeu o que tinha de moer
                case JACKER: return c.Aberto ? 200 : 1500;          // virado ele ainda rouba
                case PRIMEIRO: return 9000;
            }
            // Preso pela Crackdown ele não ataca nem ativa: vale como tributo.
            bool dele = !_listaMinha.Contains(c.Code);
            if (dele && _stAbertaDe(me).Contains(CRACKDOWN)) return 400;
            return Math.Max(c.Atk, c.Def);
        }

        static readonly HashSet<uint> _listaMinha = new()
        {
            ZERATO, DESIRE, IXCHEL, AMDUSC, UKOBACK, HONEST, JACKER, SKELENGEL, PRIMEIRO, SANGAN, DOMA,
            14015067, 17358176, 9159938, 22910685,
        };

        /// <summary>Quanto dói mandar esta carta da MÃO para o cemitério (menor = vai antes).</summary>
        int CustoDaMao(int me, uint c)
        {
            var mao = _maoDe(me);
            if (EhDark(c) && EhFada(c) && GuardaPoly(me)) return 48;
            if (c == POLY && GuardaPoly(me)) return 85;
            bool revive = mao.Contains(CONTACT) || _campoDe(me).Any(m => m.code == PRIMEIRO);
            int copias = mao.Count(x => x == c);
            switch (c)
            {
                case SHUFFLE: return 8;                             // trabalha do cemitério também
                case ZERATO: return revive ? 4 : NomesDark(me) < 4 ? 26 : 45;
                case IXCHEL: return revive ? 5 : 15;
                case AMDUSC: return revive ? 7 : 24;
                case DOMA: return 20;
                case DESIRE: return Corpos(me).Any(m => EhFada(m.Code) && m.Code != PRIMEIRO) ? 60 : 30;
                case UKOBACK: return copias > 1 ? 22 : 38;
                case ENCHANTMENT: return Corpos(me).Any(m => m.Code == IXCHEL || m.Code == AMDUSC) ? 6 : 35;
                case SANGAN: return 28;
                case SKELENGEL: return 40;
                case JACKER: return 46;
                case HONEST: return 60;
                case CRACKDOWN: return 62;
                case POLY: return copias > 1 ? 14 : 50;
                case CONTACT: return 90;
                case CHANGE: return 88;
                case ESCAPE: return 10;
                case TOLL: case TOLL_HIKE: return 12;
                case CAOS: return 21;
                case CEU: return mao.Contains(SKELENGEL) ? 44 : 13;
                default:
                    var st = _db.Stats(c);
                    return st.IsMonster ? 18 : 25;
            }
        }

        // =================================================================
        // Main Phase
        // =================================================================

        public NpcBrain.Play Decide(InteractiveDuel.Question q, int me)
        {
            NovoTurno();
            var p = Plano(q, me);
            if (p == null)
            {
                _fonte = 0;
                var f = Filtrada(q, me);
                p = _nucleo.Decide(f, me);
                if (p.Value.Action == "endturn" || p.Value.Action == "battle")
                {
                    // Antes de seguir: girar a mão com o que trabalha do cemitério, e
                    // deitar quem vai apanhar no turno dele.
                    var fim = GiraAMao(q, me) ?? (p.Value.Action == "endturn" ? Deita(q, me) : null);
                    if (fim != null) p = fim;
                }
            }
            if (p.Value.Action == "activate")
                _fonte = q.activatable.FirstOrDefault(a => a.index == p.Value.Index).code;
            return p.Value;
        }

        NpcBrain.Play Jogada(string acao, int idx, string porque)
        {
            _log("[darklord] " + porque);
            return new NpcBrain.Play(acao, idx, "[darklord] " + porque);
        }

        NpcBrain.Play? Ativa(InteractiveDuel.Question q, uint code, byte onde, string porque)
        {
            foreach (var a in q.activatable)
                if (a.code == code && (a.location & onde) != 0) return Jogada("activate", a.index, porque);
            return null;
        }

        static bool Tem(InteractiveDuel.Question q, uint code, byte onde) =>
            q.activatable.Any(a => a.code == code && (a.location & onde) != 0);

        /// <summary>Sem os efeitos do corpo que a Shuffle Reborn trouxe: ele volta NEGADO,
        /// o motor ainda oferece a ativação, e o custo é pago por nada.</summary>
        InteractiveDuel.Question SemNegados(InteractiveDuel.Question q)
        {
            if (_banidoNoFim == 0 || !q.activatable.Any(a => a.code == _banidoNoFim && a.location == LOC_MZONE)) return q;
            var f = new InteractiveDuel.Question
            {
                kind = q.kind, player = q.player, canBattle = q.canBattle, canEnd = q.canEnd,
                canMain2 = q.canMain2, turnPlayer = q.turnPlayer,
            };
            f.summonable.AddRange(q.summonable); f.settable.AddRange(q.settable); f.settableST.AddRange(q.settableST);
            f.spSummonable.AddRange(q.spSummonable); f.repositionable.AddRange(q.repositionable);
            f.activatable.AddRange(q.activatable.Where(a => a.code != _banidoNoFim || a.location != LOC_MZONE));
            return f;
        }

        NpcBrain.Play? Plano(InteractiveDuel.Question q, int me)
        {
            q = SemNegados(q);
            int foe = 1 - me;
            var mao = _maoDe(me);
            var gy = _gyDe(me);
            var meus = Corpos(me);
            var deles = Corpos(foe);
            int ameaca = Ameaca(deles);
            bool mp1 = q.canBattle;
            int lp = _lpDe(me);
            bool normal = q.summonable.Count > 0 || q.settable.Count > 0;
            NpcBrain.Play? p;

            // 1. VIRAR O BRAIN JACKER: rouba para sempre — e só funciona assim.
            if (Ligado("vira"))
                foreach (var a in q.repositionable)
                {
                    var c = meus.FirstOrDefault(m => m.Seq == a.sequence);
                    if (c.Code != a.code || c.Aberto) continue;
                    if (c.Code == JACKER && deles.Any(d => d.Aberto))
                        return Jogada("reposition", a.index,
                            $"vira o Brain Jacker: ele equipa o {Nome(Melhor(deles).Code)} e o monstro passa a ser meu");
                    // A Skelengel compra 1 virada por mim, e aberta é uma Fada de tributo.
                    if (c.Code == SKELENGEL && (ameaca < 900 || meus.Any(m => m.DePe && m.Atk >= ameaca)
                            || (normal && (mao.Contains(DESIRE) || mao.Contains(AMDUSC)))))
                        return Jogada("reposition", a.index, "vira a Skelengel: compra 1 carta");
                }

            // 2. A MAIN PHASE 2: o corpo que some hoje vira alguma coisa.
            if (!mp1 && Ligado("mp2"))
            {
                var some = meus.Where(m => Some(me, m)).ToList();
                if (some.Count > 0)
                {
                    p = Tributa(q, me, meus, deles, mp1); if (p != null) return p;
                    if (Tem(q, SHUFFLE, LOC_GRAVE))
                        return Ativa(q, SHUFFLE, LOC_GRAVE,
                            $"Shuffle Reborn do cemiterio: o {Nome(some[0].Code)} ia embora hoje — vai para o deck e eu compro 1");
                    if (Tem(q, FACTORY, LOC_SZONE))
                        return Ativa(q, FACTORY, LOC_SZONE, $"Dark Factory: paga com o {Nome(some[0].Code)}, que ia embora hoje");
                }
            }

            // 3. ROUBAR, antes de varrer: o roubado fica do meu lado da varredura.
            if (mp1 && !_ceuUsada && Ligado("rouba"))
            {
                p = Rouba(q, me, meus, deles, lp, normal); if (p != null) return p;
            }

            // 4. O ZERATO VARRE o campo dele (1 DARK da mão; ele morre na End Phase).
            if (Tem(q, ZERATO, LOC_MZONE) && deles.Count > 0 && Ligado("zerato"))
            {
                var z = meus.First(m => m.Code == ZERATO);
                int direto = !mp1 ? 0 : meus.Where(m => m.DePe).Sum(m => m.Atk);
                var forte = Melhor(deles);
                string porque =
                    direto >= _lpDe(foe) ? $"limpa o campo e os {direto} de ATK fecham o duelo" :
                    deles.Count >= 2 ? $"limpa {deles.Count} monstros de uma vez" :
                    !z.DePe && mp1 && meus.Any(m => m.DePe) ? "abre o caminho do ataque direto" :
                    forte.Valor >= (meus.Where(m => m.DePe).Select(m => m.Atk).DefaultIfEmpty(0).Max())
                        ? $"tira o {Nome(forte.Code)}, que eu nao venco na batalha" : null;
                if (porque != null)
                {
                    _zeratoGasto = true;
                    return Ativa(q, ZERATO, LOC_MZONE, "Darklord Zerato: " + porque);
                }
            }

            // 5. O DESIRE manda 1 monstro dele para o cemitério (−1000 de ATK).
            if (Tem(q, DESIRE, LOC_MZONE) && deles.Count > 0 && Ligado("desire"))
            {
                var d = meus.First(m => m.Code == DESIRE);
                var alvo = deles.OrderByDescending(x => x.Valor).First();
                // Os 1000 de ATK não voltam, e de pé ele já ganha quase toda batalha: só
                // contra quem ele não vence, ou quando o caminho aberto fecha o duelo.
                // (Usado sempre que havia dois monstros, ele perdia 20 duelos em 1000.)
                int direto = mp1 && deles.Count == 1 ? meus.Where(m => m.DePe).Sum(m => m.Atk) - 1000 : 0;
                if (alvo.Valor >= d.Atk || direto >= _lpDe(foe) || !Ligado("poupa"))
                    return Ativa(q, DESIRE, LOC_MZONE, $"Darklord Desire: manda o {Nome(alvo.Code)} para o cemiterio");
            }

            // 6. UKOBACK antes da fusão e da Enchantment: ele mói uma Darklord e
            //    ainda serve de material ou de custo no campo.
            if (!TemTributoBom(q, me, meus, deles) && Ligado("ukoback"))
            {
                var u = q.summonable.FirstOrDefault(a => a.code == UKOBACK);
                // De pé ele é um 700 de graça para o outro lado: só entra quando vira
                // custo, material ou alvo logo em seguida, ou quando nada o ameaça.
                // (Entrando sempre, ele custava 21 vitórias em 1000.)
                bool serve = mao.Contains(CONTACT) || Tem(q, POLY, LOC_HAND | LOC_SZONE)
                    || meus.Any(m => m.Code == PRIMEIRO || (m.Code is IXCHEL or AMDUSC && m.Aberto))
                    || (ameaca < 700 && Ligado("livre"));
                if (u.code == UKOBACK && _deckDe(me).Any(EhDarklord) && (lp >= 3000 || ameaca == 0)
                    && (serve || !Ligado("exposto")))
                    return Jogada("summon", u.index, $"Darklord Ukoback: poe {Nome(Moer(me, _deckDe(me)))} no cemiterio");
            }

            // 7. A FUSÃO: The First Darklord, 4000/4000.
            if (Tem(q, POLY, LOC_HAND | LOC_SZONE) && !meus.Any(m => m.Code == PRIMEIRO) && Ligado("fusao"))
                return Ativa(q, POLY, LOC_HAND | LOC_SZONE, "Polymerization: tres Fadas DARK viram The First Darklord (4000)");

            // 8. O PRIMEIRO traz uma Fada da mão ou do cemitério, todo turno.
            if (Tem(q, PRIMEIRO, LOC_MZONE) && lp > 2000 && Ligado("primeiro"))
            {
                uint quem = Reviver(me, gy.Concat(mao).Where(c => EhFada(c) && c != DESIRE), deles);
                if (quem != 0) return Ativa(q, PRIMEIRO, LOC_MZONE, $"The First Darklord: traz {Nome(quem)}");
            }

            // 9. A CONTACT revive uma Darklord — e fica no cemitério para ser COPIADA.
            if (Tem(q, CONTACT, LOC_HAND | LOC_SZONE) && Ligado("contact"))
            {
                uint quem = Reviver(me, gy.Where(c => EhDarklord(c) && _db.Stats(c).IsMonster && c != DESIRE), deles);
                if (quem != 0 && (quem != UKOBACK || meus.Count == 0))
                    return Ativa(q, CONTACT, LOC_HAND | LOC_SZONE, $"Darklord Contact: volta {Nome(quem)}");
            }
            // ... e a cópia: 1000 LP por outro corpo.
            if (lp > 2500 && gy.Contains(CONTACT) && meus.Count < 5 && Ligado("copia"))
            {
                uint quem = Reviver(me, gy.Where(c => EhDarklord(c) && _db.Stats(c).IsMonster && c != DESIRE), deles);
                if (quem != 0)
                    foreach (uint copiador in new[] { IXCHEL, AMDUSC })
                        if (Tem(q, copiador, LOC_MZONE))
                        {
                            _copiar = CONTACT;
                            return Ativa(q, copiador, LOC_MZONE, $"{Nome(copiador)} copia a Darklord Contact: volta {Nome(quem)}");
                        }
            }

            // 10. A INVOCAÇÃO POR TRIBUTO das grandes.
            p = Tributa(q, me, meus, deles, mp1); if (p != null) return p;

            // 11. O AMDUSC da mão busca a Contact no cemitério (e ela o traz de volta).
            if (Tem(q, AMDUSC, LOC_HAND) && gy.Contains(CONTACT) && !_ceuUsada && Ligado("amdusc") && !GuardaPoly(me))
                return Ativa(q, AMDUSC, LOC_HAND, "Darklord Amdusc: descarta e pega a Darklord Contact de volta");

            // 12. O IXCHEL da mão compra 2 e enche o cemitério.
            if (Tem(q, IXCHEL, LOC_HAND) && Ligado("ixchel") && !GuardaPoly(me)
                && mao.Any(c => c != IXCHEL && EhDarklord(c) && CustoDaMao(me, c) <= 40))
                return Ativa(q, IXCHEL, LOC_HAND, "Darklord Ixchel: descarta duas Darklord e compra 2");

            // 13. A CARDS FROM THE SKY: compra 2, mas sem batalha e sem Invocação
            //     Especial no turno. Só quando eu não ia fazer nem uma coisa nem outra.
            if (Tem(q, CEU, LOC_HAND | LOC_SZONE) && Ligado("ceu"))
            {
                bool bate = mp1 && meus.Any(m => m.DePe && (deles.Count == 0 || deles.Any(d => d.Valor < m.Atk)));
                if (!bate)
                {
                    _ceuUsada = true;
                    return Ativa(q, CEU, LOC_HAND | LOC_SZONE, "Cards from the Sky: compra 2 — neste turno eu nao ia atacar");
                }
            }

            // 14. A SHUFFLE REBORN, de campo vazio: o maior do cemitério bate hoje.
            if (Tem(q, SHUFFLE, LOC_HAND | LOC_SZONE) && mp1 && Ligado("shuffle"))
            {
                uint quem = gy.Where(c => _db.Stats(c).IsMonster && c != DESIRE)
                              .OrderByDescending(c => _db.Stats(c).AtkValue).FirstOrDefault();
                int atk = quem == 0 ? 0 : _db.Stats(quem).AtkValue;
                if (atk >= 1800 && (deles.Count == 0 || deles.Any(d => d.Valor < atk)))
                    return Ativa(q, SHUFFLE, LOC_HAND | LOC_SZONE, $"Shuffle Reborn: {Nome(quem)} volta e ataca com {atk}");
            }

            // 15. A DARK FACTORY gira a mão: monstro que trabalha do cemitério vira carta.
            if (Tem(q, FACTORY, LOC_SZONE) && Ligado("factory"))
            {
                var paga = mao.Where(c => _db.Stats(c).IsMonster && !(GuardaPoly(me) && EhDark(c) && EhFada(c))).OrderBy(c => CustoDaMao(me, c)).ToList();
                if (paga.Count > 0 && CustoDaMao(me, paga[0]) <= 24 && (paga.Count > 1 || meus.Count > 0))
                    return Ativa(q, FACTORY, LOC_SZONE, $"Dark Factory: {Nome(paga[0])} vai ao cemiterio e eu compro 1");
            }

            // 16. O PEDÁGIO: cada ataque custa 500. Serve a quem ataca menos.
            if (Tem(q, TOLL, LOC_HAND | LOC_SZONE) && Ligado("toll")
                && deles.Count(d => d.Atk >= 1000) > meus.Count(m => m.DePe && m.Atk >= 1000) && lp > 2000)
                return Ativa(q, TOLL, LOC_HAND | LOC_SZONE, "Toll: ele ataca mais do que eu — cada ataque custa 500 LP");

            return null;
        }

        /// <summary>O monstro dele que mais vale ter: o de maior ATK com a face para cima.</summary>
        static Corpo Melhor(List<Corpo> deles) =>
            deles.Where(d => d.Aberto).OrderByDescending(d => d.Atk).FirstOrDefault();

        // ---- roubar ----

        /// <summary>
        /// Quem roubar até a End Phase: o que, do meu lado, ainda derruba outro. Entre
        /// dois de 1900 o "maior" empata com o que ficou; o certo é levar o 1900 quando
        /// sobra um 1700, e o 2100 quando sobra um 1900.
        /// </summary>
        static Corpo AlvoDoRoubo(List<Corpo> deles)
        {
            int Nota(Corpo t)
            {
                var resto = deles.Where(d => d.Seq != t.Seq).ToList();
                if (resto.Count == 0) return t.Atk * 3;
                int derruba = resto.Where(d => d.Valor < t.Atk).Select(d => Math.Max(d.Atk, d.Valor)).DefaultIfEmpty(0).Max();
                return t.Atk + derruba;
            }
            return deles.Where(d => d.Aberto).OrderByDescending(Nota).FirstOrDefault();
        }

        NpcBrain.Play? Rouba(InteractiveDuel.Question q, int me, List<Corpo> meus, List<Corpo> deles, int lp, bool normal)
        {
            var alvo = Ligado("alvo") ? AlvoDoRoubo(deles) : Melhor(deles);
            if (alvo.Code == 0 || meus.Count >= 5) return null;
            _alvoRoubo = alvo.Seq;
            int foe = 1 - me;
            var resto = deles.Where(d => d.Seq != alvo.Seq).ToList();
            int meuAtk = meus.Where(m => m.DePe).Select(m => m.Atk).DefaultIfEmpty(0).Max();
            bool jaRoubei = meus.Any(m => _volta(me, m.Seq));
            // Roubado, ele bate em alguém? Ou vira tributo de uma grande que está na mão?
            bool bate = resto.Count == 0 || resto.Any(d => d.Valor < alvo.Atk);
            int dano = resto.Count == 0 ? alvo.Atk + meus.Where(m => m.DePe).Sum(m => m.Atk) : 0;
            bool fecha = dano >= _lpDe(foe);
            bool tributo = normal && _maoDe(me).Any(c => c == AMDUSC || (c == ZERATO && EhDark(alvo.Code) && NomesDark(me) >= 4));
            if (!fecha && alvo.Atk < 1000 && deles.Count > 1) return null;
            if (jaRoubei && !fecha && resto.Count > 0) return null;
            if (!bate && !tributo) return null;
            // Já ganho a batalha sem gastar nada? Guarda para quando precisar.
            if (!fecha && !tributo && meuAtk > alvo.Atk && resto.All(d => d.Valor < meuAtk) && deles.Count == 1) return null;
            // O ROUBO SOLTO NÃO PAGA (medido: 26% de vitória com a Enchantment gasta assim,
            // 62% sem): bate uma vez e volta para o dono. Vale quando o roubado vira outra
            // coisa na Main Phase 2 — tributo, a compra da Dark Factory, o deck pela
            // Shuffle Reborn —, quando fecha o duelo, ou quando a vida já está curta.
            bool viraAlgo = tributo || Ligado("mp2") && (_stAbertaDe(me).Contains(FACTORY) || _gyDe(me).Contains(SHUFFLE));
            bool aperto = lp <= 3000 && bate;
            bool gastaCarta = fecha || viraAlgo || aperto || !Ligado("disciplina");
            string ganho = fecha ? $"e os {dano} de dano fecham o duelo" : $"({alvo.Atk}) ataca do meu lado";

            // A cópia primeiro: custa LP, não carta, e a Enchantment volta ao deck.
            if (lp > 2000 && _gyDe(me).Contains(ENCHANTMENT) && Ligado("copia"))
                foreach (uint copiador in new[] { AMDUSC, IXCHEL })
                    if (Tem(q, copiador, LOC_MZONE))
                    {
                        _copiar = ENCHANTMENT;
                        return Ativa(q, copiador, LOC_MZONE,
                            $"{Nome(copiador)} copia a Darklord Enchantment: o {Nome(alvo.Code)} {ganho}");
                    }
            if (gastaCarta && Tem(q, ENCHANTMENT, LOC_SZONE) && PagaEnchantment(me, meus) < 1000)
            {
                // Com o Ukoback na mão e a Normal livre, ele entra primeiro: mói e depois paga.
                var u = q.summonable.FirstOrDefault(a => a.code == UKOBACK);
                if (u.code == UKOBACK && !tributo && Ligado("ukoback"))
                    return Jogada("summon", u.index,
                        $"Darklord Ukoback: mói {Nome(Moer(me, _deckDe(me)))} e paga a Darklord Enchantment em seguida");
                return Ativa(q, ENCHANTMENT, LOC_SZONE, $"Darklord Enchantment: o {Nome(alvo.Code)} {ganho}");
            }
            if (gastaCarta && Tem(q, CHANGE, LOC_HAND | LOC_SZONE))
                return Ativa(q, CHANGE, LOC_HAND | LOC_SZONE, $"Change of Heart: o {Nome(alvo.Code)} {ganho}");
            if (Tem(q, CRACKDOWN, LOC_SZONE) && (alvo.Atk >= 1500 || fecha || resto.Count == 0))
                return Ativa(q, CRACKDOWN, LOC_SZONE, $"Crackdown: o {Nome(alvo.Code)} passa para o meu lado e fica");
            return null;
        }

        /// <summary>O preço da Enchantment: a Darklord mais barata, da mão ou do campo.</summary>
        int PagaEnchantment(int me, List<Corpo> meus) =>
            _maoDe(me).Where(c => EhDarklord(c) && _db.Stats(c).IsMonster).Select(c => CustoDaMao(me, c) * 12)
                .Concat(meus.Where(m => m.Aberto && EhDarklord(m.Code)).Select(m => Custo(me, m)))
                .DefaultIfEmpty(99999).Min();

        // ---- tributar ----

        static readonly (uint code, int ganho)[] GRANDES =
        {
            (DESIRE, 2600), (ZERATO, 2400), (IXCHEL, 2300), (AMDUSC, 1900), (14015067, 1200), (DOMA, 1000),
        };

        /// <summary>O preço, em corpos meus, de subir esta carta — e com quantos tributos.</summary>
        (int preco, int tributos, Corpo paga) Preco(int me, uint code, List<Corpo> meus)
        {
            var baratos = meus.OrderBy(m => Custo(me, m)).ToList();
            var servem = code == DESIRE ? baratos.Where(m => EhFada(m.Code)).ToList()
                       : code == ZERATO ? (NomesDark(me) >= 4 ? baratos.Where(m => EhDark(m.Code)).ToList() : new List<Corpo>())
                       : code == IXCHEL ? new List<Corpo>()
                       : baratos;
            int um = servem.Count > 0 ? Custo(me, servem[0]) : int.MaxValue;
            bool aceitaDois = code == DESIRE || code == ZERATO || code == IXCHEL;
            int dois = aceitaDois && baratos.Count >= 2 ? Custo(me, baratos[0]) + Custo(me, baratos[1]) : int.MaxValue;
            if (um == int.MaxValue && dois == int.MaxValue) return (int.MaxValue, 0, default);
            return um <= dois ? (um, 1, servem[0]) : (dois, 2, baratos[0]);
        }

        bool TemTributoBom(InteractiveDuel.Question q, int me, List<Corpo> meus, List<Corpo> deles) =>
            Ligado("tributo") && GRANDES.Any(g => g.ganho >= 1500 && q.summonable.Any(a => a.code == g.code)
                                                  && Preco(me, g.code, meus).preco <= g.ganho - 600);

        NpcBrain.Play? Tributa(InteractiveDuel.Question q, int me, List<Corpo> meus, List<Corpo> deles, bool mp1)
        {
            if (!Ligado("tributo")) return null;
            var mao = _maoDe(me);
            int ameaca = Ameaca(deles);
            foreach (var (code, ganho) in GRANDES)
            {
                var (preco, tributos, paga) = Preco(me, code, meus);
                if (preco == int.MaxValue || preco > ganho - 600) continue;
                // As pequenas (Doma, Ancient One) só de graça, e depois da batalha.
                if (ganho < 1500 && Ligado("fracas") && (mp1 || !Some(me, paga))) continue;
                var a = q.summonable.FirstOrDefault(x => x.code == code);
                bool sobe = a.code == code;
                // O Amdusc sem nada para copiar rende mais deitado (2800 de DEF).
                var s = q.settable.FirstOrDefault(x => x.code == code);
                bool deita = s.code == code && (code == AMDUSC || code == 14015067) && (ameaca >= _db.Stats(code).AtkValue || (!mp1 && Ligado("parede")))
                             && !_gyDe(me).Any(c => c == CONTACT || c == ENCHANTMENT);
                if (!sobe && !deita) continue;

                // O ROUBADO bate primeiro e paga na Main Phase 2 — a não ser que a
                // grande limpe o campo agora.
                bool varre = code == ZERATO && deles.Count >= 2 && mao.Any(c => c != ZERATO && EhDark(c));
                if (mp1 && !varre && Ligado("mp2") && Some(me, paga) && paga.DePe
                    && (deles.Count == 0 || deles.Any(d => d.Valor < paga.Atk))) continue;

                _tributos = tributos;
                string custo = $"tributa {Nome(paga.Code)}{(tributos == 2 ? " e mais um" : "")}" +
                               (Some(me, paga) ? ", que ia embora hoje" : "");
                return deita && !sobe || deita
                    ? Jogada("setmonster", s.index, $"baixa {Nome(code)} (DEF {_db.Stats(code).DefValue}): {custo}")
                    : Jogada("summon", a.index, $"{Nome(code)} ({_db.Stats(code).AtkValue}): {custo}" +
                                                (varre ? " — e varre o campo em seguida" : ""));
            }
            return null;
        }

        /// <summary>A Hand Destruction (cada um descarta 2 e compra 2): só com duas cartas
        /// que não fazem falta. O núcleo a usava com o campo vazio, e ela levava o Zerato e
        /// o Amdusc com a Polymerization na mão (seed 14443 do `--treino`).</summary>
        NpcBrain.Play? GiraAMao(InteractiveDuel.Question q, int me)
        {
            if (!Ligado("gira")) return null;
            var vao = _maoDe(me).ToList();
            vao.Remove(HAND_DESTRUCTION);
            var dois = vao.OrderBy(c => CustoDaMao(me, c)).Take(2).ToList();
            if (dois.Count < 2 || CustoDaMao(me, dois[1]) > 30) return null;
            return Ativa(q, HAND_DESTRUCTION, LOC_HAND | LOC_SZONE,
                $"Hand Destruction: {Nome(dois[0])} e {Nome(dois[1])} viram duas cartas novas");
        }

        /// <summary>No fim do turno: quem está de pé e perde para o campo dele deita.</summary>
        NpcBrain.Play? Deita(InteractiveDuel.Question q, int me)
        {
            if (!Ligado("deita")) return null;
            int ameaca = Ameaca(Corpos(1 - me));
            foreach (var m in Corpos(me).Where(m => m.DePe && m.Atk <= ameaca && !Some(me, m)).OrderByDescending(m => m.Def))
            {
                var a = q.repositionable.FirstOrDefault(x => x.location == LOC_MZONE && x.sequence == m.Seq);
                if (a.code != 0) return Jogada("reposition", a.index, $"deita {Nome(m.Code)}: {m.Atk} de ATK perde para {ameaca}");
            }
            return null;
        }

        /// <summary>O que o núcleo pode decidir: sem as cartas que são do plano, e sem as
        /// invocações que estragariam a carta (Brain Jacker e Skelengel só valem VIRADOS).</summary>
        InteractiveDuel.Question Filtrada(InteractiveDuel.Question q, int me)
        {
            var f = new InteractiveDuel.Question
            {
                kind = q.kind, player = q.player, canBattle = q.canBattle && !_ceuUsada, canEnd = q.canEnd,
                canMain2 = q.canMain2, turnPlayer = q.turnPlayer,
            };
            // Com a Polymerization na mão, a Fada DARK é material: não vai de parede se
            // outro corpo pode ir, ou se a fusão já tem duas e a vida aguenta.
            bool seguraFada = Ligado("fada") && GuardaPoly(me) && _lpDe(me) >= 3000
                && (FadasDark(me) >= 2 || q.settable.Any(a => _db.Stats(a.code).Level <= 4 && !EhFada(a.code)));
            bool fica(InteractiveDuel.Act a) =>
                !(Ligado("tributo") && _db.Stats(a.code).Level >= 5)
                && !(seguraFada && EhDark(a.code) && EhFada(a.code));
            f.summonable.AddRange(q.summonable.Where(a => fica(a)
                && !(Ligado("vira") && (a.code == JACKER || a.code == SKELENGEL))));
            // O Ukoback só vale invocado com a face para cima.
            f.settable.AddRange(q.settable.Where(a => fica(a) && a.code != UKOBACK));
            // Com o Toll Hike em campo cada ataque MEU custa uma carta da mão: as que eu ia
            // baixar esperam a Main Phase 2.
            bool espera = Ligado("segura") && q.canBattle && PedagioDaMao(me)
                && Corpos(me).Any(m => m.DePe && m.Atk >= 1500);
            if (!espera) f.settableST.AddRange(q.settableST.Where(a => a.code != TOLL && a.code != CONTACT && a.code != SHUFFLE));
            f.spSummonable.AddRange(q.spSummonable);
            f.repositionable.AddRange(q.repositionable);
            f.activatable.AddRange(q.activatable.Where(a => !Minha(a.code)));
            return f;
        }

        /// <summary>As cartas cuja ATIVAÇÃO no Main Phase é decidida só aqui.</summary>
        static bool Minha(uint c) => c switch
        {
            ZERATO => Ligado("zerato"),
            DESIRE => Ligado("desire"),
            IXCHEL => Ligado("ixchel"),
            AMDUSC => Ligado("amdusc"),
            PRIMEIRO => Ligado("primeiro"),
            CONTACT => Ligado("contact"),
            CHANGE or ENCHANTMENT or CRACKDOWN => Ligado("rouba"),
            CEU => Ligado("ceu"),
            SHUFFLE => Ligado("shuffle"),
            TOLL => Ligado("toll"),
            TOLL_HIKE => Ligado("hike"),
            HONEST => Ligado("honest"),
            HAND_DESTRUCTION => Ligado("gira"),
            _ => false,
        };

        // =================================================================
        // As escolhas
        // =================================================================

        /// <summary>Quem volta do cemitério (0 = ninguém que valha).</summary>
        uint Reviver(int me, IEnumerable<uint> de, List<Corpo> deles)
        {
            var gy = _gyDe(me);
            bool darkNaMao = _maoDe(me).Any(EhDark);
            int Nota(uint c)
            {
                switch (c)
                {
                    case ZERATO: return darkNaMao && deles.Count >= 1 ? 100 + deles.Count * 10 : 70;
                    // Com a Contact ou a Enchantment no cemitério, quem copia rende outra jogada.
                    case IXCHEL: return 85 + (gy.Contains(ENCHANTMENT) ? 25 : 0);
                    case AMDUSC: return 75 + (gy.Contains(ENCHANTMENT) ? 25 : 0);
                    case UKOBACK: return 40;
                    case DOMA: return 20;
                    case SKELENGEL: return 10;
                    case HONEST: return 30;
                    default: return _db.Stats(c).AtkValue / 100;
                }
            }
            return de.Distinct().OrderByDescending(Nota).FirstOrDefault();
        }

        /// <summary>O que o Ukoback manda do deck para o cemitério.</summary>
        uint Moer(int me, IEnumerable<uint> opcoes)
        {
            var mao = _maoDe(me); var gy = _gyDe(me); var meus = _campoDe(me);
            bool copiador = meus.Any(m => m.code == IXCHEL || m.code == AMDUSC);
            bool revive = mao.Contains(CONTACT) || mao.Contains(POLY) || meus.Any(m => m.code == PRIMEIRO);
            int Nota(uint c)
            {
                switch (c)
                {
                    // Quem copia primeiro: revivido pela Contact, ele a copia em seguida.
                    case IXCHEL: return revive ? 100 : 60;
                    case AMDUSC: return revive ? 85 : 45;
                    case ZERATO: return revive && gy.Contains(IXCHEL) ? 95 : revive ? 80 : 55;
                    case CONTACT: return copiador || mao.Contains(AMDUSC) ? 110 : 20;
                    case ENCHANTMENT: return copiador ? 105 : mao.Contains(CONTACT) ? 90 : 30;
                    case UKOBACK: return 35;
                    default: return 5;                              // o Desire não volta do cemitério
                }
            }
            return opcoes.Where(EhDarklord).Distinct().OrderByDescending(Nota).FirstOrDefault();
        }

        static List<int> Uma(InteractiveDuel.Sel c) => new() { c.index };

        public List<int> DecideSelect(InteractiveDuel.Question q, int me)
        {
            NovoTurno();
            var r = Escolhe(q, me);
            if (r != null && r.Count > 0)
            {
                _log("[darklord] escolhe " + string.Join(", ", r.Select(i => Nome(q.choices.First(c => c.index == i).code))));
                return r;
            }
            return _nucleo.DecideSelect(q, me);
        }

        List<int> Escolhe(InteractiveDuel.Question q, int me)
        {
            if (q.choices.Count == 0 || !Ligado("selecao")) return null;
            int need = Math.Max(1, q.selMin);
            var meus = Corpos(me);
            var deles = Corpos(1 - me);
            uint fonte = q.askCode != 0 ? q.askCode : _fonte;
            Corpo Do(InteractiveDuel.Sel c, List<Corpo> lado) => lado.FirstOrDefault(m => m.Seq == c.sequence);

            // TRIBUTO: o corpo que menos me falta.
            if (q.choices[0].release > 0)
            {
                var r = new List<int>(); int soma = 0;
                foreach (var c in q.choices.OrderBy(c => c.controller == me ? Custo(me, Do(c, meus)) : 0))
                {
                    if (soma >= need) break;
                    r.Add(c.index); soma += Math.Max(1, (int)c.release);
                }
                return r;
            }

            bool todosDele = q.choices.All(c => c.location == LOC_MZONE && c.controller != me);
            // O ALVO DO ATAQUE que eu declarei contando com o Dark Honest.
            if (todosDele && need == 1 && _alvoAtaque >= 0)
            {
                int z = _alvoAtaque; _alvoAtaque = -1;
                var m = q.choices.FirstOrDefault(c => c.sequence == z);
                if (m.controller != me && q.choices.Any(c => c.sequence == z)) return Uma(m);
            }
            bool fonteMinha = fonte != 0 && (_listaMinha.Contains(fonte) || fonte == CONTACT || fonte == ENCHANTMENT
                || fonte == SHUFFLE || fonte == FACTORY || fonte == CHANGE || fonte == CRACKDOWN
                || fonte == HAND_DESTRUCTION || fonte == TOLL_HIKE || fonte == POLY || fonte == CAOS || fonte == CEU);

            // QUEM EU ROUBO / MANDO EMBORA: o atacante da vez, ou o maior.
            if (todosDele && need == 1 && fonteMinha && fonte != CAOS)
            {
                if (fonte == DESIRE) return Uma(q.choices.OrderByDescending(c => Do(c, deles).Valor).First());
                var b = _batalha();
                if (b.Ativa && b.AtkCtrl != me && q.choices.Any(c => c.sequence == b.AtkSeq))
                    return Uma(q.choices.First(c => c.sequence == b.AtkSeq));
                if (_alvoRoubo >= 0 && fonte != CRACKDOWN && fonte != JACKER && q.choices.Any(c => c.sequence == _alvoRoubo))
                    return Uma(q.choices.First(c => c.sequence == _alvoRoubo));
                return Uma(q.choices.OrderByDescending(c => Do(c, deles).Atk).First());
            }

            bool todosGy = q.choices.All(c => c.location == LOC_GRAVE && c.controller == me);
            bool todosMeus = q.choices.All(c => c.controller == me);

            switch (fonte)
            {
                // A cópia: primeiro a Magia/Armadilha, depois o que ELA pergunta.
                case IXCHEL or AMDUSC when todosGy && need == 1:
                {
                    if (q.choices.All(c => !_db.Stats(c.code).IsMonster) && _copiar != 0 && q.choices.Any(c => c.code == _copiar))
                        return Uma(q.choices.First(c => c.code == _copiar));
                    if (fonte == AMDUSC && q.choices.Any(c => c.code == CONTACT) && _copiar == 0)
                        return Uma(q.choices.First(c => c.code == CONTACT));
                    uint quem = Reviver(me, q.choices.Select(c => c.code), deles);
                    return Uma(q.choices.First(c => c.code == quem));
                }
                case CONTACT or PRIMEIRO when todosMeus && need == 1:
                {
                    uint quem = Reviver(me, q.choices.Select(c => c.code), deles);
                    return Uma(q.choices.OrderBy(c => c.location == LOC_GRAVE ? 0 : 1).First(c => c.code == quem));
                }
                case UKOBACK when q.choices[0].location == LOC_DECK && need == 1:
                {
                    uint quem = Moer(me, q.choices.Select(c => c.code));
                    return quem == 0 ? null : Uma(q.choices.First(c => c.code == quem));
                }
                case SANGAN when q.choices[0].location == LOC_DECK && need == 1:
                {
                    var mao = _maoDe(me);
                    int Nota(uint c) => (c == UKOBACK || c == HONEST) && GuardaPoly(me) ? 90 : c == UKOBACK ? (mao.Contains(UKOBACK) ? 30 : 80)
                        : c == JACKER ? (mao.Contains(JACKER) ? 40 : 75)
                        : c == HONEST ? 70 : c == SKELENGEL ? 50 : 10;
                    return Uma(q.choices.OrderByDescending(c => Nota(c.code)).First());
                }
                case SHUFFLE when need == 1:
                {
                    if (todosGy)
                    {
                        var maior = q.choices.OrderByDescending(c => _db.Stats(c.code).AtkValue).First();
                        _banidoNoFim = maior.code;
                        return Uma(maior);
                    }
                    var some = q.choices.Where(c => c.location == LOC_MZONE && Some(me, Do(c, meus))).ToList();
                    if (some.Count > 0) return Uma(some[0]);
                    var pano = q.choices.Where(c => c.location != LOC_MZONE).OrderBy(c => CustoDaMao(me, c.code)).ToList();
                    return pano.Count > 0 ? Uma(pano[0]) : null;
                }
            }

            // UM PREÇO MEU, da mão e/ou do campo (Enchantment, Dark Factory, Zerato,
            // Ixchel, Amdusc, Toll Hike, o limite de mão): o que menos me falta.
            if (todosMeus && q.choices.All(c => c.location == LOC_HAND || c.location == LOC_MZONE)
                && (q.choices.Any(c => c.location == LOC_HAND)))
            {
                int Preco(InteractiveDuel.Sel c) => c.location == LOC_MZONE
                    ? Custo(me, Do(c, meus)) / 12 : CustoDaMao(me, c.code);
                return q.choices.OrderBy(Preco).Take(need).Select(c => c.index).ToList();
            }
            return null;
        }

        /// <summary>O seletor incremental: materiais da fusão e o par da Eternal Chaos.</summary>
        public int DecideUnselect(InteractiveDuel.Question q, int me)
        {
            if (q.choices.Count == 0 || !Ligado("selecao")) return _nucleo.DecideUnselect(q, me);
            NovoTurno();
            if (q.choices.All(c => c.location == LOC_DECK))
            {
                // A Eternal Chaos: 1 LIGHT e 1 DARK. Nome DARK novo conta para o Zerato.
                var gy = _gyDe(me);
                int Nota(uint c) =>
                    (c == IXCHEL ? 100 : c == ZERATO ? 95 : c == AMDUSC ? 90 : c == UKOBACK ? 70 : c == SANGAN ? 55
                     : c == DOMA ? 60 : c == HONEST ? 40 : c == JACKER ? 5 : c == SKELENGEL ? 30 : 35)
                    + (EhDark(c) && !gy.Contains(c) ? 30 : 0);
                return q.choices.OrderByDescending(c => Nota(c.code)).First().index;
            }
            // MATERIAL da fusão: quem volta do cemitério pelo próprio First Darklord,
            // e do campo só quem já é barato.
            var meus = Corpos(me);
            int Material(InteractiveDuel.Sel c)
            {
                if (c.location == LOC_MZONE) return Custo(me, meus.FirstOrDefault(m => m.Seq == c.sequence)) / 20;
                return c.code == ZERATO ? 5 : c.code == IXCHEL ? 6 : c.code == AMDUSC ? 8 : c.code == DOMA ? 10
                     : c.code == UKOBACK ? 16 : c.code == DESIRE ? 30 : c.code == HONEST ? 40 : 50;
            }
            return q.choices.OrderBy(Material).First().index;
        }

        public int DecideOption(InteractiveDuel.Question q, int me)
        {
            // "Invocar com 1 tributo" (o procedimento do Zerato e do Desire) × o comum.
            if (_tributos != 0)
                for (int i = 0; i < q.options.Count; i++)
                {
                    uint dona = (uint)(q.options[i] >> 20);
                    bool deUm = dona == ZERATO || dona == DESIRE;
                    if (deUm == (_tributos == 1)) return i;
                }
            return _nucleo.DecideOption(q, me);
        }

        public int DecidePosicao(uint code, byte mask, int me)
        {
            NovoTurno();
            if (Ligado("posicao") && (mask & POS_ATAQUE) != 0)
            {
                int atk = _db.Stats(code).AtkValue, ameaca = Ameaca(Corpos(1 - me));
                if (code == PRIMEIRO || code == _banidoNoFim || (atk >= 1500 && atk > ameaca)) return POS_ATAQUE;
            }
            return _nucleo.DecidePosicao(code, mask, me);
        }

        public (bool sim, string porque) DecideSimNao(uint askCode, int me) => _nucleo.DecideSimNao(askCode, me);
        public int DecideNumber(InteractiveDuel.Question q, int me) => _nucleo.DecideNumber(q, me);
        public int DecideAttribute(InteractiveDuel.Question q, int me) => _nucleo.DecideAttribute(q, me);
        public uint DecideCard(InteractiveDuel.Question q, int me) => _nucleo.DecideCard(q, me);

        // =================================================================
        // Batalha
        // =================================================================

        public NpcBrain.BattlePlay DecideBattle(InteractiveDuel.Question q, int me)
        {
            NovoTurno();
            _alvoAtaque = -1;
            var b = _nucleo.DecideBattle(q, me);
            if (b.Attack || b.Ativar) return b;

            // O DARK HONEST NA MÃO: o meu monstro DARK ganha de QUALQUER um que esteja
            // de pé — o ATK dele vai a zero no Damage Step.
            if (Ligado("honest") && _maoDe(me).Contains(HONEST) && (_maoDe(me).Count > 1 || !PedagioDaMao(me)))
            {
                var meus = Corpos(me);
                var alvo = Corpos(1 - me).Where(d => d.Aberto && d.DePe && d.Atk >= 1000)
                                         .OrderByDescending(d => d.Atk).FirstOrDefault();
                var quem = q.attackers.Where(a => EhDark(a.code))
                    .Select(a => (a, c: meus.FirstOrDefault(m => m.Seq == a.sequence)))
                    .Where(x => x.c.Atk >= 700).OrderByDescending(x => x.c.Atk).FirstOrDefault();
                if (alvo.Code != 0 && quem.c.Code != 0)
                {
                    _alvoAtaque = alvo.Seq;
                    return new NpcBrain.BattlePlay(true, quem.a.index,
                        $"[darklord] {Nome(quem.c.Code)} ({quem.c.Atk}) ataca o {Nome(alvo.Code)} ({alvo.Atk}): o Dark Honest na mao zera o ATK dele");
                }
            }

            // Acabou a batalha: a Main Phase 2 ainda usa o que sobrou.
            if (q.canMain2 && Ligado("mp2"))
                return new NpcBrain.BattlePlay(false, 0, b.Why + " — vai para a Main Phase 2", main2: true);
            return b;
        }

        // =================================================================
        // Corrente
        // =================================================================

        string _porque;
        public string PorqueDaCadeia => _porque ?? _nucleo.PorqueDaCadeia;
        public void ResetCadeia() => _nucleo.ResetCadeia();

        int Encadeia(InteractiveDuel.Sel c, string porque)
        {
            _fonte = c.code;
            _porque = "[darklord] " + porque;
            _nucleo.MarcaJaEncadeou();
            _log(_porque);
            return c.index;
        }

        public int DecideChain(InteractiveDuel.Question q, int me)
        {
            NovoTurno();
            _porque = null;
            if (q.chainForced) return _nucleo.DecideChain(q, me);
            int foe = 1 - me;
            var meus = Corpos(me);
            var deles = Corpos(foe);
            var gy = _gyDe(me);
            int lp = _lpDe(me);
            bool meuTurno = q.turnPlayer == me;
            var b = _batalha();
            InteractiveDuel.Sel Acha(uint code, byte onde) =>
                q.choices.FirstOrDefault(c => c.code == code && (c.location & onde) != 0);

            // O DARK HONEST, na conta exata da batalha.
            var h = Acha(HONEST, LOC_HAND);
            if (h.code != 0 && b.Ativa && !b.Direto && Ligado("honest"))
            {
                bool euAtaco = b.AtkCtrl == me;
                var meu = meus.FirstOrDefault(m => m.Seq == (euAtaco ? b.AtkSeq : b.DefSeq));
                var dele = deles.FirstOrDefault(m => m.Seq == (euAtaco ? b.DefSeq : b.AtkSeq));
                if (meu.Code != 0 && dele.Code != 0)
                {
                    bool perco = meu.DePe ? dele.DePe && dele.Atk >= meu.Atk : dele.Atk > meu.Def;
                    bool vale = euAtaco ? perco || (dele.DePe && meu.Atk >= _lpDe(foe) && meu.Atk - dele.Atk < _lpDe(foe))
                                        : perco && (meu.DePe || Custo(me, meu) >= 1500);
                    if (vale) return Encadeia(h, $"Dark Honest: zera o {Nome(dele.Code)} ({dele.Atk}) contra o meu {Nome(meu.Code)}");
                }
            }

            if (!meuTurno && q.turnPlayer >= 0)
            {
                bool ataca = b.Ativa && b.AtkCtrl == foe;
                var quemAtaca = ataca ? deles.FirstOrDefault(d => d.Seq == b.AtkSeq) : default;
                var apanha = ataca && !b.Direto ? meus.FirstOrDefault(m => m.Seq == b.DefSeq) : default;
                // O ataque me machuca de verdade: mata um corpo bom ou tira vida demais.
                bool doi = quemAtaca.Code != 0 && (
                    b.Direto || meus.Count == 0 ? quemAtaca.Atk >= lp || quemAtaca.Atk * 2 >= lp
                    : apanha.Code != 0 && quemAtaca.Atk > apanha.Valor && Custo(me, apanha) >= 1800);
                bool mata = quemAtaca.Code != 0 && b.Direto && quemAtaca.Atk >= lp;

                // ROUBAR O ATACANTE. No meu turno o roubo rende mais (ataca e vira
                // tributo), então aqui só quando o ataque dói.
                if (quemAtaca.Code != 0 && Ligado("rouba"))
                {
                    if ((doi || mata) && lp > 1000 && gy.Contains(ENCHANTMENT) && Ligado("copia"))
                        foreach (uint copiador in new[] { AMDUSC, IXCHEL })
                        {
                            var c = Acha(copiador, LOC_MZONE);
                            if (c.code == 0) continue;
                            _copiar = ENCHANTMENT;
                            return Encadeia(c, $"{Nome(copiador)} copia a Darklord Enchantment: tomo o {Nome(quemAtaca.Code)} no meio do ataque");
                        }
                    var crack = Acha(CRACKDOWN, LOC_SZONE);
                    if (crack.code != 0 && quemAtaca.Atk >= 1500)
                        return Encadeia(crack, $"Crackdown: o {Nome(quemAtaca.Code)} que atacava passa para o meu lado");
                    var ench = Acha(ENCHANTMENT, LOC_SZONE);
                    if (ench.code != 0 && (doi || mata) && PagaEnchantment(me, meus) < 1000)
                        return Encadeia(ench, $"Darklord Enchantment: tomo o {Nome(quemAtaca.Code)} no meio do ataque");
                }

                // O PRIMEIRO traz uma parede no turno dele.
                var pri = Acha(PRIMEIRO, LOC_MZONE);
                if (pri.code != 0 && lp > 4000 && meus.Count < 4 && Ligado("primeiro"))
                {
                    uint quem = Reviver(me, gy.Concat(_maoDe(me)).Where(c => EhFada(c) && c != DESIRE && c != PRIMEIRO), deles);
                    if (quem != 0 && _db.Stats(quem).DefValue >= 1800)
                        return Encadeia(pri, $"The First Darklord: traz {Nome(quem)} para segurar o turno dele");
                }
            }

            // O resto é do núcleo, sem as cartas já julgadas aqui.
            var f = new InteractiveDuel.Question
            {
                kind = q.kind, player = q.player, chainForced = q.chainForced, chainSpeCount = q.chainSpeCount,
                chainTriggerKind = q.chainTriggerKind, chainTriggerCode = q.chainTriggerCode,
                chainTriggerPlayer = q.chainTriggerPlayer, turnPlayer = q.turnPlayer,
            };
            f.choices.AddRange(q.choices.Where(c => c.code != HAND_DESTRUCTION
                && !(Minha(c.code) && c.code != TOLL_HIKE)
                && !(c.code == CAOS && !Ligado("caos"))
                && !(c.code is IXCHEL or AMDUSC) && c.code != _banidoNoFim
                && !(c.code == TOLL_HIKE && Ligado("hike")
                     && !(Ligado("hike0") && deles.Count(d => d.Atk >= 1000) >= 2 && meus.Count(m => m.DePe) == 0))));
            if (f.choices.Count == 0) return -1;
            int i = _nucleo.DecideChain(f, me);
            if (i >= 0) _fonte = q.choices.FirstOrDefault(c => c.index == i).code;
            return i;
        }
    }
}

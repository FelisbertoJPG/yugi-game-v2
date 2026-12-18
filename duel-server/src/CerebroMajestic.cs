using System;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;

namespace DuelServer
{
    /// <summary>
    /// **O cérebro do MAJESTIC** — `#cerebro majestic` no `.ydk`.
    ///
    /// Nasceu com o deck Majestic Road do Yusei (09/12/2026). O pedido: *"trata o
    /// brain auxiliar de synchro pra essa jogada também — pode fazer um brain à
    /// parte pra essa summon do Majestic"*. A jogada é a da 2ª temporada: o
    /// **Majestic Star Dragon** (Nv10) sai de TRÊS materiais com nome e lugar
    /// certos — o Majestic Dragon (Tuner Nv1), o Stardust Dragon (Sincro Nv8) e
    /// mais um não-Tuner que feche o Nível (Nv1). Medido no arnês contra 40
    /// Battle Ox, o cérebro de Sincro sozinho chegava ao Stardust em 4 de 6
    /// duelos e ao Majestic em NENHUM: ele não sabia a receita
    /// (`Synchro.AddMajesticProcedure` não é `AddProcedure`), contava o Majestic
    /// Dragon como Tuner de qualquer Sincro (ele só serve ao Majestic), setava o
    /// Stardust Xiaolong virado, e o Arrive in Light escolhia "comprar" quando
    /// podia Invocar o Tuner que faltava.
    ///
    /// **Embrulha o `CerebroSincro`, não o copia** — como ele embrulha o núcleo.
    /// O de Sincro passou a saber o que é dele (a receita do Majestic, quem pode
    /// ser material de quem) e só isso já o levou de 0 a 12 Majestic em 100
    /// duelos. Este decide o que é do PLANO, e cada regra ficou porque RENDE —
    /// medida no arnês desligando-a e repetindo os mesmos 100 duelos
    /// (`--sem <regra>`, ver <see cref="Desligado"/>). Com todas: **33 Majestic
    /// e 46 Stardust em 100**, contra 12 e 33 do cérebro de Sincro sozinho — e
    /// com todas desligadas, 12 e 33 de novo: o embrulho sozinho não muda nada.
    ///
    ///   1. `invoca` (sem ela, 31): o Majestic, quando o motor o oferece — antes
    ///   2. `completa` (sem ela, 25): com a ÂNCORA em campo (a peça que é Sincro:
    ///      o Stardust), trazer as que faltam — mas só se der para FECHAR neste
    ///      turno (um Majestic Dragon de 0/0 sozinho em campo é dano de graça
    ///      para o outro lado). As fontes são lidas do Lua: o monstro que se
    ///      Invoca da mão/cemitério (Stardust Wurm), o efeito em campo que traz
    ///      da mão/cemitério (a tributação do Wurm), a carta que Invoca do DECK
    ///      (Stardust Illumination), a reanimação (Graceful Revival, Call of the
    ///      Haunted, Synchro Rumble, Stardust Flash) e a Invocação-Normal;
    ///   3. `preparo` (sem ela, 23): sem a âncora, o tutor da peça e a carta que
    ///      deixa um corpo esperando no cemitério (a Illumination, cedo);
    ///   4. `pecas` (sem ela, 25): as peças não vão viradas para baixo (o núcleo
    ///      setava o Xiaolong, e virado ele não é material) e o Majestic Dragon
    ///      não vai à mesa sozinho;
    ///   5. `selecao` (sem ela, 24): o que o Arrive in Light põe no topo;
    ///   6. `opcao` (sem ela, 27): a OPÇÃO do Arrive in Light (comprar × Invocar
    ///      o Tuner da mão; pôr no topo da mão × do deck), lida dos ramos do
    ///      `Duel.SelectOption` do Lua.
    ///
    /// **O que SAIU, medido, para ninguém pôr de volta sem medir**: forçar ao
    /// cemitério o não-Tuner Nv1 da receita (o Majestic caía de 31 para 22 —
    /// tirava o caminho até o Stardust, que vem antes); pagar o custo da mão com
    /// ele (−2); segurar o Arrive para o fim do turno, para nenhuma busca
    /// embaralhar a peça de volta (0); guardar a Illumination e as reanimações
    /// para a âncora (0); um bônus para o Stardust na conta do planejador (0);
    /// Cada uma tinha um caso real no log que a justificava — e nenhuma mudou o
    /// placar.
    ///
    /// **Nenhum id de carta.** A receita vem do `AddMajesticProcedure`, quem traz
    /// quem vem dos filtros do Lua avaliados pelo <see cref="FiltroLua"/> (com
    /// `or`, `not`, nível e arquétipo — a Synchro Rumble e a Stardust Flash ficam
    /// fora do leitor antigo), e o que cada opção faz vem do corpo do ramo.
    /// Qualquer deck com uma Sincro de receita Majestic ganha a mesma jogada.
    ///
    /// **Quem tem a última palavra é o motor**: o plano só escolhe entre o que o
    /// `ocgcore` ofereceu. Plano errado vira jogada pior, nunca ilegal.
    /// </summary>
    public sealed class CerebroMajestic : ICerebroNpc
    {
        const uint TYPE_TUNER = 0x1000, TYPE_SYNCHRO = 0x2000;
        const byte LOC_DECK = 0x1, LOC_HAND = 0x2, LOC_MZONE = 0x4, LOC_SZONE = 0x8,
                   LOC_GRAVE = 0x10, LOC_EXTRA = 0x40;
        const int POS_FACEUP = 0x5;
        const int ZONAS_DE_MONSTRO = 5;

        /// <summary>
        /// Só para o arnês (`--sem preparo,opcao`): desliga uma regra pelo nome
        /// — `completa`, `preparo`, `pecas`, `selecao`, `opcao` — para medir o
        /// que ela RENDE contra os mesmos duelos sem ela. Cada regra deste
        /// cérebro tem de ganhar o seu lugar contra o cérebro de Sincro sozinho:
        /// a primeira versão tinha dez, e a medida mostrou uma atrapalhando e
        /// quatro sem efeito nenhum. Nunca é ligado em jogo.
        /// </summary>
        internal static readonly HashSet<string> Desligado = new();
        static bool Ligado(string nome) => !Desligado.Contains(nome);

        readonly CerebroSincro _sincro;
        readonly NpcBrain _nucleo;
        readonly DatabaseManager _db;
        readonly Action<string> _log;
        readonly Func<int, IReadOnlyList<(uint code, int pos, int seq)>> _campoDe;
        readonly Func<int, IReadOnlyList<uint>> _maoDe, _cemiterioDe, _deckDe;

        /// <param name="deckDe">A decklist de CONSTRUÇÃO (a mesma que o núcleo
        /// recebe — ninguém precisa de permissão para saber o que pôs no próprio
        /// deck). Serve para estimar o que ainda está DENTRO do deck.</param>
        public CerebroMajestic(NpcBrain nucleo, DatabaseManager db, Action<string> log = null,
                               Func<int, IReadOnlyList<(uint code, int pos, int seq)>> campoDe = null,
                               Func<int, IReadOnlyList<uint>> maoDe = null,
                               Func<int, IReadOnlyList<uint>> cemiterioDe = null,
                               Func<int, IReadOnlyList<uint>> extraDe = null,
                               Func<int, int, (int atk, int def)?> statsEmCampo = null,
                               Func<int, IReadOnlyList<uint>> deckDe = null)
        {
            _nucleo = nucleo ?? throw new ArgumentNullException(nameof(nucleo));
            _db = db;
            _log = log ?? (_ => { });
            _campoDe = campoDe ?? (_ => Array.Empty<(uint, int, int)>());
            _maoDe = maoDe ?? (_ => Array.Empty<uint>());
            _cemiterioDe = cemiterioDe ?? (_ => Array.Empty<uint>());
            _deckDe = deckDe ?? (_ => Array.Empty<uint>());
            _sincro = new CerebroSincro(nucleo, db, log, campoDe, maoDe, cemiterioDe, extraDe, statsEmCampo);
        }

        /// <summary>O cérebro de Sincro que este embrulha (para os testes).</summary>
        internal CerebroSincro Sincro => _sincro;

        // =================================================================
        // O que é dos outros, sem mudar nada
        // =================================================================

        public void ResetCadeia() => _sincro.ResetCadeia();
        public int DecideChain(InteractiveDuel.Question q, int me) => _sincro.DecideChain(q, me);
        public string PorqueDaCadeia => _sincro.PorqueDaCadeia;
        public int DecidePosicao(uint code, byte mask, int me) => _sincro.DecidePosicao(code, mask, me);
        public (bool sim, string porque) DecideSimNao(uint askCode, int me) => _sincro.DecideSimNao(askCode, me);
        public int DecideNumber(InteractiveDuel.Question q, int me) => _sincro.DecideNumber(q, me);
        public int DecideAttribute(InteractiveDuel.Question q, int me) => _sincro.DecideAttribute(q, me);
        public uint DecideCard(InteractiveDuel.Question q, int me) => _sincro.DecideCard(q, me);
        public int DecideUnselect(InteractiveDuel.Question q, int me) => _sincro.DecideUnselect(q, me);
        public NpcBrain.BattlePlay DecideBattle(InteractiveDuel.Question q, int me) => _sincro.DecideBattle(q, me);

        // =================================================================
        // A mesa: o alvo, as peças e o que falta
        // =================================================================

        /// <summary>O estado do plano numa decisão. Null = não há Sincro de
        /// receita Majestic no Extra (ou ela já está em campo).</summary>
        internal sealed class Mesa
        {
            public uint Alvo;
            public CerebroSincro.Receita R;
            /// <summary>O Nível que sobra para o não-Tuner livre.</summary>
            public int NivelLivre;
            /// <summary>As peças POR NOME que não estão em campo com a face para cima.</summary>
            public readonly List<uint> Faltam = new();
            public bool FaltaLivre;
            /// <summary>As peças por nome que são SINCRO (o Stardust) estão em campo.</summary>
            public bool AncoraEmCampo;
            public int ZonasLivres;

            public IEnumerable<string> Vagas =>
                Faltam.Select(c => "P" + c).Concat(FaltaLivre ? new[] { "L" } : Array.Empty<string>());
        }

        internal Mesa Ler(int me)
        {
            foreach (uint s in _sincro.ExtraDisponivel(me))
            {
                var r = _sincro.ReceitaDe(s);
                if (r == null || r.Exige.Length == 0) continue;
                var m = new Mesa { Alvo = s, R = r };
                m.NivelLivre = r.Nivel - r.Exige.Sum(c => _db.Stats(c).Level);
                var face = _campoDe(me).Where(x => (x.pos & POS_FACEUP) != 0).Select(x => x.code).ToList();
                var resto = new List<uint>(face);
                foreach (uint c in r.Exige)
                    if (!resto.Remove(c)) m.Faltam.Add(c);
                m.FaltaLivre = !resto.Any(c => EhLivre(c, m));
                m.AncoraEmCampo = r.Exige.Where(EhSincro).All(face.Contains);
                m.ZonasLivres = ZONAS_DE_MONSTRO - _campoDe(me).Count;
                return m;
            }
            return null;
        }

        /// <summary>O não-Tuner LIVRE da receita: não é peça por nome, fecha o
        /// Nível que sobra e pode ser material dela.</summary>
        internal bool EhLivre(uint code, Mesa m)
        {
            var st = _db.Stats(code);
            return st.IsMonster && (st.Type & TYPE_TUNER) == 0 && Array.IndexOf(m.R.Exige, code) < 0
                && _sincro.NiveisDoMaterial(code, m.Alvo).Contains(m.NivelLivre)
                && _sincro.PodeSerMaterial(code, m.Alvo);
        }

        bool EhSincro(uint code) => (_db.Stats(code).Type & TYPE_SYNCHRO) != 0;

        /// <summary>A peça por nome que NÃO é Sincro (o Majestic Dragon).</summary>
        static IEnumerable<uint> PecasDaMao(Mesa m, Func<uint, bool> ehSincro) =>
            m.R.Exige.Where(c => !ehSincro(c));

        /// <summary>A vaga que este corpo ocuparia agora, ou null.</summary>
        string VagaDe(uint code, Mesa m)
        {
            if (m.Faltam.Contains(code)) return "P" + code;
            if (m.FaltaLivre && EhLivre(code, m)) return "L";
            return null;
        }

        // =================================================================
        // Main Phase
        // =================================================================

        public NpcBrain.Play Decide(InteractiveDuel.Question q, int me)
        {
            _meAtual = me;
            var m = Ler(me);
            if (m == null) return _sincro.Decide(q, me);

            // 1. O MAJESTIC. O motor só o oferece com as três peças em campo.
            foreach (var a in q.spSummonable)
                if (a.location == LOC_EXTRA && a.code == m.Alvo && Ligado("invoca"))
                    return Jogada("spsummon", a.index,
                        $"Invocacao-Sincro: {Nome(a.code)} ({a.code}, ATK {_db.Stats(a.code).AtkValue}) — " +
                        string.Join(" + ", m.R.Exige.Select(Nome)) + " + o nao-Tuner");

            // 2. COM A ÂNCORA EM CAMPO: trazer o que falta, se fechar neste turno.
            if (m.AncoraEmCampo && m.ZonasLivres > 0 && Ligado("completa"))
            {
                var p = Completa(q, me, m);
                if (p != null) return p.Value;
            }

            // 3. O PREPARO, sem a âncora: o tutor e o corpo que espera no cemitério.
            if (!m.AncoraEmCampo && Ligado("preparo"))
            {
                var p = Preparo(q, me, m);
                if (p != null) return p.Value;
            }

            // 4. O resto é do cérebro de Sincro — sem as peças à vista para setar.
            return _sincro.Decide(SemAsPecas(q, m), me);
        }

        NpcBrain.Play Jogada(string acao, int idx, string porque)
        {
            _log("[majestic] " + porque);
            return new NpcBrain.Play(acao, idx, "[majestic] " + porque);
        }

        /// <summary>Uma jogada que põe peça em campo, e o que ela faz com as vagas.</summary>
        internal sealed class Fonte
        {
            public NpcBrain.Play Jogada;
            public string Chave;                    // a carta (uma fonte por carta)
            public readonly List<string> Enche = new();
            public string Esvazia;                  // a vaga que o CUSTO desocupa
            public int Ordem;                       // quem vai primeiro
            public bool Normal;                     // gasta a Invocação-Normal
            public string Porque;
        }

        /// <summary>
        /// **Com a âncora em campo**: as fontes que põem peça em campo agora, e a
        /// primeira de um conjunto que FECHA todas as vagas. Não fechando, nada —
        /// um Majestic Dragon de 0/0 sozinho é dano de graça, e a fonte gasta hoje
        /// faz falta no turno em que ela fecharia.
        /// </summary>
        NpcBrain.Play? Completa(InteractiveDuel.Question q, int me, Mesa m)
        {
            var vagas = m.Vagas.ToList();
            if (vagas.Count == 0) return null;
            var fontes = Fontes(q, me, m);
            var plano = Cobre(new HashSet<string>(vagas), fontes, new HashSet<string>(), false, 0);
            if (plano == null)
            {
                if (fontes.Count > 0)
                    _log($"[majestic] faltam {string.Join(", ", vagas.Select(v => Vaga(v)))} e nao fecha neste turno — guardo as fontes");
                return null;
            }
            var f = plano.OrderBy(x => x.Ordem).First();
            return Jogada(f.Jogada.Action, f.Jogada.Index, f.Porque);
        }

        string Vaga(string v) => v == "L" ? "o nao-Tuner livre" : Nome(uint.Parse(v.Substring(1)));

        /// <summary>Um conjunto de fontes (no máximo uma Invocação-Normal, uma
        /// por carta) que cobre as vagas — e as que um custo abrir. Força bruta:
        /// são poucas vagas e poucas fontes.</summary>
        static List<Fonte> Cobre(HashSet<string> falta, List<Fonte> fontes, HashSet<string> usadas, bool normal, int prof)
        {
            if (falta.Count == 0) return new List<Fonte>();
            if (prof > 6) return null;
            string vaga = falta.First();
            foreach (var f in fontes)
            {
                if (usadas.Contains(f.Chave) || (f.Normal && normal) || !f.Enche.Contains(vaga)) continue;
                var nova = new HashSet<string>(falta);
                foreach (var e in f.Enche) nova.Remove(e);
                if (f.Esvazia != null && !f.Enche.Contains(f.Esvazia)) nova.Add(f.Esvazia);
                usadas.Add(f.Chave);
                var resto = Cobre(nova, fontes, usadas, normal || f.Normal, prof + 1);
                usadas.Remove(f.Chave);
                if (resto != null) { resto.Add(f); return resto; }
            }
            return null;
        }

        /// <summary>Tudo o que o motor oferece agora e que põe uma peça que falta em campo.</summary>
        internal List<Fonte> Fontes(InteractiveDuel.Question q, int me, Mesa m)
        {
            var r = new List<Fonte>();
            var mao = _maoDe(me);
            var gy = _cemiterioDe(me);

            foreach (var a in q.activatable)
            {
                var st = _db.Stats(a.code);
                string chave = $"a{a.index}";

                // (a) O MONSTRO QUE SE INVOCA da mão ou do cemitério (Stardust
                //     Wurm, com o Stardust em campo). Com custo, fica de fora: o
                //     custo do Stardust Synchron é tributar — e o que estaria em
                //     campo para tributar é a âncora.
                if (st.IsMonster && (a.location == LOC_HAND || a.location == LOC_GRAVE)
                    && SeInvoca(a.code, a.desc, a.location))
                {
                    string v = VagaDe(a.code, m);
                    if (v != null)
                    {
                        var f = new Fonte { Jogada = new NpcBrain.Play("activate", a.index, ""), Chave = chave, Ordem = 1,
                                            Porque = $"{Nome(a.code)} ({a.code}) se Invoca {(a.location == LOC_HAND ? "da mao" : "do cemiterio")}: {Vaga(v)} do Majestic" };
                        f.Enche.Add(v);
                        r.Add(f);
                    }
                    continue;
                }

                // (b) O EFEITO EM CAMPO que traz da mão/cemitério (a tributação do
                //     Stardust Wurm: até 2 Dragões LUZ Nv1). O custo de se
                //     tributar desocupa a vaga dele — e o plano tem de cobri-la.
                if (st.IsMonster && a.location == LOC_MZONE && _sincro.EfeitoInvoca(a.code, a.desc))
                {
                    if (Array.IndexOf(m.R.Exige, a.code) >= 0) continue;   // nunca tributar uma peça por nome
                    bool seTributa = BlocoDoEfeito(a.code, a.desc)?.Contains("SelfTribute") == true;
                    var f = new Fonte { Jogada = new NpcBrain.Play("activate", a.index, ""), Chave = chave, Ordem = 0 };
                    if (seTributa && EhLivre(a.code, m) && !OutroLivreEmCampo(me, m, a.code)) f.Esvazia = "L";
                    var vagas = m.Vagas.ToList();
                    if (f.Esvazia != null) vagas.Add("L");
                    foreach (string v in vagas.Distinct())
                    {
                        if (f.Enche.Count >= 2) break;
                        if (AlgumAlcancavel(a.code, v, m, mao, gy, LOC_HAND | LOC_GRAVE, excluir: a.code)) f.Enche.Add(v);
                    }
                    if (f.Enche.Count > 0)
                    {
                        f.Porque = $"efeito de {Nome(a.code)} ({a.code}) traz {string.Join(" e ", f.Enche.Select(Vaga))}";
                        r.Add(f);
                    }
                    continue;
                }

                // (c) MAGIA/ARMADILHA que Invoca uma peça: do DECK (Stardust
                //     Illumination), da MÃO ou do CEMITÉRIO (as reanimações). Uma
                //     fonte por vaga — a carta é uma só, e o `Cobre` a usa uma vez.
                if (!st.IsMonster && (a.location == LOC_SZONE || a.location == LOC_HAND))
                {
                    var pf = _db.Perfil(a.code);
                    if (pf.Descarta || pf.PagaLp || (!pf.InvocaEspecial && !pf.ReanimaDoCemiterio)) continue;
                    // O Arrive in Light Invoca um Tuner da mão — mas no GATILHO de
                    // uma Sincro, não ao ser ativado. Ativá-lo não põe corpo nenhum.
                    if (TutorDoTopo(a.code, m)) continue;
                    foreach (string v in m.Vagas)
                    {
                        int ordem = 2;
                        string onde = null;
                        if (AlgumAlcancavel(a.code, v, m, mao, gy, LOC_DECK, 0)) { ordem = 1; onde = "do deck"; }
                        else if (AlgumAlcancavel(a.code, v, m, mao, gy, LOC_HAND, 0)) { ordem = 1; onde = "da mao"; }
                        else if (AlgumAlcancavel(a.code, v, m, mao, gy, LOC_GRAVE, 0)) onde = "do cemiterio";
                        if (onde == null) continue;
                        var f = new Fonte { Jogada = new NpcBrain.Play("activate", a.index, ""), Chave = chave, Ordem = ordem,
                                            Porque = $"{Nome(a.code)} ({a.code}) Invoca {Vaga(v)} {onde}" };
                        f.Enche.Add(v);
                        r.Add(f);
                    }
                }
            }

            // (d) CORPO DE GRAÇA DA MÃO (`SPSUMMON_PROC`) que é peça.
            foreach (var a in q.spSummonable.Where(a => a.location == LOC_HAND))
            {
                string v = VagaDe(a.code, m);
                if (v == null) continue;
                var f = new Fonte { Jogada = new NpcBrain.Play("spsummon", a.index, ""), Chave = $"s{a.index}", Ordem = 1,
                                    Porque = $"{Nome(a.code)} ({a.code}) entra de graca da mao: {Vaga(v)}" };
                f.Enche.Add(v);
                r.Add(f);
            }

            // (e) A INVOCAÇÃO-NORMAL de uma peça — por último: é uma por turno.
            foreach (var a in q.summonable)
            {
                var st = _db.Stats(a.code);
                if (!st.IsMonster || st.Level > 4) continue;
                string v = VagaDe(a.code, m);
                if (v == null) continue;
                var f = new Fonte { Jogada = new NpcBrain.Play("summon", a.index, ""), Chave = $"n{a.index}", Ordem = 3, Normal = true,
                                    Porque = $"invoco {Nome(a.code)} ({a.code}) com a face para cima: {Vaga(v)}" };
                f.Enche.Add(v);
                r.Add(f);
            }
            return r;
        }

        bool OutroLivreEmCampo(int me, Mesa m, uint exceto)
        {
            bool pulou = false;
            foreach (var x in _campoDe(me))
            {
                if ((x.pos & POS_FACEUP) == 0 || !EhLivre(x.code, m)) continue;
                if (x.code == exceto && !pulou) { pulou = true; continue; }
                return true;
            }
            return false;
        }

        /// <summary>
        /// Há um corpo para a vaga `v` que a carta `carta` alcança em `onde`? A
        /// pergunta vai ao filtro do Lua da carta, avaliado (`FiltrosAceitam`).
        /// Sincro no cemitério conta como "volta" — só chegou lá saindo do campo,
        /// isto é, depois de ser Invocada direito.
        /// </summary>
        bool AlgumAlcancavel(uint carta, string v, Mesa m, IReadOnlyList<uint> mao, IReadOnlyList<uint> gy,
                             int onde, uint excluir)
        {
            IEnumerable<uint> Candidatos(int loc)
            {
                if (loc == LOC_HAND) return mao;
                if (loc == LOC_GRAVE) return gy;
                return NoDeck(_meAtual);
            }
            foreach (int loc in new[] { LOC_DECK, LOC_HAND, LOC_GRAVE })
            {
                if ((onde & loc) == 0) continue;
                foreach (uint c in Candidatos(loc).Distinct())
                {
                    if (v == "L" ? !EhLivre(c, m) : "P" + c != v) continue;
                    if (loc == LOC_GRAVE && !EhSincro(c) && !_db.VoltaDoCemiterio(c)) continue;
                    if (_db.FiltrosAceitam(carta, c, soInvocacao: true, onde: loc) == true) return true;
                }
            }
            return false;
        }

        int _meAtual;

        /// <summary>
        /// O que ainda está DENTRO do deck: a decklist de construção menos o que
        /// está à vista (mão, campo, cemitério). Banidas não entram na conta — o
        /// erro é para mais, e quem confere é o motor, que só lista o que há.
        /// </summary>
        internal List<uint> NoDeck(int me)
        {
            var r = new List<uint>(_deckDe(me));
            foreach (uint c in _maoDe(me)) r.Remove(c);
            foreach (var x in _campoDe(me)) r.Remove(x.code);
            foreach (uint c in _cemiterioDe(me)) r.Remove(c);
            return r;
        }

        /// <summary>O monstro se Invoca SOZINHO deste lugar por um efeito de
        /// ignição sem custo: o bloco do efeito (pela descrição) tem
        /// `CATEGORY_SPECIAL_SUMMON`, alcança o lugar e se aponta como o invocado.</summary>
        internal bool SeInvoca(uint code, ulong desc, byte location)
        {
            string bloco = BlocoDoEfeito(code, desc);
            if (bloco == null || !bloco.Contains("CATEGORY_SPECIAL_SUMMON") || !bloco.Contains("EFFECT_TYPE_IGNITION")
                || bloco.Contains("SetCost(")) return false;
            string range = Regex.Match(bloco, @"SetRange\(([^)]*)\)").Groups[1].Value;
            if (!range.Contains(location == LOC_HAND ? "LOCATION_HAND" : "LOCATION_GRAVE")) return false;
            var alvo = Regex.Match(bloco, @"SetTarget\(\s*s\.(\w+)\s*\)");
            if (!alvo.Success) return false;
            string corpo = Funcao(_db.Lua(code), alvo.Groups[1].Value);
            return corpo != null && Regex.IsMatch(corpo, @"CATEGORY_SPECIAL_SUMMON\s*,\s*(c|e:GetHandler\(\))\s*,");
        }

        /// <summary>O bloco do efeito pela descrição (`code << 20 | índice`): do
        /// `CreateEffect` ao `RegisterEffect` que cercam o `Stringid(id,índice)`.</summary>
        string BlocoDoEfeito(uint code, ulong desc)
        {
            if (desc == 0 || (uint)(desc >> 20) != code) return null;
            int indice = (int)(desc & 0xfffff);
            string lua = _db.Lua(code);
            var mm = Regex.Match(lua, @"aux\.Stringid\(\s*id\s*,\s*" + indice + @"\s*\)");
            if (!mm.Success) return null;
            int ini = lua.LastIndexOf("Effect.CreateEffect", mm.Index, StringComparison.Ordinal);
            int fim = lua.IndexOf("RegisterEffect", mm.Index, StringComparison.Ordinal);
            return ini < 0 || fim < 0 ? null : lua.Substring(ini, fim - ini);
        }

        /// <summary>O corpo de `function s.nome(...)` até o `end` da coluna zero.</summary>
        static string Funcao(string lua, string nome)
        {
            var mm = Regex.Match(lua, @"function\s+s\." + Regex.Escape(nome) + @"\s*\(");
            if (!mm.Success) return null;
            int fim = lua.IndexOf("\nend", mm.Index, StringComparison.Ordinal);
            return fim < 0 ? lua.Substring(mm.Index) : lua.Substring(mm.Index, fim - mm.Index);
        }

        // =================================================================
        // O preparo (sem a âncora em campo)
        // =================================================================

        /// <summary>
        /// **O preparo, sem a âncora em campo.** Duas jogadas que nenhuma regra
        /// genérica enxerga:
        ///
        ///   — o TUTOR da peça por nome que falta (uma busca do Majestic Dragon).
        ///     O que a põe no TOPO do deck (Arrive in Light) fica de fora: o
        ///     cérebro de Sincro já o ativa (como compra), e quem manda a peça
        ///     para o topo é a seleção (<see cref="EscolhaDePeca"/>). Segurá-lo
        ///     para o FIM do turno, para que nenhuma busca o embaralhasse de volta,
        ///     foi medido e não rendeu nada (34 × 34 Majestic em 100 duelos);
        ///   — a carta que manda do DECK ao cemitério um monstro que AGE de lá
        ///     (Stardust Illumination), ainda na Main Phase 1. QUAL vai fica com o
        ///     cérebro de Sincro — e ele escolhe o Stardust Synchron ou o Stardust
        ///     Trail, os corpos que fecham o Stardust. A primeira versão forçava o
        ///     não-Tuner de Nível 1 da receita (Xiaolong, Wurm), pensando no
        ///     Majestic; medido, isso tirava o caminho até a âncora e o Majestic
        ///     caía de 31 para 22 em 100 duelos. Sem esta jogada, 23 (contra 33).
        /// </summary>
        NpcBrain.Play? Preparo(InteractiveDuel.Question q, int me, Mesa m)
        {
            _meAtual = me;
            var mao = _maoDe(me);
            var gy = _cemiterioDe(me);
            var deck = NoDeck(me);
            var pecasMao = PecasDaMao(m, EhSincro).ToList();

            foreach (var a in q.activatable)
            {
                var st = _db.Stats(a.code);
                if (st.IsMonster || (a.location != LOC_HAND && a.location != LOC_SZONE)) continue;
                var pf = _db.Perfil(a.code);
                if (pf.Descarta || pf.PagaLp) continue;

                // O TUTOR: a peça que falta (nem em campo, nem na mão), ainda no
                // deck, e a carta alcança o deck sem Invocar (quem Invoca do deck
                // é fonte da âncora em campo, não tutor).
                if (!TutorDoTopo(a.code, m))
                    foreach (uint p in pecasMao)
                    {
                        if (!m.Faltam.Contains(p) || mao.Contains(p) || !deck.Contains(p)) continue;
                        if (_db.FiltrosAceitam(a.code, p, soInvocacao: false, onde: LOC_DECK) != true) continue;
                        if (_db.FiltrosAceitam(a.code, p, soInvocacao: true, onde: LOC_DECK) == true) continue;
                        return Jogada("activate", a.index, $"{Nome(a.code)} ({a.code}) traz {Nome(p)} do deck — a peca do {Nome(m.Alvo)}");
                    }

                // O CORPO QUE ESPERA NO CEMITÉRIO, se ainda não há um lá.
                if (_db.Lua(a.code).Contains("SendtoGrave")
                    && !gy.Any(c => EhLivre(c, m) && AgeDoCemiterio(c))
                    && deck.Distinct().Any(c => EhLivre(c, m) && AgeDoCemiterio(c)
                                                && _db.FiltrosAceitam(a.code, c, false, LOC_DECK) == true))
                    return Jogada("activate", a.index, $"{Nome(a.code)} ({a.code}) manda do deck ao cemiterio um corpo que volta de la");
            }
            return null;
        }

        /// <summary>Magia/armadilha que põe no TOPO do deck uma peça por nome
        /// (Arrive in Light → Majestic Dragon). Ela Invoca um Tuner da mão — mas
        /// no GATILHO de uma Sincro, não ao ser ativada.</summary>
        bool TutorDoTopo(uint code, Mesa m)
        {
            if (_db.Stats(code).IsMonster) return false;
            string lua = _db.Lua(code);
            if (!lua.Contains("SEQ_DECKTOP") && !lua.Contains("MoveSequence")) return false;
            return PecasDaMao(m, EhSincro).Any(p => _db.FiltrosAceitam(code, p, soInvocacao: false, onde: LOC_DECK) == true);
        }

        /// <summary>O monstro tem efeito que age DO cemitério (`SetRange` com
        /// `LOCATION_GRAVE`) — o Xiaolong volta quando o Stardust chega.</summary>
        bool AgeDoCemiterio(uint code) => Regex.IsMatch(_db.Lua(code), @"SetRange\([^)]*LOCATION_GRAVE");

        /// <summary>
        /// A pergunta, sem as peças à vista do núcleo para SETAR (virado o
        /// Xiaolong não é material) e sem o Majestic Dragon para invocar sozinho
        /// (0/0 em campo, sem as outras duas, é dano de graça). O índice de cada
        /// opção mora nela mesma, então filtrar a lista não desalinha nada.
        /// </summary>
        internal InteractiveDuel.Question SemAsPecas(InteractiveDuel.Question q, Mesa m)
        {
            bool ehPeca(uint c) => Ligado("pecas") && (Array.IndexOf(m.R.Exige, c) >= 0 || EhLivre(c, m));
            bool soComTodas(uint c) => Ligado("pecas") && Array.IndexOf(m.R.Exige, c) >= 0 && !EhSincro(c);
            if (!q.settable.Any(a => ehPeca(a.code)) && !q.summonable.Any(a => soComTodas(a.code))) return q;
            var c = Copia(q);
            c.settable = q.settable.Where(a => !ehPeca(a.code)).ToList();
            c.summonable = q.summonable.Where(a => !soComTodas(a.code)).ToList();
            return c;
        }

        static InteractiveDuel.Question Copia(InteractiveDuel.Question q)
        {
            var c = new InteractiveDuel.Question();
            foreach (var f in typeof(InteractiveDuel.Question).GetFields(BindingFlags.Public | BindingFlags.Instance))
                f.SetValue(c, f.GetValue(q));
            return c;
        }

        // =================================================================
        // Seleções e opções
        // =================================================================

        public List<int> DecideSelect(InteractiveDuel.Question q, int me)
        {
            var m = Ler(me);
            if (m != null && Ligado("selecao"))
            {
                _meAtual = me;
                var e = EscolhaDePeca(q, me, m);
                if (e != null) return e;
            }
            return _sincro.DecideSelect(q, me);
        }

        /// <summary>
        /// **Qual carta vai para o TOPO do deck (ou para a mão, numa busca).** A
        /// lista só do DECK, perguntada por quem põe no topo ou busca (o Arrive
        /// in Light): a peça por nome que não está na mão (o Majestic Dragon);
        /// com ela já na mão, um não-Tuner livre — o que NÃO age do cemitério
        /// primeiro, porque esse rende mais chegando lá por outro caminho.
        /// Medido: sem esta escolha, 24 Majestic em 100 duelos; com ela, 33.
        ///
        /// O resto é do cérebro de Sincro, e foi medido regra a regra. Três
        /// escolhas que este cérebro chegou a fazer SAÍRAM por não renderem ou
        /// por atrapalharem: o não-Tuner Nv1 forçado ao cemitério (−9 Majestic,
        /// −15 Stardust — ver <see cref="Preparo"/>), o custo da mão pago com
        /// ele (−2) e a ordem das peças numa Invocação com a âncora em campo
        /// (0). O planejador de Sincro já escolhe o corpo que fecha a Sincro.
        /// </summary>
        List<int> EscolhaDePeca(InteractiveDuel.Question q, int me, Mesa m)
        {
            if (q.kind != "selectcard" || q.choices.Count == 0 || q.selMax < 1 || q.askCode == 0) return null;
            if (!q.choices.All(c => c.controller == me && !c.hidden && c.location == LOC_DECK
                                    && _db.Stats(c.code).IsMonster))
                return null;
            string lua = _db.Lua(q.askCode);
            if (!lua.Contains("SEQ_DECKTOP") && !lua.Contains("MoveSequence") && !_db.Perfil(q.askCode).Busca) return null;

            var mao = _maoDe(me);
            var pecasMao = PecasDaMao(m, EhSincro).ToList();
            int Nota(InteractiveDuel.Sel c)
            {
                if (pecasMao.Contains(c.code) && !mao.Contains(c.code)) return 3;
                if (EhLivre(c.code, m)) return AgeDoCemiterio(c.code) ? 1 : 2;
                return 0;
            }

            var notas = q.choices.Select(c => (c, n: Nota(c))).Where(x => x.n > 0)
                                 .OrderByDescending(x => x.n).ToList();
            if (notas.Count == 0) return null;
            // Uma de cada: dois Majestic Dragon não fecham nada.
            var escolha = new List<InteractiveDuel.Sel>();
            foreach (var (c, n) in notas)
            {
                if (escolha.Count >= q.selMax) break;
                if (escolha.Any(e => e.code == c.code) && n >= 3) continue;
                escolha.Add(c);
            }
            if (escolha.Count < q.selMin) return null;
            _log($"[majestic] {Nome(q.askCode)} ({q.askCode}) -> {string.Join(" + ", escolha.Select(c => $"{Nome(c.code)} ({c.code})"))}");
            return escolha.Select(c => c.index).ToList();
        }

        /// <summary>
        /// **A opção, pelo que cada ramo FAZ.** O `Duel.SelectOption(tp,
        /// aux.Stringid(id,a), aux.Stringid(id,b))` é seguido de `if op==0 then …
        /// elseif op==1 then …`; o corpo de cada ramo (com as funções que ele
        /// chama e os grupos que ele usa) diz se ele Invoca, compra, ou de onde
        /// tira a carta. Duas decisões:
        ///
        ///   — Invocar × comprar (o gatilho do Arrive in Light quando uma Sincro
        ///     chega): Invoca se a peça que falta está na mão e o ramo a alcança;
        ///     senão compra.
        ///   — Da mão × do deck (a ativação do Arrive): do DECK. Pôr no topo uma
        ///     carta da própria mão é comprar de novo o que já se tinha.
        /// </summary>
        public int DecideOption(InteractiveDuel.Question q, int me)
        {
            var m = Ler(me);
            if (m == null || q.options.Count < 2 || !Ligado("opcao")) return _sincro.DecideOption(q, me);
            uint code = (uint)(q.options[0] >> 20);
            if (code == 0 || q.options.Any(o => (uint)(o >> 20) != code)) return _sincro.DecideOption(q, me);

            var ramos = RamosDaOpcao(code);
            var corpos = q.options.Select(o => ramos.TryGetValue((int)(o & 0xfffff), out var b) ? b : null).ToList();
            if (corpos.Any(b => b == null)) return _sincro.DecideOption(q, me);

            int invoca = corpos.FindIndex(b => b.Contains("SpecialSummon"));
            int compra = corpos.FindIndex(b => b.Contains("Duel.Draw"));
            if (invoca >= 0 && compra >= 0 && invoca != compra)
            {
                var mao = _maoDe(me);
                var peca = m.Faltam.FirstOrDefault(p => mao.Contains(p)
                                                        && _db.FiltrosAceitam(code, p, soInvocacao: true, onde: LOC_HAND) == true);
                bool vale = m.AncoraEmCampo && peca != 0;
                _log(vale
                    ? $"[majestic] {Nome(code)} ({code}): Invoca {Nome(peca)} da mao — a peca que falta"
                    : $"[majestic] {Nome(code)} ({code}): compra (nenhuma peca na mao para Invocar)");
                return vale ? invoca : compra;
            }

            int deck = corpos.FindIndex(b => b.Contains("LOCATION_DECK") && !b.Contains("LOCATION_HAND"));
            int daMao = corpos.FindIndex(b => b.Contains("LOCATION_HAND") && !b.Contains("LOCATION_DECK"));
            if (deck >= 0 && daMao >= 0 && invoca < 0)
            {
                _log($"[majestic] {Nome(code)} ({code}): tira do DECK (da mao seria comprar de novo o que ja tenho)");
                return deck;
            }
            return _sincro.DecideOption(q, me);
        }

        readonly Dictionary<uint, Dictionary<int, string>> _ramos = new();

        /// <summary>
        /// Os ramos de cada `Duel.SelectOption` do Lua da carta, por índice de
        /// `Stringid`. O corpo leva junto as funções `s.xxx(` que ele chama e a
        /// linha que define cada grupo `gN` que ele usa — o ramo do Arrive é
        /// `g2:Select(...)`, e é a definição do `g2` que diz `LOCATION_DECK`.
        /// </summary>
        internal Dictionary<int, string> RamosDaOpcao(uint code)
        {
            if (_ramos.TryGetValue(code, out var hit)) return hit;
            var r = new Dictionary<int, string>();
            string lua = _db.Lua(code);
            foreach (Match mm in Regex.Matches(lua, @"(\w+)\s*=\s*Duel\.SelectOption\("))
            {
                string var = mm.Groups[1].Value;
                var args = CerebroSincro.Argumentos(lua, mm.Index + mm.Length);
                var idx = new List<int>();
                foreach (var a in args.Skip(1))
                {
                    var s = Regex.Match(a, @"aux\.Stringid\(\s*id\s*,\s*(\d+)\s*\)");
                    if (!s.Success) { idx = null; break; }
                    idx.Add(int.Parse(s.Groups[1].Value));
                }
                if (idx == null) continue;
                int depois = mm.Index + mm.Length;
                for (int k = 0; k < idx.Count; k++)
                {
                    var br = new Regex(@"\b(?:if|elseif)\s+" + Regex.Escape(var) + @"\s*==\s*" + k + @"\s+then\b")
                                 .Match(lua, depois);
                    if (!br.Success) continue;
                    int ini = br.Index + br.Length;
                    var fim = new Regex(@"\b(elseif|else|end)\b").Match(lua, ini);
                    string corpo = lua.Substring(ini, (fim.Success ? fim.Index : lua.Length) - ini);
                    var extra = new System.Text.StringBuilder(corpo);
                    foreach (Match f in Regex.Matches(corpo, @"\bs\.(\w+)\("))
                        extra.Append('\n').Append(Funcao(lua, f.Groups[1].Value));
                    foreach (Match g in Regex.Matches(corpo, @"\b(g\d*)\s*:"))
                    {
                        var def = Regex.Match(lua, @"local\s+" + Regex.Escape(g.Groups[1].Value) + @"\s*=\s*[^\r\n]*");
                        if (def.Success) extra.Append('\n').Append(def.Value);
                    }
                    r[idx[k]] = extra.ToString();
                }
            }
            return _ramos[code] = r;
        }

        string Nome(uint code) => _db.Nome(code);
    }
}

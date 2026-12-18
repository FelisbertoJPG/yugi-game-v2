using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace DuelServer
{
    /// <summary>
    /// **O cérebro de um deck de SINCRO** — `#cerebro sincro` no `.ydk`.
    ///
    /// Nasceu com o deck Junk Warriors do Yusei (09/12/2026). O pedido foi *"um
    /// brain separado, sem coisas específicas como ritual, fusão, Toon — só o
    /// núcleo genérico de decisões, agora mirando a Synchro Summon"*. O
    /// `NpcBrain` sabia invocar uma Sincro só por acaso: a regra 5.91 pega o
    /// `spsummon` de maior ATK quando ele já está oferecido, e o material saía
    /// sempre da primeira carta que o motor listasse. Ele nunca PLANEJOU — nunca
    /// invocou um Tuner porque com ele a conta de Nível fechava.
    ///
    /// **O que este cérebro decide, e só isto:**
    ///
    ///   1. Main Phase, nesta ordem: busca/compra limpa → corpo de graça da mão
    ///      (`SPSUMMON_PROC`) → corpo de graça do cemitério ou do efeito de um
    ///      monstro → a Invocação-Normal que ABRE (ou aumenta) uma Sincro →
    ///      armadilha baixada que revive o corpo que fecha a conta → a Sincro.
    ///   2. Qual Sincro, quando o motor oferece mais de uma (do idle ou da lista
    ///      do Extra que a Urgent Tuning abre).
    ///   3. Os MATERIAIS (o seletor incremental): o de menor valor primeiro, e
    ///      encerra assim que o motor deixa.
    ///   4. O alvo de quem põe corpo em campo ou busca — o Junk Synchron
    ///      revivendo, o Tuning buscando, o Road Warrior invocando do deck: o que
    ///      abre a melhor Sincro.
    ///   5. A Urgent Tuning na Battle Phase, depois dos ataques que o núcleo quis.
    ///
    /// **Todo o resto é do núcleo** (`NpcBrain`): batalha, corrente, posição,
    /// armadilha a baixar, os critérios de remoção e de custo. Não é preguiça —
    /// é o pedido: o núcleo é o "genérico de decisões", e o que é de Sincro mora
    /// aqui, ao lado, sem um `if (deck == yusei)` dentro dele.
    ///
    /// **Nenhum id de carta.** A receita de cada Sincro sai do Lua dela
    /// (`Synchro.AddProcedure`, `s.material`), o Nível que um material declara
    /// valer sai do `EFFECT_SYNCHRO_LEVEL` dele, e o que revive o quê sai do
    /// mesmo leitor do Foolish Burial (`ExigenciaDaReanimacao`). Vale para
    /// qualquer deck de Sincro que um admin montar.
    ///
    /// **Quem tem a última palavra é o motor.** O plano daqui só ESCOLHE entre o
    /// que o `ocgcore` ofereceu: a Sincro invocada é uma das `spSummonable`, e o
    /// material, um dos que o `Synchro.Target` lista — e ele só lista o que ainda
    /// fecha a conta (`CheckP31/P32`). Um plano errado vira jogada pior, nunca
    /// jogada ilegal.
    /// </summary>
    public sealed class CerebroSincro : ICerebroNpc
    {
        const uint TYPE_TUNER = 0x1000, TYPE_SYNCHRO = 0x2000, TYPE_TOKEN = 0x4000;
        const byte LOC_DECK = 0x1, LOC_HAND = 0x2, LOC_MZONE = 0x4, LOC_SZONE = 0x8,
                   LOC_GRAVE = 0x10, LOC_EXTRA = 0x40;
        const int POS_FACEUP = 0x5;
        const int ZONAS_DE_MONSTRO = 5;

        readonly NpcBrain _nucleo;
        readonly DatabaseManager _db;
        readonly Action<string> _log;
        readonly Func<int, IReadOnlyList<(uint code, int pos, int seq)>> _campoDe;
        readonly Func<int, IReadOnlyList<uint>> _maoDe, _cemiterioDe, _extraDe;
        readonly Func<int, int, (int atk, int def)?> _statsEmCampo;

        /// <param name="nucleo">O cérebro genérico, que decide tudo o que não é Sincro.</param>
        /// <param name="campoDe">Monstros de um lado (código, posição, zona). Do lado
        /// do jogador, com a mesma honestidade que o núcleo recebe.</param>
        /// <param name="cemiterioDe">O cemitério (público) — ver `InteractiveDuel._grave`.</param>
        /// <param name="extraDe">O Extra Deck de CONSTRUÇÃO; vazio do lado do jogador.</param>
        public CerebroSincro(NpcBrain nucleo, DatabaseManager db, Action<string> log = null,
                             Func<int, IReadOnlyList<(uint code, int pos, int seq)>> campoDe = null,
                             Func<int, IReadOnlyList<uint>> maoDe = null,
                             Func<int, IReadOnlyList<uint>> cemiterioDe = null,
                             Func<int, IReadOnlyList<uint>> extraDe = null,
                             Func<int, int, (int atk, int def)?> statsEmCampo = null)
        {
            _nucleo = nucleo ?? throw new ArgumentNullException(nameof(nucleo));
            _db = db;
            _log = log ?? (_ => { });
            _campoDe = campoDe ?? (_ => Array.Empty<(uint, int, int)>());
            _maoDe = maoDe ?? (_ => Array.Empty<uint>());
            _cemiterioDe = cemiterioDe ?? (_ => Array.Empty<uint>());
            _extraDe = extraDe ?? (_ => Array.Empty<uint>());
            _statsEmCampo = statsEmCampo ?? ((_, _) => null);
        }

        // =================================================================
        // O que é do núcleo, sem mudar nada
        // =================================================================

        public void ResetCadeia() => _nucleo.ResetCadeia();
        public int DecideChain(InteractiveDuel.Question q, int me) => _nucleo.DecideChain(q, me);
        public string PorqueDaCadeia => _nucleo.PorqueDaCadeia;
        public int DecidePosicao(uint code, byte mask, int me) => _nucleo.DecidePosicao(code, mask, me);
        public (bool sim, string porque) DecideSimNao(uint askCode, int me) => _nucleo.DecideSimNao(askCode, me);
        public int DecideOption(InteractiveDuel.Question q, int me) => _nucleo.DecideOption(q, me);
        public int DecideNumber(InteractiveDuel.Question q, int me) => _nucleo.DecideNumber(q, me);
        public int DecideAttribute(InteractiveDuel.Question q, int me) => _nucleo.DecideAttribute(q, me);
        public uint DecideCard(InteractiveDuel.Question q, int me) => _nucleo.DecideCard(q, me);

        // =================================================================
        // Main Phase
        // =================================================================

        public NpcBrain.Play Decide(InteractiveDuel.Question q, int me)
        {
            var campo = CorposEmCampo(me);

            // 1. BUSCA/COMPRA LIMPA. Antes de tudo pelo mesmo motivo do Pote da
            //    Ganância no núcleo: a carta que chega pode ser o Tuner que falta.
            //    "Limpa" = sem descarte e sem LP — essas o núcleo pesa.
            foreach (var a in q.activatable)
            {
                if (a.location != LOC_HAND || !_db.Stats(a.code).IsSpell) continue;
                var pf = _db.Perfil(a.code);
                if ((pf.Busca || pf.Compra) && !pf.Descarta && !pf.PagaLp)
                    return Jogada("activate", a.index,
                        $"{Nome(a.code)} ({a.code}) {(pf.Busca ? "busca" : "compra")} antes de montar a Sincro");
            }

            // 2. CORPO DE GRAÇA DA MÃO (`SPSUMMON_PROC`: Junk Servant, Junk
            //    Forward, Junk Giant, Junk Dragonlet). Num deck de Sincro todo
            //    corpo é material; entre vários, o que abre a melhor Sincro.
            var daMao = q.spSummonable.Where(a => a.location == LOC_HAND).ToList();
            if (daMao.Count > 0)
            {
                var melhor = daMao
                    .OrderByDescending(a => ValorSeEntrar(a.code, campo, me, invocacaoNormal: false).valor)
                    .ThenByDescending(a => _db.Stats(a.code).AtkValue)
                    .First();
                return Jogada("spsummon", melhor.index,
                    $"{Nome(melhor.code)} ({melhor.code}) entra de graca da mao — mais um material");
            }

            // 3. CORPO DE GRAÇA DO CEMITÉRIO (Quillbolt Hedgehog) ou do efeito de
            //    um monstro em campo (Road Warrior invocando do deck). O efeito é
            //    identificado pela DESCRIÇÃO oferecida, não pela carta: o Drill
            //    Warrior tem um efeito que invoca e outro que o bane, e os dois
            //    vêm com o mesmo código.
            foreach (var a in q.activatable)
            {
                if (a.location == LOC_GRAVE && _db.Stats(a.code).IsMonster && VoltaSozinho(a.code).volta)
                    return Jogada("activate", a.index,
                        $"{Nome(a.code)} ({a.code}) volta do cemiterio sozinho — material de graca");
                if (a.location == LOC_MZONE && EfeitoInvoca(a.code, a.desc))
                    return Jogada("activate", a.index,
                        $"efeito de {Nome(a.code)} ({a.code}) poe mais um corpo em campo");
            }

            // 4. A INVOCAÇÃO-NORMAL QUE ABRE A SINCRO. Compara a melhor Sincro de
            //    AGORA com a melhor depois de invocar cada candidato (contando o
            //    que o gatilho dele traz do cemitério). Só invoca se melhorar —
            //    havendo Sincro igual agora, ela sai primeiro e a Invocação-Normal
            //    continua disponível para depois.
            var (vAgora, planoAgora) = Avaliar(ComOQueVoltaSozinho(campo, _cemiterioDe(me), me), me);
            NpcBrain.Play? normal = null;
            int vNormal = vAgora;
            foreach (var a in q.summonable)
            {
                var st = _db.Stats(a.code);
                if (!st.IsMonster || st.Level > 4) continue;   // com tributo: é do núcleo
                var (v, plano) = ValorSeEntrar(a.code, campo, me, invocacaoNormal: true);
                if (v > vNormal)
                {
                    vNormal = v;
                    normal = Jogada("summon", a.index,
                        $"invoco {Nome(a.code)} ({a.code}): abre {Nome(plano.Sincro)} ({plano.Sincro}) " +
                        $"com {string.Join(" + ", plano.Materiais.Select(Nome))}");
                }
            }
            if (normal != null) return normal.Value;

            // 5. ARMADILHA BAIXADA QUE REVIVE (Graceful Revival, Call of the
            //    Haunted): só quando o corpo que ela alcança fecha uma Sincro
            //    melhor que a de agora. Sem isso, o núcleo a guarda para a
            //    corrente, que é o certo para uma carta reativa.
            foreach (var a in q.activatable)
            {
                if (a.location != LOC_SZONE || _db.Stats(a.code).IsMonster) continue;
                if (!_db.Perfil(a.code).ReanimaDoCemiterio) continue;
                var ex = _db.ExigenciaDaReanimacao(a.code);
                if (!ex.Legivel) continue;
                foreach (uint g in _cemiterioDe(me).Distinct())
                {
                    if (!_db.VoltaDoCemiterio(g) || !ex.Alcanca(_db.Stats(g))) continue;
                    var com = new List<Corpo>(campo) { CorpoDe(g, _db.Stats(g).AtkValue) };
                    var (v, plano) = Avaliar(com, me);
                    if (v > vAgora)
                        return Jogada("activate", a.index,
                            $"{Nome(a.code)} ({a.code}) traz {Nome(g)} — abre {Nome(plano.Sincro)} ({plano.Sincro})");
                }
            }

            // 6. A SINCRO. Entre as que o motor oferece, a de maior valor — e só
            //    se ela valer mais que o melhor material que vai consumir.
            var sincro = MelhorSincroOferecida(q.spSummonable.Where(a => a.location == LOC_EXTRA), campo, me);
            if (sincro.HasValue)
            {
                var a = sincro.Value;
                return Jogada("spsummon", a.index,
                    $"Invocacao-Sincro: {Nome(a.code)} ({a.code}, ATK {_db.Stats(a.code).AtkValue})");
            }

            // 7. O resto — baixar armadilha, setar, batalhar, encerrar — é do núcleo.
            return _nucleo.Decide(q, me);
        }

        NpcBrain.Play Jogada(string acao, int idx, string porque)
        {
            _log("[sincro] " + porque);
            return new NpcBrain.Play(acao, idx, "[sincro] " + porque);
        }

        /// <summary>
        /// A melhor das Sincros oferecidas, ou nada. "Vale" = o valor dela passa o
        /// ATK do MAIOR material que o plano gastaria; sem plano legível (receita
        /// que o leitor não entende), passa o maior monstro meu que não é Sincro.
        /// </summary>
        InteractiveDuel.Act? MelhorSincroOferecida(IEnumerable<InteractiveDuel.Act> oferta,
                                                   List<Corpo> campo, int me)
        {
            InteractiveDuel.Act? melhor = null;
            int vMelhor = int.MinValue;
            foreach (var a in oferta)
            {
                int v = ValorDaSincro(a.code, me);
                var usados = Combina(ReceitaDe(a.code), campo, a.code);
                int teto = usados != null
                    ? usados.Max(i => campo[i].Atk)
                    : campo.Where(c => !c.Sincro).Select(c => c.Atk).DefaultIfEmpty(0).Max();
                if (v <= teto) continue;
                if (v > vMelhor) { vMelhor = v; melhor = a; }
            }
            return melhor;
        }

        // =================================================================
        // Seleções
        // =================================================================

        public List<int> DecideSelect(InteractiveDuel.Question q, int me)
        {
            if (q.choices.Count == 0) return _nucleo.DecideSelect(q, me);

            // QUAL SINCRO, da lista do Extra (Urgent Tuning, ou qualquer efeito
            // que Invoque-Sincro no meio da resolução). A lista já é o que o
            // motor confere como invocável: aqui só se escolhe.
            if (q.choices.All(c => c.location == LOC_EXTRA && c.controller == me
                                   && (_db.Stats(c.code).Type & TYPE_SYNCHRO) != 0))
            {
                var m = q.choices.OrderByDescending(c => ValorDaSincro(c.code, me)).First();
                _log($"[sincro] da lista do Extra: {Nome(m.code)} ({m.code})");
                return new List<int> { m.index };
            }

            var corpo = EscolhaDeCorpo(q, me);
            if (corpo != null) return corpo;

            return _nucleo.DecideSelect(q, me);
        }

        /// <summary>
        /// **O alvo de quem põe corpo em campo ou busca um.** Só para pedido de
        /// UMA carta, todas minhas, todas monstro, vindas do deck/mão/cemitério —
        /// e só quando quem pergunta (`askCode`) é carta que invoca, revive ou
        /// busca. O custo de uma carta (descartar, banir do cemitério) tem a mesma
        /// forma e é o oposto: ali se paga com o PIOR, e é por isso que carta com
        /// descarte fica com o núcleo.
        ///
        /// Ganha quem abre a melhor Sincro. Empatando em "nenhuma abre", a decisão
        /// volta ao núcleo — com uma exceção: entre TUNERS buscados, vale o que
        /// mais receitas do meu Extra aceitam (o Junk Synchron abre três Sincros
        /// do Yusei; o Road Synchron, uma).
        /// </summary>
        List<int> EscolhaDeCorpo(InteractiveDuel.Question q, int me)
        {
            if (q.kind != "selectcard" || q.selMax != 1) return null;
            if (!q.choices.All(c => c.controller == me && !c.hidden && _db.Stats(c.code).IsMonster
                                    && (c.location == LOC_DECK || c.location == LOC_GRAVE || c.location == LOC_HAND)))
                return null;
            if (q.askCode == 0) return null;
            var pf = _db.Perfil(q.askCode);
            if (pf.Descarta) return null;
            bool busca = pf.Busca && q.choices.All(c => c.location == LOC_DECK) && !pf.InvocaEspecial;
            if (!busca && !pf.InvocaEspecial && !pf.ReanimaDoCemiterio) return null;

            var campo = CorposEmCampo(me);
            var mao = _maoDe(me);
            var notas = q.choices.Select(c =>
            {
                // Buscado vai para a MÃO e entra pela Invocação-Normal (com o
                // gatilho dele); invocado entra direto, sem gatilho de Normal.
                // Buscar uma cópia do que JÁ está na mão não acrescenta nada —
                // a Invocação-Normal é uma por turno, e a de lá já faz o plano.
                // Medido no duelo real: o Tuning trazia o terceiro Junk Synchron
                // com dois na mão.
                if (busca && mao.Contains(c.code)) return (c, v: 0);
                var (v, _) = ValorSeEntrar(c.code, campo, me, invocacaoNormal: busca);
                return (c, v);
            }).ToList();

            int max = notas.Max(n => n.v);
            if (max > 0 && notas.Any(n => n.v < max))
            {
                var e = notas.First(n => n.v == max).c;
                _log($"[sincro] {Nome(q.askCode)} ({q.askCode}) -> {Nome(e.code)} ({e.code}): abre a melhor Sincro");
                return new List<int> { e.index };
            }

            if (busca && q.choices.All(c => (_db.Stats(c.code).Type & TYPE_TUNER) != 0))
            {
                var e = q.choices.OrderBy(c => mao.Contains(c.code) ? 1 : 0)
                                 .ThenByDescending(c => ReceitasQueAceitam(c.code, me))
                                 .ThenByDescending(c => GatilhoRevive(c.code) != null ? 1 : 0)
                                 .First();
                _log($"[sincro] busca o Tuner {Nome(e.code)} ({e.code}): o que falta na mao e mais Sincros do meu Extra aceitam");
                return new List<int> { e.index };
            }
            return null;
        }

        /// <summary>
        /// **O material, uma carta por vez.** Encerra assim que o motor deixa
        /// (`canFinish`): material a mais é corpo jogado fora. Senão, o de MENOR
        /// custo — o motor só oferece o que ainda fecha a conta, então qualquer
        /// escolha é legal e a pergunta é só "qual corpo eu dispenso". Lista toda
        /// do OUTRO lado (algum efeito que escolhe alvo assim) é o contrário:
        /// mira o de maior valor.
        /// </summary>
        public int DecideUnselect(InteractiveDuel.Question q, int me)
        {
            if (q.choices.Count == 0) return -1;
            if (q.canFinish) return -1;

            if (q.choices.All(c => c.controller != me))
                return q.choices.OrderByDescending(c => c.code == 0 ? 0 : _db.Stats(c.code).AtkValue).First().index;

            var e = q.choices
                .OrderBy(c => c.controller == me ? CustoDoMaterial(c.code, c.location, c.sequence, me) : int.MaxValue)
                .First();
            _log($"[sincro] material: {Nome(e.code)} ({e.code})");
            return e.index;
        }

        // =================================================================
        // Battle Phase
        // =================================================================

        /// <summary>
        /// O núcleo decide os ataques. Quando ele encerraria a batalha e há uma
        /// carta que Invoca-Sincro DURANTE a Battle Phase (Urgent Tuning) e uma
        /// Sincro que vale mais que o melhor material, ela sai — DEPOIS dos
        /// ataques, de propósito: os materiais já bateram, e a Sincro que chega
        /// ainda pode atacar.
        /// </summary>
        public NpcBrain.BattlePlay DecideBattle(InteractiveDuel.Question q, int me)
        {
            var p = _nucleo.DecideBattle(q, me);
            if (p.Attack) return p;

            for (int i = 0; i < q.activatable.Count; i++)
            {
                var a = q.activatable[i];
                if (a.location != LOC_SZONE || _db.Stats(a.code).IsMonster) continue;
                if (!_db.Lua(a.code).Contains("Duel.SynchroSummon(")) continue;
                var campo = CorposEmCampo(me);
                var (v, plano) = Avaliar(campo, me);
                if (v <= 0) continue;
                int teto = plano.Indices.Max(j => campo[j].Atk);
                if (ValorDaSincro(plano.Sincro, me) <= teto) continue;
                string porque = $"[sincro] {Nome(a.code)} ({a.code}) na Battle Phase: " +
                                $"{Nome(plano.Sincro)} ({plano.Sincro}) chega e ainda ataca";
                _log(porque);
                return new NpcBrain.BattlePlay(false, a.index, porque, ativar: true);
            }
            return p;
        }

        // =================================================================
        // O planejador
        // =================================================================

        /// <summary>Um corpo que pode virar material — em campo, ou que o plano põe lá.</summary>
        internal readonly struct Corpo
        {
            public readonly uint Code;
            public readonly bool Tuner, Sincro;
            public readonly int Atk;
            public readonly int Custo;
            public Corpo(uint code, bool tuner, bool sincro, int atk, int custo)
            { Code = code; Tuner = tuner; Sincro = sincro; Atk = atk; Custo = custo; }
        }

        /// <summary>Uma Sincro que dá para fazer, e com quais corpos.</summary>
        internal sealed class Plano
        {
            public uint Sincro;
            public List<int> Indices = new();
            public List<uint> Materiais = new();
        }

        /// <summary>
        /// **A receita de uma Sincro**, lida do `Synchro.AddProcedure` dela:
        /// `(c, filtroTuner, minT, maxT, filtroNaoTuner, minN, maxN, …)`.
        ///
        /// O Tuner exigido por NOME vem do `s.material={…}` (o Junk Warrior pede o
        /// Junk Synchron); filtro `nil` é "qualquer Tuner". O não-Tuner que tem de
        /// ser Sincro (Satellite Warrior) vem do `TYPE_SYNCHRO` no filtro. Filtro
        /// de outra forma vira "qualquer" — a conta fica otimista, e quem barra é
        /// o motor, que nunca oferece uma Sincro impossível.
        /// </summary>
        internal sealed class Receita
        {
            public uint Code;
            public int Nivel;
            public int MinTuner = 1, MaxTuner = 1;
            public int MinNaoTuner = 1, MaxNaoTuner = 99;
            public readonly HashSet<uint> TunerDeNome = new();
            public bool NaoTunerSoSincro;
            /// <summary>
            /// Os materiais exigidos POR NOME, um de cada, fora da contagem de
            /// Tuner/não-Tuner — a forma do Majestic (`Synchro.AddMajesticProcedure`:
            /// o Majestic Dragon, o Stardust Dragon e mais um não-Tuner). Vazio na
            /// receita comum.
            /// </summary>
            public uint[] Exige = Array.Empty<uint>();
        }

        readonly Dictionary<uint, Receita> _receitas = new();

        /// <summary>A receita, ou null quando o Lua não tem a forma padrão.</summary>
        internal Receita ReceitaDe(uint code)
        {
            if (_receitas.TryGetValue(code, out var r)) return r;
            return _receitas[code] = LerReceita(code);
        }

        Receita LerReceita(uint code)
        {
            string lua = _db.Lua(code);
            const string CHAMADA = "Synchro.AddProcedure(";
            int i = lua.IndexOf(CHAMADA, StringComparison.Ordinal);
            if (i < 0) return LerReceitaMajestic(code, lua);
            var args = Argumentos(lua, i + CHAMADA.Length);
            if (args.Count < 7) return null;
            var r = new Receita
            {
                Code = code,
                Nivel = _db.Stats(code).Level,
                MinTuner = Num(args[2], 1),
                MaxTuner = Num(args[3], 1),
                MinNaoTuner = Num(args[5], 1),
                MaxNaoTuner = Num(args[6], 99),
                NaoTunerSoSincro = args[4].Contains("TYPE_SYNCHRO"),
            };
            if (args[1].Trim() != "nil")
            {
                var m = Regex.Match(lua, @"s\.material\s*=\s*\{([^}]*)\}");
                if (m.Success)
                    foreach (var t in m.Groups[1].Value.Split(','))
                        if (uint.TryParse(t.Trim(), out uint c)) r.TunerDeNome.Add(c);
                // O SUBSTITUTO do Tuner nomeado: o filtro do Junk Warrior é
                // `IsSummonCode(…,63977008) or c:IsHasEffect(20932152)` — o
                // Quickdraw Synchron vale como o Junk Synchron. O código do
                // efeito É o da carta que o carrega (`e3:SetCode(id)`).
                if (r.TunerDeNome.Count > 0)
                    foreach (Match m2 in Regex.Matches(lua, @"IsHasEffect\(\s*(\d+)\s*\)"))
                        if (uint.TryParse(m2.Groups[1].Value, out uint s) && _db.Stats(s).IsMonster)
                            r.TunerDeNome.Add(s);
            }
            return r.Nivel > 0 ? r : null;
        }

        /// <summary>
        /// **A receita do Majestic**: `Synchro.AddMajesticProcedure(c, f1, t1, f2,
        /// t2, f3, t3)`, três materiais — os dois primeiros por NOME
        /// (`FilterBoolFunction(Card.IsCode, X)`, com as constantes do jogo) e o
        /// terceiro um não-Tuner. O Nível que sobra para ele é o da Sincro menos
        /// os dois nomeados. Filtro em outra forma = null: receita que eu não sei
        /// ler não entra no plano.
        /// </summary>
        Receita LerReceitaMajestic(uint code, string lua)
        {
            const string CHAMADA = "Synchro.AddMajesticProcedure(";
            int i = lua.IndexOf(CHAMADA, StringComparison.Ordinal);
            if (i < 0) return null;
            var args = Argumentos(lua, i + CHAMADA.Length);
            if (args.Count < 7) return null;
            uint c1 = CodigoDoFiltro(args[1]), c2 = CodigoDoFiltro(args[3]);
            if (c1 == 0 || c2 == 0 || !args[5].Contains("Synchro.NonTuner(")) return null;
            var r = new Receita
            {
                Code = code,
                Nivel = _db.Stats(code).Level,
                MinTuner = 0, MaxTuner = 0,
                MinNaoTuner = 1, MaxNaoTuner = 1,
                Exige = new[] { c1, c2 },
            };
            return r.Nivel > 0 ? r : null;
        }

        uint CodigoDoFiltro(string filtro)
        {
            var m = Regex.Match(filtro, @"Card\.IsCode\s*,\s*([A-Za-z0-9_]+)\s*\)");
            if (!m.Success) return 0;
            long v = _db.ValorLua(m.Groups[1].Value);
            return v > 0 ? (uint)v : 0;
        }

        readonly Dictionary<(uint, uint), bool> _podeSer = new();

        /// <summary>
        /// **Este corpo pode ser material desta Sincro?** O `EFFECT_CANNOT_BE_SYNCHRO_MATERIAL`
        /// do Lua dele, nas duas formas do pool — as que LIBERAM um tipo de Sincro:
        ///
        ///   `return not c:IsSetCard(SET_MAJESTIC)` → só Sincro do arquétipo
        ///     (Majestic Dragon: só o Majestic Star Dragon);
        ///   `return not c:ListsArchetypeAsMaterial(SET_SYNCHRON)` → só Sincro cujo
        ///     `s.material_setcode` cita o arquétipo (Quickdraw Synchron: só as
        ///     "Junk"/"Warrior" do Yusei — nunca o Stardust Dragon).
        ///
        /// Sem isso o plano contava o Majestic Dragon como o Tuner do Stardust, e o
        /// motor — que sabe a regra — nunca oferecia a Sincro: a Invocação-Normal
        /// que "abria" o plano era um corpo de 0 de ATK jogado fora. Restrição em
        /// outra forma = não pode (o erro barato: um corpo a menos no plano).
        /// </summary>
        internal bool PodeSerMaterial(uint material, uint sincro)
        {
            if (_podeSer.TryGetValue((material, sincro), out bool hit)) return hit;
            string lua = _db.Lua(material);
            bool r = true;
            if (lua.Contains("EFFECT_CANNOT_BE_SYNCHRO_MATERIAL"))
            {
                r = false;
                var m = Regex.Match(lua, @"return\s+not\s+c:(IsSetCard|ListsArchetypeAsMaterial)\(\s*([A-Za-z0-9_]+)\s*\)");
                long arq = m.Success ? _db.ValorLua(m.Groups[2].Value) : -1;
                if (arq > 0 && m.Groups[1].Value == "IsSetCard")
                    r = DatabaseManager.CasaArquetipo(arq, _db.Arquetipos(sincro));
                else if (arq > 0)
                {
                    var ms = Regex.Match(_db.Lua(sincro), @"material_setcode\s*=\s*\{?([^}\r\n]*)");
                    if (ms.Success)
                        foreach (var t in ms.Groups[1].Value.Split(','))
                        {
                            long v = _db.ValorLua(t.Trim());
                            if (v > 0 && DatabaseManager.CasaArquetipo(arq, new[] { (ushort)v })) { r = true; break; }
                        }
                }
            }
            return _podeSer[(material, sincro)] = r;
        }

        /// <summary>Os argumentos de uma chamada, separados nas vírgulas do nível de fora.</summary>
        internal static List<string> Argumentos(string s, int inicio)
        {
            var args = new List<string>();
            int prof = 0, ini = inicio;
            for (int i = inicio; i < s.Length; i++)
            {
                char ch = s[i];
                if (ch == '(' || ch == '{') prof++;
                else if (ch == ')' || ch == '}')
                {
                    if (prof == 0) { args.Add(s.Substring(ini, i - ini)); return args; }
                    prof--;
                }
                else if (ch == ',' && prof == 0) { args.Add(s.Substring(ini, i - ini)); ini = i + 1; }
            }
            return args;
        }

        static int Num(string s, int padrao) => int.TryParse(s.Trim(), out int n) ? n : padrao;

        readonly Dictionary<(uint, uint), int[]> _niveis = new();

        /// <summary>
        /// **Os Níveis que este material pode valer** na Sincro `sincro`, lidos do
        /// `EFFECT_SYNCHRO_LEVEL` dele. As duas formas do pool:
        ///
        ///   `return 2*65536+lv`   → vale o Nível dele OU 2 (Tuningware);
        ///   `return lv-2`         → vale 2 a menos, salvo para a Sincro do
        ///                           `IsCode(x) then return lv` (Road Synchron,
        ///                           que vale cheio só para o Road Warrior).
        ///
        /// Sem a linha, o Nível impresso.
        /// </summary>
        internal int[] NiveisDoMaterial(uint code, uint sincro)
        {
            if (_niveis.TryGetValue((code, sincro), out var hit)) return hit;
            int lv = _db.Stats(code).Level;
            int[] r = new[] { lv };
            string lua = _db.Lua(code);
            if (lua.Contains("EFFECT_SYNCHRO_LEVEL"))
            {
                var dobro = Regex.Match(lua, @"return\s+(\d+)\s*\*\s*65536\s*\+\s*lv\b");
                var menos = Regex.Match(lua, @"return\s+lv\s*-\s*(\d+)");
                if (dobro.Success)
                {
                    int alt = int.Parse(dobro.Groups[1].Value);
                    if (alt != lv && alt > 0) r = new[] { lv, alt };
                }
                else if (menos.Success)
                {
                    var exc = Regex.Match(lua, @"IsCode\((\d+)\)\s*then\s*return\s+lv\b");
                    bool cheio = exc.Success && uint.TryParse(exc.Groups[1].Value, out uint x) && x == sincro;
                    int alt = lv - int.Parse(menos.Groups[1].Value);
                    if (!cheio && alt >= 1) r = new[] { alt };
                }
            }
            return _niveis[(code, sincro)] = r;
        }

        /// <summary>
        /// **Dá para fazer esta Sincro com estes corpos?** Devolve os índices do
        /// conjunto de MENOR custo, ou null. Força bruta sobre subconjuntos — o
        /// campo tem no máximo cinco monstros mais os que o plano põe, então são
        /// poucas centenas de combinações.
        /// </summary>
        internal List<int> Combina(Receita r, IReadOnlyList<Corpo> corpos, uint sincro)
        {
            if (r == null) return null;
            int n = Math.Min(corpos.Count, 10);
            List<int> melhor = null;
            int custoMelhor = int.MaxValue;
            var idx = new List<int>();
            var exigidos = new bool[r.Exige.Length];
            for (int mask = 1; mask < (1 << n); mask++)
            {
                idx.Clear();
                int tun = 0, nt = 0;
                bool ok = true;
                Array.Clear(exigidos);
                for (int i = 0; i < n && ok; i++)
                {
                    if (((mask >> i) & 1) == 0) continue;
                    var c = corpos[i];
                    if (!PodeSerMaterial(c.Code, sincro)) { ok = false; break; }
                    // Material por NOME (Majestic): ocupa o lugar dele, fora da
                    // contagem — o primeiro de cada nome; uma segunda cópia é
                    // corpo comum e cai na contagem abaixo.
                    int k = Array.IndexOf(r.Exige, c.Code);
                    if (k >= 0 && !exigidos[k])
                    {
                        exigidos[k] = true;
                        idx.Add(i);
                        continue;
                    }
                    if (c.Tuner)
                    {
                        if (r.TunerDeNome.Count > 0 && !r.TunerDeNome.Contains(c.Code)) ok = false;
                        tun++;
                    }
                    else
                    {
                        if (r.NaoTunerSoSincro && !c.Sincro) ok = false;
                        nt++;
                    }
                    idx.Add(i);
                }
                if (!ok || tun < r.MinTuner || tun > r.MaxTuner
                        || nt < r.MinNaoTuner || nt > r.MaxNaoTuner) continue;
                if (Array.IndexOf(exigidos, false) >= 0) continue;
                if (!Soma(idx, 0, 0, corpos, r.Nivel, sincro)) continue;
                int custo = idx.Sum(i => corpos[i].Custo);
                if (custo < custoMelhor) { custoMelhor = custo; melhor = new List<int>(idx); }
            }
            return melhor;
        }

        bool Soma(List<int> idx, int k, int acc, IReadOnlyList<Corpo> corpos, int alvo, uint sincro)
        {
            if (k == idx.Count) return acc == alvo;
            foreach (int lv in NiveisDoMaterial(corpos[idx[k]].Code, sincro))
                if (acc + lv <= alvo && Soma(idx, k + 1, acc + lv, corpos, alvo, sincro)) return true;
            return false;
        }

        /// <summary>
        /// A melhor Sincro que estes corpos fazem (valor, plano). Só conta a que
        /// vale mais que o maior material que ela consome — trocar dois corpos
        /// por um menor é perder. (0, null) = nenhuma.
        /// </summary>
        internal (int valor, Plano plano) Avaliar(IReadOnlyList<Corpo> corpos, int me)
        {
            int vMelhor = 0;
            Plano melhor = null;
            foreach (uint s in ExtraDisponivel(me))
            {
                var usados = Combina(ReceitaDe(s), corpos, s);
                if (usados == null) continue;
                int v = ValorDaSincro(s, me);
                if (v <= usados.Max(i => corpos[i].Atk)) continue;
                if (v > vMelhor)
                {
                    vMelhor = v;
                    melhor = new Plano { Sincro = s, Indices = usados,
                                         Materiais = usados.Select(i => corpos[i].Code).ToList() };
                }
            }
            return (vMelhor, melhor);
        }

        /// <summary>
        /// O Extra de construção menos as Sincros que já saíram dele (em campo ou
        /// no cemitério). Sem isso o plano contaria com uma terceira cópia de uma
        /// carta de que o deck tem duas.
        /// </summary>
        internal IEnumerable<uint> ExtraDisponivel(int me)
        {
            var usadas = _campoDe(me).Select(m => m.code).Concat(_cemiterioDe(me))
                                    .GroupBy(c => c).ToDictionary(g => g.Key, g => g.Count());
            return _extraDe(me).GroupBy(c => c)
                               .Where(g => g.Count() > (usadas.TryGetValue(g.Key, out int u) ? u : 0))
                               .Select(g => g.Key);
        }

        /// <summary>
        /// **O valor de pôr ESTE corpo em campo**: a melhor Sincro que se abre com
        /// ele. Pela Invocação-Normal conta também o que o gatilho dele traz do
        /// cemitério (o Junk Synchron revive um Nível ≤ 2 — lido do filtro do Lua,
        /// o mesmo leitor do Foolish Burial), testando cada alvo possível.
        /// </summary>
        internal (int valor, Plano plano) ValorSeEntrar(uint code, List<Corpo> campo, int me, bool invocacaoNormal)
        {
            int livres = ZONAS_DE_MONSTRO - _campoDe(me).Count;
            if (livres <= 0) return (0, null);
            var st = _db.Stats(code);
            var base_ = new List<Corpo>(campo) { CorpoDe(code, st.AtkValue) };
            // Se ele está saindo do cemitério, não pode contar de novo lá dentro
            // (o Quillbolt seria "o revivido" e "o que volta sozinho" ao mesmo tempo).
            var gy = _cemiterioDe(me).ToList();
            gy.Remove(code);
            var melhor = Avaliar(ComOQueVoltaSozinho(base_, gy, me, livres - 1), me);

            var revive = invocacaoNormal ? GatilhoRevive(code) : null;
            if (revive != null && livres >= 2)
            {
                foreach (uint g in gy.Distinct())
                {
                    if (!_db.VoltaDoCemiterio(g) || !revive.Alcanca(_db.Stats(g))) continue;
                    var com = new List<Corpo>(base_) { CorpoDe(g, _db.Stats(g).AtkValue) };
                    var resto = new List<uint>(gy);
                    resto.Remove(g);
                    var r = Avaliar(ComOQueVoltaSozinho(com, resto, me, livres - 2), me);
                    if (r.valor > melhor.valor) melhor = r;
                }
            }
            return melhor;
        }

        /// <summary>
        /// Os corpos + o que volta SOZINHO do cemitério para o lado deles: o
        /// monstro com efeito de ignição que se Invoca do cemitério (Quillbolt
        /// Hedgehog), exigindo — se o Lua dele pedir — um Tuner em campo.
        /// </summary>
        List<Corpo> ComOQueVoltaSozinho(List<Corpo> corpos, IReadOnlyList<uint> gy, int me, int livres = -1)
        {
            if (livres < 0) livres = ZONAS_DE_MONSTRO - _campoDe(me).Count;
            var r = new List<Corpo>(corpos);
            bool temTuner = corpos.Any(c => c.Tuner);
            foreach (uint g in gy)
            {
                if (livres <= 0) break;
                var (volta, exigeTuner) = VoltaSozinho(g);
                if (!volta || (exigeTuner && !temTuner)) continue;
                r.Add(CorpoDe(g, _db.Stats(g).AtkValue, saiBanido: true));
                livres--;
            }
            return r;
        }

        /// <summary>
        /// **O valor de uma Sincro em campo.** O ATK, mais o que o efeito dela
        /// faz, lido do `Perfil` (remoção, corpo a mais, negação), e um bônus se
        /// ela vence o maior monstro dele — escolher entre duas Sincros é,
        /// antes de tudo, escolher a que ganha a batalha da mesa de hoje.
        /// </summary>
        internal int ValorDaSincro(uint code, int me)
        {
            var st = _db.Stats(code);
            var pf = _db.Perfil(code);
            int v = st.AtkValue;
            bool eleTemCampo = _campoDe(1 - me).Count > 0;
            if ((pf.DestroiMonstro || pf.DestroiSt) && eleTemCampo) v += 500;
            if (pf.InvocaEspecial) v += 300;
            if (_db.Lua(code).Contains("NegateActivation")) v += 200;
            int maiorDele = MaiorAtkDele(me);
            if (maiorDele > 0 && st.AtkValue > maiorDele) v += 400;
            return v;
        }

        int MaiorAtkDele(int me) =>
            _campoDe(1 - me).Where(m => (m.pos & POS_FACEUP) != 0)
                            .Select(m => _statsEmCampo(1 - me, m.seq)?.atk ?? _db.Stats(m.code).AtkValue)
                            .DefaultIfEmpty(0).Max();

        /// <summary>Quantas receitas do meu Extra aceitam este Tuner.</summary>
        int ReceitasQueAceitam(uint tuner, int me) =>
            ExtraDisponivel(me).Select(ReceitaDe)
                               .Count(r => r != null && (r.TunerDeNome.Count == 0 || r.TunerDeNome.Contains(tuner)));

        // =================================================================
        // Leituras de carta (Lua), sem id nenhum
        // =================================================================

        internal List<Corpo> CorposEmCampo(int me) =>
            _campoDe(me).Where(m => (m.pos & POS_FACEUP) != 0)
                        .Select(m => CorpoEmCampo(me, m.code, m.seq))
                        .ToList();

        Corpo CorpoEmCampo(int me, uint code, int seq)
        {
            int atk = (seq >= 0 ? _statsEmCampo(me, seq)?.atk : null) ?? _db.Stats(code).AtkValue;
            return CorpoDe(code, atk);
        }

        Corpo CorpoDe(uint code, int atk, bool saiBanido = false)
        {
            var st = _db.Stats(code);
            bool tuner = (st.Type & TYPE_TUNER) != 0, sincro = (st.Type & TYPE_SYNCHRO) != 0;
            return new Corpo(code, tuner, sincro, atk, Custo(code, atk, saiBanido));
        }

        /// <summary>
        /// **Quanto custa gastar este corpo como material.** O ATK de agora;
        /// zero para Token; menos quando virar material RENDE (o gatilho
        /// `EVENT_BE_MATERIAL`: Doppelwarrior deixa dois Tokens, Tuningware compra)
        /// ou quando ele sai banido de qualquer jeito (Quillbolt); e bem mais para
        /// uma Sincro, que só deve virar material de outra quando a receita pede.
        /// </summary>
        int Custo(uint code, int atk, bool saiBanido)
        {
            var st = _db.Stats(code);
            if ((st.Type & TYPE_TOKEN) != 0) return 0;
            string lua = _db.Lua(code);
            int c = atk;
            if (lua.Contains("EVENT_BE_MATERIAL")) c -= 400;
            if (saiBanido || lua.Contains("EFFECT_LEAVE_FIELD_REDIRECT")) c -= 200;
            if ((st.Type & TYPE_SYNCHRO) != 0) c += 1000;
            return c;
        }

        int CustoDoMaterial(uint code, byte location, int seq, int me)
        {
            if (code == 0) return int.MaxValue;
            int atk = (location == LOC_MZONE ? _statsEmCampo(me, seq)?.atk : null) ?? _db.Stats(code).AtkValue;
            return Custo(code, atk, false);
        }

        readonly Dictionary<uint, (bool, bool)> _voltaSozinho = new();

        /// <summary>
        /// O monstro se Invoca SOZINHO do cemitério por um efeito de IGNIÇÃO
        /// (`SetRange(LOCATION_GRAVE)` + `Duel.SpecialSummon(c` / `e:GetHandler()`),
        /// e se isso exige um Tuner em campo (`TYPE_TUNER` no script).
        /// </summary>
        internal (bool volta, bool exigeTuner) VoltaSozinho(uint code)
        {
            if (_voltaSozinho.TryGetValue(code, out var hit)) return hit;
            string lua = _db.Lua(code);
            bool volta = _db.Stats(code).IsMonster
                      && lua.Contains("SetRange(LOCATION_GRAVE)")
                      && lua.Contains("EFFECT_TYPE_IGNITION")
                      && Regex.IsMatch(lua, @"Duel\.SpecialSummon\(\s*(c|e:GetHandler\(\))\s*,");
            bool exige = volta && lua.Contains("TYPE_TUNER");
            return _voltaSozinho[code] = (volta, exige);
        }

        /// <summary>
        /// O gatilho de Invocação-NORMAL deste monstro revive alguém do cemitério?
        /// Devolve a exigência (o filtro do Lua), ou null. "Normal" porque é
        /// `EVENT_SUMMON_SUCCESS`: invocado por efeito, o Junk Synchron não
        /// revive ninguém.
        /// </summary>
        internal DatabaseManager.ExigenciaDeReanimacao GatilhoRevive(uint code)
        {
            string lua = _db.Lua(code);
            if (!lua.Contains("EVENT_SUMMON_SUCCESS") || !_db.Perfil(code).ReanimaDoCemiterio) return null;
            var ex = _db.ExigenciaDaReanimacao(code);
            return ex.Legivel ? ex : null;
        }

        /// <summary>
        /// O efeito OFERECIDO deste monstro em campo põe corpo em campo? Pela
        /// descrição (`code << 20 | índice`) acha-se o bloco do efeito no Lua —
        /// do `aux.Stringid(id,índice)` até o `RegisterEffect` — e pergunta-se se
        /// ELE tem `CATEGORY_SPECIAL_SUMMON`. Sem descrição, não arrisca.
        /// </summary>
        internal bool EfeitoInvoca(uint code, ulong desc)
        {
            if (desc == 0 || (uint)(desc >> 20) != code) return false;
            int indice = (int)(desc & 0xfffff);
            string lua = _db.Lua(code);
            var m = Regex.Match(lua, @"aux\.Stringid\(\s*id\s*,\s*" + indice + @"\s*\)");
            if (!m.Success) return false;
            int ini = lua.LastIndexOf("Effect.CreateEffect", m.Index, StringComparison.Ordinal);
            int fim = lua.IndexOf("RegisterEffect", m.Index, StringComparison.Ordinal);
            if (ini < 0 || fim < 0) return false;
            string bloco = lua.Substring(ini, fim - ini);
            return bloco.Contains("CATEGORY_SPECIAL_SUMMON") && bloco.Contains("EFFECT_TYPE_IGNITION");
        }

        string Nome(uint code) => _db.Nome(code);
    }
}

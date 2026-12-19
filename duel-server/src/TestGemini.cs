using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// O monstro GEMINI (Gêmeo) — `--test-gemini`.
    ///
    /// O relato (19/12/2026): *"dei special do Darkstorm Dragon no campo e não
    /// consegui fazer a normal dele"*. O motor sempre ofereceu: o Gemini em campo
    /// vem na MESMA lista `summonable` da mão, só que com `location = 0x04`. Quem
    /// não tinha onde desenhar era a tela, que procurava essa lista só na mão
    /// (`ofertas.test.mjs` guarda a metade dela). Aqui se mede o que o MOTOR manda,
    /// pelo caminho do jogador (`Respond`):
    ///
    ///   - invocado por Especial, o Gemini é oferecido em `summonable` no mesmo
    ///     turno, com `location 0x04` — e ainda SEM o efeito em `activatable`;
    ///   - a segunda invocação não pede tributo (é nível 8) nem zona, gasta a
    ///     Invocação-Normal do turno e libera o efeito;
    ///   - o efeito resolve: destrói todas as Magias/Armadilhas;
    ///   - CONTROLE: quem já gastou a Normal não recebe a oferta naquele turno, e
    ///     recebe no seguinte.
    /// </summary>
    public static class TestGemini
    {
        const uint DARKSTORM = 57662975;  // Darkstorm Dragon — Gemini Nv8
        const uint FOOLISH = 81439173;    // Foolish Burial — o põe no Cemitério
        const uint REBORN = 83764718;     // Monster Reborn — a Invocação-Especial
        const uint DOOR = 30606547;       // The Dark Door — Magia Contínua (o custo)
        const uint JAR = 83968380;        // Jar of Greed — baixada, para ser destruída
        const uint OX = 5053103;          // Battle Ox — a Normal que concorre

        const byte MAO = 0x02, MZONE = 0x04, SZONE = 0x08, CEMITERIO = 0x10;

        static int _pass, _fail;

        static void Check(string oque, bool ok, string detalhe = "")
        {
            if (ok) { Log.Info($"  OK    {oque}"); _pass++; }
            else { Log.Err($"  FALHA {oque} {detalhe}"); _fail++; }
        }

        /// <summary>O duelo parado num idle meu, com o que aconteceu até ele.</summary>
        sealed class Mesa : IDisposable
        {
            public InteractiveDuel Duel;
            public InteractiveDuel.Question Q;
            public List<string> Perguntas = new();          // o que o motor perguntou no caminho
            public List<(uint code, int de, int para)> Moves = new();
            public string Fim;
            public void Dispose() => Duel.Dispose();

            public bool Oferece(List<InteractiveDuel.Act> l, uint code, byte loc) =>
                l.Any(a => a.code == code && a.location == loc);

            public void Fazer(string acao, List<InteractiveDuel.Act> lista, uint code, byte loc)
            {
                if (Fim != null) return;
                int i = lista.FindIndex(a => a.code == code && a.location == loc);
                if (i < 0) { Fim = $"'{acao}' de {code}@0x{loc:x} nao foi oferecido"; return; }
                AteOIdle(Duel.Respond(acao, lista[i].index));
            }

            public void PassarATeOMeuTurno() { if (Fim == null) AteOIdle(Duel.Respond("endturn", 0)); }

            public void AteOIdle(InteractiveDuel.Result r)
            {
                Perguntas.Clear(); Moves.Clear();
                for (int guard = 0; guard < 200; guard++)
                {
                    foreach (var e in r.events)
                        if (Val(e, "type") as string == "move")
                            Moves.Add((Convert.ToUInt32(Val(e, "code")), Convert.ToInt32(Val(e, "fromLoc")),
                                       Convert.ToInt32(Val(e, "loc"))));
                    if (r.ended) { Fim = "o duelo acabou"; return; }
                    var q = r.question;
                    if (q == null) { Fim = "o motor parou sem pergunta"; return; }
                    if (q.kind == "idle" && q.player == 0) { Q = q; return; }
                    if (q.player == 0) Perguntas.Add(q.kind);
                    r = Padrao(Duel, q);
                }
                Fim = "o arnes do teste deu 200 voltas";
            }
        }

        static Mesa Montar(string sa)
        {
            // A única cópia do Darkstorm mora no deck: o Foolish Burial a enterra e
            // o Monster Reborn a traz.
            var mao = new[] { FOOLISH, REBORN, DOOR, JAR, OX };
            var deck = new List<uint>(mao) { DARKSTORM };
            while (deck.Count < 40) deck.Add(OX);
            var m = new Mesa
            {
                Duel = new InteractiveDuel(sa, deck.ToArray(), 7, 0x1000000UL, npc: false,
                                           npcDeck: Enumerable.Repeat(OX, 40).ToArray(), maoInicial: mao),
            };
            m.AteOIdle(m.Duel.Advance());
            return m;
        }

        /// <summary>Foolish Burial no Darkstorm e Monster Reborn nele.</summary>
        static void PorEmCampo(Mesa m)
        {
            m.Fazer("activate", m.Q.activatable, FOOLISH, MAO);
            m.Fazer("activate", m.Q.activatable, REBORN, MAO);
        }

        static string Lista(List<InteractiveDuel.Act> l) =>
            "(" + string.Join(" | ", l.Select(a => $"{a.code}@0x{a.location:x}")) + ")";

        public static int Run(string sa)
        {
            Log.Info("=== o relato: Invocacao-Especial e, no mesmo turno, a segunda Normal ===\n");
            using (var m = Montar(sa))
            {
                m.Fazer("activate", m.Q.activatable, DOOR, MAO);
                m.Fazer("setspell", m.Q.settableST, JAR, MAO);
                PorEmCampo(m);
                Check("o Darkstorm entrou por Invocacao-Especial", m.Fim == null
                      && m.Moves.Any(x => x.code == DARKSTORM && x.para == MZONE), $"({m.Fim})");
                if (m.Fim != null) return Fechar();

                Check("o motor o oferece em `summonable`, no CAMPO (location 0x04)",
                      m.Oferece(m.Q.summonable, DARKSTORM, MZONE), Lista(m.Q.summonable));
                Check("e o efeito AINDA nao: em campo ele e' um monstro Normal",
                      !m.Oferece(m.Q.activatable, DARKSTORM, MZONE), Lista(m.Q.activatable));
                Check("a Normal do turno ainda esta' de pe' (o Battle Ox da mao)",
                      m.Oferece(m.Q.summonable, OX, MAO), Lista(m.Q.summonable));

                m.Fazer("summon", m.Q.summonable, DARKSTORM, MZONE);
                Check("a segunda invocacao passou", m.Fim == null, $"({m.Fim})");
                if (m.Fim != null) return Fechar();
                Check("sem tributo e sem escolher zona", m.Perguntas.All(p => p == "chain"),
                      $"({string.Join(",", m.Perguntas)})");
                Check("e sem a carta sair do lugar", m.Moves.Count == 0, $"({m.Moves.Count} moves)");
                Check("gastou a Normal do turno: o Battle Ox saiu da lista",
                      !m.Oferece(m.Q.summonable, OX, MAO), Lista(m.Q.summonable));
                Check("nao se oferece uma terceira vez", !m.Oferece(m.Q.summonable, DARKSTORM, MZONE));
                Check("e o EFEITO apareceu em `activatable`", m.Oferece(m.Q.activatable, DARKSTORM, MZONE),
                      Lista(m.Q.activatable));

                m.Fazer("activate", m.Q.activatable, DARKSTORM, MZONE);
                Check("o efeito resolveu: a Dark Door foi de custo",
                      m.Fim == null && m.Moves.Any(x => x.code == DOOR && x.de == SZONE && x.para == CEMITERIO), $"({m.Fim})");
                Check("e a Jar of Greed baixada foi destruida",
                      m.Moves.Any(x => x.code == JAR && x.de == SZONE && x.para == CEMITERIO));
                Check("uma vez por turno: nao se oferece de novo",
                      m.Fim == null && !m.Oferece(m.Q.activatable, DARKSTORM, MZONE));
            }

            Log.Info("\n=== CONTROLE: a Normal do turno ja' foi gasta ===\n");
            using (var m = Montar(sa))
            {
                m.Fazer("summon", m.Q.summonable, OX, MAO);
                PorEmCampo(m);
                Check("o Battle Ox tomou a Normal e o Darkstorm entrou depois", m.Fim == null, $"({m.Fim})");
                if (m.Fim != null) return Fechar();
                Check("neste turno ele NAO e' oferecido", !m.Oferece(m.Q.summonable, DARKSTORM, MZONE),
                      Lista(m.Q.summonable));
                m.PassarATeOMeuTurno();
                Check("no meu turno seguinte, e'", m.Fim == null && m.Oferece(m.Q.summonable, DARKSTORM, MZONE),
                      $"({m.Fim})");
            }
            return Fechar();
        }

        static int Fechar()
        {
            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        static InteractiveDuel.Result Padrao(InteractiveDuel duel, InteractiveDuel.Question q)
        {
            switch (q.kind)
            {
                case "place": return duel.Respond("place", q.zones.Count > 0 ? q.zones[0] : 0);
                case "position": return duel.Respond("position", 0x1);
                case "yesno": return duel.Respond("yesno", 0);
                case "option": return duel.Respond("option", 0);
                case "battle": return duel.Respond("endbattle", 0);
                case "chain": return duel.Respond("chain", -1);
                case "selectcard":
                case "selecttribute":
                case "selectsum":
                    // O Darkstorm primeiro (o alvo do Foolish e do Reborn).
                    return duel.Respond("select", 0,
                        q.choices.OrderByDescending(c => c.code == DARKSTORM)
                                 .Take(Math.Max(1, q.selMin)).Select(c => c.index).ToList());
                case "selectunselect":
                    return q.canFinish && q.choices.Count == 0
                        ? duel.Respond("finishselect", 0)
                        : duel.Respond("pick", q.choices[0].index);
                default: return duel.Respond("endturn", 0);
            }
        }

        /// <summary>Os eventos são objetos ANÔNIMOS (o mesmo JSON que vai para o front).</summary>
        static object Val(object e, string nome) => e?.GetType().GetProperty(nome)?.GetValue(e);
    }
}

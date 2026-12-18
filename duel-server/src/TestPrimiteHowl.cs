using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// A PRIMITE HOWL — `--test-primite-howl`.
    ///
    /// O relato (18/12/2026): um jogador ativou a Primite Howl do próprio deck na
    /// arena e a tela mostrou "ação não suportada (msg 142)". A carta chama, na
    /// ATIVAÇÃO, `Duel.AnnounceCard(tp,{TYPE_NORMAL,OPCODE_ISTYPE})` — "declare o
    /// nome de 1 Monstro Normal" → MSG_ANNOUNCE_CARD (142), sem tradução. O duelo
    /// parou ali e acabou abandonado.
    ///
    /// O que se prova, pelo caminho do JOGADOR (`Respond`, o de `web/duel.html`):
    ///
    ///   - a pergunta chega (o layout de 8 bytes por item do filtro bateu) com o
    ///     filtro do script, dizendo QUEM pergunta;
    ///   - as cartas declaráveis são Monstros Normais: o Battle Ox está, a própria
    ///     Primite Howl (Armadilha) e um monstro de Efeito não, nem uma arte
    ///     alternativa (o `alias`);
    ///   - declarar um monstro de Efeito, ou um código que não existe, é RECUSADO e
    ///     a mesma pergunta volta (o motor recusaria com RETRY);
    ///   - declarar o Battle Ox, sem monstro no campo, oferece invocar um do deck,
    ///     e ele chega ao campo.
    ///
    /// O par CONTROLE: a mesma seed declarando o Dark Magician (Normal, mas fora do
    /// deck) não invoca nada. Sem ele, "o Ox chegou ao campo" podia ser o motor
    /// ignorando o código declarado. E a resposta do NPC: a carta da própria
    /// decklist que o filtro aceita, passando pela mesma trava da tela.
    /// </summary>
    public static class TestPrimiteHowl
    {
        const uint HOWL = 41488249;          // Primite Howl — Armadilha Normal
        const uint OX = 5053103;             // Battle Ox — Normal Nv4, enche os decks
        const uint DARK_MAGICIAN = 46986414; // Normal, fora do deck (o controle)
        const uint DM_ARTE_ALT = 36996508;   // Dark Magician com alias: arte alternativa
        const uint CHANGER = 20127343;       // Genex Ally Changer — monstro de EFEITO

        const byte LOC_DECK = 0x01, LOC_MZONE = 0x04, LOC_SZONE = 0x08;
        const ulong TYPE_NORMAL = 0x10;

        static int _pass, _fail;

        static void Check(string oque, bool ok, string detalhe = "")
        {
            if (ok) { Log.Info($"  OK    {oque}"); _pass++; }
            else { Log.Err($"  FALHA {oque} {detalhe}"); _fail++; }
        }

        sealed class Saida
        {
            public ulong seed;
            public bool montou;                  // a mão tinha uma Primite Howl
            public List<ulong> filtro;           // o filtro que a pergunta trouxe
            public List<uint> declaraveis;       // o que se podia declarar
            public uint quem;                    // quem pergunta (askCode)
            public bool efeitoRecusado;          // declarar o Changer (Efeito)
            public bool inexistenteRecusado;     // declarar um código que não existe
            public bool ofereceuInvocar;         // o "invocar 1 do deck?" veio
            public bool oxNoCampo;               // um Battle Ox saiu do deck para o campo
            public readonly HashSet<string> kinds = new();
            public string fim;                   // null = o duelo seguiu
        }

        public static int Run(string sa)
        {
            Log.Info("=== Primite Howl: declarar o Battle Ox ===\n");

            // Procura um embaralhamento que dê a Howl na mão. Fixar uma seed daria um
            // teste que passa hoje e acusa amanhã por sorte do baralho.
            Saida ox = null;
            for (ulong seed = 1; seed <= 80 && ox == null; seed++)
            {
                var t = Rodar(sa, OX, seed);
                if (t.montou) ox = t;
            }
            if (ox == null)
            {
                Check("montar a mao (uma Primite Howl) em 80 embaralhamentos", false);
                return Fim();
            }
            Log.Info($"  seed {ox.seed}");

            Check("o duelo NAO morreu no meio (sem [guard], sem 'unsupported')",
                  ox.fim == null && !ox.kinds.Contains("unsupported"),
                  $"(fim: {ox.fim ?? "-"}; perguntas vistas: {string.Join(",", ox.kinds)})");
            Check("a pergunta da carta chegou (MSG_ANNOUNCE_CARD traduzida)", ox.declaraveis != null);
            Check("com o filtro do script: {TYPE_NORMAL, OPCODE_ISTYPE}",
                  ox.filtro != null && ox.filtro.SequenceEqual(new[] { TYPE_NORMAL, DeclararCarta.OPCODE_ISTYPE }),
                  $"(veio [{(ox.filtro == null ? "" : string.Join(",", ox.filtro.Select(v => $"0x{v:x}")))}])");
            Check("e diz QUEM pergunta: a Primite Howl, que esta' sendo ATIVADA",
                  ox.quem == HOWL, $"(veio {ox.quem})");
            if (ox.declaraveis != null)
            {
                Log.Info($"  {ox.declaraveis.Count} cartas declaraveis");
                Check("o Battle Ox (Normal) esta' entre as declaraveis", ox.declaraveis.Contains(OX));
                Check("o Dark Magician (Normal) tambem", ox.declaraveis.Contains(DARK_MAGICIAN));
                Check("a Primite Howl (Armadilha) NAO esta'", !ox.declaraveis.Contains(HOWL));
                Check("o Genex Ally Changer (Efeito) NAO esta'", !ox.declaraveis.Contains(CHANGER));
                Check("a arte alternativa do Dark Magician (alias) NAO esta'", !ox.declaraveis.Contains(DM_ARTE_ALT));
                Check("sao centenas, nao a base inteira (o filtro foi aplicado)",
                      ox.declaraveis.Count > 300 && ox.declaraveis.Count < 2000, $"(veio {ox.declaraveis.Count})");
            }
            Check("declarar o Changer (Efeito) e' RECUSADO e a mesma pergunta volta", ox.efeitoRecusado);
            Check("declarar um codigo que nao existe e' RECUSADO", ox.inexistenteRecusado);
            Check("declarado o Ox, sem monstro no campo, a carta OFERECE invocar um do deck", ox.ofereceuInvocar);
            Check("e o Battle Ox sai do deck para o campo", ox.oxNoCampo);

            Log.Info("\n=== par CONTROLE: a mesma seed, declarando o Dark Magician (fora do deck) ===\n");
            var dm = Rodar(sa, DARK_MAGICIAN, ox.seed);
            Check("a mesma mao foi montada", dm.montou);
            Check("o duelo NAO morreu no meio", dm.fim == null && !dm.kinds.Contains("unsupported"),
                  $"(fim: {dm.fim ?? "-"})");
            Check("declarar o Dark Magician NAO oferece invocar nada — quem decide e' o codigo mandado",
                  !dm.ofereceuInvocar && !dm.oxNoCampo);

            Log.Info("\n=== a resposta do NPC ===\n");
            Npc(sa);

            return Fim();
        }

        static int Fim()
        {
            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        /// <summary>
        /// Nenhum deck de NPC tem hoje uma carta que declara, então nenhum duelo de
        /// NPC chega a esta pergunta. O que se prova é que a resposta dele sai da
        /// própria decklist quando dá, e que a trava recusa o que o core recusaria.
        /// </summary>
        static void Npc(string sa)
        {
            using var db = new DatabaseManager(sa);
            var normais = db.Declaraveis(new[] { TYPE_NORMAL, DeclararCarta.OPCODE_ISTYPE });
            var q = new InteractiveDuel.Question
            {
                kind = "announcecard", player = 1, askCode = HOWL, declaraveis = normais,
            };

            var comOx = new NpcBrain(db, _ => new List<uint>(), _ => { },
                                     listaDoDeckOf: _ => new List<uint> { HOWL, CHANGER, OX });
            uint c1 = comOx.DecideCard(q, 1);
            Check("com um Normal no deck, o NPC declara ele (o Battle Ox)", c1 == OX, $"(veio {c1})");

            var semNormal = new NpcBrain(db, _ => new List<uint>(), _ => { },
                                         listaDoDeckOf: _ => new List<uint> { HOWL, CHANGER });
            uint c2 = semNormal.DecideCard(q, 1);
            Check("sem Normal no deck, declara uma que o filtro aceita",
                  InteractiveDuel.CartaDeclaravel((int)c2, q), $"(veio {c2})");

            Check("CONTROLE da trava: um monstro de Efeito e' recusado",
                  !InteractiveDuel.CartaDeclaravel((int)CHANGER, q));
            Check("CONTROLE da trava: codigo zero e' recusado",
                  !InteractiveDuel.CartaDeclaravel(0, q));
        }

        /// <summary>
        /// Um duelo dirigido pelo jogador HUMANO, o mesmo caminho de `duel.html`. O
        /// oponente não joga (`npc: false`): só passa o turno. A Howl é baixada no
        /// turno 1 e ativada no turno 3 (Armadilha espera um turno), sem monstro
        /// nenhum do lado do jogador — a condição para a carta invocar.
        /// </summary>
        static Saida Rodar(string sa, uint declarar, ulong seed)
        {
            var deck = new List<uint>();
            for (int i = 0; i < 12; i++) deck.Add(HOWL);
            for (int i = 0; i < 28; i++) deck.Add(OX);
            var oponente = Enumerable.Repeat(OX, 40).ToArray();

            var s = new Saida { seed = seed };
            using var duel = new InteractiveDuel(sa, deck.ToArray(), seed, 0x1000000UL,
                                                 npc: false, npcDeck: oponente);
            var r = duel.Advance();

            // 0 antes de tudo · 1 Howl baixada · 2 Howl ativada · 3 carta declarada
            int etapa = 0;

            for (int guard = 0; guard < 600; guard++)
            {
                foreach (var e in r.events)
                {
                    string tipo = Val(e, "type") as string;
                    if (tipo == "end") s.fim = (Val(e, "reason") as string) ?? "o duelo acabou";
                    if (tipo == "move" && etapa >= 3 && Val(e, "code") is uint code && code == OX
                        && Val(e, "fromLoc") is byte de && de == LOC_DECK
                        && Val(e, "loc") is byte para && para == LOC_MZONE
                        && Val(e, "controller") is byte dono && dono == 0)
                        s.oxNoCampo = true;
                }
                if (r.ended) { s.fim ??= "o duelo acabou"; return s; }

                var q = r.question;
                if (q == null) { s.fim ??= "o motor parou sem pergunta"; return s; }
                s.kinds.Add(q.kind);

                if (q.kind == "idle" && q.player == 0)
                {
                    if (etapa == 0)
                    {
                        s.montou = duel.MaoDoJogador().Contains(HOWL);
                        if (!s.montou) return s;
                        var set = q.settableST.FirstOrDefault(a => a.code == HOWL);
                        if (set.code == 0) { s.fim = "a Howl nao estava baixavel"; return s; }
                        etapa = 1;
                        r = duel.Respond("setspell", set.index);
                        continue;
                    }
                    if (etapa == 1)
                    {
                        var ef = q.activatable.FirstOrDefault(a => a.code == HOWL && a.location == LOC_SZONE);
                        if (ef.code == 0) { r = duel.Respond("endturn", 0); continue; }   // turno 1: ainda nao
                        Log.Info("  > ativando a Primite Howl");
                        etapa = 2;
                        r = duel.Respond("activate", ef.index);
                        continue;
                    }
                    if (etapa == 2) { s.fim = "voltou ao idle sem a pergunta da carta"; return s; }
                    return s;   // etapa 3: a Howl resolveu e o turno voltou ao jogador
                }

                if (q.kind == "announcecard" && q.player == 0)
                {
                    s.filtro = q.filtro?.ToList();
                    s.declaraveis = q.declaraveis?.ToList();
                    s.quem = q.askCode;
                    s.efeitoRecusado = Recusou(duel.Respond("card", (int)CHANGER), q);
                    s.inexistenteRecusado = Recusou(duel.Respond("card", 1), q);
                    Log.Info($"  > declarando {declarar}");
                    etapa = 3;
                    r = duel.Respond("card", (int)declarar);
                    continue;
                }

                // O "invocar 1 Monstro Normal com o nome declarado?" da resolução.
                if (q.kind == "yesno" && q.player == 0 && etapa == 3)
                {
                    s.ofereceuInvocar = true;
                    r = duel.Respond("yesno", 1);
                    continue;
                }

                r = Padrao(duel, q);
            }
            s.fim ??= "o arnes do teste deu 600 voltas";
            return s;
        }

        /// <summary>Recusada pela trava: a MESMA pergunta volta, com o evento `refused`.</summary>
        static bool Recusou(InteractiveDuel.Result res, InteractiveDuel.Question q) =>
            ReferenceEquals(res.question, q) && res.events.Any(e => Val(e, "type") as string == "refused");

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
                    return duel.Respond("select", 0,
                        q.choices.Take(Math.Max(1, q.selMin)).Select(c => c.index).ToList());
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

using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **O cérebro de Sincro** — `--test-cerebro-sincro`.
    ///
    /// Duas metades, como as outras suítes de cérebro:
    ///
    ///   A. DECISÃO ISOLADA — cada escolha do `CerebroSincro` numa mesa montada à
    ///      mão, com o par CONTROLE que prova que quem decidiu foi o plano (a
    ///      receita, o Nível, o cemitério) e não uma coincidência de ATK. Sem o
    ///      controle, "invocou o Junk Synchron" não provaria nada: ele também
    ///      podia ser só o maior ATK da mão.
    ///   B. DUELO REAL — o deck Junk Warriors do Yusei (a lista publicada em
    ///      09/12/2026) jogando sozinho contra um jogador que só passa o turno.
    ///      É a única parte que prova o encanamento: a receita lida do Lua de
    ///      verdade, o cemitério chegando pelo MSG_MOVE, o seletor incremental
    ///      respondido pelo cérebro novo e não pelo "primeira carta" do host.
    ///
    /// O Extra das mesas da parte A é o do deck real: as receitas que o plano lê
    /// são as do jogo, não uma lista enxugada que esconderia uma Sincro
    /// concorrente.
    /// </summary>
    public static class TestCerebroSincro
    {
        // Main do Yusei
        const uint JUNK_SYNCHRON = 63977008, SPEED_WARRIOR = 9365703, JUNK_SERVANT = 78922939,
                   JUNK_FORWARD = 56410040, DOPPELWARRIOR = 53855409, QUILLBOLT = 23571046,
                   NITRO_SYNCHRON = 96182448, TUNINGWARE = 92676637, ROAD_SYNCHRON = 71971554,
                   RAPID_WARRIOR = 255998, SHIELD_WING = 28859794, SONIC_WARRIOR = 17932494,
                   TUNING = 96363153, URGENT_TUNING = 94634433;
        // Extra do Yusei
        const uint JUNK_WARRIOR = 60800381, SATELLITE = 84664085, ROAD_WARRIOR = 2322421,
                   STARDUST = 44508094, JUNK_BERSERKER = 59771339, LIGHTNING = 87259077;

        const uint BATTLE_OX = 5053103;

        static readonly uint[] YUSEI_MAIN =
        {
            63977008, 63977008, 63977008, 9365703, 9365703, 9365703, 78922939, 78922939,
            56410040, 56410040, 53855409, 53855409, 23571046, 23571046, 96182448, 96182448,
            92676637, 92676637, 34492631, 3121655, 71971554, 255998, 1006081, 56286179,
            95360850, 34257001, 68120130, 17932494, 66288028, 28859794, 38491199, 36472900,
            67270095, 96363153, 96363153, 96363153, 98273947, 98273947, 98273947, 78161960,
            78161960, 92092092, 92092092, 94634433, 94634433, 97077563, 42079445, 98427577,
            24545464, 5609226,
        };
        static readonly uint[] YUSEI_EXTRA =
        {
            60800381, 60800381, 84664085, 2322421, 23693634, 44508094, 18013090, 59771339,
            87259077, 43366227, 46195773, 3429238, 53981499, 44035031, 37993923,
        };

        const byte LOC_DECK = 0x1, LOC_HAND = 0x2, LOC_MZONE = 0x4, LOC_SZONE = 0x8,
                   LOC_GRAVE = 0x10, LOC_EXTRA = 0x40;

        static int _pass, _fail;

        public static int Run(string sa)
        {
            using (var db = new DatabaseManager(sa))
            {
                Log.Info("=== A. leituras: receita da Sincro e Nivel do material ===\n");
                Leituras(db);
                Log.Info("\n=== A. decisoes isoladas (com par controle) ===\n");
                Decisoes(db);
            }
            Log.Info("\n=== B. duelo real: Junk Warriors do Yusei jogando sozinho ===\n");
            DueloReal(sa);

            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        // ------------------------------------------------------------ mesa

        /// <summary>Uma mesa montada à mão: o meu campo (todo com a face para cima),
        /// o meu cemitério e o Extra.</summary>
        sealed class Mesa
        {
            public List<uint> Meu = new(), Dele = new(), Cemiterio = new(), Mao = new();
            public uint[] Extra = YUSEI_EXTRA;
        }

        static CerebroSincro Cerebro(DatabaseManager db, Mesa m)
        {
            IReadOnlyList<(uint code, int pos, int seq)> Campo(int p) =>
                (p == 1 ? m.Meu : m.Dele).Select((c, i) => (c, 0x1, i)).ToList();
            var nucleo = new NpcBrain(db,
                fieldOf: p => p == 1 ? m.Meu : m.Dele,
                log: _ => { },
                handOf: p => p == 1 ? m.Mao : new List<uint>(),
                todoFieldPosOf: Campo);
            return new CerebroSincro(nucleo, db, _ => { },
                campoDe: Campo,
                maoDe: p => p == 1 ? m.Mao : new List<uint>(),
                cemiterioDe: p => p == 1 ? m.Cemiterio : new List<uint>(),
                extraDe: p => p == 1 ? m.Extra : Array.Empty<uint>());
        }

        static InteractiveDuel.Act Act(uint code, int idx, byte loc, ulong desc = 0) =>
            new() { code = code, index = idx, location = loc, controller = 1, desc = desc };

        static InteractiveDuel.Sel Sel(uint code, int idx, byte loc, int seq = 0, byte ctrl = 1) =>
            new() { code = code, index = idx, location = loc, sequence = seq, controller = ctrl };

        // ------------------------------------------------------------ A. leituras

        static void Leituras(DatabaseManager db)
        {
            var c = Cerebro(db, new Mesa());

            // O Tuner do Junk Warrior é `IsCode(Junk Synchron) or IsHasEffect(20932152)`
            // — o segundo é o Quickdraw Synchron, que SUBSTITUI um Tuner por nome
            // (09/12/2026; antes a leitura ficava só com o Junk Synchron).
            var jw = c.ReceitaDe(JUNK_WARRIOR);
            Check("Junk Warrior: Nivel 5, Tuner POR NOME (Junk Synchron, ou o Quickdraw que o substitui), 1+ nao-Tuner",
                  jw != null && jw.Nivel == 5 && jw.TunerDeNome.SetEquals(new[] { JUNK_SYNCHRON, 20932152u }) && jw.MinNaoTuner == 1,
                  jw == null ? "(ilegivel)" : $"(Nv{jw.Nivel}, tuner=[{string.Join(",", jw.TunerDeNome)}], min={jw.MinNaoTuner})");

            var rw = c.ReceitaDe(ROAD_WARRIOR);
            Check("Road Warrior: Nivel 8, Road Synchron, DOIS ou mais nao-Tuners",
                  rw != null && rw.Nivel == 8 && rw.TunerDeNome.Contains(ROAD_SYNCHRON) && rw.MinNaoTuner == 2,
                  rw == null ? "(ilegivel)" : $"(Nv{rw.Nivel}, min={rw.MinNaoTuner})");

            var sd = c.ReceitaDe(STARDUST);
            Check("Stardust Dragon: qualquer Tuner (filtro nil)",
                  sd != null && sd.Nivel == 8 && sd.TunerDeNome.Count == 0 && !sd.NaoTunerSoSincro);

            var sw = c.ReceitaDe(SATELLITE);
            Check("Satellite Warrior: o nao-Tuner TEM de ser Sincro",
                  sw != null && sw.Nivel == 10 && sw.NaoTunerSoSincro);

            Check("receita de carta que nao e' Sincro e' null (Battle Ox)", c.ReceitaDe(BATTLE_OX) == null);

            string Nv(uint m, uint s) => string.Join("/", c.NiveisDoMaterial(m, s));
            Check("Tuningware vale 1 OU 2 (EFFECT_SYNCHRO_LEVEL 2*65536+lv)",
                  Nv(TUNINGWARE, JUNK_WARRIOR) == "1/2", $"({Nv(TUNINGWARE, JUNK_WARRIOR)})");
            Check("Road Synchron vale 2 para qualquer Sincro...",
                  Nv(ROAD_SYNCHRON, STARDUST) == "2", $"({Nv(ROAD_SYNCHRON, STARDUST)})");
            Check("...e 4 (cheio) para o Road Warrior",
                  Nv(ROAD_SYNCHRON, ROAD_WARRIOR) == "4", $"({Nv(ROAD_SYNCHRON, ROAD_WARRIOR)})");
            Check("controle: Speed Warrior vale so' o Nivel impresso (2)", Nv(SPEED_WARRIOR, JUNK_WARRIOR) == "2");

            var (volta, exige) = c.VoltaSozinho(QUILLBOLT);
            Check("Quillbolt Hedgehog volta sozinho do cemiterio, exigindo Tuner", volta && exige);
            Check("controle: Speed Warrior nao volta sozinho", !c.VoltaSozinho(SPEED_WARRIOR).volta);

            var gat = c.GatilhoRevive(JUNK_SYNCHRON);
            Check("o gatilho do Junk Synchron revive Nivel <= 2 (filtro do Lua legivel)",
                  gat != null && gat.Alcanca(db.Stats(SPEED_WARRIOR)) && !gat.Alcanca(db.Stats(JUNK_SERVANT)));
            Check("controle: o Junk Servant nao tem gatilho que revive", c.GatilhoRevive(JUNK_SERVANT) == null);

            // O Satellite pede Sincro como nao-Tuner. Com o Junk Berserker (Nv7
            // Sincro) + um Tuner Nv3 a conta fecha; com Nv4+Nv3 comuns, nao.
            Func<uint, CerebroSincro.Corpo> corpo = code =>
            {
                var st = db.Stats(code);
                return new CerebroSincro.Corpo(code, (st.Type & 0x1000) != 0, (st.Type & 0x2000) != 0, st.AtkValue, st.AtkValue);
            };
            var comSincro = new[] { corpo(JUNK_SYNCHRON), corpo(JUNK_BERSERKER) };
            var semSincro = new[] { corpo(JUNK_SYNCHRON), corpo(RAPID_WARRIOR), corpo(JUNK_FORWARD) };
            Check("Satellite: Tuner Nv3 + Sincro Nv7 fecha 10", c.Combina(sw, comSincro, SATELLITE) != null);
            Check("controle: Tuner Nv3 + Nv4 + Nv3 comuns NAO (soma 10, mas nao e' Sincro)",
                  c.Combina(sw, semSincro, SATELLITE) == null);
        }

        // ------------------------------------------------------------ A. decisões

        static void Decisoes(DatabaseManager db)
        {
            // 1. A INVOCACAO-NORMAL QUE ABRE A SINCRO. Rapid Warrior (Nv4, 1200)
            //    vem PRIMEIRO na lista e o Junk Synchron (1300) depois: com o
            //    Speed Warrior (Nv2) em campo, so' o Junk fecha o Junk Warrior.
            {
                var m = new Mesa { Meu = { SPEED_WARRIOR } };
                var q = Idle();
                q.summonable.Add(Act(RAPID_WARRIOR, 0, LOC_HAND));
                q.summonable.Add(Act(JUNK_SYNCHRON, 1, LOC_HAND));
                var p = Cerebro(db, m).Decide(q, 1);
                Check("Speed Warrior em campo: invoca o Junk Synchron (abre o Junk Warrior)",
                      p.Action == "summon" && p.Index == 1 && p.Why.Contains(JUNK_WARRIOR.ToString()), $"({p.Action} {p.Index}: {p.Why})");

                // CONTROLE: o mesmo campo e a mesma mao, sem Sincro de Nivel 5 no
                // Extra. Nada abre, e a decisao volta ao nucleo.
                m.Extra = YUSEI_EXTRA.Where(c => c != JUNK_WARRIOR).ToArray();
                var pc = Cerebro(db, m).Decide(q, 1);
                Check("controle: sem Sincro Nv5 no Extra, o plano nao decide (volta ao nucleo)",
                      !pc.Why.StartsWith("[sincro]"), $"({pc.Action}: {pc.Why})");
            }

            // 2. O GATILHO DO JUNK SYNCHRON CONTA. Campo vazio, Speed Warrior no
            //    CEMITERIO: invocado, o Junk o revive e os dois fazem o Junk Warrior.
            {
                var m = new Mesa { Cemiterio = { SPEED_WARRIOR } };
                var q = Idle();
                q.summonable.Add(Act(RAPID_WARRIOR, 0, LOC_HAND));
                q.summonable.Add(Act(JUNK_SYNCHRON, 1, LOC_HAND));
                var p = Cerebro(db, m).Decide(q, 1);
                Check("Speed Warrior no cemiterio: invoca o Junk Synchron para revive-lo",
                      p.Action == "summon" && p.Index == 1, $"({p.Action} {p.Index}: {p.Why})");

                m.Cemiterio.Clear();
                var pc = Cerebro(db, m).Decide(q, 1);
                Check("controle: cemiterio vazio, nada abre — volta ao nucleo",
                      !pc.Why.StartsWith("[sincro]"), $"({pc.Action}: {pc.Why})");
            }

            // 3. QUAL SINCRO. Junk Synchron (Nv3) + Junk Servant (Nv4) = 7: o motor
            //    ofereceria o Lightning Warrior (2400) e o Junk Berserker (2700).
            {
                var m = new Mesa { Meu = { JUNK_SYNCHRON, JUNK_SERVANT } };
                var q = Idle();
                q.spSummonable.Add(Act(LIGHTNING, 0, LOC_EXTRA));
                q.spSummonable.Add(Act(JUNK_BERSERKER, 1, LOC_EXTRA));
                var p = Cerebro(db, m).Decide(q, 1);
                Check("entre as Sincros oferecidas, a de maior valor (Junk Berserker)",
                      p.Action == "spsummon" && p.Index == 1, $"({p.Action} {p.Index}: {p.Why})");
            }

            // 4. O MATERIAL. Entre o Junk Servant (1500) e o Doppelwarrior (800, que
            //    deixa dois Tokens ao virar material), vai o Doppelwarrior.
            {
                var m = new Mesa { Meu = { JUNK_SERVANT, DOPPELWARRIOR } };
                var c = Cerebro(db, m);
                var q = new InteractiveDuel.Question { kind = "selectunselect", player = 1 };
                q.choices.Add(Sel(JUNK_SERVANT, 0, LOC_MZONE, 0));
                q.choices.Add(Sel(DOPPELWARRIOR, 1, LOC_MZONE, 1));
                int i = c.DecideUnselect(q, 1);
                Check("material: o Doppelwarrior (rende ao virar material) antes do Junk Servant", i == 1, $"(veio {i})");

                q.canFinish = true;
                Check("com a conta fechada (canFinish), encerra — material a mais e' corpo jogado fora",
                      c.DecideUnselect(q, 1) == -1);

                var qd = new InteractiveDuel.Question { kind = "selectunselect", player = 1 };
                qd.choices.Add(Sel(SPEED_WARRIOR, 0, LOC_MZONE, 0, ctrl: 0));
                qd.choices.Add(Sel(BATTLE_OX, 1, LOC_MZONE, 1, ctrl: 0));
                Check("lista toda do OUTRO lado: mira o mais forte (o avesso do material)",
                      c.DecideUnselect(qd, 1) == 1);
            }

            // 5. O ALVO DO JUNK SYNCHRON. Junk Synchron em campo; no cemiterio o
            //    Nitro Synchron (Tuner, 300) e o Shield Wing (0 de ATK). So' o
            //    Shield Wing fecha o Junk Warrior — dois Tuners nao fazem Sincro.
            {
                var m = new Mesa { Meu = { JUNK_SYNCHRON }, Cemiterio = { NITRO_SYNCHRON, SHIELD_WING } };
                var q = new InteractiveDuel.Question
                {
                    kind = "selectcard", player = 1, selMin = 1, selMax = 1, askCode = JUNK_SYNCHRON,
                };
                q.choices.Add(Sel(NITRO_SYNCHRON, 0, LOC_GRAVE));
                q.choices.Add(Sel(SHIELD_WING, 1, LOC_GRAVE));
                var s = Cerebro(db, m).DecideSelect(q, 1);
                Check("o Junk Synchron revive o Shield Wing (0 ATK, mas fecha a Sincro), nao o Nitro (Tuner)",
                      s.Count == 1 && s[0] == 1, $"(veio [{string.Join(",", s)}])");
            }

            // 6. A BUSCA DO TUNING. Mesa vazia: nenhum Tuner abre nada sozinho, e
            //    vale o que mais receitas aceitam (Junk Synchron).
            {
                var m = new Mesa();
                var q = new InteractiveDuel.Question
                {
                    kind = "selectcard", player = 1, selMin = 1, selMax = 1, askCode = TUNING,
                };
                q.choices.Add(Sel(ROAD_SYNCHRON, 0, LOC_DECK));
                q.choices.Add(Sel(JUNK_SYNCHRON, 1, LOC_DECK));
                var s = Cerebro(db, m).DecideSelect(q, 1);
                Check("Tuning com a mesa vazia busca o Junk Synchron (mais receitas o aceitam)",
                      s.Count == 1 && s[0] == 1, $"(veio [{string.Join(",", s)}])");

                // CONTROLE: com dois Nv2 em campo, o Road Synchron (que vale 4 para
                // o Road Warrior) fecha o Road Warrior de 3000; o Junk, no maximo
                // um Nv7 de 2700. A MESMA oferta, outra resposta.
                m.Meu.AddRange(new[] { SPEED_WARRIOR, SONIC_WARRIOR });
                var sc = Cerebro(db, m).DecideSelect(q, 1);
                Check("controle: com dois Nv2 em campo, busca o Road Synchron (Road Warrior)",
                      sc.Count == 1 && sc[0] == 0, $"(veio [{string.Join(",", sc)}])");

                // A mesa vazia de novo, agora com um Junk Synchron JA' NA MAO: a
                // segunda copia nao acrescenta nada (uma Invocacao-Normal por
                // turno) e o Tuning traz o outro. Medido no duelo real — ele
                // buscava o terceiro Junk com dois na mao.
                var m2 = new Mesa { Mao = { JUNK_SYNCHRON } };
                var s2 = Cerebro(db, m2).DecideSelect(q, 1);
                Check("com o Junk Synchron ja' na mao, o Tuning busca o OUTRO Tuner",
                      s2.Count == 1 && s2[0] == 0, $"(veio [{string.Join(",", s2)}])");
            }

            // 7. URGENT TUNING NA BATTLE PHASE, depois dos ataques (sem atacantes).
            {
                var m = new Mesa { Meu = { JUNK_SYNCHRON, JUNK_SERVANT } };
                var q = new InteractiveDuel.Question { kind = "battle", player = 1 };
                q.activatable.Add(Act(URGENT_TUNING, 0, LOC_SZONE));
                var b = Cerebro(db, m).DecideBattle(q, 1);
                Check("Urgent Tuning sai na Battle Phase quando ha' Sincro que vale a troca",
                      b.Ativar && b.Index == 0, $"(ativar={b.Ativar}: {b.Why})");

                m.Meu.Remove(JUNK_SYNCHRON);
                var bc = Cerebro(db, m).DecideBattle(q, 1);
                Check("controle: sem Tuner em campo, a Urgent Tuning fica baixada", !bc.Ativar, $"({bc.Why})");
            }

            // 8. CORPO DE GRACA. O Quillbolt no cemiterio e um Tuner em campo: ele
            //    volta. E o efeito de um monstro que INVOCA (Road Warrior).
            {
                var m = new Mesa { Meu = { JUNK_SYNCHRON }, Cemiterio = { QUILLBOLT } };
                var q = Idle();
                q.activatable.Add(Act(QUILLBOLT, 0, LOC_GRAVE));
                var p = Cerebro(db, m).Decide(q, 1);
                Check("o Quillbolt volta do cemiterio sozinho", p.Action == "activate" && p.Index == 0, $"({p.Why})");

                var q2 = Idle();
                q2.activatable.Add(Act(ROAD_WARRIOR, 0, LOC_MZONE, desc: ((ulong)ROAD_WARRIOR << 20) | 0));
                var p2 = Cerebro(db, new Mesa { Meu = { ROAD_WARRIOR } }).Decide(q2, 1);
                Check("o efeito do Road Warrior (invoca do deck) e' usado", p2.Action == "activate", $"({p2.Why})");

                // CONTROLE: a mesma carta com uma descricao de OUTRO efeito (o 1)
                // nao e' reconhecida como "invoca" — o Drill Warrior tem um efeito
                // que invoca e outro que o bane, com o mesmo codigo.
                var q3 = Idle();
                q3.activatable.Add(Act(ROAD_WARRIOR, 0, LOC_MZONE, desc: ((ulong)ROAD_WARRIOR << 20) | 7));
                var p3 = Cerebro(db, new Mesa { Meu = { ROAD_WARRIOR } }).Decide(q3, 1);
                Check("controle: descricao de outro efeito nao vira 'invoca'", !p3.Why.Contains("poe mais um corpo"), $"({p3.Why})");
            }
        }

        static InteractiveDuel.Question Idle() => new() { kind = "idle", player = 1, canBattle = true, canEnd = true };

        // ------------------------------------------------------------ B. duelo real

        sealed class Placar { public int Sincros, Planejadas, Materiais; public bool Travou; public List<string> Quais = new(); }

        static void DueloReal(string sa)
        {
            var seeds = new ulong[] { 1111UL, 2222UL, 3333UL, 4444UL };
            int comSincro = 0, travou = 0, planejou = 0;
            int controleComSincro = 0;
            foreach (var seed in seeds)
            {
                var p = Jogar(sa, seed, "sincro");
                Log.Info($"  seed {seed}: {p.Sincros} Sincro(s) [{string.Join(", ", p.Quais)}], " +
                         $"{p.Planejadas} jogada(s) do plano, {p.Materiais} escolha(s) de material" +
                         (p.Travou ? "  TRAVOU" : ""));
                if (p.Sincros > 0) comSincro++;
                if (p.Planejadas > 0) planejou++;
                if (p.Travou) travou++;

                // CONTROLE: o MESMO deck e a mesma seed com o cerebro padrao. Nao
                // e' asserção — o NpcBrain as vezes acerta uma Sincro pela regra
                // 5.91 —, e' a referencia de quanto o plano muda.
                var c = Jogar(sa, seed, null);
                Log.Info($"     (controle, cerebro padrao: {c.Sincros} Sincro(s) [{string.Join(", ", c.Quais)}])");
                if (c.Sincros > 0) controleComSincro++;
            }
            Check("nenhum duelo travou em laco fechado", travou == 0, $"({travou} de {seeds.Length})");
            Check("o plano jogou em todos os duelos (jogadas '[sincro]')", planejou == seeds.Length,
                  $"({planejou} de {seeds.Length})");
            Check("o NPC fez Invocacao-Sincro em todos os duelos", comSincro == seeds.Length,
                  $"({comSincro} de {seeds.Length}; cerebro padrao: {controleComSincro})");
        }

        static Placar Jogar(string sa, ulong seed, string cerebro)
        {
            var humano = Enumerable.Repeat(BATTLE_OX, 40).ToArray();
            var extraSet = new HashSet<uint>(YUSEI_EXTRA);
            var placar = new Placar();
            using var duel = new InteractiveDuel(sa, humano, seed, 0x1000000UL, npc: true,
                                                 npcDeck: YUSEI_MAIN, extra: null, npcExtra: YUSEI_EXTRA,
                                                 npcCerebro: cerebro);
            var r = duel.Advance();
            // Os eventos da ÚLTIMA volta contam também: o turno inteiro do NPC
            // (Sincro, batalha, LP zerado) resolve dentro de um `Respond` só, e
            // parar em `r.ended` antes de lê-los perdia justamente a Sincro que
            // fechou o duelo.
            for (int guard = 0; guard < 300; guard++)
            {
                foreach (var e in r.events)
                {
                    var t = e.GetType();
                    string kind = t.GetProperty("type")?.GetValue(e) as string;
                    if (kind == "end" && (t.GetProperty("reason")?.GetValue(e) as string) == "guard") placar.Travou = true;
                    if (kind == "npc")
                    {
                        string why = t.GetProperty("why")?.GetValue(e) as string ?? "";
                        string act = t.GetProperty("action")?.GetValue(e) as string ?? "";
                        if (why.StartsWith("[sincro]")) placar.Planejadas++;
                        if (act == "select" && why.StartsWith("escolhe")) placar.Materiais++;
                    }
                    if (kind == "move")
                    {
                        uint code = Convert.ToUInt32(t.GetProperty("code")?.GetValue(e) ?? 0u);
                        byte loc = Convert.ToByte(t.GetProperty("loc")?.GetValue(e) ?? (byte)0);
                        byte from = Convert.ToByte(t.GetProperty("fromLoc")?.GetValue(e) ?? (byte)0);
                        byte ctrl = Convert.ToByte(t.GetProperty("controller")?.GetValue(e) ?? (byte)0);
                        if (ctrl == 1 && from == LOC_EXTRA && loc == LOC_MZONE && extraSet.Contains(code))
                        {
                            placar.Sincros++;
                            placar.Quais.Add(code.ToString());
                        }
                    }
                }
                if (r.ended || placar.Sincros >= 3) break;
                var q = r.question;
                if (q == null) break;
                // O jogador põe um Battle Ox (1700) por turno e nunca ataca: dá
                // ao NPC um campo para VENCER (é aí que a escolha entre Sincros
                // pesa) e estica o duelo além dos três turnos de um campo vazio.
                r = q.kind switch
                {
                    "idle" => q.summonable.Count > 0 ? duel.Respond("summon", q.summonable[0].index)
                                                     : duel.Respond("endturn", 0),
                    "battle" => duel.Respond("endbattle", 0),
                    "place" => duel.Respond("place", q.zones.Count > 0 ? q.zones[0] : 0),
                    "position" => duel.Respond("position", 0x1),
                    "chain" => duel.Respond("chain", -1),
                    "yesno" => duel.Respond("yesno", 0),
                    "selectcard" or "selecttribute" or "selectsum" => duel.Respond("select", 0,
                        q.choices.Take(Math.Max(1, q.selMin)).Select(c => c.index).ToList()),
                    "selectunselect" => q.canFinish || q.choices.Count == 0
                        ? duel.Respond("finishselect", 0)
                        : duel.Respond("pick", q.choices[0].index),
                    _ => duel.Respond("endturn", 0),
                };
            }
            return placar;
        }

        static void Check(string nome, bool ok, string extra = "")
        {
            if (ok) { _pass++; Log.Info($"  OK   {nome} {extra}"); }
            else { _fail++; Log.Err($"  FALHOU {nome} {extra}"); }
        }
    }
}

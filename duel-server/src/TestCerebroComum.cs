using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **As jogadas novas do cérebro COMUM** — `--test-cerebro-comum`
    /// (`NpcBrain.Melhorias.cs`, 17/12/2026).
    ///
    /// Cada caso é uma mesa montada na mão, perguntada DUAS vezes: com a regra e com
    /// ela desligada. A segunda é o controle — se as duas respostas fossem iguais, o
    /// teste estaria passando por outro motivo. Os casos vieram de duelos perdidos no
    /// `--treino`, e o que eles rendem em vitórias só se mede lá.
    /// </summary>
    public static class TestCerebroComum
    {
        const uint BRAIN_JACKER = 40267580, MAN_EATER = 54652250, HARPIE = 76812113, HARPIE_1 = 91932350,
                   EGOTIST = 90219263, LASER_CANNON = 77007920, ARMADURA = 3492538, BASIC_INSECT = 89091579,
                   PETIT_MOTH = 58192742, COCOON = 40240595, PREMATURE = 70828912, GARDNA = 65240384,
                   SKULL = 70781052, LA_JINN = 97590747, KING_REX = 94119974, SONIC_DUCK = 84696266,
                   SALVAGE = 96947648, INSTANT_FUSION = 1845204, STAR_BOY = 8201910, KAIRYU = 76634149,
                   TUBARAO = 80727036, GAIA = 6368038,
                   SOLDADO = 13039848, ELEFANTE = 18756904, KURIBOH = 40640057, FACTORY = 9064354;

        const int ATAQUE = 0x1, DEFESA = 0x4, VIRADO = 0x8;
        const byte MZONE = 0x4, MAO = 0x2, SZONE = 0x8;

        static int _pass, _fail;
        static void Check(string what, bool ok, string detail = "")
        {
            if (ok) { Log.Info($"  OK    {what}"); _pass++; }
            else { Log.Err($"  FALHA {what} {detail}"); _fail++; }
        }

        /// <summary>Uma mesa: o meu lado é o 1, como em todo duelo contra NPC.</summary>
        sealed class Mesa
        {
            public readonly List<(uint code, int pos, int seq)> Meus = new(), Dele = new();
            public readonly List<uint> Mao = new(), Cemiterio = new(), Abertas = new();
            public readonly HashSet<int> Devolve = new(), Condenado = new();
            public bool Main2;
            public readonly List<uint> Ativaveis = new();
            /// <summary>Zonas minhas que o motor deixa girar.</summary>
            public readonly List<int> Giram = new();

            public NpcBrain Cerebro(DatabaseManager db) => new NpcBrain(db,
                p => Lado(p).Where(m => (m.pos & 0x5) != 0).Select(m => m.code).ToList(),
                handOf: p => p == 1 ? Mao : new List<uint>(),
                fieldPosOf: p => Lado(p).Where(m => (m.pos & 0x5) != 0).Select(m => (m.code, m.pos)).ToList(),
                todoFieldPosOf: p => p == 1 ? Meus : Dele.Where(m => (m.pos & 0x5) != 0).ToList(),
                faceUpStOf: p => p == 1 ? Abertas : new List<uint>(),
                corpoCondenadoOf: (p, s) => p == 1 && Condenado.Contains(s),
                cemiterioOf: p => p == 1 ? Cemiterio : new List<uint>(),
                voltaAoDonoOf: (p, s) => p == 1 && Devolve.Contains(s));

            List<(uint code, int pos, int seq)> Lado(int p) => p == 1 ? Meus : Dele;

            /// <summary>A pergunta do Main Phase: quem cabe nos tributos que tenho entra nas duas listas.</summary>
            public InteractiveDuel.Question Idle(DatabaseManager db)
            {
                var q = new InteractiveDuel.Question { kind = "idle", player = 1, canBattle = !Main2, canEnd = true };
                foreach (var c in Mao)
                {
                    var st = db.Stats(c);
                    if (!st.IsMonster || (st.Level >= 7 ? 2 : st.Level >= 5 ? 1 : 0) > Meus.Count) continue;
                    q.summonable.Add(new InteractiveDuel.Act { code = c, index = q.summonable.Count, controller = 1, location = MAO });
                    q.settable.Add(new InteractiveDuel.Act { code = c, index = q.settable.Count, controller = 1, location = MAO });
                }
                foreach (var c in Ativaveis)
                    q.activatable.Add(new InteractiveDuel.Act
                    {
                        code = c, index = q.activatable.Count, controller = 1,
                        location = Mao.Contains(c) ? MAO : SZONE,
                    });
                foreach (int s in Giram)
                    q.repositionable.Add(new InteractiveDuel.Act
                    {
                        code = Meus.First(m => m.seq == s).code, index = q.repositionable.Count,
                        controller = 1, location = MZONE, sequence = s,
                    });
                return q;
            }
        }

        static DatabaseManager _db;

        /// <summary>A mesma mesa com a regra e sem ela: a primeira tem de dar `sim`, a segunda não.</summary>
        static void Par(string nome, string regra, Mesa m, Func<NpcBrain.Play, InteractiveDuel.Question, bool> sim)
        {
            NpcBrain.Desligado.Clear();
            var q = m.Idle(_db);
            var com = m.Cerebro(_db).Decide(q, 1);
            foreach (var r in regra.Split(',')) NpcBrain.Desligado.Add(r);
            var sem = m.Cerebro(_db).Decide(q, 1);
            NpcBrain.Desligado.Clear();
            Check(nome, sim(com, q), $"(veio {com.Action} idx {com.Index}: {com.Why})");
            Check($"   controle: sem `{regra}` a resposta e' outra", !sim(sem, q), $"(veio {sem.Action}: {sem.Why})");
        }

        static void Nao(string nome, Mesa m, Func<NpcBrain.Play, InteractiveDuel.Question, bool> nunca)
        {
            NpcBrain.Desligado.Clear();
            var q = m.Idle(_db);
            var p = m.Cerebro(_db).Decide(q, 1);
            Check(nome, !nunca(p, q), $"(veio {p.Action} idx {p.Index}: {p.Why})");
        }

        static bool Invoca(NpcBrain.Play p, InteractiveDuel.Question q, uint code) =>
            p.Action == "summon" && q.summonable[p.Index].code == code;
        static bool Baixa(NpcBrain.Play p, InteractiveDuel.Question q, uint code) =>
            p.Action == "setmonster" && q.settable[p.Index].code == code;
        static bool Ativa(NpcBrain.Play p, InteractiveDuel.Question q, uint code) =>
            p.Action == "activate" && q.activatable[p.Index].code == code;
        static bool Gira(NpcBrain.Play p, InteractiveDuel.Question q, uint code) =>
            p.Action == "reposition" && q.repositionable[p.Index].code == code;

        public static int Run(string sa)
        {
            _pass = _fail = 0;
            using var db = new DatabaseManager(sa);
            _db = db;

            Log.Info("=== A. o que o Lua diz ===\n");
            Check("Brain Jacker: virado, ROUBA", db.AoVirar(BRAIN_JACKER) == DatabaseManager.EfeitoDeVirar.Rouba, $"({db.AoVirar(BRAIN_JACKER)})");
            Check("Man-Eater Bug: virado, DESTROI", db.AoVirar(MAN_EATER) == DatabaseManager.EfeitoDeVirar.Destroi, $"({db.AoVirar(MAN_EATER)})");
            Check("controle: La Jinn e Harpie Lady 1 nao tem efeito de virar",
                  db.AoVirar(LA_JINN) == DatabaseManager.EfeitoDeVirar.Nada && db.AoVirar(HARPIE_1) == DatabaseManager.EfeitoDeVirar.Nada);
            Check("Elegant Egotist pede a Harpie Lady aberta no campo",
                  db.NomesPedidosEmCampo(EGOTIST).SetEquals(new[] { HARPIE }), $"({string.Join(",", db.NomesPedidosEmCampo(EGOTIST))})");
            Check("...e a Harpie Lady 1 e' tratada como Harpie Lady", db.NomeComo(HARPIE_1) == HARPIE, $"({db.NomeComo(HARPIE_1)})");
            Check("controle: o Laser Cannon Armor nao pede nome nenhum", db.NomesPedidosEmCampo(LASER_CANNON).Count == 0);
            Check("White Elephant's Gift custa um corpo do campo", db.CustaCorpoMeu(ELEFANTE));
            Check("controle: a Premature Burial nao custa corpo", !db.CustaCorpoMeu(PREMATURE));

            Log.Info("\n=== B. virar quem rouba ===\n");
            {
                var m = new Mesa();
                m.Meus.Add((BRAIN_JACKER, VIRADO, 0)); m.Giram.Add(0);
                m.Dele.Add((SKULL, ATAQUE, 0));
                Par("Brain Jacker virado e um Summoned Skull dele: vira e rouba", "vira", m, (p, q) => Gira(p, q, BRAIN_JACKER));
                m.Dele.Clear();
                Nao("campo dele vazio: nao vira, nao ha' o que roubar", m, (p, q) => Gira(p, q, BRAIN_JACKER));
            }
            {
                var m = new Mesa();
                m.Meus.Add((MAN_EATER, VIRADO, 2)); m.Giram.Add(2);
                m.Dele.Add((SKULL, ATAQUE, 1));
                Par("Man-Eater Bug virado: vira e destroi", "vira", m, (p, q) => Gira(p, q, MAN_EATER));
            }
            {
                var m = new Mesa();
                m.Mao.Add(BRAIN_JACKER);
                Nao("Brain Jacker na mao nunca entra com a face para cima", m, (p, q) => Invoca(p, q, BRAIN_JACKER));
            }

            Log.Info("\n=== C. gastar o monstro que some hoje ===\n");
            {
                // Roubei o La Jinn (1800) dele e tenho o Summoned Skull (2500) na mão.
                var m = new Mesa { Main2 = true };
                m.Meus.Add((LA_JINN, ATAQUE, 0)); m.Devolve.Add(0);
                m.Mao.Add(SKULL);
                m.Dele.Add((SOLDADO, DEFESA, 0));
                Nao("Main Phase 2 com um roubado: nao passa o turno devolvendo o monstro", m, (p, q) => p.Action == "endturn");
                var q = m.Idle(db);
                var play = m.Cerebro(db).Decide(q, 1);
                Check("...ele vira o tributo do Summoned Skull", Invoca(play, q, SKULL), $"(veio {play.Action}: {play.Why})");
            }
            {
                // O roubado bate MAIS que a grande: ataca antes.
                var m = new Mesa();
                m.Meus.Add((SKULL, ATAQUE, 0)); m.Devolve.Add(0);
                m.Mao.Add(80141480);   // Hunter Spider Nv5, 1600
                m.Dele.Add((LA_JINN, ATAQUE, 0));
                Nao("o roubado de 2500 nao e' tributado antes de atacar por um de 1600", m, (p, q) => Invoca(p, q, 80141480));
            }
            {
                var m = new Mesa();
                var cer = m.Cerebro(db);
                m.Meus.Add((LA_JINN, ATAQUE, 0)); m.Devolve.Add(0);
                var q = new InteractiveDuel.Question { kind = "battle", player = 1, canMain2 = true, canEnd = true };
                NpcBrain.Desligado.Clear();
                var fim = cer.DecideBattle(q, 1);
                Check("acabou a batalha com um roubado na mesa: vai para a Main Phase 2", !fim.Attack && fim.Main2, $"({fim.Why})");
                NpcBrain.Desligado.Add("mp2");
                fim = cer.DecideBattle(q, 1);
                NpcBrain.Desligado.Clear();
                Check("   controle: sem `mp2` ele encerra ali", !fim.Attack && !fim.Main2);
                q.canMain2 = false;
                Check("   controle: o motor nao oferece a Main Phase 2, ele nao pede", !cer.DecideBattle(q, 1).Main2);
            }

            {
                // O corpo da Instant Fusion não ataca e some hoje: a Normal paga com ele.
                var m = new Mesa();
                m.Meus.Add((TUBARAO, ATAQUE, 0)); m.Condenado.Add(0);
                m.Mao.Add(KAIRYU);
                Par("Man-eating Black Shark condenado: vira o tributo do Kairyu-Shin", "condenado", m, (p, q) => Invoca(p, q, KAIRYU));
            }
            {
                var m = new Mesa { Main2 = true };
                m.Meus.Add((KING_REX, ATAQUE, 0)); m.Devolve.Add(0);
                m.Mao.Add(FACTORY); m.Ativaveis.Add(ELEFANTE);
                m.Dele.Add((SOLDADO, DEFESA, 0));
                var q = m.Idle(db);
                var play = m.Cerebro(db).Decide(q, 1);
                Check("Main Phase 2: o roubado paga a White Elephant's Gift", Ativa(play, q, ELEFANTE), $"(veio {play.Action}: {play.Why})");
                var m1 = new Mesa();
                m1.Meus.Add((SKULL, ATAQUE, 0)); m1.Ativaveis.Add(ELEFANTE);
                m1.Dele.Add((LA_JINN, ATAQUE, 0));
                Par("...e no Main Phase 1 o Summoned Skull ataca antes de virar carta", "elefante", m1, (p, qq) => !Ativa(p, qq, ELEFANTE));
            }

            Log.Info("\n=== D. o que esta' na mao conta ===\n");
            {
                var m = new Mesa();
                m.Mao.AddRange(new[] { BASIC_INSECT, ARMADURA, ARMADURA, LASER_CANNON });   // 500 + 700 + 700 + 300 = 2200
                m.Dele.Add((LA_JINN, ATAQUE, 0));                                            // 1800
                Par("inseto de 500 com 1700 de equipamento na mao entra de pe' contra 1800", "reforco", m, (p, q) => Invoca(p, q, BASIC_INSECT));
                m.Mao.Remove(ARMADURA);   // 1500 contra 1800
                Nao("com 1500 contra 1800 ele nao entra de pe'", m, (p, q) => Invoca(p, q, BASIC_INSECT));
            }
            {
                var m = new Mesa();
                m.Mao.AddRange(new[] { HARPIE_1, EGOTIST });
                m.Dele.Add((LA_JINN, ATAQUE, 0));
                Par("Harpie Lady 1 com a Elegant Egotist na mao: entra de pe'", "liga", m, (p, q) => Invoca(p, q, HARPIE_1));
                m.Mao.Remove(EGOTIST);
                Nao("sem a Egotist ela nao se expoe ao 1800", m, (p, q) => Invoca(p, q, HARPIE_1));
            }

            Log.Info("\n=== E. cartas que iam embora por nada ===\n");
            {
                var m = new Mesa();
                m.Mao.AddRange(new[] { PETIT_MOTH, COCOON });
                m.Dele.Add((LA_JINN, ATAQUE, 0));
                Par("Petit Moth + casulo com um atacante dele na mesa: nao entra de pe'", "casulo", m, (p, q) => !Invoca(p, q, PETIT_MOTH));
                m.Dele.Clear();
                var q2 = m.Idle(db);
                var p2 = m.Cerebro(db).Decide(q2, 1);
                Check("com a mesa dele vazia o combo continua", Invoca(p2, q2, PETIT_MOTH), $"(veio {p2.Action}: {p2.Why})");
            }

            {
                var m = new Mesa();
                m.Mao.AddRange(new[] { INSTANT_FUSION, STAR_BOY }); m.Ativaveis.Add(INSTANT_FUSION);
                Par("Instant Fusion sem grande na mao: fica guardada", "fusaoseca", m, (p, q) => !Ativa(p, q, INSTANT_FUSION));
                m.Mao.Add(KAIRYU);
                var q = m.Idle(db);
                var play = m.Cerebro(db).Decide(q, 1);
                Check("...com o Kairyu-Shin na mao ela traz o tributo", Ativa(play, q, INSTANT_FUSION), $"(veio {play.Action}: {play.Why})");
                m.Meus.Add((TUBARAO, ATAQUE, 0)); m.Condenado.Add(0);
                Nao("...e a segunda no mesmo turno nao sai: o tributo ja' esta' na mesa", m, (p, qq) => Ativa(p, qq, INSTANT_FUSION));
            }
            {
                var m = new Mesa();
                m.Mao.Add(SALVAGE); m.Ativaveis.Add(SALVAGE);
                Par("Salvage oferecida: duas cartas de volta", "recupera", m, (p, q) => Ativa(p, q, SALVAGE));
            }
            {
                var m = new Mesa();
                m.Meus.Add((BASIC_INSECT, ATAQUE, 0));
                m.Mao.AddRange(new[] { KAIRYU, SONIC_DUCK });   // 1800/1500 contra 2300
                m.Dele.Add((GAIA, ATAQUE, 0));
                Nao("a grande que morreria baixada nao gasta o tributo: baixa a pequena", m, (p, q) => Baixa(p, q, KAIRYU));
            }

            Log.Info("\n=== F. posicao ===\n");
            {
                var m = new Mesa();
                m.Meus.Add((LA_JINN, DEFESA, 1)); m.Giram.Add(1);
                m.Dele.Add((GARDNA, DEFESA, 0)); m.Dele.Add((KURIBOH, ATAQUE, 1));
                Par("a parede de 2600 dele nao prende o meu 1800 em defesa: ha' um Kuriboh para bater", "levanta", m, (p, q) => Gira(p, q, LA_JINN));
                m.Dele.RemoveAt(1);
                Nao("so' a parede: nao ha' em quem bater, ele fica deitado", m, (p, q) => Gira(p, q, LA_JINN));
            }
            {
                var m = new Mesa { Main2 = true };
                m.Meus.Add((KING_REX, ATAQUE, 0)); m.Giram.Add(0);
                m.Dele.Add((SKULL, ATAQUE, 0));
                Par("fim do turno: o meu 1600 deita diante do 2500 dele", "deita", m, (p, q) => Gira(p, q, KING_REX));
                m.Dele.Clear(); m.Dele.Add((SONIC_DUCK, DEFESA, 0)); m.Meus[0] = (LA_JINN, ATAQUE, 0);
                Nao("controle: quem ganha do campo dele fica de pe'", m, (p, q) => Gira(p, q, LA_JINN));
            }

            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }
    }
}

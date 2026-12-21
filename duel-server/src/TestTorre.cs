using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **A TORRE não se gasta** — `--test-torre` (`NpcBrain.Torre.cs`, 21/12/2026).
    ///
    /// O relato: o NPC com o duelo sob controle tributava o monstro que o oponente
    /// não conseguia tirar (o The Duke of Demise do Bakura, as ilusões e o
    /// Thousand-Eyes do Pegasus) para invocar ou ritualizar outro, e entregava a
    /// vitória. Cada caso é uma mesa montada à mão, perguntada com a regra e sem ela
    /// (`--sem torre`): se as duas respostas fossem iguais, o teste passaria por
    /// outro motivo. O quanto a regra rende em vitórias se mede no `--treino`.
    /// </summary>
    public static class TestTorre
    {
        const uint DUKE = 45445571, THOUSAND_EYES = 63519819, SKULL = 70781052, ELF = 15025844,
                   BATTLE_OX = 5053103, VORSE = 14898066, ZOMBYRA = 88472456, KURIBOH = 40640057,
                   BLS_RITUAL = 55761792, BLS = 5405694, MILLENNIUM_RESTRICT = 41578483;
        const int ATAQUE = 0x1, DEFESA = 0x4;
        const byte MZONE = 0x4, MAO = 0x2;

        static int _pass, _fail;
        static void Check(string what, bool ok, string detail = "")
        {
            if (ok) { Log.Info($"  OK    {what}"); _pass++; }
            else { Log.Err($"  FALHA {what} {detail}"); _fail++; }
        }

        /// <summary>Uma mesa: o NPC é o 1. Com LEITURA: ele vê a mão e o campo do 0.</summary>
        sealed class Mesa
        {
            public readonly List<(uint code, int pos, int seq)> Meus = new(), Dele = new();
            public readonly List<uint> Mao = new(), MaoDele = new(), Ativaveis = new();
            public int LpDele = 8000;

            public NpcBrain Cerebro(DatabaseManager db) => new NpcBrain(db,
                p => Lado(p).Where(m => (m.pos & 0x5) != 0).Select(m => m.code).ToList(),
                handOf: p => p == 1 ? Mao : MaoDele,
                fieldPosOf: p => Lado(p).Where(m => (m.pos & 0x5) != 0).Select(m => (m.code, m.pos)).ToList(),
                todoFieldPosOf: p => Lado(p),
                lpOf: p => p == 1 ? 8000 : LpDele);

            List<(uint code, int pos, int seq)> Lado(int p) => p == 1 ? Meus : Dele;

            public InteractiveDuel.Question Idle(DatabaseManager db)
            {
                var q = new InteractiveDuel.Question { kind = "idle", player = 1, canBattle = true, canEnd = true };
                foreach (var c in Mao)
                {
                    var st = db.Stats(c);
                    if (!st.IsMonster || (st.Type & 0x80) != 0
                        || (st.Level >= 7 ? 2 : st.Level >= 5 ? 1 : 0) > Meus.Count) continue;
                    q.summonable.Add(new InteractiveDuel.Act { code = c, index = q.summonable.Count, controller = 1, location = MAO });
                    q.settable.Add(new InteractiveDuel.Act { code = c, index = q.settable.Count, controller = 1, location = MAO });
                }
                foreach (var c in Ativaveis)
                    q.activatable.Add(new InteractiveDuel.Act { code = c, index = q.activatable.Count, controller = 1, location = MAO });
                return q;
            }
        }

        static DatabaseManager _db;

        static (NpcBrain.Play com, NpcBrain.Play sem, InteractiveDuel.Question q) ComESem(Mesa m)
        {
            NpcBrain.Desligado.Clear();
            var q = m.Idle(_db);
            var com = m.Cerebro(_db).Decide(q, 1);
            NpcBrain.Desligado.Add("torre");
            var sem = m.Cerebro(_db).Decide(q, 1);
            NpcBrain.Desligado.Clear();
            return (com, sem, q);
        }

        static bool Invoca(NpcBrain.Play p, InteractiveDuel.Question q, uint code) =>
            p.Action == "summon" && q.summonable[p.Index].code == code;
        static bool Ativa(NpcBrain.Play p, InteractiveDuel.Question q, uint code) =>
            p.Action == "activate" && q.activatable[p.Index].code == code;
        static string Veio(NpcBrain.Play p) => $"(veio {p.Action} idx {p.Index}: {p.Why})";

        public static int Run(string sa)
        {
            _pass = _fail = 0;
            using var db = new DatabaseManager(sa);
            _db = db;

            Log.Info("=== A. o que o Lua diz ===\n");
            Check("The Duke of Demise nao morre em batalha: torre pelo efeito", db.TorrePorEfeito(DUKE));
            // A trava de ataque saiu medida: ela trava tambem os monstros do NPC, e
            // guardar o Thousand-Eyes custou 60 vitorias em 1000 ao Pegasus.
            Check("Thousand-Eyes Restrict NAO: a trava dele para tambem o ataque do NPC", !db.TorrePorEfeito(THOUSAND_EYES));
            Check("Millennium-Eyes Restrict NAO", !db.TorrePorEfeito(MILLENNIUM_RESTRICT));
            Check("controle: Summoned Skull, Battle Ox e Mystical Elf nao sao torre pelo efeito",
                  !db.TorrePorEfeito(SKULL) && !db.TorrePorEfeito(BATTLE_OX) && !db.TorrePorEfeito(ELF));

            Log.Info("\n=== B. nao tributa a torre para invocar ===\n");
            {
                // Duke de 2000 em campo, Summoned Skull de 2500 na mao, Battle Ox do outro
                // lado. Pela conta de sempre (2500 > 2000) a troca "compensa".
                var m = new Mesa();
                m.Meus.Add((DUKE, ATAQUE, 0));
                m.Mao.Add(SKULL);
                m.Dele.Add((BATTLE_OX, ATAQUE, 0));
                var (com, sem, q) = ComESem(m);
                Check("Duke of Demise em campo: nao o tributa pelo Summoned Skull", !Invoca(com, q, SKULL), Veio(com));
                Check("   controle: sem `torre`, tributa", Invoca(sem, q, SKULL), Veio(sem));
            }
            {
                // A torre pela DEF, lida no campo E na mao dele: Mystical Elf deitada (2000)
                // contra Battle Ox (1700) no campo e Vorse Raider (1900) na mao.
                var m = new Mesa();
                m.Meus.Add((ELF, DEFESA, 0));
                m.Mao.Add(SKULL);
                m.Dele.Add((BATTLE_OX, ATAQUE, 0));
                m.MaoDele.Add(VORSE);
                var (com, sem, q) = ComESem(m);
                Check("Mystical Elf (DEF 2000) acima de tudo que ele tem (1700 e 1900 na mao): nao a tributa",
                      !Invoca(com, q, SKULL), Veio(com));
                Check("   controle: sem `torre`, tributa", Invoca(sem, q, SKULL), Veio(sem));

                // A MAO dele decide: com um Zombyra (2100) guardado, a Elf nao segura mais nada.
                m.MaoDele.Add(ZOMBYRA);
                var (com2, _, q2) = ComESem(m);
                Check("com Zombyra (2100) na mao dele a Elf deixa de ser torre: tributa", Invoca(com2, q2, SKULL), Veio(com2));

                // Em ATAQUE a DEF nao segura nada: a mesma Elf de pe' nao e' torre.
                m.MaoDele.Remove(ZOMBYRA);
                m.Meus[0] = (ELF, ATAQUE, 0);
                var (com3, _, q3) = ComESem(m);
                Check("a mesma Elf em ATAQUE nao e' torre: tributa", Invoca(com3, q3, SKULL), Veio(com3));
            }

            Log.Info("\n=== C. a torre so' sai para ganhar o duelo no turno ===\n");
            {
                var m = new Mesa();
                m.Meus.Add((DUKE, ATAQUE, 0));
                m.Mao.Add(SKULL);
                m.LpDele = 2500;
                var (com, _, q) = ComESem(m);
                Check("campo dele vazio e 2500 de LP: tributa o Duke, e o Skull ataca para ganhar", Invoca(com, q, SKULL), Veio(com));
                m.LpDele = 4000;
                var (com2, _, q2) = ComESem(m);
                Check("com 4000 de LP o golpe nao ganha: o Duke fica", !Invoca(com2, q2, SKULL), Veio(com2));
            }

            Log.Info("\n=== D. o ritual que so' fecha com a torre fica na mao ===\n");
            {
                // Black Luster Soldier (Nv8): sem o Duke (Nv6) os niveis sao Battle Ox (4) da
                // mao + Kuriboh (1) do campo = 5.
                var m = new Mesa();
                m.Meus.Add((DUKE, ATAQUE, 0));
                m.Meus.Add((KURIBOH, ATAQUE, 1));
                m.Mao.AddRange(new[] { BLS, BLS_RITUAL, BATTLE_OX });
                m.Ativaveis.Add(BLS_RITUAL);
                m.Dele.Add((ZOMBYRA, ATAQUE, 0));
                var (com, sem, q) = ComESem(m);
                Check("Black Luster Ritual so' fecharia com o Duke: nao ativa", !Ativa(com, q, BLS_RITUAL), Veio(com));
                Check("   controle: sem `torre`, ativa", Ativa(sem, q, BLS_RITUAL), Veio(sem));

                m.Meus.Add((VORSE, ATAQUE, 2));   // 4 + 1 + 4 = 9: fecha sem o Duke
                var (com2, _, q2) = ComESem(m);
                Check("com o Vorse Raider (Nv4) em campo o ritual fecha sem a torre: ativa", Ativa(com2, q2, BLS_RITUAL), Veio(com2));
            }

            Log.Info("\n=== E. o material pedido uma carta por vez nao e' a torre ===\n");
            {
                var m = new Mesa();
                m.Meus.Add((DUKE, ATAQUE, 0));
                m.Meus.Add((KURIBOH, ATAQUE, 1));
                m.Dele.Add((BATTLE_OX, ATAQUE, 0));
                InteractiveDuel.Question Sel(bool podeEncerrar, params (uint code, int seq)[] cs)
                {
                    var q = new InteractiveDuel.Question { kind = "selectunselect", player = 1, canFinish = podeEncerrar };
                    foreach (var (code, seq) in cs)
                        q.choices.Add(new InteractiveDuel.Sel { code = code, index = q.choices.Count, controller = 1, location = MZONE, sequence = seq });
                    return q;
                }
                var dois = Sel(false, (DUKE, 0), (KURIBOH, 1));
                NpcBrain.Desligado.Clear();
                int com = m.Cerebro(db).DecideUnselect(dois, 1);
                NpcBrain.Desligado.Add("torre");
                int sem = m.Cerebro(db).DecideUnselect(dois, 1);
                NpcBrain.Desligado.Clear();
                Check("Duke primeiro na lista: escolhe o Kuriboh", com == 1, $"(veio {com})");
                Check("   controle: sem `torre`, a primeira (o Duke)", sem == 0, $"(veio {sem})");
                Check("so' sobrou a torre e a selecao ja' fecha: encerra sem ela",
                      m.Cerebro(db).DecideUnselect(Sel(true, (DUKE, 0)), 1) == -1);
                Check("so' sobrou a torre e o motor ainda exige: entrega (o duelo nao trava)",
                      m.Cerebro(db).DecideUnselect(Sel(false, (DUKE, 0)), 1) == 0);
            }

            Log.Info($"\n  {_pass} OK, {_fail} falha(s)");
            return _fail == 0 ? 0 : 1;
        }
    }
}

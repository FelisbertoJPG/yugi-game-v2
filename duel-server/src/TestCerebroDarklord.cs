using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **O cérebro Darklord e as cartas do Fallen Angel** — `--test-cerebro-darklord`.
    ///
    /// O pedido do dono foi duplo: treinar o Bakura neste deck *e* conferir "se os
    /// efeitos vão funcionar direitinho". Esta suíte é a segunda metade: o deck joga
    /// de verdade contra o boneco do `--treino`, e cada ATIVAÇÃO dele vira uma janela
    /// (do `chaining` ao `fimcorrente`) em que se confere o que o MOTOR fez — o
    /// Zerato deixou o campo dele vazio? a Enchantment trouxe o monstro? a cópia da
    /// Contact reviveu alguém e a Contact foi para o deck? Nada aqui olha o que o
    /// cérebro QUIS: olha o que aconteceu na mesa.
    ///
    /// Depois, o placar: com o cérebro o deck ganha mais do que com o comum, nos
    /// mesmos duelos. E o controle: nenhum outro cérebro mudou de nome.
    ///
    /// `--diag` escreve cada janela que não deu o esperado.
    /// </summary>
    public static class TestCerebroDarklord
    {
        // A lista publicada em 17/12/2026 (decks_npc, bakura/fallen_angel).
        internal static readonly uint[] MAIN =
        {
            60694662, 60694662, 60694662, 40267580, 40267580, 40267580, 26914168, 26914168, 92807548, 92807548,
            55690251, 52840267, 40921744, 51728779, 26202165, 14015067, 16972957, 17358176, 9159938, 22910685,
            54977057, 54977057, 54977057, 24094653, 24094653, 4031928, 14517422, 74519184, 14816688, 82003859,
            25750986, 25750986, 25750986, 36975314, 9064354, 87990236, 31550470, 83968380, 88279736, 44716890,
        };
        internal static readonly uint[] EXTRA = { 4167084 };

        const byte DECK = 0x1, MAO = 0x2, CAMPO = 0x4, MAGIA = 0x8, CEMIT = 0x10, BANIDA = 0x20, DO_EXTRA = 0x40;

        static int _pass, _fail;

        // ------------------------------------------------------------ o que se viu

        readonly record struct Mov(uint Code, int DeCtrl, byte De, int Ctrl, byte Para);

        /// <summary>Uma ativação do NPC, do `chaining` ao `fimcorrente`.</summary>
        sealed class Janela
        {
            public uint Code; public byte Onde; public ulong Seed; public int Turno;
            public string Porque = "";
            /// <summary>Única da corrente: com outra junto, não dá para dizer de quem foi cada compra.</summary>
            public bool Sozinha;
            public readonly List<Mov> Movs = new();
            public int Compras, ComprasDele, LpNpc, LpDele, DelesAntes, DelesDepois, MaoDele;

            public bool Moveu(int deCtrl, byte de, int ctrl, byte para) =>
                Movs.Any(m => m.DeCtrl == deCtrl && (m.De & de) != 0 && m.Ctrl == ctrl && (m.Para & para) != 0);
            public int Quantos(int deCtrl, byte de, int ctrl, byte para) =>
                Movs.Count(m => m.DeCtrl == deCtrl && (m.De & de) != 0 && m.Ctrl == ctrl && (m.Para & para) != 0);
            /// <summary>Um monstro dele passou para o meu lado.</summary>
            public bool Tomou => Moveu(0, CAMPO, 1, CAMPO);
        }

        sealed class Visto
        {
            public readonly List<Janela> Janelas = new();
            public int Duelos, Vitorias, Recusas, Travou, SemSuporte;
            public int AtaquesSobPedagio, PedagioPago, CartasDoHike, AtaquesComHonest, HonestZerou;
            public int RoubosDoJacker, RoubosQueVoltaram;
        }

        // ------------------------------------------------------------ o esperado

        static readonly (uint code, string nome, Func<Janela, bool> ok)[] EFEITOS =
        {
            (87990236, "Darklord Enchantment: paga 1 Darklord e toma o monstro",
                j => j.Moveu(1, MAO | CAMPO, 1, CEMIT) && j.Tomou),
            (4031928, "Change of Heart: toma o monstro", j => j.Tomou),
            (36975314, "Crackdown: toma o monstro", j => j.Tomou),
            (14517422, "Darklord Contact: revive uma Darklord", j => j.Moveu(1, CEMIT, 1, CAMPO)),
            (24094653, "Polymerization: 3 materiais no cemiterio e The First Darklord em campo",
                j => j.Quantos(1, MAO | CAMPO, 1, CEMIT) >= 3 && j.Movs.Any(m => m.Code == CerebroDarklord.PRIMEIRO && m.De == DO_EXTRA && m.Para == CAMPO)),
            (4167084, "The First Darklord: 1000 LP, traz uma Fada da mao ou do cemiterio",
                j => j.LpNpc == -1000 && j.Moveu(1, MAO | CEMIT, 1, CAMPO)),
            (92807548, "Darklord Ukoback: manda uma Darklord do deck para o cemiterio", j => j.Moveu(1, DECK, 1, CEMIT)),
            (60694662, "Skelengel: compra 1", j => j.Compras == 1),
            (26202165, "Sangan: busca 1 monstro", j => j.Moveu(1, DECK, 1, MAO)),
            (54977057, "Cards from the Sky: bane 1 Fada da mao e compra 2", j => j.Moveu(1, MAO, 1, BANIDA) && j.Compras == 2),
            (9064354, "Dark Factory: 1 monstro vira 1 carta (na segunda ativacao em diante)",
                j => j.Moveu(1, MAO | CAMPO, j.Movs.FirstOrDefault(m => m.Para == CEMIT).Ctrl, CEMIT) ? j.Compras == 1 : j.Compras == 0),
            (74519184, "Hand Destruction: cada um troca 2", j => j.Quantos(1, MAO, 1, CEMIT) == 2 && j.Compras == 2),
            (83968380, "Jar of Greed: compra 1", j => j.Compras == 1),
            (25750986, "Eternal Chaos: 1 LIGHT e 1 DARK do deck para o cemiterio", j => j.Quantos(1, DECK, 1, CEMIT) == 2),
            (31550470, "Escape from the Dark Dimension: traz a DARK banida", j => j.Moveu(1, BANIDA, 1, CAMPO)),
        };

        /// <summary>O mesmo código com dois efeitos: o lugar diz qual foi.</summary>
        static IEnumerable<(string nome, IEnumerable<Janela> js, Func<Janela, bool> ok)> PorLugar(List<Janela> todas)
        {
            yield return ("Robbin' Goblin: o dano da batalha tira 1 carta da mao dele",
                todas.Where(j => j.Code == CerebroDarklord.ROBBIN && j.MaoDele > 0 && !j.Porque.Contains("abre ")),
                j => j.Quantos(0, MAO, 0, CEMIT) == 1);
            // O Zerato tem dois: a varredura e, se ele a usou, a morte OBRIGATÓRIA na End Phase.
            var zerato = todas.Where(j => j.Code == CerebroDarklord.ZERATO).ToList();
            yield return ("Darklord Zerato: 1 DARK da mao, e o campo dele fica VAZIO",
                zerato.Where(j => j.Porque.Contains("Darklord Zerato:")),
                j => j.Moveu(1, MAO, 1, CEMIT) && j.DelesAntes > 0 && j.DelesDepois == 0);
            yield return ("...e na End Phase do turno em que varreu ele se destroi",
                zerato.Where(j => !j.Porque.Contains("Darklord Zerato:")),
                j => j.Movs.Any(m => m.Code == CerebroDarklord.ZERATO && m.De == CAMPO && m.Para == CEMIT));
            var copias = todas.Where(j => (j.Code == CerebroDarklord.IXCHEL || j.Code == CerebroDarklord.AMDUSC) && j.Onde == CAMPO).ToList();
            yield return ("Ixchel/Amdusc copiam a Contact: 1000 LP, um corpo volta, a Contact vai para o deck",
                copias.Where(j => j.Porque.Contains("copia a Darklord Contact")),
                j => j.LpNpc <= -1000 && j.Moveu(1, CEMIT, 1, CAMPO) && j.Movs.Any(m => m.Code == CerebroDarklord.CONTACT && m.Para == DECK));
            yield return ("Ixchel/Amdusc copiam a Enchantment: 1000 LP, o monstro vem, a Enchantment vai para o deck",
                copias.Where(j => j.Porque.Contains("copia a Darklord Enchantment")),
                j => j.LpNpc <= -1000 && j.Tomou && j.Movs.Any(m => m.Code == CerebroDarklord.ENCHANTMENT && m.Para == DECK));
            yield return ("Darklord Ixchel da mao: descarta 2 Darklord e compra 2",
                todas.Where(j => j.Code == CerebroDarklord.IXCHEL && j.Onde == MAO),
                j => j.Quantos(1, MAO, 1, CEMIT) == 2 && j.Compras == 2);
            yield return ("Darklord Amdusc da mao: descarta 2 e pega uma Darklord do cemiterio",
                todas.Where(j => j.Code == CerebroDarklord.AMDUSC && j.Onde == MAO),
                j => j.Quantos(1, MAO, 1, CEMIT) == 2 && j.Moveu(1, CEMIT, 1, MAO));
            yield return ("Shuffle Reborn de campo vazio: revive o monstro",
                todas.Where(j => j.Code == CerebroDarklord.SHUFFLE && j.Onde != CEMIT), j => j.Moveu(1, CEMIT, 1, CAMPO));
            yield return ("Shuffle Reborn do cemiterio: 1 carta minha volta ao deck e compro 1",
                todas.Where(j => j.Code == CerebroDarklord.SHUFFLE && j.Onde == CEMIT), j => j.Compras == 1);
        }

        public static int Run(string sa, string[] args)
        {
            bool diag = Array.IndexOf(args, "--diag") >= 0;
            int n = 200;
            int i = Array.IndexOf(args, "--n");
            if (i >= 0 && i + 1 < args.Length && int.TryParse(args[i + 1], out int nn) && nn > 0) n = nn;
            CerebroDarklord.Desligado.Clear();
            using var db = new DatabaseManager(sa);

            Check("`#cerebro darklord` e' aceito", Cerebros.Normalizar("darklord") == Cerebros.DARKLORD);
            Check("controle: nome desconhecido continua sendo o cerebro comum", Cerebros.Normalizar("darklords") == Cerebros.Normalizar(null));

            Log.Info($"=== A. o que cada efeito FEZ na mesa, em {n} duelos ===\n");
            var v = new Visto();
            for (int k = 1; k <= n; k++) Jogar(sa, (ulong)(k * 1111), Cerebros.DARKLORD, v);

            void Confere(string nome, List<Janela> js, Func<Janela, bool> ok)
            {
                js = js.Where(j => j.Sozinha).ToList();
                int bons = js.Count(ok);
                Check(nome, js.Count > 0 && bons == js.Count, $"({bons}/{js.Count})");
                if (diag)
                    foreach (var j in js.Where(x => !ok(x)).Take(4))
                        Log.Info($"        seed {j.Seed} t{j.Turno} de {j.Onde:x}: {j.Porque} | dele {j.DelesAntes}->{j.DelesDepois} mao dele {j.MaoDele} compras {j.Compras} lp {j.LpNpc} | "
                                 + string.Join("; ", j.Movs.Select(m => $"{db.Nome(m.Code)} {m.DeCtrl}:{m.De:x}->{m.Ctrl}:{m.Para:x}")));
            }
            foreach (var (code, nome, ok) in EFEITOS) Confere(nome, v.Janelas.Where(j => j.Code == code).ToList(), ok);
            foreach (var (nome, js, ok) in PorLugar(v.Janelas)) Confere(nome, js.ToList(), ok);

            // O Desire de pé (3000) já ganha de tudo o que o boneco tem, e o cérebro guarda
            // o efeito: para VER o efeito, um lote com essa economia desligada.
            CerebroDarklord.Desligado.Add("poupa");
            var d = new Visto();
            for (int k = 1; k <= n; k++) Jogar(sa, (ulong)(k * 1111), Cerebros.DARKLORD, d);
            CerebroDarklord.Desligado.Clear();
            Confere("Darklord Desire: manda 1 monstro dele para o cemiterio (economia desligada)",
                    d.Janelas.Where(j => j.Code == CerebroDarklord.DESIRE).ToList(), j => j.Quantos(0, CAMPO, 0, CEMIT) == 1);

            Check("Brain Jacker virado por mim toma o monstro...", v.RoubosDoJacker > 0, $"({v.RoubosDoJacker} vezes)");
            Check("...e ele fica: nao volta na End Phase", v.RoubosQueVoltaram == 0, $"({v.RoubosQueVoltaram} voltaram)");
            Check("Dark Honest: o ATK do monstro dele vai a ZERO na batalha",
                  v.AtaquesComHonest > 0 && v.HonestZerou == v.AtaquesComHonest, $"({v.HonestZerou}/{v.AtaquesComHonest})");
            Check("Toll: todo ataque dele com a carta em campo custa 500 LP",
                  v.AtaquesSobPedagio > 0 && v.PedagioPago == v.AtaquesSobPedagio, $"({v.PedagioPago}/{v.AtaquesSobPedagio})");
            Check("Toll Hike: ele descarta para atacar", v.CartasDoHike > 0, $"({v.CartasDoHike} cartas)");

            Check("nenhuma resposta do NPC foi recusada pelo motor", v.Recusas == 0, $"({v.Recusas})");
            Check("nenhum duelo travou nem pediu algo que o servidor nao sabe", v.Travou == 0 && v.SemSuporte == 0,
                  $"({v.Travou} travados, {v.SemSuporte} sem suporte)");

            Log.Info($"\n=== B. o placar, nos mesmos {n} duelos ===\n");
            var comum = new Visto();
            for (int k = 1; k <= n; k++) Jogar(sa, (ulong)(k * 1111), null, comum);
            Check("com o cerebro Darklord o deck ganha mais do que com o comum",
                  v.Vitorias > comum.Vitorias, $"({comum.Vitorias} -> {v.Vitorias} de {n})");

            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        // ------------------------------------------------------------ um duelo

        static void Jogar(string sa, ulong seed, string cerebro, Visto v)
        {
            using var duel = new InteractiveDuel(sa, Treino.DeckDoBoneco(), seed, 0x1000000UL, npc: true,
                                                 npcDeck: MAIN, extra: null, npcExtra: EXTRA, npcLeitura: true, npcCerebro: cerebro);
            v.Duelos++;
            var r = duel.Advance();
            int turno = 0, deles = 0, vezDe = 0, maoDele = 0;
            string porque = "";
            var abertas = new List<Janela>();
            var tollAbertas = new int[2]; bool hikeAberta = false;
            bool honest = false, pagou = false;
            var presos = new HashSet<uint>();          // tomados pelo Brain Jacker neste turno
            bool virouJacker = false;

            for (int guard = 0; guard < 900; guard++)
            {
                foreach (var e in r.events)
                {
                    var t = e.GetType();
                    int I(string nome) => Convert.ToInt32(t.GetProperty(nome)?.GetValue(e) ?? 0);
                    string S(string nome) => t.GetProperty(nome)?.GetValue(e) as string;
                    switch (S("type"))
                    {
                        case "turn": turno++; vezDe = I("player"); presos.Clear(); virouJacker = false; break;
                        case "retry": v.Recusas++; break;
                        case "end":
                            if (S("reason") == "guard") v.Travou++;
                            if (t.GetProperty("winner") != null && I("winner") == 1) v.Vitorias++;
                            break;
                        case "npc":
                            if (S("action") is "activate" or "chain" or "summon" or "reposition") porque = S("why") ?? "";
                            if (S("action") == "reposition" && porque.Contains("vira o Brain Jacker")) virouJacker = true;
                            break;
                        case "chaining" when I("controller") == 1:
                        {
                            uint c = Convert.ToUInt32(t.GetProperty("code").GetValue(e));
                            var j = new Janela { Code = c, Onde = (byte)I("loc"), Seed = seed, Turno = turno, Porque = porque, DelesAntes = deles, MaoDele = maoDele };
                            abertas.Add(j); v.Janelas.Add(j);
                            if (c == CerebroDarklord.HONEST) honest = true;
                            break;
                        }
                        case "fimcorrente":
                            foreach (var j in abertas) { j.DelesDepois = deles; j.Sozinha = abertas.Count == 1; }
                            abertas.Clear();
                            break;
                        case "draw":
                        {
                            int quantas = t.GetProperty("cards")?.GetValue(e) is System.Collections.IEnumerable cs ? cs.Cast<object>().Count() : 0;
                            if (I("player") == 0) maoDele += quantas;
                            foreach (var j in abertas) if (I("player") == 1) j.Compras += quantas; else j.ComprasDele += quantas;
                            break;
                        }
                        case "lp":
                            foreach (var j in abertas) if (I("player") == 1) j.LpNpc += I("delta"); else j.LpDele += I("delta");
                            if (I("player") == 0 && vezDe == 0 && I("delta") == -500) pagou = true;
                            break;
                        case "attack" when I("atkCtrl") == 0 && vezDe == 0:
                            if (tollAbertas[0] + tollAbertas[1] > 0) { v.AtaquesSobPedagio++; if (pagou) v.PedagioPago++; }
                            pagou = false;
                            break;
                        case "battle":
                            if (honest)
                            {
                                v.AtaquesComHonest++;
                                if (I(vezDe == 1 ? "defAtk" : "atkAtk") == 0) v.HonestZerou++;
                            }
                            honest = false;
                            break;
                        case "move":
                        {
                            var m = new Mov(Convert.ToUInt32(t.GetProperty("code").GetValue(e)), I("fromCtrl"), (byte)I("fromLoc"), I("controller"), (byte)I("loc"));
                            if (m.De == MAO && m.DeCtrl == 0) maoDele--;
                            if (m.Para == MAO && m.Ctrl == 0) maoDele++;
                            if (m.De == CAMPO && m.DeCtrl == 0) deles--;
                            if (m.Para == CAMPO && m.Ctrl == 0) deles++;
                            foreach (var j in abertas) j.Movs.Add(m);
                            int pos = I("pos");
                            if (m.Code == CerebroDarklord.TOLL)
                            {
                                if (m.Para == MAGIA && (pos & 0x5) != 0) tollAbertas[m.Ctrl]++;
                                else if (m.De == MAGIA && tollAbertas[m.DeCtrl] > 0) tollAbertas[m.DeCtrl]--;
                            }
                            if (hikeAberta && vezDe == 0 && abertas.Count == 0 && m.DeCtrl == 0 && m.De == MAO && m.Para == CEMIT) v.CartasDoHike++;
                            if (m.DeCtrl == 0 && m.De == CAMPO && m.Ctrl == 1 && m.Para == CAMPO && virouJacker)
                            { v.RoubosDoJacker++; presos.Add(m.Code); virouJacker = false; }
                            else if (m.DeCtrl == 1 && m.De == CAMPO && m.Ctrl == 0 && m.Para == CAMPO && presos.Contains(m.Code))
                                v.RoubosQueVoltaram++;
                            break;
                        }
                    }
                    if (S("type") == "chaining" && Convert.ToUInt32(t.GetProperty("code").GetValue(e)) == CerebroDarklord.TOLL_HIKE) hikeAberta = true;
                }
                if (r.ended || turno > 24) break;
                var q = r.question;
                if (q == null) break;
                if (q.kind == "unsupported") { v.SemSuporte++; break; }
                r = Treino.Boneco(duel, q);
            }
        }

        static void Check(string nome, bool ok, string extra = "")
        {
            if (ok) { _pass++; Log.Info($"  OK   {nome} {extra}"); }
            else { _fail++; Log.Err($"  FALHOU {nome} {extra}"); }
        }
    }
}

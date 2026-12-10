using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **O cérebro do Majestic** — `--test-cerebro-majestic`.
    ///
    /// Parte A são as LEITURAS (a receita do `AddMajesticProcedure`, quem pode ser
    /// material de quem, os filtros do Lua avaliados com `or`/`not`/arquétipo) e
    /// as DECISÕES isoladas, cada uma com par CONTROLE — sem ele, "não fez" não
    /// prova que alguém decidiu.
    ///
    /// Parte B é o deck Majestic Road do Yusei (a lista publicada em 09/12/2026,
    /// 19:52) jogando sozinho contra 40 Battle Ox, **100 duelos**, três vezes: com
    /// o cérebro de Sincro, com o do Majestic e com o do Majestic com TODAS as
    /// regras desligadas. A terceira tem de dar exatamente o mesmo que a primeira,
    /// duelo a duelo: é ela que prova que o ganho vem das regras e não do embrulho.
    /// Cem e não quatro porque o placar é uma taxa (≈1 em 3): com quatro seeds
    /// uma regra que atrapalha passa por uma que ajuda — foi assim que a primeira
    /// versão deste cérebro saiu com uma regra custando 9 Majestic em 100.
    ///
    /// **Modo diagnóstico** (qualquer um destes faz só jogar e escrever, sem
    /// asserção): `--cerebro sincro|majestic`, `--seed N`, `--n N` (as seeds
    /// 1111·i), `--sem regra,regra` (ver `CerebroMajestic.Desligado`) e `--diag`
    /// (cada compra, decisão e movimento do NPC no log).
    /// </summary>
    public static class TestCerebroMajestic
    {
        internal static readonly uint[] MAJESTIC_ROAD_MAIN =
        {
            20932152, 20932152, 20932152, 37799519, 37799519, 37799519, 63184227, 63184227, 63184227,
            63977008, 63977008, 63977008, 68543408, 68543408, 68543408, 21159309, 21159309, 21159309,
            91262474, 91262474, 91262474, 53855409, 53855409, 23571046, 23571046, 28859794, 28859794,
            36472900, 36472900, 365213, 365213, 365213, 37750912, 37750912, 37750912, 96363153,
            96363153, 96363153, 88901994, 88901994, 98273947, 98273947, 98273947, 98427577, 98427577,
            97077563, 47264717, 27196937, 20590784, 58120309,
        };
        internal static readonly uint[] MAJESTIC_ROAD_EXTRA =
        {
            60800381, 60800381, 63436931, 7841112, 2322421, 74860293, 44508094, 18013090, 59771339,
            42810973, 46195773, 3429238, 64880894, 37993923,
        };

        const uint MAJESTIC_STAR = 7841112, STARDUST = 44508094, BATTLE_OX = 5053103,
                   MAJESTIC_DRAGON = 21159309, XIAOLONG = 68543408, WURM = 91262474,
                   QUICKDRAW = 20932152, JUNK_SYNCHRON = 63977008, JUNK_WARRIOR = 60800381,
                   STARDUST_SYNCHRON = 37799519, ILLUMINATION = 37750912, FLASH = 27196937,
                   RUMBLE = 88901994, ARRIVE = 365213, DOPPELWARRIOR = 53855409, JUNK_DESTROYER = 74860293;
        const byte LOC_DECK = 0x1, LOC_HAND = 0x2, LOC_MZONE = 0x4, LOC_GRAVE = 0x10, LOC_EXTRA = 0x40;

        /// <summary>As regras do cérebro, pelo nome que `Desligado` entende.</summary>
        static readonly string[] REGRAS = { "invoca", "completa", "preparo", "pecas", "selecao", "opcao" };

        static int _pass, _fail;

        public static int Run(string sa, string[] args)
        {
            string[] diag = { "--cerebro", "--seed", "--n", "--sem", "--diag" };
            if (args.Any(a => diag.Contains(a))) return Diagnostico(sa, args);

            CerebroMajestic.Desligado.Clear();
            using (var db = new DatabaseManager(sa))
            {
                Log.Info("=== A. leituras: receita, material e filtros do Lua ===\n");
                Leituras(db);
                Log.Info("\n=== A. decisoes isoladas (com par controle) ===\n");
                Decisoes(db);
                Log.Info("\n=== B. 100 duelos: Majestic Road contra 40 Battle Ox ===\n");
                DueloReal(sa, db);
            }
            CerebroMajestic.Desligado.Clear();

            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        // ------------------------------------------------------------ mesa

        /// <summary>Uma mesa montada à mão: o meu campo (todo com a face para
        /// cima), a mão, o cemitério, a decklist de construção e o Extra.</summary>
        sealed class Mesa
        {
            public List<uint> Meu = new(), Dele = new(), Cemiterio = new(), Mao = new(), Deck = new();
            public uint[] Extra = MAJESTIC_ROAD_EXTRA;
        }

        static CerebroMajestic Cerebro(DatabaseManager db, Mesa m)
        {
            IReadOnlyList<(uint code, int pos, int seq)> Campo(int p) =>
                (p == 1 ? m.Meu : m.Dele).Select((c, i) => (c, 0x1, i)).ToList();
            var nucleo = new NpcBrain(db,
                fieldOf: p => p == 1 ? m.Meu : m.Dele,
                log: _ => { },
                handOf: p => p == 1 ? m.Mao : new List<uint>(),
                todoFieldPosOf: Campo);
            return new CerebroMajestic(nucleo, db, _ => { },
                campoDe: Campo,
                maoDe: p => p == 1 ? m.Mao : new List<uint>(),
                cemiterioDe: p => p == 1 ? m.Cemiterio : new List<uint>(),
                extraDe: p => p == 1 ? m.Extra : Array.Empty<uint>(),
                deckDe: p => p == 1 ? m.Deck : new List<uint>());
        }

        static InteractiveDuel.Act Act(uint code, int idx, byte loc, ulong desc = 0) =>
            new() { code = code, index = idx, location = loc, controller = 1, desc = desc };

        static InteractiveDuel.Sel Sel(uint code, int idx, byte loc, int seq = 0, byte ctrl = 1) =>
            new() { code = code, index = idx, location = loc, sequence = seq, controller = ctrl };

        static InteractiveDuel.Question Idle() => new() { kind = "idle", player = 1, canBattle = true, canEnd = true };

        static ulong Desc(uint code, int indice) => ((ulong)code << 20) | (uint)indice;

        // ------------------------------------------------------------ A. leituras

        static void Leituras(DatabaseManager db)
        {
            var c = Cerebro(db, new Mesa());
            var s = c.Sincro;

            // 1. A RECEITA. `Synchro.AddMajesticProcedure` não é `AddProcedure`: sem
            //    este leitor o Majestic Star não tinha receita nenhuma, e o cérebro
            //    de Sincro nunca o planejava.
            var r = s.ReceitaDe(MAJESTIC_STAR);
            Check("Majestic Star: Nivel 10, Majestic Dragon + Stardust POR NOME, e 1 nao-Tuner",
                  r != null && r.Nivel == 10 && r.Exige.OrderBy(x => x).SequenceEqual(new[] { MAJESTIC_DRAGON, STARDUST }.OrderBy(x => x))
                  && r.MinNaoTuner == 1 && r.MaxNaoTuner == 1,
                  r == null ? "(ilegivel)" : $"(Nv{r.Nivel}, exige=[{string.Join(",", r.Exige)}], nao-Tuner {r.MinNaoTuner}..{r.MaxNaoTuner})");
            var rs = s.ReceitaDe(STARDUST);
            Check("controle: o Stardust (AddProcedure) nao exige carta por nome", rs != null && rs.Exige.Length == 0);

            // 2. QUEM PODE SER MATERIAL DE QUEM — a trava sai do Lua do MATERIAL
            //    (`EFFECT_CANNOT_BE_SYNCHRO_MATERIAL`). O Majestic Dragon contava como
            //    Tuner de qualquer Sincro, e o Quickdraw como Tuner do Stardust.
            Check("o Majestic Dragon e' material do Majestic Star...", s.PodeSerMaterial(MAJESTIC_DRAGON, MAJESTIC_STAR));
            Check("...e NAO do Stardust (`not IsSetCard(SET_MAJESTIC)`)", !s.PodeSerMaterial(MAJESTIC_DRAGON, STARDUST));
            Check("o Quickdraw e' material do Junk Warrior (lista Synchron como material)...",
                  s.PodeSerMaterial(QUICKDRAW, JUNK_WARRIOR));
            Check("...e NAO do Stardust (`ListsArchetypeAsMaterial(SET_SYNCHRON)`)", !s.PodeSerMaterial(QUICKDRAW, STARDUST));
            Check("controle: o Junk Synchron, sem trava, e' material do Stardust", s.PodeSerMaterial(JUNK_SYNCHRON, STARDUST));

            // 3. O AVALIADOR DE FILTRO, em três valores. "Não sei" não é "não".
            Check("filtro: Nv7/8 Dragao aceita o Stardust",
                  FiltroLua.Avaliar("c:IsLevel(7,8) and c:IsRace(RACE_DRAGON)", db, 0, STARDUST) == true);
            Check("controle: o mesmo filtro recusa o Junk Warrior (Nv5 Guerreiro)",
                  FiltroLua.Avaliar("c:IsLevel(7,8) and c:IsRace(RACE_DRAGON)", db, 0, JUNK_WARRIOR) == false);
            Check("termo desconhecido e' 'nao sei' (null), nunca 'nao'",
                  FiltroLua.Avaliar("c:IsQualquerCoisa()", db, 0, STARDUST) == null);
            Check("'nao sei' OU verdadeiro = verdadeiro",
                  FiltroLua.Avaliar("c:IsQualquerCoisa() or c:IsMonster()", db, 0, STARDUST) == true);
            Check("'nao sei' E falso = falso", FiltroLua.Avaliar("c:IsQualquerCoisa() and c:IsSpell()", db, 0, STARDUST) == false);
            Check("`not c:IsCode(id)`: o Wurm nao alcanca a si mesmo", FiltroLua.Avaliar("not c:IsCode(id)", db, WURM, WURM) == false);

            // 4. O FILTRO DE CADA CARTA, achado pelo nome e pelo LUGAR que a chamada pede.
            Check("Stardust Wurm Invoca o Majestic Dragon (Dragao LUZ Nv1)",
                  db.FiltrosAceitam(WURM, MAJESTIC_DRAGON, soInvocacao: true, onde: LOC_GRAVE) == true);
            Check("controle: o Wurm nao Invoca outro Wurm (`not IsCode(id)`)",
                  db.FiltrosAceitam(WURM, WURM, soInvocacao: true, onde: LOC_GRAVE) == false);
            Check("Stardust Illumination alcanca o Stardust Synchron no deck (arquetipo)",
                  db.FiltrosAceitam(ILLUMINATION, STARDUST_SYNCHRON, soInvocacao: false, onde: LOC_DECK) == true);
            Check("controle: a Illumination nao alcanca o Junk Synchron (outro arquetipo)",
                  db.FiltrosAceitam(ILLUMINATION, JUNK_SYNCHRON, soInvocacao: false, onde: LOC_DECK) == false);
            Check("controle de LUGAR: nenhum filtro da Illumination procura no cemiterio (nao sei)",
                  db.FiltrosAceitam(ILLUMINATION, STARDUST_SYNCHRON, soInvocacao: false, onde: LOC_GRAVE) == null);
            Check("Stardust Flash revive o Stardust", db.FiltrosAceitam(FLASH, STARDUST, true, LOC_GRAVE) == true);
            Check("controle: a Flash nao revive o Junk Warrior", db.FiltrosAceitam(FLASH, JUNK_WARRIOR, true, LOC_GRAVE) == false);
            Check("Synchro Rumble (filtro em DUAS linhas, com `or`) revive o Stardust (Dragao Sincro Nv8)",
                  db.FiltrosAceitam(RUMBLE, STARDUST, true, LOC_GRAVE) == true);
            Check("...e o Majestic Dragon (Tuner)", db.FiltrosAceitam(RUMBLE, MAJESTIC_DRAGON, true, LOC_GRAVE) == true);
            Check("controle: a Rumble nao revive o Junk Warrior (Sincro Nv5, nao Tuner)",
                  db.FiltrosAceitam(RUMBLE, JUNK_WARRIOR, true, LOC_GRAVE) == false);
            Check("Arrive in Light poe no topo o Majestic Dragon (Dragao Nv1 do deck)",
                  db.FiltrosAceitam(ARRIVE, MAJESTIC_DRAGON, false, LOC_DECK) == true);
            Check("controle: o Arrive nao alcanca o Junk Synchron", db.FiltrosAceitam(ARRIVE, JUNK_SYNCHRON, false, LOC_DECK) == false);

            // 5. A MESA: o que falta, e quem é o não-Tuner livre.
            var comStardust = Cerebro(db, new Mesa { Meu = { STARDUST } });
            var m = comStardust.Ler(1);
            Check("Stardust em campo: ancora presente, falta o Majestic Dragon e o livre de Nivel 1",
                  m != null && m.Alvo == MAJESTIC_STAR && m.AncoraEmCampo && m.Faltam.SequenceEqual(new[] { MAJESTIC_DRAGON })
                  && m.FaltaLivre && m.NivelLivre == 1,
                  m == null ? "(null)" : $"(faltam [{string.Join(",", m.Faltam)}], livre Nv{m.NivelLivre})");
            var vazio = Cerebro(db, new Mesa()).Ler(1);
            Check("controle: campo vazio, sem ancora e faltando as duas pecas",
                  vazio != null && !vazio.AncoraEmCampo && vazio.Faltam.Count == 2);
            Check("controle: sem o Majestic Star no Extra, nao ha mesa (o cerebro so' repassa)",
                  Cerebro(db, new Mesa { Extra = MAJESTIC_ROAD_EXTRA.Where(x => x != MAJESTIC_STAR).ToArray() }).Ler(1) == null);
            Check("o Xiaolong e o Wurm sao o nao-Tuner livre (Nv1, sem trava)",
                  comStardust.EhLivre(XIAOLONG, m) && comStardust.EhLivre(WURM, m));
            Check("controle: o Majestic Dragon (peca por nome), o Junk Synchron (Tuner) e o Doppelwarrior (Nv2) nao",
                  !comStardust.EhLivre(MAJESTIC_DRAGON, m) && !comStardust.EhLivre(JUNK_SYNCHRON, m)
                  && !comStardust.EhLivre(DOPPELWARRIOR, m));

            // 6. O QUE CADA OPÇÃO DO ARRIVE FAZ, lido do corpo de cada ramo.
            var ramos = c.RamosDaOpcao(ARRIVE);
            bool tem(int i, string s) => ramos.TryGetValue(i, out var b) && b.Contains(s);
            Check("Arrive, ativacao: o ramo 0 tira da MAO e o ramo 1 do DECK (pela definicao do grupo)",
                  tem(0, "LOCATION_HAND") && tem(1, "LOCATION_DECK") && !tem(0, "LOCATION_DECK"));
            Check("Arrive, gatilho: o ramo 2 compra e o ramo 3 Invoca (pela funcao chamada)",
                  tem(2, "Duel.Draw") && tem(3, "SpecialSummon") && !tem(2, "SpecialSummon"));
        }

        // ------------------------------------------------------------ A. decisões

        static void Decisoes(DatabaseManager db)
        {
            // 1. O MAJESTIC, quando o motor o oferece — antes de outra Sincro que
            //    venha primeiro na lista.
            {
                var m = new Mesa { Meu = { STARDUST, MAJESTIC_DRAGON, XIAOLONG } };
                var q = Idle();
                q.spSummonable.Add(Act(JUNK_DESTROYER, 0, LOC_EXTRA));
                q.spSummonable.Add(Act(MAJESTIC_STAR, 1, LOC_EXTRA));
                var p = Cerebro(db, m).Decide(q, 1);
                Check("o motor oferece o Majestic: Invoca-o (e nao a Sincro que vem antes)",
                      p.Action == "spsummon" && p.Index == 1 && p.Why.StartsWith("[majestic]"), $"({p.Action} {p.Index}: {p.Why})");
                q.spSummonable.RemoveAt(1);
                var pc = Cerebro(db, m).Decide(q, 1);
                Check("controle: sem o Majestic oferecido, a decisao nao e' deste cerebro",
                      !pc.Why.StartsWith("[majestic]"), $"({pc.Action}: {pc.Why})");
            }

            // 2. COMPLETAR, com a âncora em campo: o Wurm se Invoca da mão (o livre)
            //    e o Majestic Dragon vem por Invocação-Normal. Fecha — vai o Wurm.
            {
                var m = new Mesa { Meu = { STARDUST }, Mao = { MAJESTIC_DRAGON, WURM } };
                var q = Idle();
                q.summonable.Add(Act(MAJESTIC_DRAGON, 0, LOC_HAND));
                q.activatable.Add(Act(WURM, 1, LOC_HAND, Desc(WURM, 0)));
                var p = Cerebro(db, m).Decide(q, 1);
                Check("Stardust em campo, Majestic Dragon e Wurm na mao: o Wurm se Invoca primeiro (o plano fecha)",
                      p.Action == "activate" && p.Index == 1 && p.Why.StartsWith("[majestic]"), $"({p.Action} {p.Index}: {p.Why})");

                // CONTROLE: sem o Wurm a conta não fecha neste turno — e o Majestic
                // Dragon NÃO vai sozinho à mesa (0/0 em campo é dano de graça).
                var m2 = new Mesa { Meu = { STARDUST }, Mao = { MAJESTIC_DRAGON } };
                var q2 = Idle();
                q2.summonable.Add(Act(MAJESTIC_DRAGON, 0, LOC_HAND));
                var p2 = Cerebro(db, m2).Decide(q2, 1);
                Check("controle: sem o livre, nao fecha — e o Majestic Dragon nao e' invocado sozinho",
                      !(p2.Action == "summon" && p2.Index == 0) && !p2.Why.StartsWith("[majestic]"), $"({p2.Action} {p2.Index}: {p2.Why})");
            }

            // 3. AS PEÇAS NÃO VÃO VIRADAS: setado, o Xiaolong não é material.
            {
                var m = new Mesa();
                var c = Cerebro(db, m);
                var q = Idle();
                q.settable.Add(Act(XIAOLONG, 0, LOC_HAND));
                q.settable.Add(Act(JUNK_SYNCHRON, 1, LOC_HAND));
                q.summonable.Add(Act(MAJESTIC_DRAGON, 2, LOC_HAND));
                q.summonable.Add(Act(JUNK_SYNCHRON, 3, LOC_HAND));
                var f = c.SemAsPecas(q, c.Ler(1));
                Check("o nucleo nao ve o Xiaolong para setar nem o Majestic Dragon para invocar",
                      !f.settable.Any(a => a.code == XIAOLONG) && !f.summonable.Any(a => a.code == MAJESTIC_DRAGON));
                Check("controle: o Junk Synchron (nao e' peca) continua nas duas listas",
                      f.settable.Any(a => a.code == JUNK_SYNCHRON) && f.summonable.Any(a => a.code == JUNK_SYNCHRON));
                Check("controle: a pergunta original nao e' tocada (o indice mora na opcao)", q.settable.Count == 2);
            }

            // 4. O QUE VAI PARA O TOPO (o Arrive tira do deck).
            {
                var q = new InteractiveDuel.Question
                {
                    kind = "selectcard", player = 1, selMin = 1, selMax = 1, askCode = ARRIVE,
                };
                q.choices.Add(Sel(XIAOLONG, 0, LOC_DECK));
                q.choices.Add(Sel(MAJESTIC_DRAGON, 1, LOC_DECK));
                q.choices.Add(Sel(WURM, 2, LOC_DECK));
                var s = Cerebro(db, new Mesa()).DecideSelect(q, 1);
                Check("Arrive: poe o Majestic Dragon no topo (a peca que so' ele acha)",
                      s.Count == 1 && s[0] == 1, $"(veio [{string.Join(",", s)}])");
                var sc = Cerebro(db, new Mesa { Mao = { MAJESTIC_DRAGON } }).DecideSelect(q, 1);
                Check("controle: com o Majestic Dragon ja' na mao, vem um nao-Tuner livre (nao a segunda copia)",
                      sc.Count == 1 && sc[0] != 1, $"(veio [{string.Join(",", sc)}])");
            }

            // 5. A OPÇÃO DO ARRIVE.
            {
                var ativa = new InteractiveDuel.Question { kind = "option", player = 1 };
                ativa.options.Add(Desc(ARRIVE, 0));
                ativa.options.Add(Desc(ARRIVE, 1));
                Check("ativacao do Arrive: tira do DECK (da mao seria comprar de novo o que ja' tenho)",
                      Cerebro(db, new Mesa()).DecideOption(ativa, 1) == 1);

                var gatilho = new InteractiveDuel.Question { kind = "option", player = 1 };
                gatilho.options.Add(Desc(ARRIVE, 2));
                gatilho.options.Add(Desc(ARRIVE, 3));
                int o = Cerebro(db, new Mesa { Meu = { STARDUST }, Mao = { MAJESTIC_DRAGON } }).DecideOption(gatilho, 1);
                Check("gatilho do Arrive com o Stardust em campo e o Majestic Dragon na mao: INVOCA", o == 1, $"(veio {o})");
                int oc = Cerebro(db, new Mesa { Meu = { STARDUST } }).DecideOption(gatilho, 1);
                Check("controle: sem a peca na mao, compra", oc == 0, $"(veio {oc})");
            }
        }

        // ------------------------------------------------------------ B. duelo real

        static void DueloReal(string sa, DatabaseManager db)
        {
            const int N = 100;
            var seeds = Enumerable.Range(1, N).Select(i => (ulong)(i * 1111)).ToArray();

            List<Placar> Rodada(string cerebro, IEnumerable<string> sem)
            {
                CerebroMajestic.Desligado.Clear();
                foreach (var s in sem) CerebroMajestic.Desligado.Add(s);
                var r = seeds.Select(seed => Jogar(sa, db, seed, cerebro, false)).ToList();
                CerebroMajestic.Desligado.Clear();
                return r;
            }

            var sincro = Rodada("sincro", Array.Empty<string>());
            var majestic = Rodada("majestic", Array.Empty<string>());
            var nada = Rodada("majestic", REGRAS);

            int Maj(List<Placar> l) => l.Count(p => p.Majestic);
            int Std(List<Placar> l) => l.Count(p => p.Sincros.Contains("Stardust Dragon"));
            Log.Info($"  cerebro de Sincro:           Majestic em {Maj(sincro)}/{N}, Stardust em {Std(sincro)}/{N}");
            Log.Info($"  cerebro do Majestic:         Majestic em {Maj(majestic)}/{N}, Stardust em {Std(majestic)}/{N}");
            Log.Info($"  Majestic sem regra nenhuma:  Majestic em {Maj(nada)}/{N}, Stardust em {Std(nada)}/{N}");

            // A margem: o placar é uma taxa de ~1 em 3, e em 100 duelos o desvio é
            // ~5. Dez a mais é o dobro do desvio — em 09/12/2026 eram 33 × 12.
            Check("o cerebro do Majestic faz o Majestic em ao menos 10 duelos a mais que o de Sincro",
                  Maj(majestic) >= Maj(sincro) + 10, $"({Maj(majestic)} x {Maj(sincro)})");
            Check("...sem perder o Stardust no caminho", Std(majestic) >= Std(sincro), $"({Std(majestic)} x {Std(sincro)})");
            int iguais = Enumerable.Range(0, N).Count(i => nada[i].Sincros.SequenceEqual(sincro[i].Sincros));
            Check("controle: com TODAS as regras desligadas, cada duelo e' identico ao do cerebro de Sincro",
                  iguais == N, $"({iguais}/{N} identicos)");
            int travou = sincro.Concat(majestic).Concat(nada).Count(p => p.Travou);
            Check("nenhum duelo travou", travou == 0, $"({travou})");
        }

        // ------------------------------------------------------------ diagnóstico

        static int Diagnostico(string sa, string[] args)
        {
            bool diag = Array.IndexOf(args, "--diag") >= 0;
            string cerebro = Valor(args, "--cerebro") ?? "sincro";
            string rotulo = cerebro;
            var seeds = new ulong[] { 1111UL, 2222UL, 3333UL, 4444UL, 5555UL, 6666UL };
            if (ulong.TryParse(Valor(args, "--seed"), out ulong uma)) seeds = new[] { uma };
            if (int.TryParse(Valor(args, "--n"), out int n) && n > 0)
                seeds = Enumerable.Range(1, n).Select(i => (ulong)(i * 1111)).ToArray();
            string sem = Valor(args, "--sem");
            CerebroMajestic.Desligado.Clear();
            if (sem != null)
            {
                foreach (var s in sem.Split(',', StringSplitOptions.RemoveEmptyEntries)) CerebroMajestic.Desligado.Add(s.Trim());
                rotulo += " sem " + sem;
            }
            using var db = new DatabaseManager(sa);
            int majestics = 0, stardusts = 0;
            foreach (var seed in seeds)
            {
                var p = Jogar(sa, db, seed, cerebro, diag);
                if (p.Majestic) majestics++;
                if (p.Sincros.Contains("Stardust Dragon")) stardusts++;
                Log.Info($"  seed {seed} [{rotulo}]: {p.Sincros.Count} Sincro(s) [{string.Join(", ", p.Sincros)}]" +
                         (p.Majestic ? "  MAJESTIC" : "") + (p.Travou ? "  TRAVOU" : ""));
            }
            CerebroMajestic.Desligado.Clear();
            Log.Info($"  TOTAL [{rotulo}]: Majestic em {majestics}/{seeds.Length}, Stardust em {stardusts}/{seeds.Length}");
            return 0;
        }

        static string Valor(string[] args, string flag)
        {
            int i = Array.IndexOf(args, flag);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        sealed class Placar
        {
            public List<string> Sincros = new();
            public bool Majestic, Travou;
        }

        static Placar Jogar(string sa, DatabaseManager db, ulong seed, string cerebro, bool diag)
        {
            var humano = Enumerable.Repeat(BATTLE_OX, 40).ToArray();
            var extraSet = new HashSet<uint>(MAJESTIC_ROAD_EXTRA);
            var placar = new Placar();
            using var duel = new InteractiveDuel(sa, humano, seed, 0x1000000UL, npc: true,
                                                 npcDeck: MAJESTIC_ROAD_MAIN, extra: null,
                                                 npcExtra: MAJESTIC_ROAD_EXTRA, npcCerebro: cerebro);
            var r = duel.Advance();
            int turno = 0;
            for (int guard = 0; guard < 400; guard++)
            {
                foreach (var e in r.events)
                {
                    var t = e.GetType();
                    string kind = t.GetProperty("type")?.GetValue(e) as string;
                    if (kind == "end" && (t.GetProperty("reason")?.GetValue(e) as string) == "guard") placar.Travou = true;
                    if (kind == "turn") turno++;
                    if (diag && kind == "draw" && Convert.ToInt32(t.GetProperty("player")?.GetValue(e) ?? 0) == 1
                        && t.GetProperty("cards")?.GetValue(e) is System.Collections.IEnumerable cs)
                        Log.Info($"    [t{turno}] compra: {string.Join(", ", cs.Cast<object>().Select(o => db.Nome(Convert.ToUInt32(o.GetType().GetProperty("code")?.GetValue(o) ?? 0u))))}");
                    if (diag && kind == "npc")
                        Log.Info($"    [t{turno}] {t.GetProperty("action")?.GetValue(e)}: {t.GetProperty("why")?.GetValue(e)}");
                    if (kind == "move")
                    {
                        uint code = Convert.ToUInt32(t.GetProperty("code")?.GetValue(e) ?? 0u);
                        byte loc = Convert.ToByte(t.GetProperty("loc")?.GetValue(e) ?? (byte)0);
                        byte from = Convert.ToByte(t.GetProperty("fromLoc")?.GetValue(e) ?? (byte)0);
                        byte ctrl = Convert.ToByte(t.GetProperty("controller")?.GetValue(e) ?? (byte)0);
                        if (diag && ctrl == 1 && code != 0)
                            Log.Info($"    [t{turno}]   move {db.Nome(code)} {Loc(from)}->{Loc(loc)}");
                        if (ctrl == 1 && from == LOC_EXTRA && loc == LOC_MZONE && extraSet.Contains(code))
                        {
                            placar.Sincros.Add(db.Nome(code));
                            if (code == MAJESTIC_STAR) placar.Majestic = true;
                        }
                    }
                }
                if (r.ended || turno > 12) break;
                var q = r.question;
                if (q == null) break;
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

        static string Loc(byte l) => l switch
        {
            LOC_DECK => "deck", LOC_HAND => "mao", LOC_MZONE => "campo", 0x8 => "mag/arm",
            LOC_GRAVE => "cemit", 0x20 => "banida", LOC_EXTRA => "extra", _ => $"0x{l:x}",
        };

        static void Check(string nome, bool ok, string extra = "")
        {
            if (ok) { _pass++; Log.Info($"  OK   {nome} {extra}"); }
            else { _fail++; Log.Err($"  FALHOU {nome} {extra}"); }
        }
    }
}

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **O TREINO de um deck de NPC** — `--treino &lt;arquivo.ydk&gt; [--n N] [--seed S] [--diag]`
    /// (16/12/2026, para o Pegasus difícil e o Hercules Beetle).
    ///
    /// O `--cobertura` responde "o cérebro ESCOLHE esta carta numa mesa montada à
    /// mão?"; isto responde a pergunta seguinte, a de duelo: **jogando de verdade,
    /// o que ele faz com cada carta do deck?** O NPC joga N duelos (seeds 1111,
    /// 2222…) contra um boneco que invoca o primeiro monstro que puder e ataca com
    /// tudo, e sai um placar POR CARTA: quantas vezes chegou à mão, quantas foi
    /// usada (invocada, ativada da mão ou de campo, setada) e com qual razão do
    /// cérebro. Carta que chega à mão e nunca sai é o que ensinar.
    ///
    /// O boneco é de propósito simples e de corpo VARIADO, com Normais e monstros de EFEITO:
    /// a maior parte do que se ensina depende de haver monstro do outro lado
    /// (absorver, prender, inverter ATK/DEF) e de levar ataque.
    ///
    /// Sem asserção: é ferramenta de leitura. Com `--diag`, cada compra, decisão e
    /// movimento do NPC vai para o log.
    /// </summary>
    public static class Treino
    {
        // O boneco: Normais (Battle Ox, Vorse Raider, Mystical Elf) e monstros de EFEITO de
        // statline torto — Zombyra 2100/500, Spear Dragon 1900/0 e o Big Shield Gardna de
        // 100/2600. Sem efeito do outro lado o Inverse Universe e o Millennium-Eyes
        // Illusionist nem abrem janela; e o Gardna e' o caso em que a troca atrapalha.
        const uint BATTLE_OX = 5053103, MYSTICAL_ELF = 15025844, VORSE_RAIDER = 14898066,
                   ZOMBYRA = 88472456, SPEAR_DRAGON = 31553716, BIG_SHIELD_GARDNA = 65240384;
        const byte LOC_DECK = 0x1, LOC_HAND = 0x2, LOC_MZONE = 0x4, LOC_SZONE = 0x8, LOC_GRAVE = 0x10,
                   LOC_REMOVED = 0x20, LOC_EXTRA = 0x40;

        sealed class Uso
        {
            public int NaMao, Invocada, Ativada, Setada, Descartada;
            public readonly Dictionary<string, int> Razoes = new();
        }

        public static int Run(string sa, string[] args)
        {
            int i = Array.IndexOf(args, "--treino");
            string caminho = i + 1 < args.Length ? args[i + 1] : null;
            if (string.IsNullOrWhiteSpace(caminho) || !File.Exists(caminho))
            {
                Log.Err($"uso: --treino <arquivo.ydk> [--n N] [--seed S] [--diag]   (nao achei '{caminho}')");
                return 2;
            }
            var (main, extra, cerebro) = LerYdk(caminho);
            int n = int.TryParse(Valor(args, "--n"), out int nn) && nn > 0 ? nn : 10;
            var seeds = Enumerable.Range(1, n).Select(k => (ulong)(k * 1111)).ToArray();
            if (ulong.TryParse(Valor(args, "--seed"), out ulong uma)) seeds = new[] { uma };
            bool diag = Array.IndexOf(args, "--diag") >= 0;
            // `--cerebro x` troca o do .ydk; `--sem a,b` desliga regras do Darklord;
            // `--leitura` joga no nível avançado (o do Bakura).
            cerebro = Valor(args, "--cerebro") ?? cerebro;
            bool leitura = Array.IndexOf(args, "--leitura") >= 0;
            // `--seta`: o boneco SETA o que não briga (ATK < 1500) e leva 6 Petit Dragon
            // (600/700). Sem isto ele nunca baixa carta virada, e a `sonda` nem roda.
            _seta = Array.IndexOf(args, "--seta") >= 0;
            CerebroDarklord.Desligado.Clear(); NpcBrain.Desligado.Clear();
            foreach (var r in (Valor(args, "--sem") ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries))
            { CerebroDarklord.Desligado.Add(r.Trim()); NpcBrain.Desligado.Add(r.Trim()); }

            using var db = new DatabaseManager(sa);
            _atkDoBoneco = c => db.Stats(c).AtkValue;
            var usos = new Dictionary<uint, Uso>();
            Uso U(uint c) => usos.TryGetValue(c, out var u) ? u : usos[c] = new Uso();
            int vitorias = 0, derrotas = 0, outros = 0;

            Log.Info($"=== treino de {Path.GetFileName(caminho)} ({main.Count} no main, {extra.Count} no extra"
                     + (cerebro != null ? $", cerebro {cerebro}" : "") + $") — {seeds.Length} duelo(s) ===");
            foreach (var seed in seeds)
            {
                var (res, turnos, lpNpc, lpBoneco) = Jogar(sa, db, seed, main, extra, cerebro, leitura, diag, U);
                if (res == 1) vitorias++; else if (res == 0) derrotas++; else outros++;
                Log.Info($"  seed {seed}: {(res == 1 ? "NPC venceu" : res == 0 ? "NPC perdeu" : "sem vencedor")} em {turnos} turno(s) — LP npc {lpNpc} x boneco {lpBoneco}");
            }
            Log.Info($"  PLACAR: {vitorias} vitoria(s), {derrotas} derrota(s), {outros} sem vencedor");
            Log.Info("");
            Log.Info("-- POR CARTA (mao = vezes que chegou a mao; usou = invocou + ativou + setou) --");
            foreach (var code in main.Concat(extra).Distinct().OrderBy(c => db.Nome(c)))
            {
                var u = U(code);
                int usou = u.Invocada + u.Ativada + u.Setada;
                string marca = u.NaMao > 0 && usou == 0 ? "NUNCA" : usou == 0 ? "  -  " : "  ok ";
                Log.Info($"  {marca} {code,-9} {db.Nome(code),-40} mao {u.NaMao,3} | invocou {u.Invocada,2} ativou {u.Ativada,2} setou {u.Setada,2} descartou {u.Descartada,2}");
                foreach (var (why, k) in u.Razoes.OrderByDescending(x => x.Value).Take(3))
                    Log.Info($"          {k}x {why}");
            }
            return 0;
        }

        /// <summary>Um duelo. Devolve o vencedor do ponto de vista do NPC (1 = ele).</summary>
        static (int res, int turnos, int lpNpc, int lpBoneco) Jogar(string sa, DatabaseManager db, ulong seed,
            List<uint> main, List<uint> extra, string cerebro, bool leitura, bool diag, Func<uint, Uso> U)
        {
            using var duel = new InteractiveDuel(sa, DeckDoBoneco(), seed, 0x1000000UL, npc: true,
                                                 npcDeck: main.ToArray(), extra: null,
                                                 npcExtra: extra.ToArray(), npcLeitura: leitura, npcCerebro: cerebro);
            var r = duel.Advance();
            int turno = 0, vencedor = -1;
            int[] lp = { 8000, 8000 };
            if (diag) Log.Info($"  --- seed {seed} ---");
            for (int guard = 0; guard < 900; guard++)
            {
                foreach (var e in r.events)
                {
                    var t = e.GetType();
                    object P(string nome) => t.GetProperty(nome)?.GetValue(e);
                    string kind = P("type") as string;
                    switch (kind)
                    {
                        case "turn": turno++; if (diag) Log.Info($"    [t{turno}] turno do {(Convert.ToInt32(P("player") ?? 0) == 1 ? "NPC" : "boneco")}"); break;
                        case "end": if (P("winner") != null) vencedor = Convert.ToInt32(P("winner")); break;
                        case "lp":
                            lp[Convert.ToInt32(P("player") ?? 0) & 1] = Convert.ToInt32(P("lp") ?? 0);
                            break;
                        case "draw" when Convert.ToInt32(P("player") ?? 0) == 1 && P("cards") is System.Collections.IEnumerable cs:
                        {
                            var codes = cs.Cast<object>().Select(o => Convert.ToUInt32(o.GetType().GetProperty("code")?.GetValue(o) ?? 0u)).ToList();
                            foreach (var c in codes) if (c != 0) U(c).NaMao++;
                            if (diag) Log.Info($"    [t{turno}] compra: {string.Join(", ", codes.Select(c => db.Nome(c)))}");
                            break;
                        }
                        case "npc":
                        {
                            string acao = P("action") as string, why = P("why") as string;
                            if (diag) Log.Info($"    [t{turno}] {acao}: {why}");
                            break;
                        }
                        case "chaining" when Convert.ToInt32(P("controller") ?? 0) == 1:
                        {
                            uint c = Convert.ToUInt32(P("code") ?? 0u);
                            if (c != 0) U(c).Ativada++;
                            if (diag) Log.Info($"    [t{turno}]   ATIVA {db.Nome(c)}");
                            break;
                        }
                        case "move" when Convert.ToByte(P("fromCtrl") ?? (byte)0) == 1 || Convert.ToByte(P("controller") ?? (byte)0) == 1:
                        {
                            uint c = Convert.ToUInt32(P("code") ?? 0u);
                            byte de = Convert.ToByte(P("fromLoc") ?? (byte)0), para = Convert.ToByte(P("loc") ?? (byte)0);
                            byte ctrl = Convert.ToByte(P("controller") ?? (byte)0), deCtrl = Convert.ToByte(P("fromCtrl") ?? (byte)0);
                            if (c != 0 && deCtrl == 1)
                            {
                                if ((de == LOC_HAND || de == LOC_EXTRA) && para == LOC_MZONE) U(c).Invocada++;
                                if (de == LOC_HAND && para == LOC_SZONE && Convert.ToInt32(P("pos") ?? 0) is int pos && (pos & 0xA) != 0) U(c).Setada++;
                                if (de == LOC_HAND && para == LOC_GRAVE) U(c).Descartada++;
                            }
                            if (diag && c != 0 && (ctrl == 1 || deCtrl == 1))
                                Log.Info($"    [t{turno}]   move {db.Nome(c)} {Loc(de)}->{Loc(para)}{(ctrl != deCtrl ? $" (agora do {(ctrl == 1 ? "NPC" : "boneco")})" : "")}");
                            break;
                        }
                    }
                }
                if (r.ended || turno > 24) break;
                var q = r.question;
                if (q == null) break;
                r = Boneco(duel, q);
            }
            return (vencedor == 1 ? 1 : vencedor == 0 ? 0 : -1, turno, lp[1], lp[0]);
        }

        internal static uint[] DeckDoBoneco() =>
            Enumerable.Repeat(BATTLE_OX, 8).Concat(Enumerable.Repeat(VORSE_RAIDER, 6))
                      .Concat(Enumerable.Repeat(MYSTICAL_ELF, 6)).Concat(Enumerable.Repeat(ZOMBYRA, 8))
                      .Concat(Enumerable.Repeat(SPEAR_DRAGON, 6)).Concat(Enumerable.Repeat(BIG_SHIELD_GARDNA, 6))
                      .Concat(Enumerable.Repeat(PETIT_DRAGON, _seta ? 6 : 0)).ToArray();

        const uint PETIT_DRAGON = 75356564; // 600/700: o virado FRACO, o do relato (21/12/2026)
        static bool _seta;
        static Func<uint, int> _atkDoBoneco = _ => 0;

        /// <summary>Com `--seta`: o monstro que não briga (ATK &lt; 1500) vai virado.</summary>
        static InteractiveDuel.Act? ParaSetar(InteractiveDuel.Question q) =>
            _seta && q.settable.Any(a => _atkDoBoneco(a.code) < 1500)
                ? q.settable.First(a => _atkDoBoneco(a.code) < 1500) : null;

        /// <summary>O boneco: invoca o que der, ataca com tudo, nunca encadeia.</summary>
        internal static InteractiveDuel.Result Boneco(InteractiveDuel duel, InteractiveDuel.Question q) => q.kind switch
        {
            "idle" when ParaSetar(q) is { } s => duel.Respond("setmonster", s.index),
            "idle" => q.summonable.Count > 0 ? duel.Respond("summon", q.summonable[0].index)
                    : q.canBattle ? duel.Respond("battle", 0)
                    : duel.Respond("endturn", 0),
            "battle" => q.attackers.Count > 0 ? duel.Respond("attack", q.attackers[0].index)
                      : duel.Respond("endbattle", 0),
            "place" => duel.Respond("place", q.zones.Count > 0 ? q.zones[0] : 0),
            "position" => duel.Respond("position", 0x1),
            // O gatilho OBRIGATÓRIO (dois Zombyra de uma vez) não se passa: o motor
            // recusa o −1 e o duelo fica no laço até o guarda (era o seed 19998).
            "chain" => duel.Respond("chain", q.chainForced && q.choices.Count > 0 ? q.choices[0].index : -1),
            "yesno" => duel.Respond("yesno", 0),
            "selectcard" or "selecttribute" or "selectsum" => duel.Respond("select", 0,
                q.choices.Take(Math.Max(1, q.selMin)).Select(c => c.index).ToList()),
            "selectunselect" => q.canFinish || q.choices.Count == 0
                ? duel.Respond("finishselect", 0)
                : duel.Respond("pick", q.choices[0].index),
            _ => duel.Respond("endturn", 0),
        };

        static (List<uint> main, List<uint> extra, string cerebro) LerYdk(string caminho)
        {
            var main = new List<uint>();
            var extra = new List<uint>();
            string cerebro = null;
            var alvo = main;
            foreach (var bruta in File.ReadAllLines(caminho))
            {
                var l = bruta.Trim();
                if (l.StartsWith("#cerebro ")) cerebro = l.Substring(9).Trim();
                else if (l == "#main") alvo = main;
                else if (l == "#extra") alvo = extra;
                else if (l.StartsWith("!side")) alvo = null;
                else if (alvo != null && uint.TryParse(l, out uint id)) alvo.Add(id);
            }
            return (main, extra, cerebro);
        }

        static string Valor(string[] args, string flag)
        {
            int i = Array.IndexOf(args, flag);
            return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
        }

        static string Loc(byte l) => l switch
        {
            LOC_DECK => "deck", LOC_HAND => "mao", LOC_MZONE => "campo", LOC_SZONE => "mag/arm",
            LOC_GRAVE => "cemit", LOC_REMOVED => "banida", LOC_EXTRA => "extra", _ => $"0x{l:x}",
        };
    }
}

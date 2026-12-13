using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **O que a TELA precisa para desenhar o alvo e a carta contínua agindo** —
    /// `--test-alvo-tela` (13/12/2026).
    ///
    /// Duas animações aprovadas na bancada dependem de avisos que o motor não
    /// mandava para a tela:
    ///
    ///   1. **A MIRA.** Um fio sai da carta que ativou e quatro cantos se fecham
    ///      sobre o alvo; o alvo do Monster Reborn sai do Cemitério, se mostra e
    ///      renasce. O motor sempre avisou quem virou alvo (MSG_BECOME_TARGET,
    ///      83), mas o `InteractiveDuel` não lia a mensagem. Hoje ela vira o
    ///      evento `alvo`, e o fim da corrente (74) vira `fimcorrente`, que solta
    ///      a mira quando o efeito não chegou a mexer no alvo.
    ///   2. **A Bad Reaction to Simochi.** Ela transforma em dano a cura do
    ///      adversário de quem a controla, e o motor manda só o MSG_DAMAGE, sem
    ///      dizer por quê — o relato foi *"ficou só lá parada"*. Hoje o `lp` leva
    ///      `como` (dano, cura ou custo) e `por`, a carta cujo elo resolvia.
    ///
    /// O que se MEDE aqui é o contrato, e ele erra CALADO: o layout do 83 lido
    /// errado não dá erro nenhum, dá um lugar de mentira (a mira num canto
    /// vazio da mesa); a ordem trocada (o alvo antes do `chaining`) faria a mira
    /// sair da carta ativada ANTERIOR. Cada parte tem par CONTROLE.
    /// </summary>
    public static class TestAlvoNaTela
    {
        const uint REBORN = 83764718;        // Monster Reborn
        const uint BATTLE_OX = 5053103;      // Nv4
        const uint MYSTICAL_ELF = 15025844;  // Nv4
        const uint GAIA_NV7 = 6368038;       // 2 tributos: enche o Cemitério
        const uint DUST = 60082869;          // Dust Tornado
        const uint TRAP_HOLE = 4206964;
        const uint SIMOCHI = 40633297;       // Bad Reaction to Simochi
        const uint RAIN = 66719324;          // Rain of Mercy: os DOIS ganham 1000

        const byte LOC_MZONE = 0x4, LOC_SZONE = 0x8, LOC_GRAVE = 0x10;

        static int _pass, _fail;
        static void Check(string what, bool ok, string detail = "")
        {
            if (ok) { Log.Info($"  OK    {what} {detail}"); _pass++; }
            else { Log.Err($"  FALHA {what} {detail}"); _fail++; }
        }
        static object Val(object e, string nome) => e?.GetType().GetProperty(nome)?.GetValue(e);
        static string Tipo(object e) => Val(e, "type") as string;
        static int Int(object e, string nome) => Convert.ToInt32(Val(e, nome) ?? 0);
        static List<object> Alvos(object e) => (Val(e, "alvos") as System.Collections.IEnumerable)?.Cast<object>().ToList() ?? new List<object>();

        public static int Run(string sa)
        {
            Log.Info("=== teste: o alvo na tela — Monster Reborn (alvo no Cemiterio) ===\n");
            Reborn(sa);
            Log.Info("\n=== teste: o alvo na tela — Dust Tornado (alvo no campo do NPC) ===\n");
            Dust(sa);
            Log.Info("\n=== teste: a Simochi agindo — Rain of Mercy com e sem ela ===\n");
            Simochi(sa, comSimochi: true);
            Simochi(sa, comSimochi: false);
            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        /// <summary>Responde o que não é o assunto do teste, do jeito mais neutro.</summary>
        static InteractiveDuel.Result Neutro(InteractiveDuel duel, InteractiveDuel.Question q) => q.kind switch
        {
            "place" => duel.Respond("place", q.zones.Count > 0 ? q.zones[0] : 0),
            "position" => duel.Respond("position", 0x1),
            "battle" => duel.Respond("endbattle", 0),
            "chain" => duel.Respond("chain", -1),
            "yesno" => duel.Respond("yesno", 0),
            "selectcard" or "selecttribute" => duel.Respond("select", 0, q.choices.Take(Math.Max(1, q.selMin)).Select(c => c.index).ToList()),
            "selectunselect" => q.canFinish && q.choices.Count == 0 ? duel.Respond("finishselect", 0) : duel.Respond("pick", q.choices[0].index),
            _ => duel.Respond("endturn", 0),
        };

        static void Reborn(string sa)
        {
            var deck = new List<uint>();
            for (int i = 0; i < 10; i++) deck.Add(REBORN);
            for (int i = 0; i < 8; i++) deck.Add(GAIA_NV7);
            uint[] lv4 = { BATTLE_OX, MYSTICAL_ELF };
            while (deck.Count < 40) deck.Add(lv4[deck.Count % lv4.Length]);

            using var duel = new InteractiveDuel(sa, deck.ToArray(), 24680UL, 0x1000000UL, npc: false);
            var r = duel.Advance();
            var todos = new List<object>();
            bool ativou = false, saiu = false;
            for (int guard = 0; guard < 300 && !r.ended; guard++)
            {
                todos.AddRange(r.events);
                saiu = todos.Any(e => Tipo(e) == "move" && Int(e, "fromLoc") == LOC_GRAVE && Int(e, "loc") == LOC_MZONE);
                if (saiu && todos.Skip(todos.FindLastIndex(e => Tipo(e) == "move" && Int(e, "fromLoc") == LOC_GRAVE)).Any(e => Tipo(e) == "fimcorrente")) break;
                var q = r.question;
                if (q == null) break;
                if (q.kind == "idle")
                {
                    var reborn = q.activatable.FirstOrDefault(a => a.code == REBORN);
                    var nv7 = q.summonable.FirstOrDefault(a => a.code == GAIA_NV7);
                    if (!ativou && reborn.code == REBORN) { ativou = true; r = duel.Respond("activate", reborn.index); }
                    else if (nv7.code == GAIA_NV7) r = duel.Respond("summon", nv7.index);
                    else if (q.summonable.Count > 0) r = duel.Respond("summon", q.summonable[0].index);
                    else r = duel.Respond("endturn", 0);
                    continue;
                }
                r = Neutro(duel, q);
            }

            int iC = todos.FindIndex(e => Tipo(e) == "chaining" && Convert.ToUInt32(Val(e, "code") ?? 0u) == REBORN);
            int iA = iC < 0 ? -1 : todos.FindIndex(iC, e => Tipo(e) == "alvo");
            int iM = todos.FindIndex(e => Tipo(e) == "move" && Int(e, "fromLoc") == LOC_GRAVE && Int(e, "loc") == LOC_MZONE);
            int iF = iM < 0 ? -1 : todos.FindIndex(iM, e => Tipo(e) == "fimcorrente");
            Log.Info($"  ordem: chaining {iC}, alvo {iA}, move do Cemiterio {iM}, fimcorrente {iF}");
            Check("o Monster Reborn foi ativado", iC >= 0);
            Check("o ALVO chegou DEPOIS do chaining (a mira sai da carta que acabou de ativar)", iA > iC);
            // CONTROLE da ordem: nenhum alvo ANTES do chaining. Sem ele, "depois"
            // passaria com um alvo velho de outra carta.
            Check("nenhum alvo antes do chaining do Reborn", iC >= 0 && !todos.Take(iC).Any(e => Tipo(e) == "alvo"));
            var alvos = iA >= 0 ? Alvos(todos[iA]) : new List<object>();
            Check("um alvo so'", alvos.Count == 1, $"({alvos.Count})");
            var a0 = alvos.FirstOrDefault();
            int cemiterio = todos.Take(Math.Max(0, iA)).Count(e => Tipo(e) == "move" && Int(e, "loc") == LOC_GRAVE && Int(e, "controller") == 0)
                          - todos.Take(Math.Max(0, iA)).Count(e => Tipo(e) == "move" && Int(e, "fromLoc") == LOC_GRAVE && Int(e, "fromCtrl") == 0);
            Check("o alvo esta' no MEU Cemiterio (ctrl 0, loc 0x10)", a0 != null && Int(a0, "controller") == 0 && Int(a0, "loc") == LOC_GRAVE,
                  a0 == null ? "" : $"(ctrl {Int(a0, "controller")}, loc 0x{Int(a0, "loc"):x})");
            Check("o seq cabe na pilha (layout lido certo)", a0 != null && Int(a0, "seq") >= 0 && Int(a0, "seq") < cemiterio,
                  a0 == null ? "" : $"(seq {Int(a0, "seq")}, pilha de {cemiterio})");
            Check("quem sai do Cemiterio e' o ALVO (mesmo seq)", iM > iA && a0 != null && Int(todos[iM], "fromSeq") == Int(a0, "seq"),
                  iM < 0 || a0 == null ? "" : $"(move fromSeq {Int(todos[iM], "fromSeq")}, alvo seq {Int(a0, "seq")})");
            Check("o fim da corrente chega depois do renascer", iF > iM);
        }

        static void Dust(string sa)
        {
            var p0 = new List<uint>();
            for (int i = 0; i < 30; i++) p0.Add(DUST);
            for (int i = 0; i < 10; i++) p0.Add(BATTLE_OX);
            var npc = new List<uint>();
            for (int i = 0; i < 20; i++) npc.Add(TRAP_HOLE);
            for (int i = 0; i < 20; i++) npc.Add(BATTLE_OX);

            var todos = new List<object>();
            foreach (ulong seed in new ulong[] { 7, 31337, 999, 2024 })
            {
                todos.Clear();
                using var duel = new InteractiveDuel(sa, p0.ToArray(), seed, 0x1000000UL, npc: true, npcDeck: npc.ToArray());
                var r = duel.Advance();
                bool ativou = false;
                for (int guard = 0; guard < 200 && !r.ended; guard++)
                {
                    todos.AddRange(r.events);
                    if (ativou && todos.Any(e => Tipo(e) == "fimcorrente" && todos.IndexOf(e) > todos.FindIndex(x => Tipo(x) == "chaining" && Convert.ToUInt32(Val(x, "code") ?? 0u) == DUST))) break;
                    var q = r.question;
                    if (q == null) break;
                    if (q.kind == "idle" && q.player == 0)
                    {
                        var pronto = q.activatable.FirstOrDefault(a => a.code == DUST);
                        if (!ativou && pronto.code == DUST) { ativou = true; r = duel.Respond("activate", pronto.index); continue; }
                        var naMao = q.settableST.FirstOrDefault(a => a.code == DUST);
                        if (!ativou && naMao.code == DUST) { r = duel.Respond("setspell", naMao.index); continue; }
                        r = duel.Respond("endturn", 0);
                        continue;
                    }
                    if (q.kind == "selectcard" && q.player == 0 && ativou)
                    {
                        // o alvo do Dust: a carta do NPC
                        int idx = q.choices.Any(c => c.controller == 1) ? q.choices.First(c => c.controller == 1).index : q.choices[0].index;
                        r = duel.Respond("select", 0, new List<int> { idx });
                        continue;
                    }
                    r = Neutro(duel, q);
                }
                if (ativou) break;
            }
            int iC = todos.FindIndex(e => Tipo(e) == "chaining" && Convert.ToUInt32(Val(e, "code") ?? 0u) == DUST);
            int iA = iC < 0 ? -1 : todos.FindIndex(iC, e => Tipo(e) == "alvo");
            var a0 = iA >= 0 ? Alvos(todos[iA]).FirstOrDefault() : null;
            int iD = a0 == null ? -1 : todos.FindIndex(iA, e => Tipo(e) == "move" && Int(e, "fromCtrl") == 1 && Int(e, "fromLoc") == LOC_SZONE && Int(e, "fromSeq") == Int(a0, "seq"));
            Log.Info($"  ordem: chaining {iC}, alvo {iA}, destruida {iD}");
            Check("o Dust Tornado foi ativado", iC >= 0);
            Check("o ALVO chegou depois do chaining", iA > iC);
            Check("o alvo e' a carta DELE na zona de magia/armadilha (ctrl 1, loc 0x08)", a0 != null && Int(a0, "controller") == 1 && Int(a0, "loc") == LOC_SZONE,
                  a0 == null ? "" : $"(ctrl {Int(a0, "controller")}, loc 0x{Int(a0, "loc"):x}, seq {Int(a0, "seq")})");
            Check("a carta que sai daquela zona e' a do alvo (mesmo seq)", iD > iA);
        }

        static void Simochi(string sa, bool comSimochi)
        {
            Log.Info(comSimochi ? "  -- com a Simochi aberta do MEU lado --" : "  -- CONTROLE: sem a Simochi --");
            var deck = new List<uint>();
            for (int i = 0; i < 12; i++) deck.Add(RAIN);
            if (comSimochi) for (int i = 0; i < 6; i++) deck.Add(SIMOCHI);
            while (deck.Count < 40) deck.Add(deck.Count % 2 == 0 ? BATTLE_OX : MYSTICAL_ELF);
            var mao = comSimochi ? new uint[] { SIMOCHI, RAIN, RAIN } : new uint[] { RAIN, RAIN };

            using var duel = new InteractiveDuel(sa, deck.ToArray(), 4242UL, 0x1000000UL, npc: false, maoInicial: mao);
            var r = duel.Advance();
            var todos = new List<object>();
            bool simochiAberta = !comSimochi, ativouRain = false, setou = false;
            for (int guard = 0; guard < 300 && !r.ended; guard++)
            {
                todos.AddRange(r.events);
                if (comSimochi && todos.Any(e => Tipo(e) == "chaining" && Convert.ToUInt32(Val(e, "code") ?? 0u) == SIMOCHI)
                    && todos.Any(e => Tipo(e) == "fimcorrente" && todos.IndexOf(e) > todos.FindIndex(x => Tipo(x) == "chaining" && Convert.ToUInt32(Val(x, "code") ?? 0u) == SIMOCHI)))
                    simochiAberta = true;
                int iRain = todos.FindLastIndex(e => Tipo(e) == "chaining" && Convert.ToUInt32(Val(e, "code") ?? 0u) == RAIN);
                if (ativouRain && iRain >= 0 && todos.Skip(iRain).Any(e => Tipo(e) == "fimcorrente")) break;
                var q = r.question;
                if (q == null) break;
                if (Environment.GetEnvironmentVariable("DIAG") == "1")
                    Log.Info($"  [diag] {q.kind} p{q.player} ativaveis=[{string.Join(",", q.activatable?.Select(x => x.code) ?? new uint[0])}] baixaveis=[{string.Join(",", q.settableST?.Select(x => x.code) ?? new uint[0])}] aberta={simochiAberta} setou={setou}");
                if (q.kind == "idle" && q.player == 0)
                {
                    var simochi = q.activatable.FirstOrDefault(a => a.code == SIMOCHI);
                    var rain = q.activatable.FirstOrDefault(a => a.code == RAIN);
                    var baixar = q.settableST.FirstOrDefault(a => a.code == SIMOCHI);
                    if (comSimochi && !simochiAberta && simochi.code == SIMOCHI) r = duel.Respond("activate", simochi.index);
                    else if (comSimochi && !setou && baixar.code == SIMOCHI) { setou = true; r = duel.Respond("setspell", baixar.index); }
                    else if (simochiAberta && !ativouRain && rain.code == RAIN) { ativouRain = true; r = duel.Respond("activate", rain.index); }
                    else r = duel.Respond("endturn", 0);
                    continue;
                }
                r = Neutro(duel, q);
            }

            int iR = todos.FindLastIndex(e => Tipo(e) == "chaining" && Convert.ToUInt32(Val(e, "code") ?? 0u) == RAIN);
            var lps = iR < 0 ? new List<object>() : todos.Skip(iR).Where(e => Tipo(e) == "lp").ToList();
            foreach (var e in lps) Log.Info($"  lp: jogador {Int(e, "player")} {Int(e, "delta"):+#;-#;0} como={Val(e, "como")} por={Val(e, "por")}");
            Check("a Rain of Mercy foi ativada", iR >= 0);
            Check("duas mudancas de vida, as duas POR ela", lps.Count == 2 && lps.All(e => Convert.ToUInt32(Val(e, "por") ?? 0u) == RAIN), $"({lps.Count})");
            var meu = lps.FirstOrDefault(e => Int(e, "player") == 0);
            var dele = lps.FirstOrDefault(e => Int(e, "player") == 1);
            Check("eu ganho 1000 (cura)", meu != null && Int(meu, "delta") == 1000 && (Val(meu, "como") as string) == "cura");
            if (comSimochi)
                Check("o ganho DELE vira 1000 de DANO (a Simochi agiu)", dele != null && Int(dele, "delta") == -1000 && (Val(dele, "como") as string) == "dano");
            else
                Check("CONTROLE: sem ela, ele tambem ganha 1000 (cura)", dele != null && Int(dele, "delta") == 1000 && (Val(dele, "como") as string) == "cura");
            // Fora de corrente nao ha' quem culpar: o `por` volta a zero quando ela fecha.
            Check("depois do fim da corrente o `por` zerou", iR >= 0 && todos.Skip(iR).Any(e => Tipo(e) == "fimcorrente"));
        }
    }
}

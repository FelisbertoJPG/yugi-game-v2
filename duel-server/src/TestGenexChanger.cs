using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// O GENEX ALLY CHANGER — `--test-genex-changer`.
    ///
    /// O relato: a varredura de Lua do booster Tuner's Dawn (07/12/2026) achou UMA
    /// carta, entre 56, que travava o duelo. O Changer "declara 1 Atributo" pelo
    /// `Duel.AnnounceAnotherAttribute` do utility.lua, que chama
    /// `Duel.AnnounceAttribute` → MSG_ANNOUNCE_ATTRIB (141), sem tradução. A tela
    /// mostrava "⚠ ação não suportada" e o duelo morria ali.
    ///
    /// A declaração mora na FUNÇÃO DE ALVO, isto é, na ATIVAÇÃO — e não na
    /// resolução, como as perguntas da Card Advance. Por isso "quem pergunta" não
    /// pode vir só do MSG_CHAIN_SOLVING: nenhum elo resolveu ainda.
    ///
    /// O que se prova, pelo caminho do JOGADOR (`Respond`, o de `web/duel.html`):
    ///
    ///   - a pergunta chega com os atributos que o SCRIPT oferece — todos menos
    ///     DARK, porque o `AnnounceAnotherAttribute` tira o atributo do grupo de
    ///     alvos (só o próprio Changer, que é DARK) —, pedindo UM, e dizendo QUEM
    ///     pergunta;
    ///   - declarar um atributo que ele NÃO ofereceu, ou dois quando pede um, é
    ///     RECUSADO e a mesma pergunta volta (o motor recusaria com RETRY);
    ///   - a escolha do alvo vem DEPOIS, com o Changer entre os alvos;
    ///   - o atributo do Changer, lido do MOTOR, vira o declarado;
    ///   - e volta a DARK no turno seguinte (o reset da End Phase).
    ///
    /// Os pares CONTROLE: o atributo é lido ANTES de ativar e tem de ser DARK — sem
    /// ele, uma consulta que devolvesse sempre o mesmo número passaria —; e a MESMA
    /// seed declarando WATER tem de dar WATER — sem ele, "virou LIGHT" podia ser o
    /// motor ignorando a máscara. E a resposta do NPC, que não tem a carta em deck
    /// nenhum hoje: a máscara que ele devolve passa pela mesma `AtributoValido` que
    /// barra a tela, e a trava recusa o que o core recusaria.
    /// </summary>
    public static class TestGenexChanger
    {
        const uint CHANGER = 20127343;   // Genex Ally Changer — Nv3 DARK Machine 1200/1800
        const uint OX = 5053103;         // Battle Ox — Normal Nv4 EARTH, enche os decks

        // Os do constant.lua (ATTRIBUTE_*).
        const uint EARTH = 0x1, WATER = 0x2, FIRE = 0x4, WIND = 0x8,
                   LIGHT = 0x10, DARK = 0x20, DIVINE = 0x40;

        const byte LOC_MZONE = 0x04;

        static int _pass, _fail;

        static void Check(string oque, bool ok, string detalhe = "")
        {
            if (ok) { Log.Info($"  OK    {oque}"); _pass++; }
            else { Log.Err($"  FALHA {oque} {detalhe}"); _fail++; }
        }

        sealed class Saida
        {
            public ulong seed;
            public bool montou;                  // a mão tinha um Changer
            public uint? antes;                  // atributo do Changer antes de ativar
            public List<ulong> oferecidos;       // o que a pergunta ofereceu (um bit por opção)
            public int quantos;                  // quantos declarar
            public uint quem;                    // quem pergunta (askCode)
            public bool foraRecusado;            // DARK, que não foi oferecido
            public bool doisRecusado;            // dois atributos quando pede um
            public bool alvoComChanger;          // a escolha do alvo veio depois, com ele
            public uint? depois;                 // atributo depois de resolver
            public uint? turnoSeguinte;          // atributo no turno seguinte do jogador
            public readonly HashSet<string> kinds = new();
            public string fim;                   // null = o duelo seguiu
        }

        public static int Run(string sa)
        {
            Log.Info("=== Genex Ally Changer: declarar LIGHT ===\n");

            // Procura um embaralhamento que dê o Changer na mão. Fixar uma seed daria
            // um teste que passa hoje e acusa amanhã por sorte do baralho.
            Saida luz = null;
            for (ulong seed = 1; seed <= 80 && luz == null; seed++)
            {
                var t = Rodar(sa, LIGHT, seed);
                if (t.montou) luz = t;
            }
            if (luz == null)
            {
                Check("montar a mao (um Genex Ally Changer) em 80 embaralhamentos", false);
                return Fim();
            }
            Log.Info($"  seed {luz.seed}");

            Check("o duelo NAO morreu no meio (sem [guard], sem 'unsupported')",
                  luz.fim == null && !luz.kinds.Contains("unsupported"),
                  $"(fim: {luz.fim ?? "-"}; perguntas vistas: {string.Join(",", luz.kinds)})");
            Check("CONTROLE da consulta: antes de ativar, o motor diz que o Changer e' DARK",
                  luz.antes == DARK, $"(veio {Hex(luz.antes)})");
            Check("a pergunta do atributo chegou (MSG_ANNOUNCE_ATTRIB traduzida)", luz.oferecidos != null);
            Check("com os atributos que o script oferece: todos menos DARK",
                  luz.oferecidos != null
                  && luz.oferecidos.SequenceEqual(new ulong[] { EARTH, WATER, FIRE, WIND, LIGHT, DIVINE }),
                  $"(veio [{(luz.oferecidos == null ? "" : string.Join(",", luz.oferecidos.Select(b => $"0x{b:x}")))}])");
            Check("pedindo UM atributo", luz.quantos == 1, $"(veio {luz.quantos})");
            Check("e diz QUEM pergunta: o Changer, que esta' sendo ATIVADO (nenhum elo resolveu)",
                  luz.quem == CHANGER, $"(veio {luz.quem})");
            Check("declarar DARK, que nao foi oferecido, e' RECUSADO e a mesma pergunta volta", luz.foraRecusado);
            Check("declarar DOIS atributos quando pede um e' RECUSADO", luz.doisRecusado);
            Check("a escolha do ALVO veio depois, com o Changer entre os alvos", luz.alvoComChanger);
            Check("o motor diz que o Changer VIROU LIGHT", luz.depois == LIGHT, $"(veio {Hex(luz.depois)})");
            Check("e ele volta a DARK no turno seguinte (reset da End Phase)",
                  luz.turnoSeguinte == DARK, $"(veio {Hex(luz.turnoSeguinte)})");

            Log.Info("\n=== par CONTROLE: a mesma seed, declarando WATER ===\n");
            var agua = Rodar(sa, WATER, luz.seed);
            Check("a mesma mao foi montada", agua.montou);
            Check("o duelo NAO morreu no meio", agua.fim == null && !agua.kinds.Contains("unsupported"),
                  $"(fim: {agua.fim ?? "-"})");
            Check("declarar WATER faz o Changer virar WATER — quem decide e' a mascara mandada",
                  agua.depois == WATER, $"(veio {Hex(agua.depois)})");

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
        /// O NPC não tem o Changer em deck nenhum hoje, então nenhum duelo de NPC
        /// chega a esta pergunta. O que se prova é que a resposta dele é uma que o
        /// core aceita — e que a trava recusa o que o core recusaria, que é o que
        /// garante o `AutoPass` mesmo quando uma regra futura errar.
        /// </summary>
        static void Npc(string sa)
        {
            using var db = new DatabaseManager(sa);
            var brain = new NpcBrain(db, _ => new List<uint>(), _ => { });

            var um = Pergunta(1, EARTH, WATER, FIRE, WIND, LIGHT, DIVINE);
            int m1 = brain.DecideAttribute(um, 1);
            Check("pedindo um, o NPC devolve uma mascara que a trava aceita",
                  InteractiveDuel.AtributoValido(m1, um), $"(0x{m1:x})");

            var dois = Pergunta(2, WATER, FIRE, DARK);
            int m2 = brain.DecideAttribute(dois, 1);
            Check("pedindo dois, devolve DOIS atributos oferecidos",
                  InteractiveDuel.AtributoValido(m2, dois), $"(0x{m2:x})");

            Check("CONTROLE da trava: um atributo NAO oferecido e' recusado",
                  !InteractiveDuel.AtributoValido((int)DARK, um));
            Check("CONTROLE da trava: um a menos do que pede e' recusado",
                  !InteractiveDuel.AtributoValido((int)WATER, dois));
            Check("CONTROLE da trava: mascara vazia e' recusada",
                  !InteractiveDuel.AtributoValido(0, um));
        }

        static InteractiveDuel.Question Pergunta(int quantos, params uint[] bits)
        {
            var q = new InteractiveDuel.Question
            {
                kind = "announceattrib", player = 1, askCode = CHANGER,
                selMin = quantos, selMax = quantos,
            };
            foreach (var b in bits) q.options.Add(b);
            return q;
        }

        /// <summary>
        /// Um duelo dirigido pelo jogador HUMANO, o mesmo caminho de `duel.html`. O
        /// oponente não joga (`npc: false`): só passa o turno, então o Changer
        /// chega vivo ao turno seguinte para a última leitura.
        /// </summary>
        static Saida Rodar(string sa, uint declarar, ulong seed)
        {
            var deck = new List<uint>();
            for (int i = 0; i < 12; i++) deck.Add(CHANGER);
            for (int i = 0; i < 28; i++) deck.Add(OX);
            var oponente = Enumerable.Repeat(OX, 40).ToArray();

            var s = new Saida { seed = seed };
            using var duel = new InteractiveDuel(sa, deck.ToArray(), seed, 0x1000000UL,
                                                 npc: false, npcDeck: oponente);
            var r = duel.Advance();

            // 0 antes de tudo · 1 Changer invocado · 2 efeito ativado ·
            // 3 atributo declarado · 4 turno passado
            int etapa = 0;
            int zona = -1;

            for (int guard = 0; guard < 600; guard++)
            {
                foreach (var e in r.events)
                    if (Val(e, "type") as string == "end") s.fim = (Val(e, "reason") as string) ?? "o duelo acabou";
                if (r.ended) { s.fim ??= "o duelo acabou"; return s; }

                var q = r.question;
                if (q == null) { s.fim ??= "o motor parou sem pergunta"; return s; }
                s.kinds.Add(q.kind);

                if (q.kind == "idle" && q.player == 0)
                {
                    if (etapa == 0)
                    {
                        s.montou = duel.MaoDoJogador().Contains(CHANGER);
                        if (!s.montou) return s;
                        var inv = q.summonable.FirstOrDefault(a => a.code == CHANGER);
                        if (inv.code == 0) { s.fim = "o Changer nao estava invocavel"; return s; }
                        etapa = 1;
                        r = duel.Respond("summon", inv.index);
                        continue;
                    }
                    if (etapa == 1)
                    {
                        var ef = q.activatable.FirstOrDefault(a => a.code == CHANGER && a.location == LOC_MZONE);
                        if (ef.code == 0) { s.fim = "o efeito do Changer nao foi oferecido"; return s; }
                        zona = ef.sequence;
                        s.antes = duel.QueryAtributo(0, zona);
                        Log.Info($"  > ativando o Changer (zona M{zona}, atributo {Hex(s.antes)})");
                        etapa = 2;
                        r = duel.Respond("activate", ef.index);
                        continue;
                    }
                    if (etapa == 2) { s.fim = "voltou ao idle sem a pergunta do atributo"; return s; }
                    if (etapa == 3)
                    {
                        s.depois = duel.QueryAtributo(0, zona);
                        etapa = 4;
                        r = duel.Respond("endturn", 0);
                        continue;
                    }
                    s.turnoSeguinte = duel.QueryAtributo(0, zona);
                    return s;
                }

                if (q.kind == "announceattrib" && q.player == 0)
                {
                    s.oferecidos = q.options.ToList();
                    s.quantos = q.selMin;
                    s.quem = q.askCode;
                    s.foraRecusado = Recusou(duel.Respond("attrib", (int)DARK), q);
                    s.doisRecusado = Recusou(duel.Respond("attrib", (int)(LIGHT | WATER)), q);
                    Log.Info($"  > declarando {Hex(declarar)}");
                    etapa = 3;
                    r = duel.Respond("attrib", (int)declarar);
                    continue;
                }

                if (q.kind == "selectcard" && q.player == 0 && etapa == 3 && !s.alvoComChanger)
                {
                    var alvo = q.choices.FirstOrDefault(c => c.code == CHANGER && c.controller == 0);
                    s.alvoComChanger = alvo.code == CHANGER;
                    if (!s.alvoComChanger) { s.fim = "o Changer nao estava entre os alvos"; return s; }
                    r = duel.Respond("select", 0, new List<int> { alvo.index });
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

        static string Hex(uint? v) => v.HasValue ? $"0x{v.Value:x}" : "nada";

        /// <summary>Os eventos são objetos ANÔNIMOS (o mesmo JSON que vai para o front).</summary>
        static object Val(object e, string nome) => e?.GetType().GetProperty(nome)?.GetValue(e);
    }
}

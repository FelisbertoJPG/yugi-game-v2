using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// A Champion's Vigilance ("Vigilância do Campeão") — `--test-vigilancia`.
    ///
    /// O pedido (19/12/2026): *"confere se está funcionando corretamente, negando
    /// tudo que tem direito de negar"*. O texto: com um monstro Normal de nível 7
    /// ou mais, quando um monstro SERIA Invocado OU uma Magia/Armadilha é ativada,
    /// nega e destrói.
    ///
    /// São três perguntas, e cada caso é um duelo com os DOIS lados dirigidos
    /// daqui (`doisHumanos`), pela mesma porta do jogador:
    ///   - o que ela TEM de negar: a janela abre, com gatilho nomeado (é ele que
    ///     faz o modo `auto` da tela perguntar — `correntes.js`), e a carta negada
    ///     vai ao Cemitério sem o efeito acontecer;
    ///   - o que ela NÃO pode negar: Baixar monstro, efeito de monstro, efeito de
    ///     Magia que já estava aberta, e o monstro que um efeito já resolvido traz;
    ///   - a CONDIÇÃO: nível 7, nível 4, e o Gemini — que só é Normal até a segunda
    ///     Invocação-Normal.
    ///
    /// O adversário joga com 40 cópias da carta do caso: a compra não decide nada.
    /// </summary>
    public static class TestVigilancia
    {
        const uint VIGILANCIA = 82382815;
        const uint AZUL = 89631139;       // Blue-Eyes White Dragon — Normal Nv8
        const uint MAGO = 46986414;       // Dark Magician — Normal Nv7, o limite
        const uint DARKSTORM = 57662975;  // Gemini Nv8
        const uint OX = 5053103;          // Battle Ox — Normal Nv4
        const uint CYBER = 70095154;      // Cyber Dragon — Especial inerente, e Nv5 (1 tributo)
        const uint GREPHER = 15767889;    // Knight Day Grepher — Gemini Nv4
        const uint EXILED = 74131780;     // Exiled Force — efeito de ignição de MONSTRO
        const uint UTOPIA = 84013237;     // Xyz, 2 Nv4
        const uint FOOLISH = 81439173, REBORN = 83764718, POTE = 55144522;
        const uint PORTA = 30606547;      // The Dark Door — Contínua
        const uint UMI = 22702055;        // Campo
        const uint MACHADO = 40619825;    // Axe of Despair — Equipamento
        const uint MST = 5318639;         // Magia Rápida
        const uint JAR = 83968380;        // Armadilha Normal
        const uint SOLEMN = 41420027;     // Armadilha de Contra
        const uint CANHAO = 38992735;     // Wave-Motion Cannon — Contínua com efeito próprio

        const byte MAO = 0x02, MZONE = 0x04, SZONE = 0x08, CEMITERIO = 0x10, EXTRA = 0x40;

        static int _pass, _fail;

        static void Check(string oque, bool ok, string detalhe = "")
        {
            if (ok) { Log.Info($"  OK    {oque}"); _pass++; }
            else { Log.Err($"  FALHA {oque} {detalhe}"); _fail++; }
        }

        /// <summary>Uma jogada do roteiro, e o que se viu enquanto ela acontecia.</summary>
        sealed class Passo
        {
            public int quem; public string acao; public uint code; public byte loc; public bool nega;
            public List<string> janelas = new();     // o gatilho de cada oferta da Vigilância
            public List<uint> gatilhos = new();      // e a carta que a abriu
            public bool feito, negou, destruida;
            public int[] compras = new int[2];       // depois de negar
        }

        static Passo Ele(string acao, uint code, byte loc = MAO, bool nega = false) =>
            new() { quem = 1, acao = acao, code = code, loc = loc, nega = nega };
        static Passo Eu(string acao, uint code, byte loc = MAO, bool nega = false) =>
            new() { quem = 0, acao = acao, code = code, loc = loc, nega = nega };

        public static int Run(string sa)
        {
            var t0 = DateTime.UtcNow;
            Log.Info("=== o que ela TEM de negar: invocacoes ===\n");
            Nega(sa, "Invocacao-Normal", "summon", OX, Ele("summon", OX, nega: true));
            Nega(sa, "Invocacao-Tributo", "summon", CYBER, Ele("spsummon", CYBER), Ele("summon", CYBER, nega: true));
            Nega(sa, "Invocacao-Especial da mao (Cyber Dragon)", "summon", CYBER, Ele("spsummon", CYBER, nega: true));
            Nega(sa, "Invocacao-Xyz (Utopia)", "summon", UTOPIA,
                 Ele("summon", OX), Ele("fim", 0), Ele("summon", OX), Ele("spsummon", UTOPIA, EXTRA, nega: true));
            Nega(sa, "a segunda Normal de um Gemini", "summon", GREPHER,
                 Ele("summon", GREPHER), Ele("fim", 0), Ele("summon", GREPHER, MZONE, nega: true));
            var virar = Nega(sa, "Invocacao-Virar", "summon", OX,
                 Ele("setmonster", OX), Ele("fim", 0), Ele("reposition", OX, MZONE, nega: true));

            Log.Info("\n=== o que ela TEM de negar: Magias e Armadilhas ===\n");
            var pote = Nega(sa, "Magia Normal (Pot of Greed)", "activation", POTE, Ele("activate", POTE, nega: true));
            Check("  e ele nao comprou nada", pote.compras[1] == 0, $"({pote.compras[1]})");
            Nega(sa, "Magia Continua (The Dark Door)", "activation", PORTA, Ele("activate", PORTA, nega: true));
            Nega(sa, "Magia de Campo (Umi)", "activation", UMI, Ele("activate", UMI, nega: true));
            Nega(sa, "Magia de Equipamento (Axe of Despair)", "activation", MACHADO, Ele("activate", MACHADO, nega: true));
            Nega(sa, "Magia Rapida (o MST mirando nela mesma)", "activation", MST, Ele("activate", MST, nega: true));
            var jar = Nega(sa, "Armadilha Normal (Jar of Greed)", "activation", JAR,
                 Ele("setspell", JAR), Ele("fim", 0), Ele("chain", JAR, SZONE, nega: true));
            Check("  e ele nao comprou nada", jar.compras[1] == 0, $"({jar.compras[1]})");
            var solemn = Nega(sa, "Armadilha de Contra (Solemn no meu Pote)", "activation", SOLEMN,
                 Ele("setspell", SOLEMN), Ele("fim", 0), Eu("activate", POTE), Ele("chain", SOLEMN, SZONE, nega: true));
            Check("  e o meu Pote resolveu: comprei 2", solemn.compras[0] == 2, $"({solemn.compras[0]})");

            // O texto não diz "do oponente". Com ele parado, a janela é minha.
            var minha = Jogar(sa, AZUL, false, OX, Eu("activate", POTE));
            Check("a minha propria Magia tambem abre a janela (a carta nao diz 'do oponente')",
                  minha[0].janelas.SequenceEqual(new[] { "activation" }), Ver(minha[0]));

            Log.Info("\n=== o que ela NAO pode negar ===\n");
            Check("Baixar monstro nao abre janela", virar.antes[0].feito && virar.antes[0].janelas.Count == 0, Ver(virar.antes[0]));
            var p = Jogar(sa, AZUL, false, EXILED, Ele("summon", EXILED), Ele("activate", EXILED, MZONE));
            Check("efeito de MONSTRO (Exiled Force) nao abre", p[1].feito && p[1].janelas.Count == 0, Ver(p[1]));
            Check("  CONTROLE: a Normal dele, antes, abriu", p[0].janelas.Count == 1, Ver(p[0]));
            p = Jogar(sa, AZUL, false, CANHAO, Ele("activate", CANHAO), Ele("fim", 0), Ele("activate", CANHAO, SZONE));
            Check("efeito de Continua JA' ABERTA (Wave-Motion Cannon) nao abre", p[2].feito && p[2].janelas.Count == 0, Ver(p[2]));
            Check("  CONTROLE: ativar a CARTA, antes, abriu", p[0].janelas.Count == 1, Ver(p[0]));
            p = Jogar(sa, AZUL, false, REBORN, Ele("activate", REBORN));
            Check("o Monster Reborn abre so' na ATIVACAO, e nao no monstro que ele traz",
                  p[0].feito && p[0].janelas.SequenceEqual(new[] { "activation" }), Ver(p[0]));

            Log.Info("\n=== a condicao: monstro Normal de nivel 7 ou mais ===\n");
            Condicao(sa, "Dark Magician (Normal Nv7, o limite)", MAGO, false, true);
            Condicao(sa, "Battle Ox (Normal Nv4)", OX, false, false);
            Condicao(sa, "Darkstorm Dragon ainda Normal", DARKSTORM, false, true);
            Condicao(sa, "Darkstorm Dragon depois da segunda Normal (virou Efeito)", DARKSTORM, true, false);

            Log.Info($"\n=== {_pass} passaram, {_fail} falharam === ({(DateTime.UtcNow - t0).TotalSeconds:0.0}s)");
            return _fail == 0 ? 0 : 1;
        }

        static string Ver(Passo p) => $"(feito={p.feito} janelas=[{string.Join(",", p.janelas)}] de [{string.Join(",", p.gatilhos)}] " +
                                      $"negou={p.negou} destruida={p.destruida})";

        static (int[] compras, Passo[] antes) Nega(string sa, string nome, string kind, uint vitima, params Passo[] roteiro)
        {
            uint deck = roteiro.First(x => x.quem == 1 && x.code != 0).code;
            var ps = Jogar(sa, AZUL, false, deck, roteiro);
            var u = ps[^1];
            Check($"{nome}: oferece, com o gatilho '{kind}' da carta certa",
                  u.feito && u.janelas.Count > 0 && u.janelas[^1] == kind && u.gatilhos[^1] == vitima, Ver(u));
            Check("  nega e destroi", u.negou && u.destruida, Ver(u));
            return (u.compras, ps);
        }

        static void Condicao(string sa, string nome, uint meu, bool segundaNormal, bool deve)
        {
            var p = Jogar(sa, meu, segundaNormal, OX, Ele("summon", OX, nega: true))[0];
            Check($"{nome}: {(deve ? "nega" : "NAO oferece")}",
                  p.feito && (deve ? p.negou && p.destruida : p.janelas.Count == 0), Ver(p));
        }

        /// <summary>
        /// Turno 1 (meu): enterro e trago `meu`, deixo um Ox no Cemitério (alvo do
        /// Reborn dele) e baixo a Vigilância. Daí em diante, o roteiro.
        /// </summary>
        static Passo[] Jogar(string sa, uint meu, bool segundaNormal, uint deckDele, params Passo[] roteiro)
        {
            var mao = new[] { FOOLISH, REBORN, FOOLISH, VIGILANCIA, POTE };
            var deck = new List<uint>(mao) { meu };
            while (deck.Count < 40) deck.Add(OX);

            var passos = new Queue<Passo>(new[]
            {
                Eu("activate", FOOLISH), Eu("activate", REBORN), Eu("activate", FOOLISH),
            });
            if (segundaNormal) passos.Enqueue(Eu("summon", meu, MZONE));
            passos.Enqueue(Eu("setspell", VIGILANCIA));
            passos.Enqueue(Eu("fim", 0));
            foreach (var x in roteiro) passos.Enqueue(x);

            using var d = new InteractiveDuel(sa, deck.ToArray(), 7, 0x1000000UL, npc: false, doisHumanos: true,
                                              npcDeck: Enumerable.Repeat(deckDele, 40).ToArray(),
                                              npcExtra: new[] { UTOPIA }, maoInicial: mao);
            Passo atual = null;
            int enterrados = 0;
            var r = d.Advance();
            for (int guard = 0; guard < 600; guard++)
            {
                foreach (var e in r.events)
                {
                    string tipo = Val(e, "type") as string;
                    if (atual == null || !atual.negou) continue;
                    if (tipo == "move" && Convert.ToInt32(Val(e, "loc")) == CEMITERIO
                        && Convert.ToUInt32(Val(e, "code")) == atual.code) atual.destruida = true;
                    // Um evento por COMPRA, com as cartas dentro: o Pote é um só, de duas.
                    if (tipo == "draw")
                        atual.compras[Convert.ToInt32(Val(e, "player"))] += ((System.Collections.ICollection)Val(e, "cards")).Count;
                }
                var q = r.question;
                if (r.ended || q == null) break;

                if (q.kind == "chain")
                {
                    var v = q.choices.FirstOrDefault(c => c.code == VIGILANCIA);
                    if (q.player == 0 && v.code == VIGILANCIA && atual != null)
                    {
                        atual.janelas.Add(q.chainTriggerKind);
                        atual.gatilhos.Add(q.chainTriggerCode);
                        bool agora = atual.nega && !atual.negou;
                        if (agora) atual.negou = true;
                        r = d.Respond("chain", agora ? v.index : -1);
                        continue;
                    }
                    if (passos.Count > 0 && passos.Peek() is { acao: "chain" } n && n.quem == q.player
                        && q.choices.Any(c => c.code == n.code))
                    {
                        atual = passos.Dequeue();
                        atual.feito = true;
                        r = d.Respond("chain", q.choices.First(c => c.code == atual.code).index);
                        continue;
                    }
                    r = d.Respond("chain", q.chainForced ? q.choices[0].index : -1);
                    continue;
                }

                if (q.kind == "idle")
                {
                    // A jogada anterior acabou: o que vier agora já é de outra.
                    if (passos.Count == 0) break;
                    var n = passos.Peek();
                    if (n.quem != q.player || n.acao == "chain") { atual = null; r = d.Respond("endturn", 0); continue; }
                    passos.Dequeue();
                    if (n.acao == "fim") { atual = null; r = d.Respond("endturn", 0); continue; }
                    var lista = n.acao switch
                    {
                        "summon" => q.summonable, "spsummon" => q.spSummonable, "setmonster" => q.settable,
                        "setspell" => q.settableST, "reposition" => q.repositionable, _ => q.activatable,
                    };
                    int i = lista.FindIndex(a => a.code == n.code && a.location == n.loc);
                    if (i < 0) { Log.Err($"  [roteiro] '{n.acao}' de {n.code}@0x{n.loc:x} nao foi oferecido"); break; }
                    atual = n;
                    n.feito = true;
                    r = d.Respond(n.acao, lista[i].index);
                    continue;
                }

                if (q.kind is "selectcard" or "selecttribute" or "selectsum")
                {
                    // No Turno 1: o primeiro Foolish e o Reborn pegam `meu`; o segundo, um Ox.
                    uint quero = atual?.code == FOOLISH && ++enterrados > 1 ? OX : meu;
                    r = d.Respond("select", 0, q.choices.OrderByDescending(c => c.code == quero)
                        .Take(Math.Max(1, q.selMin)).Select(c => c.index).ToList());
                    continue;
                }
                r = q.kind switch
                {
                    "place" => d.Respond("place", q.zones.Count > 0 ? q.zones[0] : 0),
                    "position" => d.Respond("position", 0x1),
                    "yesno" => d.Respond("yesno", 0),
                    "option" => d.Respond("option", 0),
                    "battle" => d.Respond("endbattle", 0),
                    "selectunselect" => q.canFinish && q.choices.Count == 0
                        ? d.Respond("finishselect", 0) : d.Respond("pick", q.choices[0].index),
                    _ => d.Respond("endturn", 0),
                };
            }
            return roteiro;
        }

        /// <summary>Os eventos são objetos ANÔNIMOS (o mesmo JSON que vai para o front).</summary>
        static object Val(object e, string nome) => e?.GetType().GetProperty(nome)?.GetValue(e);
    }
}

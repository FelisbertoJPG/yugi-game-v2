using System;
using System.Collections.Generic;
using System.Linq;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// OS GATILHOS DO JOGADOR — `--test-gatilhos`.
    ///
    /// O relato (09/12/2026, jogando o Majestic Road contra o Yusei): *"várias
    /// cartas não tiveram a chance de ativar: 1- o Stardust Charge Warrior não
    /// compra carta. 2- o Stardust Trail não entra quando tributo monstro. 3- o
    /// Stardust Synchron não ativa o efeito estando no GY, apenas na mão"*.
    ///
    /// O log do duelo tinha as janelas dos dois primeiros, com o efeito OFERECIDO
    /// (`[chain] 64880894#0 … | 365213#1`, `[chain] 37799519#0 "Search" |
    /// 63184227#1 "Special Summon" | 63184227#2 …`), cada uma respondida com
    /// `chain arg=-1` um segundo depois — quem respondeu foi o modo `auto` da
    /// tela, que tomou as duas por rotina. O terceiro nem aparecia no log: o motor
    /// oferecia o Synchron do Cemitério e a tela não tinha onde desenhar.
    ///
    /// Este arquivo MEDE, pelo caminho do jogador (`Respond`, o de `web/duel.html`),
    /// os números que a tela passou a obedecer — e por isso as duas metades moram
    /// em dois testes: aqui o que o MOTOR manda, em `correntes.test.mjs` e
    /// `ofertas.test.mjs` o que a TELA faz com isso.
    ///
    ///   - gatilho opcional SOZINHO chega como `yesno` (EFFECTYN) — e aceitá-lo
    ///     compra mesmo a carta do Charge Warrior;
    ///   - DOIS gatilhos juntos (o Synchron em campo + o Trail no Cemitério) chegam
    ///     numa janela de corrente com `chainSpeCount = 0x7f` — a ESCOLHA DE
    ///     GATILHOS —, sem gatilho nomeado e sem carta da mão: exatamente o que o
    ///     `auto` lia como rotina. Ativar dali traz o Trail do Cemitério;
    ///   - o gatilho da MÃO (o Trail) vem numa janela com `chainSpeCount` 1;
    ///   - o Synchron no Cemitério aparece no `activatable` do idle com
    ///     `location = 0x10`, e ativá-lo dali funciona.
    ///
    /// O par CONTROLE é a Jar of Greed baixada: as janelas de troca de fase em
    /// que ela é a única oferta vêm com `chainSpeCount = 0` — é isso que deixa o
    /// `auto` continuar calando a rotina. Sem ele, "0x7f pergunta" não provaria
    /// nada: bastaria todo cabeçalho vir com o mesmo número.
    /// </summary>
    public static class TestGatilhos
    {
        const uint SYNCHRON = 37799519;   // Stardust Synchron — Tuner Nv4; ignição na mão E no Cemitério
        const uint WING = 28859794;       // Shield Wing — Nv2, o não-Tuner
        const uint TRAIL = 63184227;      // Stardust Trail — gatilho de EVENT_RELEASE na mão/Cemitério
        const uint JAR = 83968380;        // Jar of Greed — Armadilha de livre encadeamento (CONTROLE)
        const uint ROAD = 58120309;       // Starlight Road — cita o Stardust Dragon (alvo da busca do Synchron)
        const uint FOOLISH = 81439173;    // Foolish Burial — põe o Trail no Cemitério
        const uint CHARGE = 64880894;     // Stardust Charge Warrior — Sincro Nv6, "Invocado por Sincro: compre 1"
        const uint OX = 5053103;

        const byte MAO = 0x02, MZONE = 0x04, CEMITERIO = 0x10;
        const int SPE_GATILHOS = 0x7f;

        static int _pass, _fail;

        static void Check(string oque, bool ok, string detalhe = "")
        {
            if (ok) { Log.Info($"  OK    {oque}"); _pass++; }
            else { Log.Err($"  FALHA {oque} {detalhe}"); _fail++; }
        }

        sealed class Janela
        {
            public int spe; public string gatilho;
            public List<(uint code, byte loc)> ofertas = new();
            public override string ToString() =>
                $"spe={spe} gatilho='{gatilho}' " + string.Join(" | ", ofertas.Select(o => $"{o.code}@0x{o.loc:x}"));
        }

        sealed class Saida
        {
            public string fim;                       // null = o duelo seguiu até o fim do roteiro
            public bool yesnoDoCharge;               // a compra chegou como EFFECTYN
            public bool comprou;                     // aceitar trouxe uma carta
            public bool synchronDoCemiterio;         // o idle ofereceu o Synchron em 0x10
            public Janela janelaDoTrail;             // a janela em que o Trail foi oferecido
            public bool trailEntrou;                 // ativar o Trail o pôs em campo
            public byte trailVeioDe;                 // de onde ele saiu (o `fromLoc` do move)
            public int rotinas, rotinasComSpe;       // janelas só com a Jar, e quantas NÃO vieram com 0
        }

        public static int Run(string sa)
        {
            Log.Info("=== o Stardust Trail na MAO ===\n");
            var mao = Rodar(sa, trailNoCemiterio: false);
            Check("o roteiro chegou ao fim (sem [guard], sem passo recusado)", mao.fim == null, $"({mao.fim})");
            Check("a compra do Charge Warrior, SOZINHA, chega como yesno (EFFECTYN)", mao.yesnoDoCharge);
            Check("e aceitar COMPRA uma carta", mao.comprou);
            Check("o motor oferece o Synchron DO CEMITERIO no idle (location 0x10) — item 3",
                  mao.synchronDoCemiterio);
            Check("o Trail da MAO e' oferecido quando o Synchron TRIBUTA o Charge Warrior",
                  mao.janelaDoTrail != null, "(nenhuma janela com o Trail)");
            if (mao.janelaDoTrail != null)
            {
                Check("numa janela que o motor marca (spe 1..n, nao a escolha de gatilhos)",
                      mao.janelaDoTrail.spe > 0 && mao.janelaDoTrail.spe != SPE_GATILHOS, $"({mao.janelaDoTrail})");
                Check("com o Trail NA MAO", mao.janelaDoTrail.ofertas.Any(o => o.code == TRAIL && o.loc == MAO),
                      $"({mao.janelaDoTrail})");
            }
            Check("ativa-lo poe o Trail em campo, vindo da mao", mao.trailEntrou && mao.trailVeioDe == MAO,
                  $"(entrou={mao.trailEntrou} de=0x{mao.trailVeioDe:x})");

            Log.Info("\n=== o Stardust Trail no CEMITERIO (o caso do relato) ===\n");
            var gy = Rodar(sa, trailNoCemiterio: true);
            Check("o roteiro chegou ao fim", gy.fim == null, $"({gy.fim})");
            Check("o Trail do CEMITERIO e' oferecido quando o Synchron tributa", gy.janelaDoTrail != null,
                  "(nenhuma janela com o Trail)");
            if (gy.janelaDoTrail != null)
            {
                var j = gy.janelaDoTrail;
                Check("junto da busca do Synchron, numa ESCOLHA DE GATILHOS: spe = 0x7f", j.spe == SPE_GATILHOS, $"({j})");
                Check("com os dois gatilhos na mesma janela (o Synchron em campo, o Trail no Cemiterio)",
                      j.ofertas.Any(o => o.code == SYNCHRON && o.loc == MZONE)
                      && j.ofertas.Any(o => o.code == TRAIL && o.loc == CEMITERIO), $"({j})");
                Check("SEM gatilho nomeado e SEM carta da mao — era por isso que o `auto` a passava",
                      j.gatilho == "" && j.ofertas.All(o => o.loc != MAO), $"({j})");
            }
            Check("ativar dali poe o Trail em campo, vindo do CEMITERIO", gy.trailEntrou && gy.trailVeioDe == CEMITERIO,
                  $"(entrou={gy.trailEntrou} de=0x{gy.trailVeioDe:x})");

            Log.Info("\n=== CONTROLE: a rotina continua sendo rotina ===\n");
            int rotinas = mao.rotinas + gy.rotinas, comSpe = mao.rotinasComSpe + gy.rotinasComSpe;
            Check("houve janelas de troca de fase so' com a Jar of Greed baixada", rotinas > 0, $"({rotinas})");
            Check("e todas vieram com spe = 0 — o que deixa o `auto` calar a rotina", comSpe == 0,
                  $"({comSpe} de {rotinas} com spe != 0)");

            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        /// <summary>
        /// Um duelo dirigido pelo jogador HUMANO. O oponente não joga (`npc:
        /// false`): só passa o turno, então nada além das cartas do roteiro abre
        /// janela.
        ///
        /// Turno 1: (Foolish Burial no Trail) · baixa a Jar · Invoca o Synchron
        /// (a busca é RECUSADA, para guardar o efeito). Turno 3: Invoca a Shield
        /// Wing · Sincro do Charge Warrior com os dois (o Synchron vai ao Cemitério
        /// como material, não banido) · aceita a compra · ativa o Synchron DO
        /// Cemitério tributando o Charge Warrior — e o tributo acorda o Trail.
        /// </summary>
        static Saida Rodar(string sa, bool trailNoCemiterio)
        {
            var maoInicial = trailNoCemiterio
                ? new[] { SYNCHRON, WING, FOOLISH, JAR, OX }
                : new[] { SYNCHRON, WING, TRAIL, JAR, OX };
            var deck = new List<uint>(maoInicial);
            if (trailNoCemiterio) deck.Add(TRAIL);
            deck.Add(ROAD); deck.Add(ROAD);
            while (deck.Count < 40) deck.Add(OX);
            var oponente = Enumerable.Repeat(OX, 40).ToArray();

            var s = new Saida();
            using var duel = new InteractiveDuel(sa, deck.ToArray(), 7, 0x1000000UL, npc: false,
                                                 npcDeck: oponente, extra: new[] { CHARGE },
                                                 maoInicial: maoInicial);
            var r = duel.Advance();
            var passos = new Queue<string>(trailNoCemiterio
                ? new[] { "foolish", "jar", "synchron", "fim", "wing", "charge", "cemiterio" }
                : new[] { "jar", "synchron", "fim", "wing", "charge", "cemiterio" });
            bool cavando = false, esperandoCompra = false, trailAtivado = false;

            for (int guard = 0; guard < 400; guard++)
            {
                foreach (var e in r.events)
                {
                    string tipo = Val(e, "type") as string;
                    if (tipo == "draw" && esperandoCompra && Convert.ToInt32(Val(e, "player")) == 0)
                    { s.comprou = true; esperandoCompra = false; }
                    if (tipo == "move" && trailAtivado && Convert.ToUInt32(Val(e, "code")) == TRAIL
                        && Convert.ToInt32(Val(e, "loc")) == MZONE)
                    { s.trailEntrou = true; s.trailVeioDe = Convert.ToByte(Val(e, "fromLoc")); }
                }
                if (r.ended) { s.fim = "o duelo acabou"; return s; }
                var q = r.question;
                if (q == null) { s.fim = "o motor parou sem pergunta"; return s; }

                if (q.kind == "chain" && q.player == 0)
                {
                    var j = new Janela { spe = q.chainSpeCount, gatilho = q.chainTriggerKind };
                    foreach (var c in q.choices) j.ofertas.Add((c.code, c.location));
                    if (j.ofertas.All(o => o.code == JAR))
                    {
                        // A rotina só conta FORA de resposta a ativação: na janela
                        // de resposta o motor marca 1 de propósito.
                        if (j.gatilho == "") { s.rotinas++; if (j.spe != 0) s.rotinasComSpe++; }
                        r = duel.Respond("chain", -1);
                        continue;
                    }
                    var trail = q.choices.FirstOrDefault(c => c.code == TRAIL);
                    if (trail.code == TRAIL && !trailAtivado)
                    {
                        s.janelaDoTrail = j;
                        Log.Info($"  [janela do Trail] {j}");
                        trailAtivado = true;
                        r = duel.Respond("chain", trail.index);
                        continue;
                    }
                    r = duel.Respond("chain", -1);
                    continue;
                }
                if (q.kind == "yesno" && q.player == 0)
                {
                    if (q.askCode == CHARGE)
                    {
                        s.yesnoDoCharge = true;
                        esperandoCompra = true;
                        r = duel.Respond("yesno", 1);
                    }
                    else r = duel.Respond("yesno", 0);   // a busca do Synchron fica guardada
                    continue;
                }
                if (q.kind == "selectcard" && q.player == 0 && cavando)
                {
                    cavando = false;
                    var t = q.choices.FirstOrDefault(c => c.code == TRAIL);
                    if (t.code == TRAIL) { r = duel.Respond("select", 0, new List<int> { t.index }); continue; }
                    s.fim = "o Foolish Burial nao ofereceu o Trail"; return s;
                }
                if (q.kind == "idle" && q.player == 0)
                {
                    if (passos.Count == 0) return s;
                    string passo = passos.Dequeue();
                    if (passo == "fim") { r = duel.Respond("endturn", 0); continue; }
                    InteractiveDuel.Act a = passo switch
                    {
                        "foolish" => q.activatable.FirstOrDefault(x => x.code == FOOLISH),
                        "jar" => q.settableST.FirstOrDefault(x => x.code == JAR),
                        "synchron" => q.summonable.FirstOrDefault(x => x.code == SYNCHRON),
                        "wing" => q.summonable.FirstOrDefault(x => x.code == WING),
                        "charge" => q.spSummonable.FirstOrDefault(x => x.code == CHARGE),
                        _ => q.activatable.FirstOrDefault(x => x.code == SYNCHRON && x.location == CEMITERIO),
                    };
                    if (a.code == 0) { s.fim = $"o passo '{passo}' nao foi oferecido"; return s; }
                    if (passo == "cemiterio") s.synchronDoCemiterio = true;
                    if (passo == "foolish") cavando = true;
                    string acao = passo switch
                    {
                        "foolish" or "cemiterio" => "activate",
                        "jar" => "setspell",
                        "charge" => "spsummon",
                        _ => "summon",
                    };
                    Log.Info($"  > {passo}");
                    r = duel.Respond(acao, a.index);
                    continue;
                }
                r = Padrao(duel, q);
            }
            s.fim = "o arnes do teste deu 400 voltas";
            return s;
        }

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

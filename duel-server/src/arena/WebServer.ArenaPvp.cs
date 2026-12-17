using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **O DUELO ENTRE JOGADORES NA ARENA** (etapa 2 do PVP, F4 do `SAIR-DO-EXE.md`,
    /// 16/12/2026) — os DOIS jogadores na mesma sala do servidor.
    ///
    /// Na PONTE o motor roda no `.exe` de quem desafiou e a página dele repassa a
    /// visão ao outro (e por isso enxerga a mão dele). Aqui o motor é do servidor,
    /// e cada jogador recebe SÓ a própria visão (`Result.Para(assento)`): a mão e
    /// as cartas viradas do outro nunca saem da arena.
    ///
    ///   POST /pvp/entrar   {partida}                       + Authorization
    ///   POST /pvp/jogar    {partida, action, arg?, args?}  + Authorization
    ///   POST /pvp/aguardar {partida, desde}                + Authorization
    ///   POST /pvp/sair     {partida, token?}               (o `sendBeacon` não manda cabeçalho)
    ///
    /// **Um canal só para as visões, e em ordem.** O `/pvp/jogar` não devolve a
    /// visão: ela chega pelo `/pvp/aguardar`, que segura a pergunta até haver
    /// visão nova (ou 15 s) — o mesmo para quem jogou e para quem espera. Cada
    /// visão tem número (a posição na fila do assento), e quem reconecta pede
    /// "desde a N" e recebe tudo o que perdeu, na ordem. É a regra da ponte ("os
    /// dois lados recebem pelo mesmo caminho"), que o `filavisoes.js` já espera.
    ///
    /// **Quem decide o fim é o servidor** (`arena_encerrar_partida`, 0077):
    ///   fim/empate  — o motor declarou;
    ///   desistencia — `/pvp/sair` (o botão, ou a página fechando);
    ///   tempo       — 2 min sem responder a pergunta da vez (aprovado na demo:
    ///                 cada jogada volta o relógio a 2:00, e passar a vez dá 2:00
    ///                 ao outro);
    ///   queda       — sem nenhum pedido do jogador por 30 s. O `/pvp/aguardar`
    ///                 volta a cada 15 s e a página pergunta de novo na hora, então
    ///                 30 s calado é página fechada, rede caída ou o app no fundo.
    ///                 Sem tolerância de reconexão: decisão da demo, "queda = sair".
    ///   travou      — a jogada passou do prazo do motor; ninguém ganha.
    ///
    /// A sala que acabou FICA por 2 min, para os dois lerem o fim; depois sai.
    /// </summary>
    public static partial class WebServer
    {
        /// <summary>Os tempos do PVP. Um record para o teste poder encolher tudo.</summary>
        internal sealed record TemposPvp(TimeSpan Jogada, TimeSpan Queda, TimeSpan Entrada, TimeSpan Espera, TimeSpan Guardar)
        {
            public static TemposPvp Padrao => new(TimeSpan.FromMinutes(2), TimeSpan.FromSeconds(30),
                                                  TimeSpan.FromSeconds(60), TimeSpan.FromSeconds(15),
                                                  TimeSpan.FromMinutes(2));
        }

        static TemposPvp _tempoPvp = TemposPvp.Padrao;

        /// <summary>
        /// O relógio do PVP (prazo da jogada, último contato). Trocável SÓ pelo
        /// teste, que anda no tempo sem esperar 2 minutos de verdade. A espera do
        /// `/pvp/aguardar` não passa por aqui: ela é tempo de parede.
        /// </summary>
        static Func<DateTime> _agoraPvp = () => DateTime.UtcNow;

        internal static void ConfigurarPvp(TemposPvp tempos = null, Func<DateTime> relogio = null)
        {
            _tempoPvp = tempos ?? TemposPvp.Padrao;
            _agoraPvp = relogio ?? (() => DateTime.UtcNow);
            _ultimoPulso = default;
        }

        // ================================================================ o sinal de vida (0078)

        /// <summary>
        /// O nome desta arena no banco (`partidas.servidor`). É o que deixa o boot
        /// fechar SÓ as partidas que eram dela: com vários servidores (F6), cada um
        /// recolhe as próprias. `ARENA_NOME`, senão o nome do serviço no Render.
        /// </summary>
        internal static readonly string NomeDaArena =
            Environment.GetEnvironmentVariable("ARENA_NOME") is string n && n.Trim() != "" ? n.Trim()
            : Environment.GetEnvironmentVariable("RENDER_SERVICE_NAME") is string r && r.Trim() != "" ? r.Trim()
            : "arena";

        /// <summary>
        /// De quanto em quanto a arena diz ao banco que as salas dela estão vivas. O
        /// banco fecha a partida da arena com 3 min sem pulso (`prazo_sem_sinal`):
        /// três pulsos perdidos seguidos.
        /// </summary>
        internal static readonly TimeSpan PULSO_PVP = TimeSpan.FromMinutes(1);

        static DateTime _ultimoPulso;

        /// <summary>O pulso em voo (o teste espera por ele).</summary>
        internal static Task UltimoPulso = Task.CompletedTask;

        /// <summary>
        /// Manda o pulso em segundo plano: o relógio do PVP roda a cada segundo e não
        /// pode esperar o banco. Falhar só se anota — o próximo pulso tenta de novo,
        /// e são três falhas seguidas até o banco desistir da partida.
        /// </summary>
        static Task Pulsar(IReadOnlyList<Guid> partidas)
        {
            if (partidas.Count == 0) return Task.CompletedTask;
            var t = Task.Run(() =>
            {
                try { _fonte.PulsoPvp(NomeDaArena, partidas); }
                catch (Exception e) { Log.Warn($"[arena] pulso de {partidas.Count} partida(s) falhou: {e.Message}"); }
            });
            UltimoPulso = t;
            return t;
        }

        /// <summary>
        /// **A arena acabou de nascer**: o que estava em andamento com o nome dela no
        /// banco era do processo anterior, e morreu com ele (um deploy, uma queda).
        /// Fecha ANTES de abrir a porta — depois, uma sala nova recém-aberta poderia
        /// cair na mesma varredura. Sem banco, desiste depressa: a regra dos 3 min
        /// sem pulso fecha essas partidas de qualquer jeito.
        /// </summary>
        internal static int RecolherOrfasNoBoot(int tentativas = 3, int intervaloMs = 2000)
        {
            for (int i = 1; i <= tentativas; i++)
            {
                try
                {
                    int n = _fonte.RecolherOrfasPvp(NomeDaArena);
                    Log.Info($"[arena] boot: {n} partida(s) da arena \"{NomeDaArena}\" ficaram sem sala e foram encerradas");
                    return n;
                }
                catch (Recusado e) { Log.Warn($"[arena] boot: o banco recusou recolher as orfas: {e.Message}"); return -1; }
                catch (Exception e)
                {
                    Log.Warn($"[arena] boot: recolher as orfas, tentativa {i}: {e.Message}");
                    if (i < tentativas) Thread.Sleep(intervaloMs);
                }
            }
            return -1;
        }

        /// <summary>O fim visto pelo servidor: o assento vencedor (null = ninguém) e por quê.</summary>
        internal sealed record FimPvp(int? Vencedor, string Motivo, DateTime Quando);

        internal sealed class SalaPvp
        {
            public SalaPvp(Guid partida) { Partida = partida; }
            public readonly Guid Partida;
            /// <summary>A montagem acontece UMA vez, mesmo com os dois entrando juntos.</summary>
            public readonly object Abrir = new();
            /// <summary>Guarda a fila de visões, o relógio e o fim — e acorda quem espera.</summary>
            public readonly object Sinal = new();
            public bool Aberta;
            public Guid[] Assentos = new Guid[2];
            /// <summary>O motor. Fica FORA de `_salas`: a faxina e a contagem do NPC não o enxergam.</summary>
            public readonly Sala Motor = new() { Multiplayer = true };
            /// <summary>As visões, uma lista por assento, sempre do mesmo tamanho.</summary>
            public readonly List<object>[] Visoes = { new(), new() };
            public DateTime Criada;
            public readonly DateTime[] Contato = new DateTime[2];
            public int? Vez;
            public DateTime PrazoAte;
            public FimPvp Fim;
            public int Fechada;
            public JsonNode Gravado;
            /// <summary>A gravação do fim no banco (em segundo plano). O teste espera por ela.</summary>
            public Task Gravacao;
        }

        static readonly ConcurrentDictionary<string, SalaPvp> _pvp = new();
        static readonly ConcurrentQueue<(Guid partida, Guid? vencedor, string motivo, int tentativas)> _pendentesPvp = new();

        internal static SalaPvp SalaPvpDe(Guid partida) => _pvp.TryGetValue(partida.ToString(), out var s) ? s : null;

        /// <summary>Duelos VIVOS na arena, dos dois tipos — é o que o teto conta.</summary>
        internal static int SalasAtivas() => SalasDaArena() + _pvp.Values.Count(s => s.Aberta && s.Fim == null);

        // ================================================================ as rotas

        static Resposta PvpEntrar(string autorizacao, JsonElement corpo)
        {
            var usuario = Usuario(autorizacao);
            if (usuario == null) return Nao(401, "sua sessao expirou — entre de novo");
            if (!SoChaves(corpo, "partida") || !Guid.TryParse(TextoDe(corpo, "partida"), out var partida))
                return Nao(400, "na arena o duelo entre jogadores comeca com {partida}");

            string id = partida.ToString();
            SalaPvp s = null;
            for (int tentativa = 0; tentativa < 3 && s == null; tentativa++)
            {
                var candidata = _pvp.GetOrAdd(id, _ => new SalaPvp(partida));
                lock (candidata.Abrir)
                {
                    // A tentativa anterior falhou e tirou esta sala do mapa: recomeça.
                    if (!_pvp.TryGetValue(id, out var atual) || !ReferenceEquals(atual, candidata)) continue;
                    if (!candidata.Aberta)
                    {
                        var falha = AbrirPvp(candidata, usuario.Value);
                        if (falha != null)
                        {
                            _pvp.TryRemove(new KeyValuePair<string, SalaPvp>(id, candidata));
                            return falha.Value;
                        }
                    }
                    s = candidata;
                }
            }
            if (s == null) return Nao(503, "nao consegui abrir a sala agora — tente de novo");

            int assento = Array.IndexOf(s.Assentos, usuario.Value);
            if (assento < 0) return Nao(403, "esta partida e' de outra conta");
            lock (s.Sinal) s.Contato[assento] = _agoraPvp();
            Log.Info($"[arena] pvp {id}: assento {assento} entrou");
            return new Resposta(200, new { partida = id, assento, versao = s.Visoes[assento].Count });
        }

        /// <summary>Monta a sala (dentro de `Abrir`). Devolve a recusa, ou null quando abriu.</summary>
        static Resposta? AbrirPvp(SalaPvp s, Guid usuario)
        {
            if (SalasAtivas() >= _tetos.Salas)
                return Nao(503, "a arena esta' cheia agora — tente de novo em alguns minutos");

            MontagemPvp m;
            try { m = _fonte.MontarPvp(s.Partida, usuario); }
            catch (Recusado e) { return Nao(409, e.Message); }
            catch (Exception e)
            {
                Log.Err($"[arena] montar pvp {s.Partida}: {e.Message}");
                return Nao(502, "nao consegui falar com o banco — tente de novo");
            }
            if (m.DeckA.Length == 0 || m.DeckB.Length == 0) return Nao(409, "um dos decks desta partida esta' vazio");

            s.Assentos = new[] { m.JogadorA, m.JogadorB };
            var agora = _agoraPvp();
            s.Criada = agora;
            // Quem ainda não chegou tem a ENTRADA inteira (o outro pode estar
            // acordando a arena, ou carregando a tela): o contato "nasce" no futuro.
            s.Contato[0] = s.Contato[1] = agora + (_tempoPvp.Entrada - _tempoPvp.Queda);

            // `local: true` como no duelo contra NPC (WebServer.Arena.cs): o corpo foi
            // montado AQUI, do banco, e nada nele veio do navegador. Com `false` o
            // `StartDuel` jogava fora o Lua das cartas do Card Builder.
            var corpoMotor = m.CorpoDoStart();
            var tarefa = ComPrazo(() => StartDuel(corpoMotor, local: true, salaDaArena: s.Motor), _tetos.PrazoDaJogada);
            if (!tarefa.IsCompleted)
            {
                Interlocked.Increment(ref _travadas);
                tarefa.ContinueWith(_ =>
                {
                    lock (s.Motor.Trava) { s.Motor.Duel?.Dispose(); s.Motor.Duel = null; }
                    Interlocked.Decrement(ref _travadas);
                }, TaskScheduler.Default);
                return Nao(503, "o duelo travou ao abrir — tente de novo");
            }
            if (tarefa.IsFaulted || s.Motor.Duel == null)
            {
                Log.Err($"[arena] pvp {s.Partida}: o motor nao abriu: {tarefa.Exception?.GetBaseException().Message}");
                lock (s.Motor.Trava) { s.Motor.Duel?.Dispose(); s.Motor.Duel = null; }
                return Nao(500, "o duelo nao abriu no servidor");
            }

            s.Aberta = true;
            Log.Info($"[arena] pvp {s.Partida} aberta: deckA={m.DeckA.Length}+{m.ExtraA.Length} " +
                     $"deckB={m.DeckB.Length}+{m.ExtraB.Length} salas={SalasAtivas()}");
            Registrar(s, s.Motor.UltimoResultado);
            // O primeiro pulso já na abertura: é ele que carimba o nome desta arena
            // na partida, e é por esse nome que o próximo boot a reconhece.
            Pulsar(new[] { s.Partida });
            return null;
        }

        static Resposta PvpJogar(string autorizacao, JsonElement corpo)
        {
            var usuario = Usuario(autorizacao);
            if (usuario == null) return Nao(401, "sua sessao expirou — entre de novo");
            if (!SoChaves(corpo, "partida", "action", "arg", "args") || !Guid.TryParse(TextoDe(corpo, "partida"), out var partida))
                return Nao(400, "na arena a jogada e' {partida, action, arg?, args?}");

            var s = SalaPvpDe(partida);
            if (s == null || !s.Aberta) return Nao(404, "esta partida nao esta' aberta nesta arena (o servidor pode ter reiniciado)");
            int assento = Array.IndexOf(s.Assentos, usuario.Value);
            if (assento < 0) return Nao(403, "esta partida e' de outra conta");
            lock (s.Sinal) s.Contato[assento] = _agoraPvp();
            if (s.Fim != null) return Nao(409, "o duelo ja' acabou");

            string action = TextoDe(corpo, "action") ?? "endturn";
            int arg = corpo.TryGetProperty("arg", out var g) && g.ValueKind == JsonValueKind.Number && g.TryGetInt32(out int a) ? a : 0;
            List<int> args = null;
            if (corpo.TryGetProperty("args", out var arr) && arr.ValueKind == JsonValueKind.Array)
            {
                args = new List<int>();
                foreach (var e in arr.EnumerateArray())
                    if (e.ValueKind == JsonValueKind.Number && e.TryGetInt32(out int n)) args.Add(n);
            }

            Task<object> tarefa;
            try
            {
                tarefa = ComPrazo(() =>
                {
                    lock (s.Motor.Trava)
                    {
                        if (s.Motor.Duel == null || s.Fim != null) return null;
                        s.Motor.Ultimo = DateTime.UtcNow;
                        // `porJogador`: o motor recusa a resposta de quem não foi perguntado.
                        var r = s.Motor.Duel.Respond(action, arg, args, (byte)assento);
                        // O relógio (tempo/queda) pode ter fechado a sala enquanto o
                        // motor pensava: a jogada não entra, e o motor é solto aqui.
                        if (s.Fim != null) { s.Motor.Duel?.Dispose(); s.Motor.Duel = null; return null; }
                        if (!Recusada(r)) Registrar(s, r);
                        return r;
                    }
                }, _tetos.PrazoDaJogada);
            }
            catch (Exception e)
            {
                Log.Err($"[arena] pvp {partida}: a jogada quebrou: {e}");
                FecharPvp(s, null, "travou");
                return Nao(500, "o duelo quebrou no servidor");
            }
            if (!tarefa.IsCompleted) return TravouPvp(s, tarefa);
            if (tarefa.IsFaulted)
            {
                Log.Err($"[arena] pvp {partida}: a jogada quebrou: {tarefa.Exception?.GetBaseException()}");
                FecharPvp(s, null, "travou");
                return Nao(500, "o duelo quebrou no servidor");
            }

            if (tarefa.Result is not InteractiveDuel.Result r) return Nao(409, "o duelo ja' acabou");
            // A recusa (não é a sua vez, ação que não combina com a pergunta) vai
            // SÓ para quem mandou, e não entra na fila: o outro não tem nada a ver.
            if (Recusada(r)) return new Resposta(200, new { recusado = true, visao = r.Para((byte)assento) });
            return new Resposta(200, new { ok = true, versao = s.Visoes[assento].Count });
        }

        static Resposta PvpAguardar(string autorizacao, JsonElement corpo)
        {
            var usuario = Usuario(autorizacao);
            if (usuario == null) return Nao(401, "sua sessao expirou — entre de novo");
            if (!SoChaves(corpo, "partida", "desde") || !Guid.TryParse(TextoDe(corpo, "partida"), out var partida))
                return Nao(400, "na arena a espera e' {partida, desde}");

            var s = SalaPvpDe(partida);
            if (s == null || !s.Aberta) return Nao(404, "esta partida nao esta' aberta nesta arena (o servidor pode ter reiniciado)");
            int assento = Array.IndexOf(s.Assentos, usuario.Value);
            if (assento < 0) return Nao(403, "esta partida e' de outra conta");

            int desde = corpo.TryGetProperty("desde", out var d) && d.ValueKind == JsonValueKind.Number && d.TryGetInt32(out int n) ? n : 0;
            var limite = DateTime.UtcNow + _tempoPvp.Espera;
            lock (s.Sinal)
            {
                s.Contato[assento] = _agoraPvp();
                desde = Math.Clamp(desde, 0, s.Visoes[assento].Count);
                while (s.Visoes[assento].Count <= desde && s.Fim == null)
                {
                    var falta = limite - DateTime.UtcNow;
                    if (falta <= TimeSpan.Zero) break;
                    Monitor.Wait(s.Sinal, falta);
                }
                // Também ao SAIR: o pedido esteve vivo o tempo todo da espera.
                s.Contato[assento] = _agoraPvp();
                return new Resposta(200, Pacote(s, assento, desde));
            }
        }

        static Resposta PvpSair(string autorizacao, JsonElement corpo)
        {
            if (!SoChaves(corpo, "partida", "token") || !Guid.TryParse(TextoDe(corpo, "partida"), out var partida))
                return Nao(400, "na arena o sair e' {partida}");
            var usuario = Usuario(autorizacao ?? (TextoDe(corpo, "token") is string t ? "Bearer " + t : null));
            if (usuario == null) return Nao(401, "sua sessao expirou — entre de novo");

            var s = SalaPvpDe(partida);
            if (s == null || !s.Aberta) return new Resposta(200, new { ok = true, ja_estava = true });
            int assento = Array.IndexOf(s.Assentos, usuario.Value);
            if (assento < 0) return Nao(403, "esta partida e' de outra conta");
            if (s.Fim != null) return new Resposta(200, new { ok = true, ja_estava = true });

            FecharPvp(s, 1 - assento, "desistencia");
            return new Resposta(200, new { ok = true });
        }

        // ================================================================ a fila e o fim

        /// <summary>
        /// Uma jogada que valeu: as duas visões entram na fila (cada uma só com o
        /// que o seu assento pode ver), o relógio passa a ser de quem foi
        /// perguntado, e quem espera acorda. Duelo que acabou fecha a sala.
        /// </summary>
        static void Registrar(SalaPvp s, InteractiveDuel.Result r)
        {
            if (r == null) return;
            object v0 = r.Para(0), v1 = r.Para(1);
            lock (s.Sinal)
            {
                if (s.Fim != null) return;
                s.Visoes[0].Add(v0);
                s.Visoes[1].Add(v1);
                if (r.question != null && !r.ended)
                {
                    s.Vez = r.question.player;
                    s.PrazoAte = _agoraPvp() + _tempoPvp.Jogada;
                }
                else s.Vez = null;
                Monitor.PulseAll(s.Sinal);
            }
            if (!r.ended) return;
            if (r.travou || r.vencedor == null) FecharPvp(s, null, "travou");
            else if (r.vencedor == -1) FecharPvp(s, null, "empate");
            else FecharPvp(s, r.vencedor, "fim");
        }

        /// <summary>
        /// Fecha a partida UMA vez, venha de onde vier (o motor, o sair, o relógio,
        /// o travamento): marca o fim, acorda quem espera, solta o motor e grava no
        /// banco em segundo plano — a resposta de quem chamou não espera a rede.
        /// </summary>
        static void FecharPvp(SalaPvp s, int? vencedor, string motivo)
        {
            if (Interlocked.Exchange(ref s.Fechada, 1) != 0) return;
            lock (s.Sinal)
            {
                s.Fim = new FimPvp(vencedor, motivo, _agoraPvp());
                s.Vez = null;
                Monitor.PulseAll(s.Sinal);
            }
            // Com a trava presa por uma jogada travada, quem solta o motor é a
            // continuação de `TravouPvp`; com uma jogada normal em curso, é ela
            // mesma, ao ver o fim (`PvpJogar`).
            if (Monitor.TryEnter(s.Motor.Trava, TimeSpan.Zero))
            {
                try { s.Motor.Duel?.Dispose(); s.Motor.Duel = null; s.Motor.Encerrado = true; }
                finally { Monitor.Exit(s.Motor.Trava); }
            }
            Guid? quem = vencedor is int v && v >= 0 && v < 2 ? s.Assentos[v] : null;
            Log.Info($"[arena] pvp {s.Partida}: fim ({motivo}) vencedor={(vencedor?.ToString() ?? "-")}");
            s.Gravacao = Task.Run(() => { s.Gravado = GravarPvp(s.Partida, quem, motivo); });
        }

        static JsonNode GravarPvp(Guid partida, Guid? vencedor, string motivo)
        {
            for (int tentativa = 1; tentativa <= 2; tentativa++)
            {
                try
                {
                    var r = _fonte.EncerrarPvp(partida, vencedor, motivo) ?? new JsonObject();
                    Log.Info($"[arena] pvp {partida}: {motivo} gravado — {r.ToJsonString()}");
                    return r;
                }
                catch (Recusado e)
                {
                    Log.Warn($"[arena] o banco recusou o fim da partida {partida} ({motivo}): {e.Message}");
                    return new JsonObject { ["ok"] = false, ["erro"] = e.Message };
                }
                catch (Exception e)
                {
                    Log.Warn($"[arena] gravar pvp {partida} ({motivo}), tentativa {tentativa}: {e.Message}");
                    if (tentativa == 1) Thread.Sleep(300);
                }
            }
            _pendentesPvp.Enqueue((partida, vencedor, motivo, 0));
            return new JsonObject { ["ok"] = false, ["pendente"] = true };
        }

        static Resposta TravouPvp(SalaPvp s, Task tarefa)
        {
            int n = Interlocked.Increment(ref _travadas);
            Log.Err($"[arena] pvp {s.Partida} TRAVOU: a jogada passou de {(int)_tetos.PrazoDaJogada.TotalSeconds}s — {n} jogada(s) presa(s)");
            FecharPvp(s, null, "travou");
            tarefa.ContinueWith(_ =>
            {
                lock (s.Motor.Trava) { s.Motor.Duel?.Dispose(); s.Motor.Duel = null; s.Motor.Encerrado = true; }
                Interlocked.Decrement(ref _travadas);
                Log.Info($"[arena] a jogada presa da partida {s.Partida} terminou — motor solto");
            }, TaskScheduler.Default);
            return Nao(503, "o duelo travou no servidor");
        }

        /// <summary>
        /// O relógio do PVP, a cada segundo: quem passou do prazo da jogada perde
        /// por `tempo`; quem ficou calado além da `Queda` perde por `queda` (os
        /// dois calados: ninguém ganha). E a sala que já acabou sai depois de
        /// `Guardar`. Devolve quantas partidas fechou.
        /// </summary>
        internal static int RelogioPvp()
        {
            var agora = _agoraPvp();
            int fechadas = 0;
            foreach (var (id, s) in _pvp)
            {
                if (!s.Aberta) continue;
                if (s.Fim != null)
                {
                    if (agora - s.Fim.Quando > _tempoPvp.Guardar) _pvp.TryRemove(new KeyValuePair<string, SalaPvp>(id, s));
                    continue;
                }
                int? vencedor = null; string motivo = null; bool fecha = false;
                lock (s.Sinal)
                {
                    bool caiu0 = agora - s.Contato[0] > _tempoPvp.Queda;
                    bool caiu1 = agora - s.Contato[1] > _tempoPvp.Queda;
                    if (caiu0 && caiu1) { fecha = true; motivo = "queda"; }
                    else if (caiu0 || caiu1) { fecha = true; motivo = "queda"; vencedor = caiu0 ? 1 : 0; }
                    else if (s.Vez is int vez && agora > s.PrazoAte) { fecha = true; motivo = "tempo"; vencedor = 1 - vez; }
                }
                if (!fecha) continue;
                FecharPvp(s, vencedor, motivo);
                fechadas++;
            }

            if (agora - _ultimoPulso >= PULSO_PVP)
            {
                var vivas = _pvp.Values.Where(s => s.Aberta && s.Fim == null).Select(s => s.Partida).ToList();
                if (vivas.Count > 0) { _ultimoPulso = agora; Pulsar(vivas); }
            }
            return fechadas;
        }

        /// <summary>Os desfechos de PVP que o banco não recebeu na hora (rede fora).</summary>
        static void PendentesPvp()
        {
            int quantos = _pendentesPvp.Count;
            for (int i = 0; i < quantos && _pendentesPvp.TryDequeue(out var p); i++)
            {
                try { _fonte.EncerrarPvp(p.partida, p.vencedor, p.motivo); }
                catch (Recusado e) { Log.Warn($"[arena] pendente pvp {p.partida} recusado: {e.Message}"); }
                catch (Exception e)
                {
                    if (p.tentativas + 1 < TENTATIVAS_DO_PENDENTE) _pendentesPvp.Enqueue((p.partida, p.vencedor, p.motivo, p.tentativas + 1));
                    else Log.Err($"[arena] desisti do fim da partida {p.partida} ({p.motivo}): {e.Message}");
                }
            }
        }

        // ================================================================ miudezas

        /// <summary>O que o `/pvp/aguardar` devolve a UM assento: as visões que ele não tem, o relógio e o fim.</summary>
        static object Pacote(SalaPvp s, int assento, int desde)
        {
            var agora = _agoraPvp();
            return new
            {
                versao = s.Visoes[assento].Count,
                visoes = s.Visoes[assento].Skip(desde).ToList(),
                relogio = new
                {
                    vez = s.Vez,
                    restamMs = s.Vez == null ? (long?)null : (long)Math.Max(0, (s.PrazoAte - agora).TotalMilliseconds),
                },
                fim = s.Fim == null ? null : new
                {
                    vencedor = s.Fim.Vencedor,
                    motivo = s.Fim.Motivo,
                    resultado = ResultadoPara(s.Fim, assento),
                },
            };
        }

        /// <summary>O fim na língua da tela, do ponto de vista de UM assento.</summary>
        internal static string ResultadoPara(FimPvp fim, int assento) =>
            fim.Vencedor is int v ? (v == assento ? "vitoria" : "derrota")
            : fim.Motivo == "empate" ? "empate" : "abandonado";

        /// <summary>A recusa do motor (`refused`): não é jogada, não entra na fila.</summary>
        static bool Recusada(InteractiveDuel.Result r) =>
            r.events.Any(e => e?.GetType().GetProperty("type")?.GetValue(e) as string == "refused");

        /// <summary>O corpo é um objeto, tem a primeira chave da lista, e não tem chave fora dela.</summary>
        static bool SoChaves(JsonElement corpo, string obrigatoria, params string[] outras)
        {
            if (corpo.ValueKind != JsonValueKind.Object || !corpo.TryGetProperty(obrigatoria, out _)) return false;
            foreach (var p in corpo.EnumerateObject())
                if (p.Name != obrigatoria && Array.IndexOf(outras, p.Name) < 0) return false;
            return true;
        }
    }

    /// <summary>
    /// O que `arena_montar_partida` devolve: os dois decks congelados na partida
    /// (o jogador_a é o jogador 0 do motor) e a semente. Montado AQUI no corpo do
    /// `/start` de sempre — nada vem do navegador.
    /// </summary>
    internal sealed class MontagemPvp
    {
        public Guid JogadorA, JogadorB;
        public uint[] DeckA = Array.Empty<uint>(), ExtraA = Array.Empty<uint>();
        public uint[] DeckB = Array.Empty<uint>(), ExtraB = Array.Empty<uint>();
        public long? Seed;
        /// <summary>
        /// As cartas do Card Builder dos dois decks (migration 0080), no formato de
        /// `CartaCustom.Ler`. Sem elas o motor trata a carta como inexistente: sem
        /// tipo, só dá para BAIXAR, e sem Lua não há efeito — o relato de 17/12/2026
        /// com a Battletested Curse of Dragon. Banco sem a 0080 = lista vazia.
        /// </summary>
        public JsonElement Cartas = JsonDocument.Parse("[]").RootElement.Clone();

        public static MontagemPvp De(JsonElement j)
        {
            var m = new MontagemPvp();
            Guid.TryParse(Texto(j, "jogador_a"), out m.JogadorA);
            Guid.TryParse(Texto(j, "jogador_b"), out m.JogadorB);
            (m.DeckA, m.ExtraA, _) = Ydk.Ler(Texto(j, "deck_a"));
            (m.DeckB, m.ExtraB, _) = Ydk.Ler(Texto(j, "deck_b"));
            if (j.TryGetProperty("seed", out var s) && s.ValueKind == JsonValueKind.Number && s.TryGetInt64(out long seed))
                m.Seed = seed;
            if (j.TryGetProperty("cartas", out var cartas) && cartas.ValueKind == JsonValueKind.Array)
                m.Cartas = cartas.Clone();
            return m;
        }

        /// <summary>
        /// O mesmo corpo que a ponte monta no `duel.html` (`startMultiplayer`):
        /// o deck do A como `deck`, o do B como `npcDeck`, `multiplayer: true`
        /// (nenhum NPC decide nada), a semente da partida e as cartas do builder.
        /// </summary>
        public JsonElement CorpoDoStart() => JsonSerializer.SerializeToElement(new
        {
            deck = DeckA,
            extra = ExtraA,
            npcDeck = DeckB,
            npcExtra = ExtraB,
            seed = Seed,
            multiplayer = true,
            customCards = Cartas,
        });

        static string Texto(JsonElement el, string prop) =>
            el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out var v)
            && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    }
}

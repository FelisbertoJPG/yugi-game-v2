using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **A ARENA** — o motor num servidor público (`duel-server --arena`), F1 do
    /// `SAIR-DO-EXE.md`.
    ///
    /// O Game Local (o `.exe`) recebe do navegador TUDO o que define a partida:
    /// o deck do jogador, o do adversário, o nível dele, o campo, o Lua das
    /// cartas do Card Builder. Na máquina de quem joga isso não tem
    /// consequência — o motor é dele. Aqui teria: aceitar o deck do NPC vindo do
    /// navegador é deixar quem joga escolher o próprio adversário, e aceitar Lua
    /// é rodar o código de qualquer um.
    ///
    /// Então a arena tem OUTRA porta, e as duas não se misturam:
    ///
    ///   POST /start    {duelo}                     + Authorization: Bearer &lt;token&gt;
    ///   POST /respond  {duelo, action, arg?, args?} + Authorization
    ///   POST /encerrar {duelo, token?}              (o `sendBeacon` não manda cabeçalho)
    ///   GET  /health
    ///
    /// E o duelo entre DOIS jogadores (`/pvp/*`), em `WebServer.ArenaPvp.cs`.
    ///
    /// Qualquer outra chave no corpo é recusada com 400 — inclusive `deck`. E o
    /// `/start` do Game Local recusa `duelo` (`StartDuel`). Um modo não aceita o
    /// corpo do outro, e `--test-arena` prova as duas direções.
    ///
    /// O que a arena faz que o Game Local não faz:
    ///   • confere o token (ES256, `Jwt`) e só deixa o DONO jogar o duelo;
    ///   • monta o duelo lendo do banco (`arena_montar_duelo`);
    ///   • grava o fim (`arena_encerrar_duelo`) — quem viu o LP zerar foi ela;
    ///   • atende vários duelos AO MESMO TEMPO, cada requisição na sua thread;
    ///   • tem TETOS: quantas salas, quanto tempo uma jogada pode levar, quanto
    ///     tempo uma sala parada vive.
    ///
    /// E o que ela NÃO tem, de propósito: arquivos do front, `/espiar` (a mão do
    /// NPC), `/__versao`, `/__vivo`, `/shutdown`, o updater. Nada disso existe
    /// numa porta pública.
    /// </summary>
    public static partial class WebServer
    {
        /// <summary>Os tetos da arena. Cada um vem do ambiente, com um padrão que sobe sozinho.</summary>
        internal sealed record TetosDaArena(int Salas, TimeSpan PrazoDaJogada, TimeSpan Ociosa, int Travadas)
        {
            public static TetosDaArena Padrao => new(6, TimeSpan.FromSeconds(30), TimeSpan.FromMinutes(15), 1);

            /// <summary>
            /// `ARENA_MAX_SALAS`, `ARENA_PRAZO_JOGADA_S`, `ARENA_OCIOSA_MIN`,
            /// `ARENA_TETO_TRAVADAS`. Valor torto cai no padrão, com aviso.
            /// </summary>
            public static TetosDaArena DoAmbiente()
            {
                var p = Padrao;
                int Ler(string nome, int padrao)
                {
                    string v = Environment.GetEnvironmentVariable(nome);
                    if (string.IsNullOrWhiteSpace(v)) return padrao;
                    if (int.TryParse(v, out int n) && n > 0) return n;
                    Log.Warn($"[arena] {nome}='{v}' nao e' um numero positivo — usando {padrao}");
                    return padrao;
                }
                return new TetosDaArena(
                    Ler("ARENA_MAX_SALAS", p.Salas),
                    TimeSpan.FromSeconds(Ler("ARENA_PRAZO_JOGADA_S", (int)p.PrazoDaJogada.TotalSeconds)),
                    TimeSpan.FromMinutes(Ler("ARENA_OCIOSA_MIN", (int)p.Ociosa.TotalMinutes)),
                    Ler("ARENA_TETO_TRAVADAS", p.Travadas));
            }
        }

        /// <summary>O que a arena responde: o status HTTP e o corpo (texto ou JSON).</summary>
        internal readonly record struct Resposta(int Status, object Corpo);

        /// <summary>Corpo maior que isto não é jogada — é alguém enchendo a memória.</summary>
        const int TETO_CORPO = 64 * 1024;

        static IFonteDaArena _fonte;
        static Func<string, Guid?> _conferir;
        static TetosDaArena _tetos = TetosDaArena.Padrao;

        /// <summary>
        /// De quais PÁGINAS o navegador pode falar com a arena (`ARENA_ORIGENS`,
        /// separadas por vírgula). O padrão é o GitHub Pages do jogo — e é só o
        /// host: o origin não leva o caminho `/yugi-game-v2/`.
        ///
        /// **Não é fechadura, e não tenta ser.** Quem decide quem joga o quê é o
        /// token e o banco, e um `curl` ignora CORS. O que isto barra é OUTRA
        /// PÁGINA usando a arena pelo navegador de quem a visita — um clone do
        /// jogo pendurado no nosso servidor grátis, gastando as horas dele (que
        /// são da CONTA do Render, divididas com o MMO). `*` libera geral, para
        /// testar de outro endereço.
        /// </summary>
        internal static readonly string[] ORIGENS_PADRAO = { "https://felisbertojpg.github.io" };
        static string[] _origens = ORIGENS_PADRAO;

        /// <summary>
        /// `ARENA_ORIGENS` lida. Vazia cai no padrão; a barra do fim sai, porque o
        /// navegador nunca a manda e `https://x.github.io/` não casaria com nada.
        /// A lista SUBSTITUI o padrão — somar faria o padrão impossível de tirar.
        /// </summary>
        internal static string[] LerOrigens(string valor)
        {
            if (string.IsNullOrWhiteSpace(valor)) return ORIGENS_PADRAO;
            var lidas = valor.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                             .Select(o => o.TrimEnd('/'))
                             .Where(o => o.Length > 0)
                             .ToArray();
            return lidas.Length > 0 ? lidas : ORIGENS_PADRAO;
        }

        /// <summary>
        /// O `Access-Control-Allow-Origin` desta requisição, ou null — e null é
        /// SEM cabeçalho, que é o navegador barrando a página. Devolve a origem
        /// que pediu, nunca a lista: o cabeçalho aceita um valor só. A comparação
        /// é da origem INTEIRA — por prefixo, `https://felisbertojpg.github.io.outro.com`
        /// passaria.
        /// </summary>
        internal static string OrigemPermitida(string origem, IReadOnlyList<string> permitidas)
        {
            if (permitidas.Contains("*")) return "*";
            if (string.IsNullOrEmpty(origem)) return null;
            foreach (var p in permitidas)
                if (string.Equals(p, origem, StringComparison.OrdinalIgnoreCase)) return origem;
            return null;
        }

        /// <summary>
        /// Jogadas que passaram do prazo e AINDA estão rodando (uma carta em laço
        /// infinito no Lua). Não há como parar uma thread presa dentro do ocgcore;
        /// o que dá para fazer é contá-las e, no teto, avisar o host (`/health`).
        /// </summary>
        static int _travadas;
        internal static int Travadas => Volatile.Read(ref _travadas);

        /// <summary>Desfechos que o banco não recebeu na hora (rede fora): tentados de novo pela faxina.</summary>
        static readonly ConcurrentQueue<(Guid duelo, string desfecho, int tentativas)> _pendentes = new();
        const int TENTATIVAS_DO_PENDENTE = 30;

        internal static void ConfigurarArena(string streamingAssets, IFonteDaArena fonte,
                                             Func<string, Guid?> conferir, TetosDaArena tetos = null,
                                             string[] origens = null)
        {
            _sa = streamingAssets;
            _fonte = fonte;
            _conferir = conferir;
            _tetos = tetos ?? TetosDaArena.Padrao;
            _origens = origens ?? ORIGENS_PADRAO;
        }

        // ================================================================ o processo

        /// <summary>
        /// Sobe a arena em `http://+:porta/` e atende cada requisição numa thread
        /// do pool — ao contrário do Game Local, que atende uma por vez (lá existe
        /// um jogador só). Cada sala continua tendo o PRÓPRIO cadeado; duelos
        /// diferentes não esperam um pelo outro.
        /// </summary>
        internal static int RunArena(string streamingAssets, int porta, IFonteDaArena fonte,
                                   Func<string, Guid?> conferir, TetosDaArena tetos, string[] origens)
        {
            ConfigurarArena(streamingAssets, fonte, conferir, tetos, origens);
            // ANTES de abrir a porta (0078): as partidas PVP que eram desta arena
            // morreram com o processo anterior.
            RecolherOrfasNoBoot();
            var listener = new HttpListener();
            listener.Prefixes.Add($"http://+:{porta}/");
            try { listener.Start(); }
            catch (Exception e)
            {
                Log.Err($"[arena] nao consegui abrir a porta {porta}: {e.Message}");
                return 4;
            }
            _emEscuta = listener;

            Log.Info($"[arena] no ar na porta {porta} — ate' {_tetos.Salas} duelo(s), " +
                     $"{(int)_tetos.PrazoDaJogada.TotalSeconds}s por jogada, sala parada sai em " +
                     $"{(int)_tetos.Ociosa.TotalMinutes} min");

            using var relogio = new Timer(_ =>
            {
                try
                {
                    FaxinaDaArena(DateTime.UtcNow);
                    // Uma jogada presa come a CPU inteira de uma instância pequena.
                    // Com o teto batido e ninguém mais jogando, sair é o que faz o
                    // host subir um processo limpo — sem derrubar duelo de ninguém.
                    if (DeveSairPorTravamento(Travadas, _tetos.Travadas, SalasAtivas()))
                    {
                        Log.Err($"[arena] {Travadas} jogada(s) presa(s) e nenhum duelo vivo — saindo para o host reiniciar");
                        Environment.Exit(3);
                    }
                }
                catch (Exception e) { Log.Err($"[arena] faxina: {e.Message}"); }
            }, null, TimeSpan.FromMinutes(1), TimeSpan.FromMinutes(1));

            // O relógio do PVP (2 min por jogada, 30 s de queda) precisa de
            // segundo, não de minuto: perder por tempo 59 s depois do prazo seria
            // injusto com quem esperou.
            using var relogioPvp = new Timer(_ =>
            {
                try { RelogioPvp(); }
                catch (Exception e) { Log.Err($"[arena] relogio pvp: {e.Message}"); }
            }, null, TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(1));

            // Cada `/pvp/aguardar` segura uma thread do pool por até 15 s. O pool
            // cresce devagar além do mínimo (meio segundo por thread), e com os
            // jogadores esperando a jogada de quem joga atrasaria — sobe o piso.
            ThreadPool.GetMinThreads(out int minimo, out int minimoIo);
            ThreadPool.SetMinThreads(Math.Max(minimo, 4 * _tetos.Salas + 8), minimoIo);

            while (!_shutdown)
            {
                HttpListenerContext ctx;
                try { ctx = listener.GetContext(); } catch { break; }
                ThreadPool.QueueUserWorkItem(_ => AtenderContexto(ctx));
            }
            try { listener.Stop(); listener.Close(); } catch { }
            return 0;
        }

        internal static bool DeveSairPorTravamento(int travadas, int teto, int vivas) =>
            travadas >= teto && vivas == 0;

        static void AtenderContexto(HttpListenerContext ctx)
        {
            var req = ctx.Request;
            var res = ctx.Response;
            try
            {
                // CORS só para as páginas do jogo (`_origens`). O token vai no
                // cabeçalho, não em cookie, então nenhuma resposta depende de
                // credencial do navegador. Página de fora fica SEM cabeçalho — o
                // pedido é atendido do mesmo jeito (quem barra é o token), só que
                // o navegador dela não lê a resposta. O `sendBeacon` do adeus é
                // `text/plain`, sai em `no-cors` e não depende de nada disto.
                res.Headers["Vary"] = "Origin";
                string permitida = OrigemPermitida(req.Headers["Origin"], _origens);
                if (permitida != null)
                {
                    res.Headers["Access-Control-Allow-Origin"] = permitida;
                    res.Headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
                    res.Headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS";
                    res.Headers["Access-Control-Max-Age"] = "600";
                }
                if (req.HttpMethod == "OPTIONS") { res.StatusCode = 204; res.Close(); return; }

                JsonElement corpo = default;
                if (req.HttpMethod == "POST")
                {
                    var lido = LerCorpoLimitado(req);
                    if (lido == null) { Escrever(res, new Resposta(413, new { error = "corpo grande demais" })); return; }
                    try { corpo = JsonDocument.Parse(lido.Length == 0 ? "{}" : lido).RootElement.Clone(); }
                    catch { Escrever(res, new Resposta(400, new { error = "o corpo nao e' JSON" })); return; }
                }
                Escrever(res, Atender(req.HttpMethod, req.Url?.AbsolutePath ?? "/", req.Headers["Authorization"], corpo));
            }
            catch (Exception e)
            {
                Log.Err($"[arena] {req.HttpMethod} {req.Url?.AbsolutePath}: {e}");
                try { res.StatusCode = 500; res.Close(); } catch { }
            }
        }

        static string LerCorpoLimitado(HttpListenerRequest req)
        {
            if (req.ContentLength64 > TETO_CORPO) return null;
            var buf = new byte[TETO_CORPO + 1];
            int total = 0, n;
            while (total < buf.Length && (n = req.InputStream.Read(buf, total, buf.Length - total)) > 0) total += n;
            if (total > TETO_CORPO) return null;
            return (req.ContentEncoding ?? Encoding.UTF8).GetString(buf, 0, total);
        }

        static void Escrever(HttpListenerResponse res, Resposta r)
        {
            res.StatusCode = r.Status;
            if (r.Corpo is string texto) WriteText(res, texto);
            else WriteJson(res, r.Corpo);
        }

        // ================================================================ as rotas

        /// <summary>
        /// A arena inteira, sem `HttpListener` — é isto que o teste chama. A
        /// camada de rede acima só lê o pedido e escreve a resposta.
        /// </summary>
        internal static Resposta Atender(string metodo, string caminho, string autorizacao, JsonElement corpo)
        {
            if (caminho == "/health" && metodo == "GET")
                return Travadas >= _tetos.Travadas
                    ? new Resposta(503, $"{Travadas} jogada(s) presa(s)")
                    : new Resposta(200, "ok");

            if (metodo != "POST") return Nao(404, "nao existe na arena");
            return caminho switch
            {
                "/start"    => ArenaStart(autorizacao, corpo),
                "/respond"  => ArenaRespond(autorizacao, corpo),
                "/encerrar" => ArenaEncerrar(autorizacao, corpo),
                "/pvp/entrar"   => PvpEntrar(autorizacao, corpo),
                "/pvp/jogar"    => PvpJogar(autorizacao, corpo),
                "/pvp/aguardar" => PvpAguardar(autorizacao, corpo),
                "/pvp/sair"     => PvpSair(autorizacao, corpo),
                _           => Nao(404, "nao existe na arena"),
            };
        }

        static Resposta ArenaStart(string autorizacao, JsonElement corpo)
        {
            var usuario = Usuario(autorizacao);
            if (usuario == null) return Nao(401, "sua sessao expirou — entre de novo");

            // `{duelo}` e NADA mais. Um `deck`, um `npcDeck`, um `customCards` no
            // corpo não é ignorado: é recusado, para quem mandou saber que a arena
            // não os lê. Ignorar calado deixaria um front velho achando que
            // escolheu o deck.
            if (!SoEstasChaves(corpo, "duelo") || !Guid.TryParse(TextoDe(corpo, "duelo"), out var duelo))
                return Nao(400, "a arena so' aceita {duelo}: o resto do duelo ela le' do banco");

            string id = duelo.ToString();
            if (_salas.ContainsKey(id)) return Nao(409, "este duelo ja' esta' aberto");
            // O teto conta os duelos contra NPC E os entre jogadores: a memória é uma só.
            if (SalasAtivas() >= _tetos.Salas)
                return Nao(503, "a arena esta' cheia agora — tente de novo em alguns minutos");

            Montagem m;
            try { m = _fonte.Montar(duelo, usuario.Value); }
            catch (Recusado e) { return Nao(409, e.Message); }
            catch (Exception e)
            {
                Log.Err($"[arena] montar {id}: {e.Message}");
                return Nao(502, "nao consegui falar com o banco — tente de novo");
            }

            var sala = new Sala { Dono = usuario, Duelo = duelo };
            if (!_salas.TryAdd(id, sala)) return Nao(409, "este duelo ja' esta' aberto");
            Log.Info($"[arena] /start duelo={id} npc={m.Npc} deck={m.Deck.Length}+{m.Extra.Length} " +
                     $"npcDeck={m.NpcDeck.Length}+{m.NpcExtra.Length} nivel={m.Nivel} " +
                     $"cerebro={m.Cerebro ?? "padrao"} campo={(m.Campo?.ToString() ?? "-")} " +
                     $"builder={m.Cartas.GetArrayLength()} salas={SalasDaArena()}");

            // `local: true` aqui quer dizer "aceita o Lua do Card Builder": ele
            // veio do BANCO, onde só admin escreve — não do navegador.
            var corpoDoMotor = m.CorpoDoStart();
            return Jogada(sala, () => StartDuel(corpoDoMotor, local: true, salaDaArena: sala));
        }

        static Resposta ArenaRespond(string autorizacao, JsonElement corpo)
        {
            var usuario = Usuario(autorizacao);
            if (usuario == null) return Nao(401, "sua sessao expirou — entre de novo");

            // Sem `jogador` (é do multiplayer) e sem `sala` (o id é o `duelo`).
            if (!SoEstasChaves(corpo, "duelo", "action", "arg", "args")
                || !Guid.TryParse(TextoDe(corpo, "duelo"), out var duelo))
                return Nao(400, "na arena a jogada e' {duelo, action, arg?, args?}");

            if (!_salas.TryGetValue(duelo.ToString(), out var sala) || sala.Duelo == null)
                return Nao(404, "este duelo nao esta' aberto nesta arena (o servidor pode ter reiniciado) — comece outro");
            if (sala.Dono != usuario) return Nao(403, "este duelo e' de outra conta");

            return Jogada(sala, () => RespondDuel(corpo, sala));
        }

        /// <summary>
        /// O jogador saiu da tela. Duelo vivo vira `abandonado`; duelo que já
        /// acabou só solta o motor. O token pode vir no CORPO porque é o
        /// `sendBeacon` que chama, e ele não manda cabeçalho nenhum.
        /// </summary>
        static Resposta ArenaEncerrar(string autorizacao, JsonElement corpo)
        {
            if (!SoEstasChaves(corpo, "duelo", "token") || !Guid.TryParse(TextoDe(corpo, "duelo"), out var duelo))
                return Nao(400, "na arena o encerrar e' {duelo}");
            var usuario = Usuario(autorizacao ?? (TextoDe(corpo, "token") is string t ? "Bearer " + t : null));
            if (usuario == null) return Nao(401, "sua sessao expirou — entre de novo");

            if (!_salas.TryGetValue(duelo.ToString(), out var sala) || sala.Duelo == null)
                return new Resposta(200, new { ok = true, ja_estava = true });
            if (sala.Dono != usuario) return Nao(403, "este duelo e' de outra conta");

            var gravado = Fechar(sala, sala.Desfecho ?? "abandonado", esperar: true);
            return new Resposta(200, new { ok = true, arena = gravado });
        }

        // ================================================================ a jogada

        /// <summary>
        /// Roda UMA operação do motor com prazo, e cuida do que vem depois dela:
        /// duelo que não abriu, duelo que acabou, jogada que não volta.
        /// </summary>
        internal static Resposta Jogada(Sala sala, Func<object> op)
        {
            Task<object> tarefa;
            try
            {
                tarefa = ComPrazo(op, _tetos.PrazoDaJogada);
                if (tarefa == null) return Nao(500, "o servidor nao conseguiu rodar a jogada");
                if (!tarefa.IsCompleted) return Travou(sala, tarefa);
                if (tarefa.IsFaulted) throw tarefa.Exception?.GetBaseException() ?? new Exception("jogada falhou");
            }
            catch (Exception e)
            {
                Log.Err($"[arena] duelo {sala.Duelo}: a jogada quebrou: {e}");
                Fechar(sala, "abandonado", esperar: true);
                return Nao(500, "o duelo quebrou no servidor — comece outro");
            }

            object saida = tarefa.Result;
            // Sem motor depois do `/start`: o corpo não montou um duelo (deck
            // vazio, por exemplo). O duelo já está marcado `arena` no banco, então
            // ele é FECHADO — senão ficaria aberto até a conta começar outro.
            if (sala.Duel == null)
            {
                Fechar(sala, "abandonado", esperar: true);
                return new Resposta(400, saida);
            }
            if (sala.Desfecho == null) return new Resposta(200, saida);

            // ACABOU. Grava, solta o motor e devolve o fim JUNTO da última jogada:
            // é a mesma resposta que desenha o MSG_WIN que traz o prêmio — a tela
            // não precisa perguntar de novo.
            var gravado = Fechar(sala, sala.Desfecho, esperar: true);
            var no = JsonSerializer.SerializeToNode(saida, Json) as JsonObject ?? new JsonObject();
            no["arena"] = gravado?.DeepClone();
            return new Resposta(200, no);
        }

        /// <summary>
        /// A operação numa thread PRÓPRIA, esperada até o prazo. Devolve a tarefa:
        /// completa (com resultado ou exceção) ou ainda rodando, que é o travamento.
        ///
        /// Thread própria (`LongRunning`) e não do pool: uma jogada presa segura a
        /// thread para sempre, e presa no pool ela tiraria do servidor justamente
        /// a thread que atenderia o próximo pedido.
        /// </summary>
        internal static Task<object> ComPrazo(Func<object> op, TimeSpan prazo)
        {
            var t = Task.Factory.StartNew(op, CancellationToken.None,
                                          TaskCreationOptions.LongRunning, TaskScheduler.Default);
            try { t.Wait(prazo); } catch (AggregateException) { /* a falha fica na tarefa */ }
            return t;
        }

        static Resposta Travou(Sala sala, Task tarefa)
        {
            int n = Interlocked.Increment(ref _travadas);
            Log.Err($"[arena] duelo {sala.Duelo} TRAVOU: a jogada passou de {(int)_tetos.PrazoDaJogada.TotalSeconds}s " +
                     $"(uma carta em laco no Lua?) — {n} jogada(s) presa(s)");
            // `esperar: false` — quem segura o cadeado da sala é justamente a
            // jogada presa; esperar por ele travaria também esta thread.
            Fechar(sala, "abandonado", esperar: false);
            tarefa.ContinueWith(_ =>
            {
                // Destravou (era só lenta): o motor é solto e a conta desce.
                lock (sala.Trava) { sala.Duel?.Dispose(); sala.Duel = null; sala.Encerrado = true; }
                Interlocked.Decrement(ref _travadas);
                Log.Info($"[arena] a jogada presa do duelo {sala.Duelo} terminou — motor solto");
            }, TaskScheduler.Default);
            return Nao(503, "o duelo travou no servidor — comece outro");
        }

        /// <summary>
        /// Tira a sala da arena, solta o motor e grava o desfecho — UMA vez, venha
        /// de onde vier (o fim do duelo, o `/encerrar`, a faxina, o travamento).
        /// </summary>
        static JsonNode Fechar(Sala sala, string desfecho, bool esperar)
        {
            if (Interlocked.Exchange(ref sala.Fechada, 1) != 0) return sala.Gravado;
            // Só ESTA sala sai: comparar o valor impede que um fechamento atrasado
            // tire do mapa outra sala aberta depois com o mesmo id.
            if (sala.Duelo is Guid id) _salas.TryRemove(new KeyValuePair<string, Sala>(id.ToString(), sala));

            if (Monitor.TryEnter(sala.Trava, esperar ? TimeSpan.FromSeconds(2) : TimeSpan.Zero))
            {
                try
                {
                    sala.Desfecho ??= desfecho;
                    sala.Duel?.Dispose();
                    sala.Duel = null;
                    sala.Encerrado = true;
                }
                finally { Monitor.Exit(sala.Trava); }
            }
            else sala.Desfecho ??= desfecho;

            if (sala.Duelo is Guid duelo) sala.Gravado = Gravar(duelo, sala.Desfecho);
            return sala.Gravado;
        }

        /// <summary>
        /// `arena_encerrar_duelo`. Duas tentativas na hora; não indo, o desfecho
        /// entra na fila e a faxina tenta de novo — a RPC é idempotente ("ja
        /// estava"), então tentar demais não paga duas vezes.
        /// </summary>
        static JsonNode Gravar(Guid duelo, string desfecho)
        {
            for (int tentativa = 1; tentativa <= 2; tentativa++)
            {
                try
                {
                    var r = _fonte.Encerrar(duelo, desfecho) ?? new JsonObject();
                    if (r is JsonObject o && !o.ContainsKey("resultado")) o["resultado"] = desfecho;
                    Log.Info($"[arena] duelo {duelo}: {desfecho} gravado — {r.ToJsonString()}");
                    return r;
                }
                catch (Recusado e)
                {
                    Log.Warn($"[arena] o banco recusou o desfecho de {duelo} ({desfecho}): {e.Message}");
                    return new JsonObject { ["ok"] = false, ["resultado"] = desfecho, ["erro"] = e.Message };
                }
                catch (Exception e)
                {
                    Log.Warn($"[arena] gravar {duelo} ({desfecho}), tentativa {tentativa}: {e.Message}");
                    if (tentativa == 1) Thread.Sleep(300);
                }
            }
            _pendentes.Enqueue((duelo, desfecho, 0));
            return new JsonObject
            {
                ["ok"] = false, ["resultado"] = desfecho, ["pendente"] = true,
                ["erro"] = "o resultado nao chegou ao banco agora — ele e' enviado de novo em instantes",
            };
        }

        /// <summary>
        /// A faxina da arena, a cada minuto: sala parada há mais que o teto vira
        /// `abandonado` (a aba fechou sem avisar, a bateria acabou) e o motor dela
        /// é solto; e os desfechos que ficaram na fila são tentados de novo.
        /// </summary>
        internal static int FaxinaDaArena(DateTime agora)
        {
            int recolhidas = 0;
            foreach (var (id, s) in _salas)
            {
                if (s.Duelo == null || agora - s.Ultimo < _tetos.Ociosa) continue;
                Log.Info($"[arena] duelo {id} parado ha' {(int)(agora - s.Ultimo).TotalMinutes} min — abandonado");
                Fechar(s, s.Desfecho ?? "abandonado", esperar: false);
                recolhidas++;
            }

            PendentesPvp();
            int quantos = _pendentes.Count;
            for (int i = 0; i < quantos && _pendentes.TryDequeue(out var p); i++)
            {
                try
                {
                    var r = _fonte.Encerrar(p.duelo, p.desfecho);
                    Log.Info($"[arena] desfecho pendente de {p.duelo} ({p.desfecho}) gravado — {r?.ToJsonString()}");
                }
                catch (Recusado e) { Log.Warn($"[arena] pendente {p.duelo} recusado: {e.Message}"); }
                catch (Exception e)
                {
                    if (p.tentativas + 1 < TENTATIVAS_DO_PENDENTE) _pendentes.Enqueue((p.duelo, p.desfecho, p.tentativas + 1));
                    else Log.Err($"[arena] desisti do desfecho de {p.duelo} ({p.desfecho}): {e.Message}");
                }
            }
            return recolhidas;
        }

        // ================================================================ miudezas

        internal static int SalasDaArena() => _salas.Values.Count(s => s.Duelo != null);

        internal static Sala SalaDaArena(Guid duelo) =>
            _salas.TryGetValue(duelo.ToString(), out var s) && s.Duelo != null ? s : null;

        static Guid? Usuario(string autorizacao)
        {
            if (_conferir == null || string.IsNullOrEmpty(autorizacao)) return null;
            if (!autorizacao.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)) return null;
            return _conferir(autorizacao.Substring(7).Trim());
        }

        /// <summary>O corpo é um objeto, tem `duelo`, e não tem chave fora da lista.</summary>
        static bool SoEstasChaves(JsonElement corpo, params string[] permitidas)
        {
            if (corpo.ValueKind != JsonValueKind.Object || !corpo.TryGetProperty("duelo", out _)) return false;
            foreach (var p in corpo.EnumerateObject())
                if (Array.IndexOf(permitidas, p.Name) < 0) return false;
            return true;
        }

        static string TextoDe(JsonElement corpo, string prop) =>
            corpo.ValueKind == JsonValueKind.Object && corpo.TryGetProperty(prop, out var v)
            && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

        static Resposta Nao(int status, string erro) => new(status, new { error = erro });
    }

    /// <summary>
    /// O boot da arena (`duel-server --arena`): o ambiente vira configuração, e
    /// configuração faltando é recusa ALTA no boot, não um servidor que sobe e
    /// responde 500 a todo mundo.
    ///
    ///   PORT                  — a porta (o Render a define; padrão 8770)
    ///   SUPABASE_URL          — o projeto (padrão: o do jogo, que já é público no front)
    ///   SUPABASE_SERVICE_KEY  — a chave de SERVIÇO. Obrigatória, e só no painel do host:
    ///                           este repositório é público
    ///   ARENA_*               — os tetos (`TetosDaArena.DoAmbiente`)
    ///   ARENA_ORIGENS         — de quais páginas o navegador fala com ela (`LerOrigens`;
    ///                           padrão: o GitHub Pages do jogo)
    /// </summary>
    internal static class Arena
    {
        public const string PROJETO_PADRAO = "https://shclhlbfkdnnqxboiuqc.supabase.co";

        public static int Subir(string streamingAssets)
        {
            string url = (Environment.GetEnvironmentVariable("SUPABASE_URL") ?? "").Trim();
            if (url.Length == 0) url = PROJETO_PADRAO;
            string chave = (Environment.GetEnvironmentVariable("SUPABASE_SERVICE_KEY") ?? "").Trim();
            if (chave.Length == 0)
            {
                Log.Err("[arena] falta SUPABASE_SERVICE_KEY (a chave de servico, no painel do host). " +
                        "Sem ela a arena nao le' duelo nenhum — nao subo.");
                return 2;
            }
            string portaTxt = Environment.GetEnvironmentVariable("PORT");
            int porta = int.TryParse(portaTxt, out int p) && p > 0 && p < 65536 ? p : 8770;

            var jwks = new Jwks(url);
            jwks.Carregar();
            string emissor = url.TrimEnd('/') + "/auth/v1";
            Func<string, Guid?> conferir = token =>
            {
                var u = Jwt.Conferir(token, jwks.Chave, emissor, DateTimeOffset.UtcNow, out string motivo);
                if (u == null) Log.Warn($"[arena] token recusado: {motivo}");
                return u;
            };

            Log.Info($"[arena] projeto {url} — {jwks.Quantas} chave(s) publica(s) carregada(s)");
            string[] origens = WebServer.LerOrigens(Environment.GetEnvironmentVariable("ARENA_ORIGENS"));
            Log.Info($"[arena] paginas que falam com ela (CORS): {string.Join(", ", origens)}");
            return WebServer.RunArena(streamingAssets, porta, new FonteSupabase(url, chave), conferir,
                                      WebServer.TetosDaArena.DoAmbiente(), origens);
        }
    }
}

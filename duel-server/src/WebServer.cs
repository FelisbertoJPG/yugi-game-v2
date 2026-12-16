using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Threading;
using System.Text;
using System.Text.Json;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// Servidor local do "treino" (W2), modelo RPC. Zero deps, só localhost:8770.
    ///   POST /start   {deck:[ids], seed?}  -> cria o duelo e avança até sua vez
    ///   POST /respond {action, arg}        -> aplica a jogada e avança
    ///   GET  /health                       -> "ok"
    /// Cada resposta: { events:[...], question:{...}|null, ended:bool }.
    /// </summary>
    public static partial class WebServer
    {
        static readonly JsonSerializerOptions Json = new() { IncludeFields = true };
        static readonly object _lock = new();
        /// <summary>
        /// Quem esta' na frente DESTA maquina. Hoje e' sempre o jogador 0 — o
        /// oponente e' o NPC, que nao recebe tela. No duelo entre dois humanos e'
        /// isto que passa a variar por conexao.
        /// </summary>
        const byte HUMANO_LOCAL = 0;

        /// <summary>
        /// Um duelo vivo e o que o cerca. Cada sala tem o PRÓPRIO cadeado: dois
        /// duelos concorrentes não têm por que esperar um pelo outro, e um duelo
        /// travado não pode congelar o servidor inteiro.
        /// </summary>
        internal sealed class Sala
        {
            public readonly object Trava = new();
            public InteractiveDuel Duel;
            public bool Encerrado = true;
            public bool Multiplayer;
            public DateTime Ultimo = DateTime.UtcNow;

            /// <summary>
            /// COMO o duelo acabou, do ponto de vista do jogador (vitoria, derrota,
            /// empate, abandonado) — `null` enquanto ele corre. Ver `Anotar`.
            /// </summary>
            public string Desfecho;

            /// <summary>
            /// O último resultado CRU do motor (com tudo, sem projetar). Só a arena
            /// do PVP o lê, para pôr na fila a visão de cada assento e saber de quem
            /// é a vez. Nunca vai para a rede como está.
            /// </summary>
            public InteractiveDuel.Result UltimoResultado;

            // ---- só na ARENA (`WebServer.Arena.cs`); nulos no Game Local
            /// <summary>Quem abriu: o `sub` do token conferido. Só ele joga aqui.</summary>
            public Guid? Dono;
            /// <summary>A linha de `duelos` — e o id desta sala.</summary>
            public Guid? Duelo;
            /// <summary>1 depois de `Fechar`: a sala sai, o motor solta e o desfecho é gravado UMA vez.</summary>
            public int Fechada;
            /// <summary>O que o banco respondeu ao desfecho (`arena_encerrar_duelo`).</summary>
            public System.Text.Json.Nodes.JsonNode Gravado;
        }

        /// <summary>
        /// Salas por id. O jogo de mesa e a ponte não mandam id nenhum e caem
        /// todos em <see cref="SalaPadrao"/> — para eles nada mudou, continua
        /// um duelo por processo.
        ///
        /// O id só passa a existir na ARENA, onde um processo hospeda vários
        /// duelos ao mesmo tempo. Sem isto, dois jogadores em partidas
        /// diferentes se sobrescreveriam: o `/start` do segundo destruía o duelo
        /// do primeiro, e o `/respond` dele caía no duelo errado.
        /// </summary>
        const string SalaPadrao = "_";
        static readonly ConcurrentDictionary<string, Sala> _salas = new();

        /// <summary>Sala ociosa há mais que isto é recolhida (ver <see cref="Faxina"/>).</summary>
        static readonly TimeSpan ValidadeDaSala = TimeSpan.FromMinutes(30);

        static Sala SalaDe(JsonElement body)
        {
            string id = body.TryGetProperty("sala", out var s) && s.ValueKind == JsonValueKind.String
                ? (s.GetString() ?? SalaPadrao)
                : SalaPadrao;
            return _salas.GetOrAdd(id, _ => new Sala());
        }

        static string _sa;
        static string _webRoot;
        static volatile bool _shutdown;

        /// <summary>
        /// Sobe o servidor. `webRoot` liga o servidor de arquivos embutido (modo
        /// --app, sem Node); `extraUrl` adiciona a porta do front ao MESMO
        /// listener, para o executavel empacotado ser um processo so'.
        /// </summary>
        /// <summary>
        /// Sobe o servidor. Devolve `false` se nem chegou a escutar — quem chama
        /// precisa saber, para poder AVISAR o jogador em vez de sair calado.
        /// </summary>
        /// <summary>
        /// As URLs que o servidor REALMENTE abriu. Quando a porta pedida esta'
        /// ocupada por OUTRO programa, o servidor anda para a proxima — e quem
        /// abre o navegador precisa saber para onde ir.
        /// </summary>
        public static string UrlDuelo { get; private set; }
        public static string UrlFront { get; private set; }

        /// <summary>Quantas portas seguintes tentar antes de desistir.</summary>
        const int PORTAS_TENTADAS = 10;

        /// <summary>Troca a porta de uma URL `http://host:porta/`.</summary>
        static string ComPorta(string url, int porta)
        {
            if (url == null) return null;
            var u = new Uri(url);
            return $"{u.Scheme}://{u.Host}:{porta}/";
        }

        public static bool Run(string streamingAssets, string url = "http://localhost:8770/",
                               string webRoot = null, string extraUrl = null,
                               Action onReady = null)
        {
            _sa = streamingAssets;
            _webRoot = webRoot == null ? null : Path.GetFullPath(webRoot).TrimEnd(Path.DirectorySeparatorChar);
            // SEMPRE um listener novo por tentativa. Um HttpListener que falhou
            // no Start() nao pode ser reaproveitado: a segunda chamada lanca
            // ObjectDisposedException, que nao e' HttpListenerException — passava
            // reto pelo catch e derrubava o processo SEM logar nada. O sintoma
            // era o pior possivel: o jogo sumia da tela e o log parava no meio.
            // As portas EFETIVAS. Comecam nas pedidas e andam se estiverem
            // ocupadas — ver o laco de `PORTAS_TENTADAS` mais abaixo.
            string urlAtual = url, extraAtual = extraUrl;

            HttpListener Novo()
            {
                var l = new HttpListener();
                l.Prefixes.Add(urlAtual);
                if (extraAtual != null) l.Prefixes.Add(extraAtual);
                return l;
            }

            var listener = Novo();
            Exception ultimo = null;
            try { listener.Start(); }
            catch (Exception e1)
            {
                ultimo = e1;
                // A porta esta ocupada. Antes de desistir, tenta recuperar de um
                // ORFAO NOSSO: um duel-server que ficou vivo sem jogo aberto (o
                // usuario matou a janela, o processo sobreviveu). Ele responde
                // /__shutdown; qualquer outra coisa ignora e o erro segue.
                bool pediu = PedirParaSair(urlAtual) | PedirParaSair(extraAtual);

                // Insistir, em vez de esperar um tempo fixo: a instancia antiga
                // ainda precisa sair do laco, soltar o ocgcore e devolver o
                // registro ao http.sys — e esse ultimo passo nao e' instantaneo.
                if (pediu)
                {
                    for (int tentativa = 1; tentativa <= 12; tentativa++)
                    {
                        Thread.Sleep(400);
                        try { listener.Close(); } catch { }
                        listener = Novo();
                        try
                        {
                            listener.Start();
                            ultimo = null;
                            Log.Info($"porta recuperada de uma instancia antiga (tentativa {tentativa}).");
                            break;
                        }
                        catch (Exception ex) { ultimo = ex; }
                    }
                }
            }
            // AINDA ocupada, e nao era orfao nosso: e' outro programa. A 8080 e'
            // das portas mais disputadas de qualquer maquina (Tomcat, Jenkins,
            // outro servidor de dev, Docker), e MATAR quem a ocupa poderia
            // derrubar trabalho de alguem — por isso a saida e' andar para a
            // proxima porta, nao brigar por esta. O unico processo que este
            // servidor pede para sair e' um duel-server ORFAO, que responde ao
            // /__shutdown do bloco acima e sabe que esta' sendo substituido.
            for (int passo = 1; ultimo != null && passo < PORTAS_TENTADAS; passo++)
            {
                urlAtual = ComPorta(url, new Uri(url).Port + passo);
                extraAtual = ComPorta(extraUrl, extraUrl == null ? 0 : new Uri(extraUrl).Port + passo);
                try { listener.Close(); } catch { }
                listener = Novo();
                try
                {
                    listener.Start();
                    ultimo = null;
                    Log.Info($"porta ocupada por outro programa — subindo em {urlAtual}" +
                             (extraAtual != null ? $" / {extraAtual}" : ""));
                }
                catch (Exception ex) { ultimo = ex; }
            }

            if (ultimo != null) return NaoSubiu(urlAtual, extraAtual, ultimo);

            UrlDuelo = urlAtual;
            UrlFront = extraAtual ?? urlAtual;

            // Solta o registro do http.sys e a memoria nativa em QUALQUER forma de
            // fechamento — X da janela, Ctrl+C, logoff. Sem isto, fechar no X
            // deixava a porta reservada e o proximo boot reclamava de porta
            // ocupada sem haver jogo nenhum aberto.
            _emEscuta = listener;   // para o `Encerrar()` poder acordar o GetContext
            ArmarFechamentoLimpo(listener);

            Log.Info($"Servidor de duelo (treino W2) em {urlAtual}");
            if (_webRoot != null) Log.Info($"Servidor do front em {extraAtual}  (raiz: {_webRoot})");
            Log.Info("  POST /start · POST /respond · GET /health · POST /shutdown · Ctrl+C para sair");
            if (Log.FilePath != null) Log.Info($"  log da sessao: {Log.FilePath}");

            try { onReady?.Invoke(); }
            catch (Exception e) { Log.Warn($"[web] onReady: {e.Message}"); }

            while (!_shutdown)
            {
                HttpListenerContext ctx;
                try { ctx = listener.GetContext(); } catch { break; }
                try { Handle(ctx); }
                catch (Exception e) { Log.Err($"[web] {e.Message}"); try { ctx.Response.Abort(); } catch { } }
            }

            // Saida pelo caminho normal (/shutdown, Ctrl+C tratado). O
            // `ArmarFechamentoLimpo` cobre os caminhos anormais — X da janela,
            // logoff — e usa a mesma trava, entao soltar duas vezes nao acontece.
            LiberarDuelos("encerrando");
            try { listener.Stop(); listener.Close(); } catch { }
            Interlocked.Exchange(ref _jaFechou, 1);
            Log.Info("servidor de duelo encerrado. portas liberadas.");
            return true;
        }

        /// <summary>
        /// Pede educadamente para quem esta na porta encerrar. `true` se algo
        /// respondeu — e' o nosso `/__shutdown`, entao era um duel-server orfao.
        ///
        /// Timeout curto de proposito: se quem atende nao for nosso, nao vale
        /// segurar o boot do jogo esperando.
        /// </summary>
        static bool PedirParaSair(string url)
        {
            if (string.IsNullOrEmpty(url)) return false;
            // "+" e' o coringa de bind do HttpListener, nao um host alcancavel.
            string alvo = url.Replace("://+:", "://localhost:");
            try
            {
                using var http = new System.Net.Http.HttpClient { Timeout = TimeSpan.FromSeconds(2) };
                var r = http.PostAsync(alvo.TrimEnd('/') + "/__shutdown", null).GetAwaiter().GetResult();
                if (!r.IsSuccessStatusCode) return false;
                Log.Info($"havia uma instancia antiga em {alvo} — pedi para ela sair.");
                return true;
            }
            catch { return false; }
        }

        static bool NaoSubiu(string url, string extraUrl, Exception e)
        {
            Log.Err($"Não consegui abrir {url}{(extraUrl != null ? " / " + extraUrl : "")}: {e.Message}");
            Log.Err("Porta ocupada? Feche outra instância (classic-duels-stop.exe) e tente de novo.");
            Log.Err("Se for acesso negado (comum com --lan): reserve a URL, como administrador.");
            Log.Err($"  PowerShell: netsh http add urlacl url={url} user=$env:USERNAME");
            Log.Err($"  cmd.exe:    netsh http add urlacl url={url} user=%USERNAME%");
            return false;
        }

        // ------------------------------------------------------ fechar limpo

        delegate bool HandlerDoConsole(uint tipo);
        static HandlerDoConsole _handler;   // referencia viva: o GC nao pode levar

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool SetConsoleCtrlHandler(HandlerDoConsole handler, bool add);

        static int _jaFechou;

        /// <summary>
        /// Garante que a porta e a memoria nativa sejam soltas em QUALQUER
        /// fechamento.
        ///
        /// `ProcessExit` sozinho nao basta no Windows: fechar a janela no X
        /// dispara CTRL_CLOSE_EVENT, e sem um handler o processo e' derrubado
        /// sem rodar nada. O registro no http.sys ficava para tras e o boot
        /// seguinte reclamava de porta ocupada — sem haver jogo aberto. Foi
        /// exatamente o sintoma relatado.
        /// </summary>
        static void ArmarFechamentoLimpo(HttpListener listener)
        {
            void Soltar()
            {
                // Uma vez so': ProcessExit e o handler do console podem disparar
                // os dois no mesmo fechamento.
                if (Interlocked.Exchange(ref _jaFechou, 1) != 0) return;
                _shutdown = true;
                LiberarDuelos("fechamento");
                try { listener.Stop(); listener.Close(); } catch { }
                Log.Info("portas liberadas.");
            }

            AppDomain.CurrentDomain.ProcessExit += (_, _) => Soltar();
            Console.CancelKeyPress += (_, e) => { e.Cancel = true; Soltar(); Environment.Exit(0); };

            if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return;
            _handler = tipo =>
            {
                // 0 CTRL_C · 1 CTRL_BREAK · 2 CTRL_CLOSE (o X) · 5 LOGOFF · 6 SHUTDOWN
                Soltar();
                return false;   // deixa o Windows seguir com o encerramento
            };
            try { SetConsoleCtrlHandler(_handler, true); }
            catch (Exception e) { Log.Warn($"nao consegui armar o fechamento limpo: {e.Message}"); }
        }

        /// <summary>Descarta o ocgcore de todas as salas.</summary>
        static void LiberarDuelos(string porque)
        {
            foreach (var (id, s) in _salas)
                lock (s.Trava)
                {
                    if (s.Duel == null) continue;
                    s.Duel.Dispose(); s.Duel = null; s.Encerrado = true;
                    Log.Info($"duelo da sala {id} liberado ({porque}).");
                }
        }

        /// <summary>
        /// Quantas requisicoes ja' chegaram nesta sessao. Existe por um motivo so':
        /// depois de a atualizacao REABRIR o jogo (`--reaberto`), e' assim que o
        /// boot descobre se a janela do navegador que ja' estava aberta continua
        /// viva — ela consulta `/__update/status` a cada meio segundo. Havendo
        /// alguem do outro lado, abrir outra janela daria duas copias do jogo.
        /// </summary>
        public static long Atendidas => Interlocked.Read(ref _atendidas);
        static long _atendidas;

        // ------------------------------------------------- a batida do jogo

        /// <summary>
        /// Quanto tempo sem NENHUMA batida antes de o jogo se encerrar sozinho.
        ///
        /// Este numero e' metade de um par: a pagina bate a cada
        /// `INTERVALO_MS` de `web/js/vivo.js` (5s), e aqui a janela e' 15s — tres
        /// batidas por janela. Com uma so', um pacote perdido ou uma navegacao
        /// entre telas caindo na hora errada encerraria o jogo na cara de quem
        /// esta' jogando. `web/js/vivo.test.mjs` guarda essa proporcao.
        /// </summary>
        public static readonly TimeSpan JANELA_VIVO = TimeSpan.FromSeconds(15);

        /// <summary>
        /// A janela quando a pagina esta' OCULTA (o jogo minimizado, ou atras de
        /// outra janela).
        ///
        /// Ela existe por uma coisa que o navegador faz e que fecharia o jogo sem
        /// ninguem entender: `setInterval` e' ESTRANGULADO em pagina oculta — o
        /// Chrome derruba para cerca de uma batida por minuto. Com os 15s valendo
        /// ali, minimizar o jogo por um minuto o encerraria, e o jogador voltaria
        /// para uma janela morta sem nunca ter fechado nada.
        ///
        /// Dez minutos cabem de sobra numa batida por minuto, e ainda limitam o
        /// estrago do caso que ninguem consegue detectar (o navegador MORTO
        /// enquanto minimizado, sem `pagehide`): um processo invisivel vive no
        /// maximo esse tempo, em vez de para sempre.
        /// </summary>
        public static readonly TimeSpan JANELA_VIVO_OCULTO = TimeSpan.FromMinutes(10);

        static DateTime _ultimaBatida = DateTime.MinValue;
        static bool _paginaOculta;
        static Timer _relogioVivo;

        /// <summary>Alguem disse "ainda estou aqui" (a pagina, ou uma jogada).</summary>
        static void Bateu(bool oculto = false)
        {
            _ultimaBatida = DateTime.UtcNow;
            _paginaOculta = oculto;
        }

        /// <summary>
        /// Liga o relogio que encerra o jogo quando a janela do navegador fecha.
        ///
        /// SO' NO MODO `--app`: em `npm run dev` quem serve o front e' o Node e o
        /// duel-server e' outro processo, que ninguem manda fechar — derruba-lo
        /// porque uma aba fechou seria trocar um incomodo por um bug.
        ///
        /// E so' comeca a contar DEPOIS DA PRIMEIRA BATIDA. Entre subir o
        /// servidor e o navegador terminar de abrir passam segundos (mais a
        /// checagem de atualizacao), e um relogio armado desde o boot encerraria
        /// o jogo antes de ele aparecer.
        /// </summary>
        public static void VigiarAJanela()
        {
            _relogioVivo?.Dispose();
            _relogioVivo = new Timer(_ =>
            {
                var janela = _paginaOculta ? JANELA_VIVO_OCULTO : JANELA_VIVO;
                if (!DeveEncerrar(_ultimaBatida, DateTime.UtcNow, janela)) return;
                Log.Info($"a janela do jogo foi fechada ({(int)janela.TotalSeconds}s sem batida" +
                         $"{(_paginaOculta ? ", com a pagina oculta" : "")}) — encerrando.");
                Encerrar();
            }, null, TimeSpan.FromSeconds(2), TimeSpan.FromSeconds(2));
        }

        /// <summary>
        /// A decisao, separada do relogio para ter teste — ela erra CALADA nas
        /// duas direcoes: cedo demais, o jogo se fecha na cara de quem esta'
        /// jogando; tarde demais (ou nunca), fica um processo invisivel segurando
        /// a porta, que e' o defeito que tirar o terminal poderia ter criado.
        ///
        /// `DateTime.MinValue` = ninguem bateu AINDA. Isso nao e' "faz muito tempo
        /// que nao batem": e' o boot, entre subir o servidor e o navegador
        /// terminar de abrir. Tratar os dois igual encerraria o jogo antes de ele
        /// aparecer na tela.
        /// </summary>
        internal static bool DeveEncerrar(DateTime ultimaBatida, DateTime agora, TimeSpan janela) =>
            ultimaBatida != DateTime.MinValue && agora - ultimaBatida >= janela;

        /// <summary>
        /// Encerra o servidor de fora do laco de requisicoes.
        ///
        /// O `GetContext()` fica BLOQUEADO esperando a proxima chamada, entao
        /// levantar `_shutdown` sozinho nao acorda ninguem: o laco so' reavalia a
        /// condicao depois de atender alguma coisa — e a essa altura nao vem mais
        /// nada, porque a janela fechou. Parar o listener e' o que faz o
        /// `GetContext` lancar, e o `catch { break; }` do laco ja' trata isso.
        /// </summary>
        public static void Encerrar()
        {
            _shutdown = true;
            try { _emEscuta?.Stop(); } catch { }
        }

        static HttpListener _emEscuta;

        static void Handle(HttpListenerContext ctx)
        {
            Interlocked.Increment(ref _atendidas);
            var req = ctx.Request; var res = ctx.Response;
            res.Headers["Access-Control-Allow-Origin"] = "*";
            res.Headers["Access-Control-Allow-Headers"] = "Content-Type";
            res.Headers["Access-Control-Allow-Methods"] = "POST, GET, OPTIONS";

            string path = req.Url?.AbsolutePath ?? "/";
            if (req.HttpMethod == "OPTIONS") { res.StatusCode = 204; res.Close(); return; }
            if (path == "/health") { WriteText(res, "ok"); return; }

            // QUAL VERSAO ESTE CLIENTE E. O front manda isto ao Supabase, que
            // decide se ele ainda pode jogar (`checar_versao` / `iniciar_duelo`,
            // migration 0041). A trava mora la e nao aqui de proposito: este
            // servidor roda na maquina de quem joga, e um cliente velho nao vai
            // se barrar sozinho — a versao dele foi compilada antes da regra
            // existir. O que ESTA ponta faz e so dizer a verdade.
            //
            // E a verdade e o que esta em DISCO: o marcador do pacote `game` e a
            // constante compilada dentro deste executavel. Nao o manifesto — ele
            // diz o que esta OFERECIDO, e o cliente travado e justamente o que
            // recebeu a oferta e nao conseguiu aplica-la.
            if (path == "/__versao")
            {
                WriteJson(res, new
                {
                    exe  = Update.BuildConfig.InstallerVersion,
                    game = Update.UpdateEngine.MarcadorInstalado(_webRoot, "game") ?? "",
                    // Em desenvolvimento nao ha instalacao nenhuma e nao ha o que
                    // barrar: o repositorio E a versao mais nova que existe. O
                    // front usa isto para nao se auto-bloquear no `npm run dev`.
                    dev  = !Payload.Exists,
                });
                return;
            }

            // A BATIDA da pagina: "o jogo ainda esta' na tela". Ver `VigiarAJanela`
            // e o cabecalho de `web/js/vivo.js`. Nao responde nada de util de
            // proposito — o que importa e' ter chegado.
            if (path == "/__vivo")
            {
                // `?oculto=1`: a pagina esta' minimizada e o navegador vai
                // estrangular as batidas dela. Ver `JANELA_VIVO_OCULTO`.
                Bateu(req.Url?.Query?.Contains("oculto=1") == true);
                WriteText(res, "ok");
                return;
            }

            // Encerramento a pedido do launcher. Responde primeiro, so' entao sai
            // do laco — assim quem pediu recebe o 200 em vez de uma conexao morta.
            // `/__shutdown` e' o nome que o serve.mjs usa: no modo --app este
            // processo faz o papel dos dois, entao responde pelos dois nomes.
            if (path == "/shutdown" || path == "/__shutdown")
            {
                WriteText(res, "bye");
                _shutdown = true;
                return;
            }

            // Sair do duelo (voltar para a home, fechar a aba). Encerra a SESSAO,
            // nao o servidor: solta o ocgcore daquela sala para a proxima partida
            // comecar limpa. Sem isto o duelo ficava vivo ate' alguem dar /start
            // de novo — e segurando o cards.cdb aberto.
            //
            // Chamado por sendBeacon no `beforeunload`, entao precisa aceitar
            // POST sem corpo e responder rapido.
            if (path == "/encerrar" && req.HttpMethod == "POST")
            {
                var body = ReadBody(req);
                var sala = SalaDe(body);
                lock (sala.Trava)
                {
                    if (sala.Duel != null)
                    {
                        sala.Duel.Dispose(); sala.Duel = null; sala.Encerrado = true;
                        Log.Info("duelo encerrado a pedido do front (saiu da tela).");
                    }
                }
                WriteJson(res, new { ok = true });
                return;
            }

            // RAIO-X: a mao do NPC, para diagnosticar o `NpcBrain`.
            //
            // Rota a parte, e nao um campo do `/respond`, de proposito: ela e'
            // LEITURA e nao passa perto do fluxo de eventos do duelo. Enfiada no
            // `Entregar`, um dia vazaria para a tela de quem nao pediu — que e'
            // exatamente o que o `Projetar` existe para impedir.
            //
            // Duas travas, e so' uma delas e' de verdade:
            //   • `IsLocal` — com `--lan` a porta 8770 e' alcancavel pela rede
            //     (o app mobile). Isto continua sendo comando da propria maquina.
            //   • NPC apenas — quem responde e' o `MaoDoNpc()`, que devolve null
            //     num duelo entre dois humanos.
            // O "so' admin" e' guarda de TELA (`web/duel.html` esconde a caixa de
            // quem nao e' admin): este servidor roda na maquina do jogador e nao
            // valida token do Supabase, entao chamar isso de fechadura seria
            // mentira. A fechadura real e' a de cima — contra uma PESSOA, a mao
            // nao sai daqui de jeito nenhum.
            if (path == "/espiar" && req.HttpMethod == "POST")
            {
                if (!req.IsLocal) { res.StatusCode = 403; WriteText(res, "403"); return; }
                var body = ReadBody(req);
                var sala = SalaDe(body);
                lock (sala.Trava)
                {
                    var mao = sala.Duel?.MaoDoNpc();
                    WriteJson(res, mao == null
                        ? new { ok = false, erro = "so' vale contra o NPC", mao = Array.Empty<uint>() }
                        : new { ok = true, erro = (string)null, mao = mao.ToArray() });
                }
                return;
            }

            // Uma JOGADA tambem conta como batida. E' o que sustenta o app mobile
            // (`--app --lan`), que fala com esta porta e nao carrega a pagina: sem
            // isto, um duelo no celular com a janela do PC fechada seria encerrado
            // no meio.
            if (path == "/start" && req.HttpMethod == "POST")
            {
                Bateu();
                var body = ReadBody(req);
                // `IsLocal` decide se as cartas do Card Builder (Lua vindo no
                // corpo) são aceitas: com `--lan` esta porta é alcançável pela
                // rede, e script de outro aparelho não pode rodar no motor.
                WriteJson(res, StartDuel(body, req.IsLocal));
                return;
            }
            if (path == "/respond" && req.HttpMethod == "POST")
            {
                Bateu();
                var body = ReadBody(req);
                WriteJson(res, RespondDuel(body));
                return;
            }
            // Nao e' rota da API: no modo --app o servidor de arquivos assume.
            if (_webRoot != null && StaticServer.Handle(ctx, _webRoot)) return;

            res.StatusCode = 404; WriteText(res, "not found");
        }

        /// <summary>
        /// Só para os testes: aponta os StreamingAssets sem subir o HttpListener,
        /// para o `--test-update-duelo` exercitar o MESMO `StartDuel`/`RespondDuel`
        /// que as rotas usam (a trava do update vive nesse estado, não na rota).
        /// </summary>
        internal static void ConfigurarParaTeste(string streamingAssets) => _sa = streamingAssets;

        /// <param name="local">aceita as cartas do Card Builder (Lua no corpo): só
        /// chamada da própria máquina — ou a ARENA, que as leu do banco.</param>
        /// <param name="salaDaArena">a sala que a ARENA já criou para este duelo.
        /// Sem ela, a sala sai do campo `sala` do corpo, como sempre.</param>
        internal static object StartDuel(JsonElement body, bool local = true, Sala salaDaArena = null)
        {
            // O corpo da ARENA (`{duelo}`) não vale aqui. Na arena quem monta o
            // duelo é o servidor, lendo do banco; aceitar aqui um corpo com
            // `duelo` misturaria os dois modos — e o Game Local não confere token
            // nem grava desfecho nenhum. Ver `WebServer.Arena.cs`.
            if (salaDaArena == null && body.ValueKind == JsonValueKind.Object && body.TryGetProperty("duelo", out _))
                return new { error = "este servidor e' o Game Local: duelo da arena (`duelo`) nao e' aberto aqui" };

            uint[] deck = ReadDeck(body);
            if (deck.Length == 0) return new { error = "deck vazio" };
            ulong seed = body.TryGetProperty("seed", out var s) && s.ValueKind == JsonValueKind.Number
                ? (ulong)s.GetInt64()
                : (ulong)Random.Shared.NextInt64();
            // Treino: NO_HAND_LIMIT (0x1000000) por padrão — sem limite de mão o motor
            // não pede descarte (o oponente desligado só acumula), e o duelo não trava.
            ulong flags = body.TryGetProperty("flags", out var f) && f.ValueKind == JsonValueKind.Number
                ? (ulong)f.GetInt64()
                : 0x1000000UL;

            // NPC ligado por padrão. `npc:false` volta ao oponente desligado
            // (auto-passa), que é o modo de treinar sozinho.
            bool npc = !body.TryGetProperty("npc", out var n) || n.ValueKind != JsonValueKind.False;

            // Deck do adversário; sem ele, usa o mesmo do jogador.
            uint[] npcDeck = ReadDeck(body, "npcDeck");
            if (npcDeck.Length == 0) npcDeck = null;

            // Extra Deck (Fusão/Sincro/Xyz/Link). Opcional: deck sem Extra manda
            // lista vazia e nada muda.
            uint[] extra = ReadDeck(body, "extra");
            if (extra.Length == 0) extra = null;
            uint[] npcExtra = ReadDeck(body, "npcExtra");
            if (npcExtra.Length == 0) npcExtra = null;

            // Bônus de Campo (editor de tabuleiro): código de UMA magia de campo
            // já ativa desde o início do duelo. Opcional — sem tabuleiro
            // customizado com isso setado, nada muda.
            uint? fieldSpell = body.TryGetProperty("fieldSpell", out var fs) && fs.ValueKind == JsonValueKind.Number
                ? (uint)fs.GetInt64()
                : (uint?)null;

            // DE QUEM e' esse Bonus de Campo. "npc" = o tabuleiro e' do
            // ADVERSARIO (`advNpc.board`), entao a magia de campo e' dele: e' o
            // campo DELE que voce esta visitando, e o buff tem de ser dele.
            // Ausente ou "player" mantem o comportamento antigo (lado do
            // jogador), que e' o certo para o tabuleiro que o proprio jogador
            // ativou no Treino.
            string donoCampo = body.TryGetProperty("fieldSpellOwner", out var fo)
                               && fo.ValueKind == JsonValueKind.String
                ? (fo.GetString() ?? "")
                : "";
            int fieldSpellController = donoCampo.Equals("npc", StringComparison.OrdinalIgnoreCase) ? 1 : 0;

            // Nível do adversário. "avancado" é o NPC que LÊ a mão e as cartas
            // baixadas do jogador; qualquer outra coisa (inclusive campo ausente,
            // que é o caso de todo NPC criado antes disto existir) é iniciante.
            // Os dois jogam pelas mesmas regras — só um deles sabe o que você tem.
            string nivel = body.TryGetProperty("npcLevel", out var nv) && nv.ValueKind == JsonValueKind.String
                ? (nv.GetString() ?? "")
                : "";
            bool leitura = nivel.Equals("avancado", StringComparison.OrdinalIgnoreCase);

            // CÉREBRO do adversário, pedido pelo DECK (`#cerebro` no .ydk). Campo
            // ausente ou valor desconhecido é o `NpcBrain` de sempre — ver
            // `Cerebros.Normalizar`.
            string cerebro = Cerebros.Normalizar(
                body.TryGetProperty("npcCerebro", out var cb) && cb.ValueKind == JsonValueKind.String
                    ? cb.GetString() : null);

            // MULTIPLAYER: os dois lados sao gente. O `npcDeck` passa a ser o deck
            // do OUTRO JOGADOR (congelado pela sala no Supabase), e nenhum NPC
            // decide nada. Sem este campo, tudo continua como sempre foi.
            bool multi = body.TryGetProperty("multiplayer", out var mp)
                         && mp.ValueKind == JsonValueKind.True;

            // MÃO INICIAL do jogador ("Testar Duelo", Área de Teste). Nunca no
            // multiplayer: ali o deck do outro lado é de gente, e escolher a própria
            // mão seria trapaça contra ela.
            var (maoInicial, tamanhoMao) = multi
                ? ((uint[])null, DuelSession.TAMANHO_MAO_PADRAO)
                : MaoInicialDoCorpo(body, deck);

            Log.Info($"[rpc] /start deck={deck.Length} extra={(extra?.Length ?? 0)} npc={npc} " +
                     $"npcDeck={(npcDeck?.Length ?? 0)} seed={seed} fieldSpell={(fieldSpell?.ToString() ?? "-")} " +
                     $"campoDe={(fieldSpell.HasValue ? (fieldSpellController == 1 ? "npc" : "jogador") : "-")} " +
                     $"nivel={(leitura ? "avancado" : "iniciante")} cerebro={(cerebro == "" ? "padrao" : cerebro)} multiplayer={multi}" +
                     (maoInicial != null || tamanhoMao != DuelSession.TAMANHO_MAO_PADRAO
                         ? $" mao={tamanhoMao} escolhidas=[{string.Join(",", maoInicial ?? Array.Empty<uint>())}]"
                         : ""));
            if (body.TryGetProperty("customCards", out var cartasDoCorpo) && cartasDoCorpo.ValueKind == JsonValueKind.Array)
            {
                if (local) Log.Info($"[rpc] /start com {cartasDoCorpo.GetArrayLength()} carta(s) do Card Builder");
                else Log.Warn("[rpc] /start de fora da maquina trouxe cartas do Card Builder — ignoradas (Lua so' de chamada local)");
            }
            // A arena tem a faxina dela, num relógio (`FaxinaDaArena`): a daqui
            // recolheria a sala sem gravar o abandono.
            if (salaDaArena == null) Faxina();
            var sala = salaDaArena ?? SalaDe(body);
            lock (sala.Trava)
            {
                sala.Duel?.Dispose();
                sala.Duel = new InteractiveDuel(_sa, deck, seed, flags, npc, npcDeck, extra, npcExtra, fieldSpell,
                                                npcLeitura: leitura, doisHumanos: multi,
                                                fieldSpellController: fieldSpellController,
                                                cartasCustom: local ? CartaCustom.Ler(body) : null,
                                                maoInicial: maoInicial, tamanhoMao: tamanhoMao,
                                                npcCerebro: cerebro);
                sala.Multiplayer = multi;
                sala.Ultimo = DateTime.UtcNow;
                sala.Desfecho = null;
                var r = sala.Duel.Advance();
                Anotar(sala, r);
                return Entregar(r, sala.Multiplayer);
            }
        }

        /// <summary>
        /// Guarda na sala se o duelo acabou e COMO. Quem lê o desfecho é a arena,
        /// que o grava no banco; no Game Local ele fica só na memória, e quem
        /// conta o fim ao banco continua sendo a página (`encerrar_duelo`).
        /// </summary>
        static void Anotar(Sala sala, InteractiveDuel.Result r)
        {
            sala.Encerrado = r.ended;
            sala.UltimoResultado = r;
            if (r.ended && sala.Desfecho == null) sala.Desfecho = DesfechoDe(r);
        }

        /// <summary>
        /// O fim do duelo na língua de `duelos.resultado`, do ponto de vista de
        /// quem está jogando (o jogador 0). A guarda do laço (`travou`) não tem
        /// vencedor: o duelo parou, ninguém ganhou — é `abandonado`, nunca o
        /// `winner` 0 de um evento que não o traz.
        /// </summary>
        internal static string DesfechoDe(InteractiveDuel.Result r)
        {
            if (r == null || !r.ended) return null;
            if (r.travou || r.vencedor == null) return "abandonado";
            if (r.vencedor == -1) return "empate";
            return r.vencedor == HUMANO_LOCAL ? "vitoria" : "derrota";
        }

        /// <summary>
        /// Recolhe salas paradas. Cada duelo segura memória nativa do ocgcore, e
        /// um cliente que fecha a aba no meio da partida nunca avisa ninguém —
        /// sem isto, um servidor de arena vaza um duelo por desistência
        /// silenciosa até acabar a memória.
        /// </summary>
        static void Faxina()
        {
            var limite = DateTime.UtcNow - ValidadeDaSala;
            foreach (var (id, s) in _salas)
            {
                // Sala da ARENA não é daqui: recolhê-la sem gravar o abandono
                // deixaria o duelo aberto no banco. Ver `FaxinaDaArena`.
                if (id == SalaPadrao || s.Duelo != null || s.Ultimo > limite) continue;
                if (!_salas.TryRemove(id, out var morta)) continue;
                lock (morta.Trava)
                {
                    morta.Duel?.Dispose();
                    morta.Duel = null;
                }
                Log.Info($"sala {id} recolhida por inatividade");
            }
        }

        /// <summary>
        /// A resposta pronta para quem chamou.
        ///
        /// Contra o NPC: a visao do jogador 0, e so'. E' obrigatorio projetar — o
        /// `Result` cru guarda o codigo das cartas viradas de TODO MUNDO.
        ///
        /// No MULTIPLAYER devolve as DUAS visoes, porque quem chama e' o navegador
        /// do anfitriao, que faz dois papeis: desenha a propria tela e repassa ao
        /// convidado a visao dele. Sem as duas na mesma resposta, o anfitriao teria
        /// de perguntar de novo — e as duas respostas poderiam descrever estados
        /// diferentes do duelo.
        ///
        /// Isso significa que o navegador do anfitriao recebe a visao do convidado,
        /// e portanto a mao dele. E' a fraqueza CONHECIDA e ACEITA do modo ponte —
        /// quem hospeda roda o motor e enxerga tudo de qualquer jeito. E' por isso
        /// que a partida de ponte nao paga DP nem conta ranking (migration 0010).
        /// </summary>
        static object Entregar(InteractiveDuel.Result r, bool multiplayer) =>
            multiplayer
                ? new { multiplayer = true, visoes = new Dictionary<string, object>
                        { ["0"] = r.Para(0), ["1"] = r.Para(1) } }
                : r.Para(HUMANO_LOCAL);

        /// <summary>
        /// Ha' um duelo EM ANDAMENTO neste momento? (Um duelo que ja' acabou nao
        /// conta — o objeto continua vivo ate' o proximo /start, mas ninguem mais
        /// joga nele.)
        /// </summary>
        public static bool DueloEmAndamento
        {
            get
            {
                // QUALQUER sala conta: numa arena, atualizar por causa de uma sala
                // vazia derrubaria as outras que estao no meio de um duelo.
                foreach (var (_, s) in _salas)
                    lock (s.Trava)
                        if (s.Duel != null && !s.Encerrado) return true;
                return false;
            }
        }

        /// <summary>
        /// Libera o duelo JA' ENCERRADO, se houver — e devolve `false`, sem
        /// liberar nada, quando ha' um duelo em andamento.
        ///
        /// Quem chama e' o `/__update/aplicar`: trocar os ~21 mil `.lua` e o
        /// `cards.cdb` debaixo de um duelo vivo faz a extracao morrer pela metade
        /// (o SQLite mantem o `cards.cdb` aberto desde `DuelSession`). E como o
        /// duelo encerrado continua segurando o arquivo ate' o proximo /start,
        /// nao basta perguntar: e' preciso soltar.
        /// </summary>
        public static bool LiberarDueloEncerrado()
        {
            // Duas passadas de proposito: so' solta DEPOIS de saber que ninguem
            // esta jogando. Soltar sala a sala enquanto confere deixaria metade
            // liberada e metade nao, com o update abortando no meio.
            if (DueloEmAndamento) return false;

            foreach (var (id, s) in _salas)
                lock (s.Trava)
                {
                    if (s.Duel == null) continue;
                    s.Duel.Dispose();
                    s.Duel = null;
                    Log.Info($"duelo encerrado da sala {id} liberado (o cards.cdb foi fechado).");
                }
            return true;
        }

        internal static object RespondDuel(JsonElement body, Sala salaDaArena = null)
        {
            string action = body.TryGetProperty("action", out var a) ? a.GetString() : null;
            int arg = body.TryGetProperty("arg", out var g) && g.ValueKind == JsonValueKind.Number ? g.GetInt32() : 0;

            // "select" (tributo/alvo) manda vários índices de uma vez.
            List<int> args = null;
            if (body.TryGetProperty("args", out var arr) && arr.ValueKind == JsonValueKind.Array)
            {
                args = new List<int>();
                foreach (var e in arr.EnumerateArray())
                    if (e.ValueKind == JsonValueKind.Number) args.Add(e.GetInt32());
            }

            // DE QUEM e' a jogada. So' o multiplayer manda: contra o NPC existe um
            // humano so' e a pergunta e' sempre dele. Sem isto, no multiplayer um
            // jogador responderia a pergunta do outro — a trava existe no motor
            // (`InteractiveDuel.Respond`), mas ela precisa saber quem esta' falando.
            byte? porJogador = body.TryGetProperty("jogador", out var pj)
                               && pj.ValueKind == JsonValueKind.Number
                ? (byte)pj.GetInt32()
                : (byte?)null;

            Log.Info($"[rpc] /respond {action ?? "endturn"} arg={arg}"
                     + (args != null ? $" args=[{string.Join(",", args)}]" : "")
                     + (porJogador.HasValue ? $" jogador={porJogador}" : ""));
            var sala = salaDaArena ?? SalaDe(body);
            lock (sala.Trava)
            {
                if (sala.Duel == null) return new { error = "nenhum duelo ativo — dê /start" };
                sala.Ultimo = DateTime.UtcNow;
                var r = sala.Duel.Respond(action ?? "endturn", arg, args, porJogador);
                Anotar(sala, r);
                return Entregar(r, sala.Multiplayer);
            }
        }

        /// <summary>
        /// `maoInicial` (as cartas escolhidas) e `tamanhoMao` (quantas comprar) do
        /// corpo do /start. Só vale carta que ESTÁ no deck, cópia por cópia: pedir
        /// três de uma carta com duas no deck dá duas — senão a mão teria uma carta
        /// que o deck não tem. O tamanho nunca fica abaixo das escolhidas (escolher
        /// 6 com mão de 5 deixaria uma de fora sem ninguém saber qual) nem acima do
        /// deck. Sem nenhum dos dois campos, é a mão de regra: 5 ao acaso.
        /// </summary>
        internal static (uint[] mao, int tamanho) MaoInicialDoCorpo(JsonElement body, uint[] deck)
        {
            var pedidas = ReadDeck(body, "maoInicial");
            var sobra = new List<uint>(deck);
            var validas = new List<uint>();
            foreach (uint code in pedidas)
                if (sobra.Remove(code)) validas.Add(code);
            if (validas.Count < pedidas.Length)
                Log.Warn($"[rpc] /start: {pedidas.Length - validas.Count} carta(s) da mao inicial fora do deck — ignoradas");

            int tamanho = body.TryGetProperty("tamanhoMao", out var t) && t.ValueKind == JsonValueKind.Number
                ? (int)t.GetInt64()
                : DuelSession.TAMANHO_MAO_PADRAO;
            tamanho = Math.Clamp(Math.Max(tamanho, validas.Count), 0, deck.Length);
            return (validas.Count > 0 ? validas.ToArray() : null, tamanho);
        }

        static uint[] ReadDeck(JsonElement body, string prop = "deck")
        {
            if (!body.TryGetProperty(prop, out var arr) || arr.ValueKind != JsonValueKind.Array)
                return Array.Empty<uint>();
            var list = new List<uint>();
            foreach (var e in arr.EnumerateArray())
                if (e.ValueKind == JsonValueKind.Number) list.Add((uint)e.GetInt64());
            return list.ToArray();
        }

        static JsonElement ReadBody(HttpListenerRequest req)
        {
            using var sr = new StreamReader(req.InputStream, req.ContentEncoding ?? Encoding.UTF8);
            string text = sr.ReadToEnd();
            if (string.IsNullOrWhiteSpace(text)) text = "{}";
            return JsonDocument.Parse(text).RootElement.Clone();
        }

        static void WriteJson(HttpListenerResponse res, object o)
        {
            var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(o, Json));
            res.ContentType = "application/json; charset=utf-8";
            res.ContentLength64 = bytes.Length;
            res.OutputStream.Write(bytes, 0, bytes.Length);
            res.Close();
        }

        static void WriteText(HttpListenerResponse res, string text)
        {
            var bytes = Encoding.UTF8.GetBytes(text);
            res.ContentType = "text/plain; charset=utf-8";
            res.ContentLength64 = bytes.Length;
            res.OutputStream.Write(bytes, 0, bytes.Length);
            res.Close();
        }
    }
}

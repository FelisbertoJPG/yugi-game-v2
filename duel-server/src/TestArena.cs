using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;
using System.Threading.Tasks;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// Teste de aceitação da ARENA — `--test-arena` (SAIR-DO-EXE.md, F1).
    ///
    /// A arena é o motor num servidor público, e cada trava dela erra CALADA: um
    /// token mal conferido aceita qualquer um como dono de qualquer duelo; um
    /// corpo de Game Local aceito na arena deixa quem joga escolher o próprio
    /// adversário; um desfecho lido do lado errado grava DERROTA como vitória, ou
    /// paga duas vezes. Nada disso dá erro — o duelo roda igual.
    ///
    /// Sem rede e sem a chave de serviço: o banco é uma fonte de mentira que diz o
    /// que `arena_montar_duelo` diria e conta cada `arena_encerrar_duelo`. Os
    /// duelos são DE VERDADE, pelo mesmo `Atender` que a porta HTTP chama — o
    /// adversário fica sem cartas no deck e perde no motor, sem jogada nenhuma.
    ///
    /// Cada recusa tem o par CONTROLE: sem ele, uma arena que recusasse TUDO
    /// passaria em todas.
    /// </summary>
    public static class TestArena
    {
        static int _pass, _fail;
        static void Ok(string n) { _pass++; Log.Info($"  ok   {n}"); }
        static void Falha(string n, string p) { _fail++; Log.Err($"  FALHA {n}: {p}"); }
        static void Checa(bool c, string n, string p = null) { if (c) Ok(n); else Falha(n, p ?? "condicao falsa"); }

        const uint BATTLE_OX = 5053103;
        const uint KAMAKIRI = 3134241;
        const string EMISSOR = "https://exemplo.supabase.co/auth/v1";
        static readonly Guid U1 = Guid.Parse("11111111-1111-4111-8111-111111111111");
        static readonly Guid U2 = Guid.Parse("22222222-2222-4222-8222-222222222222");
        static readonly JsonSerializerOptions Opcoes = new() { IncludeFields = true };

        /// <summary>O banco, de mentira: os duelos que existem e o que foi gravado.</summary>
        sealed class FonteDeMentira : IFonteDaArena
        {
            public readonly ConcurrentDictionary<Guid, (Guid dono, string deck, string deckNpc)> Duelos = new();
            public readonly ConcurrentQueue<(Guid duelo, Guid usuario)> Montados = new();
            public readonly ConcurrentQueue<(Guid duelo, string resultado)> Encerrados = new();

            public Montagem Montar(Guid duelo, Guid usuario)
            {
                Montados.Enqueue((duelo, usuario));
                if (!Duelos.TryGetValue(duelo, out var d)) throw new Recusado("duelo nao encontrado");
                if (d.dono != usuario) throw new Recusado("este duelo e de outra conta");
                return Montagem.De(JsonSerializer.SerializeToElement(new
                {
                    npc = "teste", deck = d.deck, deck_npc = d.deckNpc, nivel = "iniciante",
                    campo = (long?)null, cartas = Array.Empty<object>(),
                }));
            }

            public JsonNode Encerrar(Guid duelo, string resultado)
            {
                Encerrados.Enqueue((duelo, resultado));
                return new JsonObject { ["ok"] = true, ["resultado"] = resultado };
            }

            public int Gravacoes(Guid d) => Encerrados.Count(e => e.duelo == d);
            public string Resultado(Guid d) => Encerrados.LastOrDefault(e => e.duelo == d).resultado;
            public bool Montou(Guid d) => Montados.Any(m => m.duelo == d);
        }

        public static int Run(string sa)
        {
            Log.Info("=== teste: ARENA (o motor no servidor, montado pelo banco) ===\n");

            // ------------------------------------------------------------ o token
            Log.Info("-- o token (ES256, conferido sem pacote nenhum)");
            var chave = ECDsa.Create(ECCurve.NamedCurves.nistP256);
            var outra = ECDsa.Create(ECCurve.NamedCurves.nistP256);
            var pub = chave.ExportParameters(false);

            // A chave de conferir sai de um JWKS, como no Supabase — e o leitor
            // descarta o que não é ES256/P-256 em vez de adaptar.
            string jwks = JsonSerializer.Serialize(new
            {
                keys = new object[]
                {
                    new { kty = "EC", crv = "P-256", alg = "ES256", use = "sig", kid = "k1",
                          x = Jwt.ParaB64Url(pub.Q.X), y = Jwt.ParaB64Url(pub.Q.Y) },
                    new { kty = "RSA", kid = "rsa", n = "sXchDaQebHnPiGvyDOAT4saGEUetSyo9MKLOoWFsueri23bOdgWp4Dy1Wl", e = "AQAB" },
                    new { kty = "EC", crv = "P-384", kid = "p384",
                          x = Jwt.ParaB64Url(new byte[48]), y = Jwt.ParaB64Url(new byte[48]) },
                    new { kty = "EC", crv = "P-256", use = "enc", kid = "enc",
                          x = Jwt.ParaB64Url(pub.Q.X), y = Jwt.ParaB64Url(pub.Q.Y) },
                },
            });
            var mapa = Jwks.Ler(jwks);
            Checa(mapa.Count == 1 && mapa.ContainsKey("k1"),
                  "o JWKS rende SO' a chave ES256 P-256 de assinatura (RSA, P-384 e `use: enc` ficam de fora)",
                  $"veio: {string.Join(",", mapa.Keys)}");
            Func<string, ECDsa> porKid = kid => mapa.TryGetValue(kid, out var c) ? c : null;

            var agora = DateTimeOffset.UtcNow;
            long daqui1h = agora.AddHours(1).ToUnixTimeSeconds();
            Guid? Conf(string tok) => Jwt.Conferir(tok, porKid, EMISSOR, agora, out _);
            string Motivo(string tok) { Jwt.Conferir(tok, porKid, EMISSOR, agora, out var m); return m; }

            string bom = Token(chave, "k1", Carga(U1.ToString(), daqui1h));
            Checa(Conf(bom) == U1, "token valido devolve o usuario (sub)", Motivo(bom));
            Checa(Conf(Token(outra, "k1", Carga(U1.ToString(), daqui1h))) == null,
                  "assinado por OUTRA chave com o mesmo kid: recusado");

            var partes = bom.Split('.');
            string cargaU2 = B64Json(Carga(U2.ToString(), daqui1h));
            Checa(Conf($"{partes[0]}.{cargaU2}.{partes[2]}") == null,
                  "o `sub` trocado depois de assinar: recusado (e' o ataque que importa — virar dono de outro)");
            Checa(Conf($"{B64Json(new { alg = "none", kid = "k1" })}.{partes[1]}.") == null,
                  "alg `none` (token sem assinatura): recusado");
            {
                // HS256 "assinado" com a chave PUBLICA como segredo — o ataque
                // clássico contra quem obedece ao `alg` do cabeçalho.
                string h = B64Json(new { alg = "HS256", kid = "k1" });
                using var hmac = new HMACSHA256(pub.Q.X.Concat(pub.Q.Y).ToArray());
                string sig = Jwt.ParaB64Url(hmac.ComputeHash(Encoding.ASCII.GetBytes(h + "." + partes[1])));
                Checa(Conf($"{h}.{partes[1]}.{sig}") == null, "alg HS256 com a chave publica de segredo: recusado");
            }
            Checa(Conf(Token(chave, "k-nova", Carga(U1.ToString(), daqui1h))) == null, "kid que ninguem conhece: recusado");
            Checa(Conf(Token(chave, "k1", Carga(U1.ToString(), agora.AddMinutes(-5).ToUnixTimeSeconds()))) == null,
                  "token vencido ha' 5 min: recusado");
            Checa(Conf(Token(chave, "k1", Carga(U1.ToString(), agora.AddSeconds(-10).ToUnixTimeSeconds()))) == U1,
                  "CONTROLE: vencido ha' 10s cabe na folga de relogio");
            Checa(Conf(Token(chave, "k1", Carga(U1.ToString(), daqui1h, iss: "https://outro.supabase.co/auth/v1"))) == null,
                  "token de OUTRO projeto (iss): recusado");
            Checa(Conf(Token(chave, "k1", Carga(U1.ToString(), daqui1h, role: "anon"))) == null,
                  "papel `anon` (sem login): recusado");
            Checa(Conf(Token(chave, "k1", Carga(U1.ToString(), daqui1h, aud: "outro"))) == null,
                  "publico (aud) que nao e' `authenticated`: recusado");
            Checa(Conf(Token(chave, "k1", Carga(U1.ToString(), daqui1h, aud: new[] { "x", "authenticated" }))) == U1,
                  "CONTROLE: `aud` em lista com `authenticated` vale");
            Checa(Conf(Token(chave, "k1", Carga("admin", daqui1h))) == null, "`sub` que nao e' um id: recusado");
            Checa(Conf(Token(chave, "k1", new Dictionary<string, object>
                  { ["sub"] = U1.ToString(), ["iss"] = EMISSOR, ["aud"] = "authenticated", ["role"] = "authenticated" })) == null,
                  "token sem `exp`: recusado (nao existe token que nunca vence)");

            // ------------------------------------------------------- a arena
            var fonte = new FonteDeMentira();
            Func<string, Guid?> conferir = tok => Jwt.Conferir(tok, porKid, EMISSOR, DateTimeOffset.UtcNow, out _);
            var tetos = new WebServer.TetosDaArena(4, TimeSpan.FromSeconds(60), TimeSpan.FromMinutes(15), 1);
            WebServer.ConfigurarArena(sa, fonte, conferir, tetos);
            string T1 = "Bearer " + bom;
            string T2 = "Bearer " + Token(chave, "k1", Carga(U2.ToString(), daqui1h));

            Log.Info("\n-- um modo nao aceita o corpo do outro");
            var d0 = Guid.NewGuid();
            var local = WebServer.StartDuel(Corpo(new { duelo = d0.ToString(), deck = Deck(BATTLE_OX, 40), npc = false, sala = "t-local" }));
            Checa($"{Campo(local, "error")}".Contains("Game Local"),
                  "o /start do Game Local RECUSA o corpo da arena (`duelo`)", $"veio: {Campo(local, "error")}");
            var localOk = WebServer.StartDuel(Corpo(new { deck = Deck(BATTLE_OX, 40), npc = false, sala = "t-local" }));
            Checa(Campo(localOk, "error") == null, "CONTROLE: o mesmo corpo sem `duelo` abre como sempre",
                  $"{Campo(localOk, "error")}");

            int montados = fonte.Montados.Count;
            foreach (var (corpo, nome) in new (object, string)[]
            {
                (new { deck = Deck(BATTLE_OX, 40) }, "{deck} (o corpo do Game Local)"),
                (new { duelo = d0.ToString(), deck = Deck(BATTLE_OX, 40) }, "{duelo, deck}"),
                (new { duelo = d0.ToString(), npcDeck = Deck(KAMAKIRI, 40) }, "{duelo, npcDeck} (escolher o adversario)"),
                (new { duelo = d0.ToString(), customCards = new[] { new { id = 950000001, lua = "--" } } }, "{duelo, customCards} (Lua do navegador)"),
                (new { duelo = d0.ToString(), fieldSpell = 87430998 }, "{duelo, fieldSpell} (campo de graca)"),
                (new { duelo = d0.ToString(), sala = "x" }, "{duelo, sala}"),
                (new { duelo = "nao-e-um-id" }, "{duelo: lixo}"),
            })
            {
                var r = WebServer.Atender("POST", "/start", T1, Corpo(corpo));
                Checa(r.Status == 400, $"a arena recusa {nome} com 400", $"status {r.Status}");
            }
            Checa(fonte.Montados.Count == montados, "e nenhum desses chegou a ler o banco");

            Log.Info("\n-- quem esta' falando");
            foreach (var (aut, nome) in new[] { ((string)null, "sem token"), ("Bearer lixo", "token ilegivel"),
                                                ("Basic " + bom, "token sem `Bearer`") })
                Checa(WebServer.Atender("POST", "/start", aut, Corpo(new { duelo = d0.ToString() })).Status == 401,
                      $"/start {nome}: 401");
            Checa(fonte.Montados.Count == montados, "e nenhum desses chegou a ler o banco");

            foreach (var (m, c) in new[] { ("POST", "/espiar"), ("POST", "/shutdown"), ("POST", "/__shutdown"),
                                           ("GET", "/__versao"), ("POST", "/__vivo"), ("GET", "/web/index.html"),
                                           ("GET", "/"), ("GET", "/start") })
                Checa(WebServer.Atender(m, c, T1, Corpo(new { })).Status == 404, $"{m} {c} nao existe na arena");
            Checa(WebServer.Atender("GET", "/health", null, default).Status == 200, "CONTROLE: GET /health responde 200");

            // O CORS não é fechadura (quem barra é o token): ele decide de qual
            // PÁGINA o navegador lê a resposta. Errar para fora deixa o jogo na URL
            // sem falar com a arena — e o sintoma é "sem conexão", não um erro.
            Log.Info("\n-- de quais paginas o navegador fala com a arena (CORS)");
            const string PAGES = "https://felisbertojpg.github.io";
            var padrao = WebServer.LerOrigens(null);
            Checa(WebServer.OrigemPermitida(PAGES, padrao) == PAGES,
                  "o GitHub Pages do jogo: liberado, e a origem volta no cabecalho");
            Checa(WebServer.OrigemPermitida("https://clone-do-jogo.example", padrao) == null,
                  "outra pagina: sem cabecalho (o navegador dela nao le a resposta)");
            Checa(WebServer.OrigemPermitida("http://localhost:8080", padrao) == null,
                  "nem o localhost, por padrao (o Game Local tem o motor dele)");
            Checa(WebServer.OrigemPermitida(PAGES + ".outro.example", padrao) == null,
                  "host que so' COMECA igual: barrado (origem inteira, nunca prefixo)");
            Checa(WebServer.OrigemPermitida(null, padrao) == null,
                  "sem Origin (curl, o health check do host): sem cabecalho, e o pedido segue");
            var lidas = WebServer.LerOrigens(" https://a.example/ , http://localhost:8080,, ");
            Checa(lidas.Length == 2 && lidas[0] == "https://a.example" && lidas[1] == "http://localhost:8080",
                  "ARENA_ORIGENS: virgulas, espacos e a barra do fim", string.Join("|", lidas));
            Checa(WebServer.OrigemPermitida("https://a.example", lidas) == "https://a.example"
                  && WebServer.OrigemPermitida(PAGES, lidas) == null,
                  "a lista do ambiente SUBSTITUI o padrao (somar o tornaria impossivel de tirar)");
            Checa(WebServer.OrigemPermitida("https://qualquer.example", WebServer.LerOrigens("*")) == "*",
                  "`*` libera geral");
            Checa(WebServer.LerOrigens("  ").SequenceEqual(WebServer.ORIGENS_PADRAO),
                  "CONTROLE: vazia cai no padrao");

            // ------------------------------------------------- um duelo inteiro
            Log.Info("\n-- um duelo de verdade, do id ao desfecho gravado");
            var d1 = Guid.NewGuid();
            fonte.Duelos[d1] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 5));   // o NPC fica sem deck
            var s1 = WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = d1.ToString() }));
            Checa(s1.Status == 200 && !Acabou(s1) && Pergunta(s1) != null,
                  "a arena abre o duelo pelo id e devolve a primeira pergunta", $"status {s1.Status}: {Json(s1)}");
            Checa(fonte.Montados.Any(m => m.duelo == d1 && m.usuario == U1),
                  "e leu o duelo do banco com o usuario DO TOKEN");
            Checa(WebServer.SalaDaArena(d1)?.Dono == U1, "a sala guarda o dono");
            Checa(WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = d1.ToString() })).Status == 409,
                  "o mesmo duelo nao abre duas vezes");

            var alheia = WebServer.Atender("POST", "/respond", T2, Corpo(new { duelo = d1.ToString(), action = "endturn" }));
            Checa(alheia.Status == 403, "a jogada de OUTRA conta no meu duelo: 403", $"status {alheia.Status}");
            Checa(WebServer.Atender("POST", "/respond", T1,
                      Corpo(new { duelo = d1.ToString(), action = "endturn", jogador = 1 })).Status == 400,
                  "`jogador` (do multiplayer) nao entra numa jogada da arena");
            Checa(WebServer.Atender("POST", "/respond", T1,
                      Corpo(new { duelo = Guid.NewGuid().ToString(), action = "endturn" })).Status == 404,
                  "jogada num duelo que nao esta' aberto: 404");

            var fim = Conduzir(d1, T1, s1);
            Checa(fim.Status == 200 && Acabou(fim), "CONTROLE: o dono joga o duelo ate' o fim, pela arena",
                  $"status {fim.Status}: {Json(fim)}");
            Checa(ArenaDe(fim) == "vitoria", "o NPC sem cartas no deck perde: a resposta traz `arena.resultado = vitoria`",
                  $"arena: {Node(fim)?["arena"]?.ToJsonString()}");
            Checa(fonte.Gravacoes(d1) == 1 && fonte.Resultado(d1) == "vitoria",
                  "o desfecho foi gravado UMA vez, como vitoria", $"{fonte.Gravacoes(d1)}x {fonte.Resultado(d1)}");
            Checa(WebServer.SalaDaArena(d1) == null, "e a sala saiu da arena (o motor foi solto)");
            Checa(WebServer.Atender("POST", "/respond", T1, Corpo(new { duelo = d1.ToString(), action = "endturn" })).Status == 404
                  && fonte.Gravacoes(d1) == 1,
                  "jogar depois do fim: 404, e nada e' gravado de novo");

            var d2 = Guid.NewGuid();
            fonte.Duelos[d2] = (U1, YdkDe(BATTLE_OX, 5), YdkDe(KAMAKIRI, 40));   // quem fica sem deck e' o JOGADOR
            var fim2 = Conduzir(d2, T1, WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = d2.ToString() })));
            Checa(ArenaDe(fim2) == "derrota" && fonte.Resultado(d2) == "derrota",
                  "CONTROLE: o JOGADOR sem cartas no deck perde — derrota (o desfecho nao e' sempre vitoria)",
                  $"resposta {ArenaDe(fim2)}, gravado {fonte.Resultado(d2)}");

            // ------------------------------------------------- sair no meio
            Log.Info("\n-- sair no meio, e a sala esquecida");
            var d3 = Guid.NewGuid();
            fonte.Duelos[d3] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 40));
            WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = d3.ToString() }));
            Checa(WebServer.Atender("POST", "/encerrar", T2, Corpo(new { duelo = d3.ToString() })).Status == 403
                  && fonte.Gravacoes(d3) == 0 && WebServer.SalaDaArena(d3) != null,
                  "outra conta nao encerra o duelo de ninguem");
            var enc = WebServer.Atender("POST", "/encerrar", null, Corpo(new { duelo = d3.ToString(), token = bom }));
            Checa(enc.Status == 200 && fonte.Resultado(d3) == "abandonado" && fonte.Gravacoes(d3) == 1,
                  "sair no meio grava `abandonado` — com o token no CORPO (o sendBeacon nao manda cabecalho)",
                  $"status {enc.Status}, gravado {fonte.Gravacoes(d3)}x {fonte.Resultado(d3)}");
            Checa(WebServer.SalaDaArena(d3) == null, "e a sala sai da arena");
            Checa(WebServer.Atender("POST", "/encerrar", T1, Corpo(new { duelo = d3.ToString() })).Status == 200
                  && fonte.Gravacoes(d3) == 1, "encerrar de novo nao grava de novo");

            var d4 = Guid.NewGuid(); var d5 = Guid.NewGuid();
            fonte.Duelos[d4] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 40));
            fonte.Duelos[d5] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 40));
            WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = d4.ToString() }));
            WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = d5.ToString() }));
            WebServer.SalaDaArena(d4).Ultimo = DateTime.UtcNow.AddHours(-1);
            int recolhidas = WebServer.FaxinaDaArena(DateTime.UtcNow);
            Checa(recolhidas == 1 && fonte.Resultado(d4) == "abandonado" && WebServer.SalaDaArena(d4) == null,
                  "sala parada alem do teto: a faxina grava `abandonado` e solta o motor",
                  $"recolhidas {recolhidas}, gravado {fonte.Resultado(d4)}");
            Checa(WebServer.SalaDaArena(d5) != null && fonte.Gravacoes(d5) == 0, "CONTROLE: a sala em uso continua aberta");
            var localDepois = WebServer.StartDuel(Corpo(new { deck = Deck(BATTLE_OX, 40), npc = false, sala = "t-local-2" }));
            Checa(WebServer.SalaDaArena(d5) != null && fonte.Gravacoes(d5) == 0 && Campo(localDepois, "error") == null,
                  "a faxina do Game Local nao recolhe sala da arena");

            // ------------------------------------------------- tetos
            Log.Info("\n-- tetos");
            var abertas = new List<Guid> { d5 };
            while (WebServer.SalasDaArena() < tetos.Salas)
            {
                var d = Guid.NewGuid();
                fonte.Duelos[d] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 40));
                WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = d.ToString() }));
                abertas.Add(d);
            }
            var dCheio = Guid.NewGuid();
            fonte.Duelos[dCheio] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 40));
            var cheia = WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = dCheio.ToString() }));
            Checa(cheia.Status == 503 && !fonte.Montou(dCheio),
                  $"com {tetos.Salas} salas abertas a arena recusa (503) ANTES de ler o banco — o duelo nao fica marcado `arena` a toa",
                  $"status {cheia.Status}");
            foreach (var d in abertas) WebServer.Atender("POST", "/encerrar", T1, Corpo(new { duelo = d.ToString() }));
            Checa(WebServer.SalasDaArena() == 0, "encerradas, a arena esvazia");

            var dAlheio = Guid.NewGuid();
            fonte.Duelos[dAlheio] = (U2, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 40));
            var recusa = WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = dAlheio.ToString() }));
            Checa(recusa.Status == 409 && Json(recusa).Contains("outra conta") && WebServer.SalaDaArena(dAlheio) == null,
                  "o banco recusa (duelo de outra conta): 409 com a frase do banco, e sala nenhuma",
                  $"status {recusa.Status}: {Json(recusa)}");

            // ------------------------------------------------- dois ao mesmo tempo
            Log.Info("\n-- dois duelos ao mesmo tempo, cada um na sua thread");
            var da = Guid.NewGuid(); var db = Guid.NewGuid();
            fonte.Duelos[da] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 5));
            fonte.Duelos[db] = (U2, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 5));
            var ta = Task.Run(() => Conduzir(da, T1, WebServer.Atender("POST", "/start", T1, Corpo(new { duelo = da.ToString() }))));
            var tb = Task.Run(() => Conduzir(db, T2, WebServer.Atender("POST", "/start", T2, Corpo(new { duelo = db.ToString() }))));
            Task.WaitAll(ta, tb);
            Checa(ArenaDe(ta.Result) == "vitoria" && ArenaDe(tb.Result) == "vitoria"
                  && fonte.Gravacoes(da) == 1 && fonte.Gravacoes(db) == 1,
                  "os dois chegam ao fim em paralelo, cada um gravado uma vez no duelo certo",
                  $"{ArenaDe(ta.Result)}/{ArenaDe(tb.Result)}, {fonte.Gravacoes(da)}x/{fonte.Gravacoes(db)}x");

            // ------------------------------------------------- a jogada que nao volta
            Log.Info("\n-- a jogada que nao volta (Lua em laco)");
            WebServer.ConfigurarArena(sa, fonte, conferir, tetos with { PrazoDaJogada = TimeSpan.FromMilliseconds(300) });
            var presa = new WebServer.Sala { Dono = U1, Duelo = Guid.NewGuid() };
            var rPresa = WebServer.Jogada(presa, () => { Thread.Sleep(1500); return new { }; });
            Checa(rPresa.Status == 503, "jogada que passa do prazo: 503, em vez de prender quem pediu", $"status {rPresa.Status}");
            Checa(fonte.Resultado(presa.Duelo.Value) == "abandonado", "e o duelo travado e' gravado `abandonado`");
            Checa(WebServer.Atender("GET", "/health", null, default).Status == 503,
                  "com o teto de jogadas presas batido, /health responde 503 (o sinal para o host reiniciar)");
            Checa(WebServer.DeveSairPorTravamento(1, 1, 0) && !WebServer.DeveSairPorTravamento(1, 1, 2)
                  && !WebServer.DeveSairPorTravamento(0, 1, 0),
                  "o processo so' sai sozinho com o teto batido E ninguem jogando");
            Thread.Sleep(2500);
            Checa(WebServer.Travadas == 0 && WebServer.Atender("GET", "/health", null, default).Status == 200,
                  "a jogada que destravou solta o motor e devolve o /health a 200");
            var rapida = WebServer.ComPrazo(() => 42, TimeSpan.FromSeconds(5));
            Checa(rapida.IsCompleted && (int)rapida.Result == 42, "CONTROLE: a jogada no prazo volta com o resultado");

            var quebra = new WebServer.Sala { Dono = U1, Duelo = Guid.NewGuid() };
            var rQuebra = WebServer.Jogada(quebra, () => throw new InvalidOperationException("motor quebrou"));
            Checa(rQuebra.Status == 500 && fonte.Resultado(quebra.Duelo.Value) == "abandonado",
                  "jogada que LANCA: 500 e `abandonado`, nunca um duelo aberto para sempre");
            WebServer.ConfigurarArena(sa, fonte, conferir, tetos);

            // ------------------------------------------------- o desfecho
            Log.Info("\n-- o desfecho, do lado de quem joga");
            Checa(WebServer.DesfechoDe(new InteractiveDuel.Result { ended = true, vencedor = 0 }) == "vitoria"
                  && WebServer.DesfechoDe(new InteractiveDuel.Result { ended = true, vencedor = 1 }) == "derrota"
                  && WebServer.DesfechoDe(new InteractiveDuel.Result { ended = true, vencedor = -1 }) == "empate",
                  "vencedor 0 = vitoria, 1 = derrota, -1 = empate");
            Checa(WebServer.DesfechoDe(new InteractiveDuel.Result { ended = true, travou = true }) == "abandonado"
                  && WebServer.DesfechoDe(new InteractiveDuel.Result { ended = true }) == "abandonado",
                  "a guarda do laco (sem vencedor) e' `abandonado` — nunca o `winner` 0 de um evento que nao o tem");
            Checa(WebServer.DesfechoDe(new InteractiveDuel.Result { ended = false, vencedor = 0 }) == null,
                  "duelo que nao acabou nao tem desfecho");

            // ------------------------------------------------- a montagem
            Log.Info("\n-- o duelo montado a partir do banco");
            var (main, extra, cer) = DuelServer.Ydk.Ler("#created by teste\n#main\n5053103\r\n5053103\n#cerebro sincro\n#extra\n44508094\n!side\n3134241\n");
            Checa(main.SequenceEqual(new uint[] { 5053103, 5053103 }) && extra.SequenceEqual(new uint[] { 44508094 }) && cer == "sincro",
                  "o .ydk: main, Extra e `#cerebro` — e o side fica de fora",
                  $"main [{string.Join(",", main)}] extra [{string.Join(",", extra)}] cerebro {cer}");
            var (mainFim, _, cerFim) = DuelServer.Ydk.Ler("#main\n5053103\n!side\n3134241\n#cerebro sincro\n");
            Checa(cerFim == "sincro" && mainFim.SequenceEqual(new uint[] { 5053103 }),
                  "`#cerebro` DEPOIS do side ainda vale (a regra de `metaDoYdk`), e a carta do side continua fora",
                  $"cerebro {cerFim}, main [{string.Join(",", mainFim)}]");
            var mont = Montagem.De(JsonSerializer.SerializeToElement(new
            {
                npc = "x", deck = YdkDe(BATTLE_OX, 40), deck_npc = YdkDe(KAMAKIRI, 40) + "#cerebro majestic\n",
                nivel = "avancado", campo = 87430998,
                cartas = new[] { new { id = 950000001, type = 33, level = 7, attribute = 16, race = 8192,
                                       atk = 2500, def = 1500, nome = "Dragias", lua = "local s,id=GetID()" } },
            }));
            var corpoMotor = mont.CorpoDoStart();
            Checa(corpoMotor.GetProperty("fieldSpell").GetInt64() == 87430998
                  && corpoMotor.GetProperty("fieldSpellOwner").GetString() == "npc"
                  && corpoMotor.GetProperty("npcLevel").GetString() == "avancado"
                  && corpoMotor.GetProperty("npcCerebro").GetString() == "majestic",
                  "o campo e' SEMPRE do NPC, e o nivel e o cerebro vem do banco");
            var cartas = CartaCustom.Ler(corpoMotor);
            Checa(cartas.Length == 1 && cartas[0].Code == 950000001 && cartas[0].Type == 33 && cartas[0].Atk == 2500,
                  "as cartas do Card Builder do banco chegam ao motor no formato de sempre");
            Checa(Montagem.De(JsonSerializer.SerializeToElement(new { nivel = "chefe" })).Nivel == "iniciante",
                  "nivel desconhecido e' iniciante (a mesma regra do `npcLevel` do front)");

            // ------------------------------------------------- medida
            Log.Info("\n-- medida (sem assercao): quanto custa um duelo aberto");
            Medir(sa, fonte, conferir, T1);

            Log.Info($"\n=== {_pass} passaram, {_fail} falharam ===");
            return _fail == 0 ? 0 : 1;
        }

        /// <summary>
        /// Abre N duelos de 40 cartas e mede o processo. NÃO é asserção: a conta
        /// que vale é a do contêiner Linux (512 MB no plano grátis), e esta dá a
        /// ordem de grandeza para escolher `ARENA_MAX_SALAS`.
        /// </summary>
        static void Medir(string sa, FonteDeMentira fonte, Func<string, Guid?> conferir, string token)
        {
            const int N = 8;
            WebServer.ConfigurarArena(sa, fonte, conferir, new WebServer.TetosDaArena(N + 2, TimeSpan.FromSeconds(60), TimeSpan.FromMinutes(15), 1));
            GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect();
            var p = Process.GetCurrentProcess();
            p.Refresh();
            long ws0 = p.WorkingSet64, priv0 = p.PrivateMemorySize64;
            var ids = new List<Guid>();
            for (int i = 0; i < N; i++)
            {
                var d = Guid.NewGuid();
                fonte.Duelos[d] = (U1, YdkDe(BATTLE_OX, 40), YdkDe(KAMAKIRI, 40));
                WebServer.Atender("POST", "/start", token, Corpo(new { duelo = d.ToString() }));
                ids.Add(d);
            }
            GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect();
            p.Refresh();
            double mb = 1024 * 1024;
            Log.Info($"  {N} duelos abertos: +{(p.WorkingSet64 - ws0) / mb / N:F1} MB de working set e " +
                     $"+{(p.PrivateMemorySize64 - priv0) / mb / N:F1} MB privados POR duelo " +
                     $"(processo: {p.WorkingSet64 / mb:F0} MB working set, {p.PrivateMemorySize64 / mb:F0} MB privados)");
            foreach (var d in ids) WebServer.Atender("POST", "/encerrar", token, Corpo(new { duelo = d.ToString() }));
        }

        // ------------------------------------------------------------ miudezas

        /// <summary>
        /// Joga pelo dono até o fim, sem jogada nenhuma: passa o turno, recusa
        /// corrente, sai da batalha. Quem perde é quem fica sem cartas no deck.
        /// </summary>
        static WebServer.Resposta Conduzir(Guid duelo, string token, WebServer.Resposta atual)
        {
            for (int passo = 0; passo < 80 && atual.Status == 200 && !Acabou(atual); passo++)
            {
                string tipo = Pergunta(atual)?["kind"]?.GetValue<string>();
                object corpo = tipo switch
                {
                    "chain" => new { duelo = duelo.ToString(), action = "chain", arg = -1 },
                    "battle" => new { duelo = duelo.ToString(), action = "endbattle" },
                    "yesno" => new { duelo = duelo.ToString(), action = "yesno", arg = 0 },
                    _ => new { duelo = duelo.ToString(), action = "endturn" },
                };
                atual = WebServer.Atender("POST", "/respond", token, Corpo(corpo));
            }
            return atual;
        }

        static string YdkDe(uint carta, int n) =>
            "#main\n" + string.Concat(Enumerable.Repeat($"{carta}\n", n)) + "#extra\n!side\n";

        static uint[] Deck(uint carta, int n) => Enumerable.Repeat(carta, n).ToArray();

        static JsonElement Corpo(object o) => JsonSerializer.SerializeToElement(o);

        static object Campo(object alvo, string nome) => alvo?.GetType().GetProperty(nome)?.GetValue(alvo);

        static JsonNode Node(WebServer.Resposta r) =>
            r.Corpo is JsonNode n ? n : r.Corpo is string ? null : JsonSerializer.SerializeToNode(r.Corpo, Opcoes);

        static string Json(WebServer.Resposta r) =>
            r.Corpo is string s ? s : Node(r)?.ToJsonString() ?? "";

        static bool Acabou(WebServer.Resposta r) => Node(r)?["ended"]?.GetValue<bool>() == true;

        static JsonNode Pergunta(WebServer.Resposta r) => Node(r)?["question"];

        static string ArenaDe(WebServer.Resposta r) => Node(r)?["arena"]?["resultado"]?.GetValue<string>();

        static Dictionary<string, object> Carga(string sub, long exp, string iss = EMISSOR,
                                                object aud = null, string role = "authenticated") => new()
        {
            ["sub"] = sub, ["exp"] = exp, ["iss"] = iss, ["aud"] = aud ?? "authenticated", ["role"] = role,
        };

        static string B64Json(object o) => Jwt.ParaB64Url(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(o)));

        static string Token(ECDsa chave, string kid, object carga)
        {
            string h = B64Json(new { alg = "ES256", kid, typ = "JWT" });
            string p = B64Json(carga);
            byte[] sig = chave.SignData(Encoding.ASCII.GetBytes(h + "." + p), HashAlgorithmName.SHA256,
                                        DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
            return h + "." + p + "." + Jwt.ParaB64Url(sig);
        }
    }
}

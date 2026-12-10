using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using YGO;

namespace DuelServer
{
    /// <summary>
    /// **Quem está falando com a arena** — o token de sessão do Supabase (o
    /// `access_token` que o navegador já guarda desde o login), conferido aqui,
    /// sem pacote novo: `System.Security.Cryptography.ECDsa` faz a conta.
    ///
    /// Até a arena, o motor rodava na máquina do jogador e não tinha o que
    /// conferir — o dono da máquina É o jogador. Num servidor público, o `sub`
    /// deste token é a ÚNICA coisa que diz de quem é o duelo; tudo o mais (deck,
    /// adversário, campo) a arena lê do banco a partir dele.
    ///
    /// A ordem é a que importa: **a assinatura primeiro, as afirmações depois.**
    /// Um token com assinatura que não confere diz o que quiser no `sub` — ler o
    /// `exp` ou o `role` antes de conferi-la é acreditar em quem escreveu.
    ///
    /// E o algoritmo é FIXO. O cabeçalho do JWT diz qual algoritmo usar, e quem
    /// obedece ao cabeçalho aceita `none` (token sem assinatura nenhuma) ou
    /// `HS256` assinado com a chave PÚBLICA como se fosse segredo — os dois
    /// ataques clássicos de JWT. O projeto assina com ES256 (P-256), e é só isso
    /// que passa.
    /// </summary>
    internal static class Jwt
    {
        /// <summary>O público e o papel de quem está logado (o `anon` não joga).</summary>
        public const string LOGADO = "authenticated";

        /// <summary>
        /// Folga de relógio. O token do Supabase vive uma hora e a página o renova
        /// antes de vencer; esta folga cobre só a diferença entre o relógio do
        /// servidor e o do Supabase, não um token esquecido.
        /// </summary>
        public static readonly TimeSpan FOLGA = TimeSpan.FromSeconds(30);

        /// <summary>
        /// O usuário do token (o `sub`), ou `null`. `motivo` diz POR QUE foi
        /// recusado — vai para o log, nunca para a resposta: contar a quem forja
        /// um token qual conferência ele passou é ajudá-lo.
        /// </summary>
        /// <param name="chave">a chave pública pelo `kid` do cabeçalho (`Jwks.Chave`).</param>
        /// <param name="emissor">o `iss` esperado: `https://&lt;projeto&gt;.supabase.co/auth/v1`.</param>
        public static Guid? Conferir(string token, Func<string, ECDsa> chave, string emissor,
                                     DateTimeOffset agora, out string motivo)
        {
            motivo = null;
            if (string.IsNullOrWhiteSpace(token)) { motivo = "sem token"; return null; }
            var partes = token.Split('.');
            if (partes.Length != 3) { motivo = "token fora de forma"; return null; }

            JsonElement cab, carga;
            byte[] assinatura;
            try
            {
                cab = JsonDocument.Parse(B64Url(partes[0])).RootElement.Clone();
                carga = JsonDocument.Parse(B64Url(partes[1])).RootElement.Clone();
                assinatura = B64Url(partes[2]);
            }
            catch { motivo = "token ilegivel"; return null; }
            if (cab.ValueKind != JsonValueKind.Object || carga.ValueKind != JsonValueKind.Object)
            { motivo = "token fora de forma"; return null; }

            string alg = Texto(cab, "alg");
            if (alg != "ES256") { motivo = $"alg '{alg ?? "-"}' recusado (so' ES256)"; return null; }

            var ec = chave(Texto(cab, "kid") ?? "");
            if (ec == null) { motivo = $"chave '{Texto(cab, "kid") ?? "-"}' desconhecida"; return null; }

            // ES256 no JWT é r||s, 32 bytes cada (IEEE P1363) — não o DER que o
            // `VerifyData` sem formato esperaria em outras plataformas.
            if (assinatura.Length != 64) { motivo = "assinatura com tamanho errado"; return null; }
            bool confere;
            try
            {
                // A arena atende em paralelo e a MESMA instância serve a todos os
                // tokens daquele `kid` — e o .NET não promete que um `ECDsa` aguente
                // duas contas ao mesmo tempo. Uma verificação leva uma fração de
                // milissegundo; a fila por chave não custa nada perto do duelo.
                lock (ec)
                    confere = ec.VerifyData(Encoding.ASCII.GetBytes(partes[0] + "." + partes[1]), assinatura,
                                            HashAlgorithmName.SHA256,
                                            DSASignatureFormat.IeeeP1363FixedFieldConcatenation);
            }
            catch { confere = false; }
            if (!confere) { motivo = "assinatura nao confere"; return null; }

            // Daqui em diante o conteúdo é do Supabase — e mesmo assim cada
            // afirmação é conferida, porque um token VERDADEIRO pode ser o errado:
            // vencido, de outro projeto, ou do papel `anon`.
            // Comparado em SEGUNDOS, sem montar data: um número absurdo vindo no
            // token estouraria `FromUnixTimeSeconds` e viraria 500 em vez de recusa.
            double agoraS = agora.ToUnixTimeSeconds(), folgaS = FOLGA.TotalSeconds;
            if (!Numero(carga, "exp", out double exp)) { motivo = "token sem validade (exp)"; return null; }
            if (agoraS > exp + folgaS) { motivo = "token vencido"; return null; }
            if (Numero(carga, "nbf", out double nbf) && agoraS + folgaS < nbf)
            { motivo = "token ainda nao vale (nbf)"; return null; }

            if (!string.Equals(Texto(carga, "iss"), emissor, StringComparison.Ordinal))
            { motivo = $"emissor '{Texto(carga, "iss") ?? "-"}' nao e' este projeto"; return null; }
            if (!TemPublico(carga)) { motivo = "publico (aud) nao e' 'authenticated'"; return null; }
            if (Texto(carga, "role") != LOGADO) { motivo = $"papel '{Texto(carga, "role") ?? "-"}' nao joga"; return null; }

            if (!Guid.TryParse(Texto(carga, "sub"), out var sub) || sub == Guid.Empty)
            { motivo = "token sem usuario (sub)"; return null; }
            return sub;
        }

        static bool TemPublico(JsonElement carga)
        {
            if (!carga.TryGetProperty("aud", out var aud)) return false;
            if (aud.ValueKind == JsonValueKind.String) return aud.GetString() == LOGADO;
            if (aud.ValueKind != JsonValueKind.Array) return false;
            foreach (var a in aud.EnumerateArray())
                if (a.ValueKind == JsonValueKind.String && a.GetString() == LOGADO) return true;
            return false;
        }

        static string Texto(JsonElement el, string prop) =>
            el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

        static bool Numero(JsonElement el, string prop, out double n)
        {
            n = 0;
            return el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetDouble(out n);
        }

        internal static byte[] B64Url(string s)
        {
            string b = s.Replace('-', '+').Replace('_', '/');
            switch (b.Length % 4) { case 2: b += "=="; break; case 3: b += "="; break; case 1: throw new FormatException("base64url"); }
            return Convert.FromBase64String(b);
        }

        internal static string ParaB64Url(byte[] bytes) =>
            Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    /// <summary>
    /// As chaves PÚBLICAS do projeto (`/auth/v1/.well-known/jwks.json`), em
    /// memória.
    ///
    /// Relidas a cada <see cref="VALIDADE"/>, e também quando chega um `kid` que
    /// ninguém conhece — é assim que uma troca de chave no painel do Supabase
    /// chega aqui sem reiniciar nada. Essa releitura tem INTERVALO MÍNIMO: sem
    /// ele, qualquer um mandando tokens com `kid` inventado faria a arena bater
    /// no Supabase a cada requisição.
    ///
    /// Falhar a leitura nunca apaga as chaves que já estavam aqui: o Supabase
    /// fora do ar por um minuto não pode deslogar todo mundo que está jogando.
    /// </summary>
    internal sealed class Jwks
    {
        public static readonly TimeSpan VALIDADE = TimeSpan.FromMinutes(10);
        public static readonly TimeSpan INTERVALO_MINIMO = TimeSpan.FromSeconds(30);

        readonly string _url;
        readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
        readonly object _trava = new();
        Dictionary<string, ECDsa> _chaves = new();
        DateTime _lidoEm = DateTime.MinValue, _tentouEm = DateTime.MinValue;

        public Jwks(string urlDoProjeto) =>
            _url = urlDoProjeto.TrimEnd('/') + "/auth/v1/.well-known/jwks.json";

        public int Quantas { get { lock (_trava) return _chaves.Count; } }

        public ECDsa Chave(string kid)
        {
            lock (_trava)
            {
                var agora = DateTime.UtcNow;
                if (agora - _lidoEm > VALIDADE && agora - _tentouEm > INTERVALO_MINIMO) Recarregar();
                if (_chaves.TryGetValue(kid, out var c)) return c;
                if (agora - _tentouEm > INTERVALO_MINIMO)
                {
                    Recarregar();
                    _chaves.TryGetValue(kid, out c);
                    return c;
                }
                return null;
            }
        }

        /// <summary>Lê agora (no boot), para o primeiro jogador não pagar a viagem.</summary>
        public void Carregar() { lock (_trava) Recarregar(); }

        void Recarregar()
        {
            _tentouEm = DateTime.UtcNow;
            try
            {
                string json = _http.GetStringAsync(_url).GetAwaiter().GetResult();
                var novas = Ler(json);
                if (novas.Count == 0) { Log.Warn($"[arena] o JWKS veio sem chave ES256 utilizavel ({_url})"); return; }
                _chaves = novas;
                _lidoEm = DateTime.UtcNow;
                Log.Info($"[arena] {novas.Count} chave(s) publica(s) do Supabase: {string.Join(", ", novas.Keys)}");
            }
            catch (Exception e) { Log.Warn($"[arena] nao consegui ler o JWKS ({_url}): {e.Message}"); }
        }

        /// <summary>
        /// As chaves de um JWKS que servem a ES256: `kty` EC, curva P-256, uso de
        /// assinatura. O resto (RSA, outra curva, `use: enc`) é ignorado, nunca
        /// adaptado — uma chave aceita "mais ou menos" é uma porta.
        /// </summary>
        internal static Dictionary<string, ECDsa> Ler(string json)
        {
            var fora = new Dictionary<string, ECDsa>();
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("keys", out var chaves) || chaves.ValueKind != JsonValueKind.Array)
                return fora;
            foreach (var k in chaves.EnumerateArray())
            {
                string T(string p) => k.TryGetProperty(p, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                if (T("kty") != "EC" || T("crv") != "P-256") continue;
                if (T("alg") is string alg && alg != "ES256") continue;
                if (T("use") is string uso && uso != "sig") continue;
                string kid = T("kid"), x = T("x"), y = T("y");
                if (kid == null || x == null || y == null) continue;
                try
                {
                    byte[] bx = Jwt.B64Url(x), by = Jwt.B64Url(y);
                    if (bx.Length != 32 || by.Length != 32) continue;
                    fora[kid] = ECDsa.Create(new ECParameters
                    {
                        Curve = ECCurve.NamedCurves.nistP256,
                        Q = new ECPoint { X = bx, Y = by },
                    });
                }
                catch { /* ponto fora da curva: a chave simplesmente não entra */ }
            }
            return fora;
        }
    }
}

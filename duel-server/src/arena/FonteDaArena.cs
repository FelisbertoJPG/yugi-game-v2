using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace DuelServer
{
    /// <summary>
    /// **De onde a arena tira o duelo e para onde manda o fim dele** — as duas
    /// RPCs da migration 0063, que só o papel de serviço executa.
    ///
    /// É uma interface por um motivo só: o teste (`--test-arena`) joga duelos de
    /// verdade pela arena sem rede e sem a chave de serviço, com uma fonte de
    /// mentira que diz exatamente o que o banco diria.
    /// </summary>
    internal interface IFonteDaArena
    {
        /// <summary>`arena_montar_duelo`: o duelo inteiro, lido do banco. Marca o duelo como `arena`.</summary>
        Montagem Montar(Guid duelo, Guid usuario);

        /// <summary>`arena_encerrar_duelo`: grava o desfecho e, se for vitória, paga. Devolve o que o banco respondeu.</summary>
        JsonNode Encerrar(Guid duelo, string resultado);

        /// <summary>`arena_montar_partida` (0077): os dois decks congelados na partida entre jogadores.</summary>
        MontagemPvp MontarPvp(Guid partida, Guid usuario);

        /// <summary>`arena_encerrar_partida` (0077): o vencedor (null = ninguém) e o motivo. Idempotente.</summary>
        JsonNode EncerrarPvp(Guid partida, Guid? vencedor, string motivo);

        /// <summary>
        /// `arena_pulso` (0078): "estas salas estão vivas AQUI". Grava o sinal de
        /// vida e o nome da arena em cada partida; 3 min sem pulso, o banco a fecha.
        /// </summary>
        void PulsoPvp(string servidor, IReadOnlyList<Guid> partidas);

        /// <summary>
        /// `arena_recolher_orfas` (0078): no BOOT, fecha as partidas em andamento
        /// com o nome desta arena — eram do processo anterior. Devolve quantas.
        /// </summary>
        int RecolherOrfasPvp(string servidor);
    }

    /// <summary>
    /// O banco disse NÃO (um `raise exception` da RPC, que o PostgREST devolve
    /// como 400). A mensagem é para o jogador: foi escrita para isso na migration
    /// ("este duelo e de outra conta", "o deck ... nao esta salvo na sua conta").
    /// Rede fora, chave errada ou função ausente NÃO são isto — são falha do
    /// servidor, e o jogador recebe "tente de novo".
    /// </summary>
    internal sealed class Recusado : Exception
    {
        public Recusado(string mensagem) : base(mensagem) { }
    }

    /// <summary>
    /// O que `arena_montar_duelo` devolve, pronto para o `/start` de sempre.
    ///
    /// Os dois decks chegam como `.ydk` (o MESMO texto que o resto do jogo lê) e
    /// são abertos aqui: main, Extra e o `#cerebro` do deck do NPC. O side nunca
    /// vai ao duelo.
    /// </summary>
    internal sealed class Montagem
    {
        public string Npc = "";
        public uint[] Deck = Array.Empty<uint>(), Extra = Array.Empty<uint>();
        public uint[] NpcDeck = Array.Empty<uint>(), NpcExtra = Array.Empty<uint>();
        public string Nivel = "iniciante";
        public string Cerebro;
        public uint? Campo;
        /// <summary>As cartas do Card Builder, já no formato de `CartaCustom.Ler`.</summary>
        public JsonElement Cartas = JsonDocument.Parse("[]").RootElement.Clone();

        public static Montagem De(JsonElement j)
        {
            var m = new Montagem();
            m.Npc = Texto(j, "npc") ?? "";
            (m.Deck, m.Extra, _) = Ydk.Ler(Texto(j, "deck"));
            (m.NpcDeck, m.NpcExtra, m.Cerebro) = Ydk.Ler(Texto(j, "deck_npc"));
            m.Nivel = Texto(j, "nivel") == "avancado" ? "avancado" : "iniciante";
            if (j.TryGetProperty("campo", out var c) && c.ValueKind == JsonValueKind.Number
                && c.TryGetInt64(out long campo) && campo > 0 && campo <= uint.MaxValue)
                m.Campo = (uint)campo;
            if (j.TryGetProperty("cartas", out var cartas) && cartas.ValueKind == JsonValueKind.Array)
                m.Cartas = cartas.Clone();
            return m;
        }

        /// <summary>
        /// O corpo do `/start` do Game Local, montado AQUI e nunca recebido do
        /// navegador. A magia de campo é sempre a do NPC (`fieldSpellOwner: npc`):
        /// o tabuleiro é o DELE, e o tabuleiro ativo do jogador não entra — na
        /// arena ele seria um campo de graça escolhido por quem joga.
        /// </summary>
        public JsonElement CorpoDoStart() => JsonSerializer.SerializeToElement(new
        {
            deck = Deck,
            extra = Extra,
            npcDeck = NpcDeck,
            npcExtra = NpcExtra,
            npcLevel = Nivel,
            npcCerebro = Cerebro,
            fieldSpell = Campo,
            fieldSpellOwner = "npc",
            customCards = Cartas,
        });

        static string Texto(JsonElement el, string prop) =>
            el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out var v)
            && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    }

    /// <summary>
    /// O `.ydk` do ygopro: `#main`, `#extra`, `!side`, um código por linha, e os
    /// nossos metadados em comentários `#chave valor` (que qualquer parser
    /// ignora). Só o `#cerebro` interessa ao motor.
    ///
    /// O metadado vale em QUALQUER linha do arquivo, inclusive depois do
    /// `!side` — a mesma regra de `metaDoYdk` (`web/js/projectdecks.js`), que é
    /// quem o grava. Parar de ler no side perderia, calado, um `#cerebro` escrito
    /// no fim: o deck jogaria com o cérebro padrão e nada acusaria.
    /// </summary>
    internal static class Ydk
    {
        public static (uint[] main, uint[] extra, string cerebro) Ler(string ydk)
        {
            var main = new List<uint>();
            var extra = new List<uint>();
            string cerebro = null;
            if (string.IsNullOrEmpty(ydk)) return (main.ToArray(), extra.ToArray(), null);

            List<uint> alvo = main;
            foreach (var cru in ydk.Split('\n'))
            {
                string linha = cru.Trim();
                if (linha.Length == 0) continue;
                // O side nunca vai ao duelo: as cartas dele são puladas, mas a
                // leitura segue — pode haver metadado depois.
                if (linha.StartsWith("!side", StringComparison.OrdinalIgnoreCase)) { alvo = null; continue; }
                if (linha.StartsWith("#main", StringComparison.OrdinalIgnoreCase)) { alvo = main; continue; }
                if (linha.StartsWith("#extra", StringComparison.OrdinalIgnoreCase)) { alvo = extra; continue; }
                if (linha.Length > 9 && linha.StartsWith("#cerebro", StringComparison.Ordinal) && char.IsWhiteSpace(linha[8]))
                { cerebro = linha.Substring(9).Trim(); continue; }
                if (linha[0] == '#' || linha[0] == '!') continue;
                if (alvo != null && uint.TryParse(linha, out uint code) && code > 0) alvo.Add(code);
            }
            return (main.ToArray(), extra.ToArray(), cerebro);
        }
    }

    /// <summary>
    /// A fonte de verdade: o PostgREST do projeto, com a chave de SERVIÇO.
    ///
    /// **A chave mora só no painel do host** (variável `SUPABASE_SERVICE_KEY`) —
    /// este repositório é público. Ela vai no `apikey`; o `Bearer` só leva a chave
    /// no formato antigo (um JWT de `service_role`), porque a chave nova
    /// (`sb_secret_…`) não é JWT e o Supabase a recusa ali.
    /// </summary>
    internal sealed class FonteSupabase : IFonteDaArena
    {
        readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(10) };
        readonly string _url, _chave;

        public FonteSupabase(string urlDoProjeto, string chaveDeServico)
        {
            _url = urlDoProjeto.TrimEnd('/');
            _chave = chaveDeServico;
        }

        public Montagem Montar(Guid duelo, Guid usuario) =>
            Montagem.De(Rpc("arena_montar_duelo", new { p_duelo = duelo, p_usuario = usuario }));

        public JsonNode Encerrar(Guid duelo, string resultado) =>
            JsonNode.Parse(Rpc("arena_encerrar_duelo", new { p_duelo = duelo, p_resultado = resultado }).GetRawText());

        public MontagemPvp MontarPvp(Guid partida, Guid usuario) =>
            MontagemPvp.De(Rpc("arena_montar_partida", new { p_partida = partida, p_usuario = usuario }));

        public JsonNode EncerrarPvp(Guid partida, Guid? vencedor, string motivo) =>
            JsonNode.Parse(Rpc("arena_encerrar_partida", new { p_partida = partida, p_vencedor = vencedor, p_motivo = motivo }).GetRawText());

        public void PulsoPvp(string servidor, IReadOnlyList<Guid> partidas) =>
            Rpc("arena_pulso", new { p_servidor = servidor, p_partidas = partidas });

        public int RecolherOrfasPvp(string servidor)
        {
            var r = Rpc("arena_recolher_orfas", new { p_servidor = servidor });
            return r.ValueKind == JsonValueKind.Number ? r.GetInt32() : 0;
        }

        JsonElement Rpc(string funcao, object corpo)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, $"{_url}/rest/v1/rpc/{funcao}");
            req.Headers.Add("apikey", _chave);
            if (!_chave.StartsWith("sb_", StringComparison.Ordinal))
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _chave);
            req.Content = new StringContent(JsonSerializer.Serialize(corpo), Encoding.UTF8, "application/json");

            using var res = _http.Send(req);
            string texto = res.Content.ReadAsStringAsync().GetAwaiter().GetResult();
            int status = (int)res.StatusCode;

            // 400 é o `raise exception` da função: a recusa ESCRITA para o jogador.
            // 401/403/404 são configuração (chave errada, migration não aplicada) e
            // viram falha do servidor, com o motivo no log — nunca na tela.
            if (status == 400) throw new Recusado(MensagemDe(texto));
            if (status < 200 || status >= 300)
                throw new HttpRequestException($"supabase respondeu {status} em {funcao}: {MensagemDe(texto)}");
            return JsonDocument.Parse(texto).RootElement.Clone();
        }

        static string MensagemDe(string texto)
        {
            try
            {
                using var doc = JsonDocument.Parse(texto);
                if (doc.RootElement.TryGetProperty("message", out var m) && m.ValueKind == JsonValueKind.String)
                    return m.GetString();
            }
            catch { }
            return texto?.Length > 200 ? texto[..200] : texto;
        }
    }
}

// O CLASSIC DUELS NO MOLDE DE CELULAR — `classic-duels-celular.exe`
//
// Um atalho de DESENVOLVIMENTO (11/12/2026), pedido para olhar o layout do
// celular (a F3 do SAIR-DO-EXE.md) com dois cliques, em vez de pedir "abre em
// celular" toda vez. Ele faz o que esse pedido fazia à mão:
//
//   1. o jogo está no ar? Procura o `/__update/status` nas portas 8770..8779;
//   2. não está: abre o ClassicDuels.exe com `--no-browser` — o servidor sobe
//      sem a janela grande, e a de celular é a única — e espera ele responder;
//   3. abre o Chrome (ou o Edge) em modo app, 412 × 915, encostado na direita
//      da tela, na MESMA tela que o jogo abriria: a de atualização quando há uma
//      (ou quando não há conexão), a home quando está tudo em dia. É a regra do
//      `Program.cs` do motor (`temUpdate || semConexao`).
//
// O navegador usa um PERFIL PRÓPRIO (%LOCALAPPDATA%\ClassicDuelsCelular): é o
// que faz o Chrome respeitar o tamanho da janela mesmo com outro Chrome aberto,
// e é por isso que o login desta janela é separado do da janela grande. O perfil
// fica FORA da pasta do jogo instalado, que o atualizador administra.
//
// Não é o jogo no celular de verdade: o toque continua sendo o mouse. Para o
// toque e a densidade de pixels, F12 → Ctrl+Shift+M na janela.
//
// Qual ClassicDuels.exe: a variável CLASSIC_DUELS_EXE, senão o alvo do atalho
// "Classic Duels" da área de trabalho (o que o jogador usa), senão o
// dist\ClassicDuels.exe do repositório na área de trabalho.

using System.Diagnostics;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace Celular;

static class Program
{
    const int LARGURA = 412;
    const int ALTURA = 915;
    const int PORTA_INI = 8770, PORTA_FIM = 8779;

    static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMilliseconds(800) };

    static int Main()
    {
        try { return Rodar(); }
        catch (Exception e) { Aviso($"Não consegui abrir o jogo no molde de celular:\n\n{e.Message}"); return 1; }
    }

    static int Rodar()
    {
        var (porta, estado) = AcharOJogo();
        if (porta == 0)
        {
            string exe = AcharOExe();
            if (exe == null)
            {
                Aviso("Não achei o ClassicDuels.exe.\n\nAbra o jogo pelo atalho de sempre uma vez, " +
                      "ou defina a variável CLASSIC_DUELS_EXE com o caminho dele.");
                return 2;
            }
            Process.Start(new ProcessStartInfo(exe, "--no-browser")
            {
                UseShellExecute = true,
                WorkingDirectory = Path.GetDirectoryName(exe),
            });
            var limite = DateTime.UtcNow.AddSeconds(90);
            while (porta == 0 && DateTime.UtcNow < limite)
            {
                Thread.Sleep(1000);
                (porta, estado) = AcharOJogo();
            }
            if (porta == 0)
            {
                Aviso("O jogo não respondeu em 90 segundos.\n\nVeja o logs\\duel-server.log ao lado do ClassicDuels.exe.");
                return 3;
            }
        }

        // A checagem de atualização roda no boot do jogo; se ela ainda estiver
        // em curso, espera ela decidir (até 15s) — abrir a home agora e a
        // atualização ficar pendente seria a tela errada.
        var ate = DateTime.UtcNow.AddSeconds(15);
        while (estado == "checando" && DateTime.UtcNow < ate)
        {
            Thread.Sleep(700);
            estado = EstadoEm(porta) ?? estado;
        }

        string pagina = estado is "ocioso" or "concluido" ? "index.html" : "atualizando.html";
        AbrirJanela($"http://localhost:{porta}/web/{pagina}");
        return 0;
    }

    /// <summary>A porta do jogo e o estado da atualização, ou (0, null) se não está no ar.</summary>
    static (int porta, string estado) AcharOJogo()
    {
        for (int p = PORTA_INI; p <= PORTA_FIM; p++)
        {
            string e = EstadoEm(p);
            if (e != null) return (p, e);
        }
        return (0, null);
    }

    /// <summary>O `estado` do `/__update/status` nesta porta — só o jogo responde isso.</summary>
    static string EstadoEm(int porta)
    {
        try
        {
            string json = Http.GetStringAsync($"http://localhost:{porta}/__update/status").GetAwaiter().GetResult();
            using var doc = JsonDocument.Parse(json);
            return doc.RootElement.TryGetProperty("estado", out var e) ? (e.GetString() ?? "").ToLowerInvariant() : null;
        }
        catch { return null; }
    }

    static string AcharOExe()
    {
        string doAmbiente = Environment.GetEnvironmentVariable("CLASSIC_DUELS_EXE");
        if (!string.IsNullOrWhiteSpace(doAmbiente) && File.Exists(doAmbiente)) return doAmbiente;

        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string doAtalho = AlvoDoAtalho(Path.Combine(desktop, "Classic Duels.lnk"));
        if (doAtalho != null && File.Exists(doAtalho)) return doAtalho;

        string doRepo = Path.Combine(desktop, "duel academy", "dist", "ClassicDuels.exe");
        return File.Exists(doRepo) ? doRepo : null;
    }

    /// <summary>O alvo de um `.lnk`, pelo WScript.Shell (late binding, sem referência COM).</summary>
    static string AlvoDoAtalho(string lnk)
    {
        if (!File.Exists(lnk)) return null;
        try
        {
            var tipo = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(tipo);
            object atalho = tipo.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnk });
            return atalho.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, atalho, null) as string;
        }
        catch { return null; }
    }

    static void AbrirJanela(string url)
    {
        string navegador = AcharNavegador()
            ?? throw new Exception("não achei o Chrome nem o Edge instalados.");
        string perfil = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "ClassicDuelsCelular", "navegador");
        Directory.CreateDirectory(perfil);

        var area = AreaUtil();
        int altura = Math.Min(ALTURA, area.Bottom - area.Top - 10);
        int x = area.Right - LARGURA - 20, y = area.Top + 5;

        var psi = new ProcessStartInfo(navegador) { UseShellExecute = false };
        foreach (var a in new[]
        {
            $"--user-data-dir={perfil}", "--no-first-run", "--no-default-browser-check",
            $"--app={url}", $"--window-size={LARGURA},{altura}", $"--window-position={x},{y}",
        }) psi.ArgumentList.Add(a);
        Process.Start(psi);
    }

    static string AcharNavegador()
    {
        string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        foreach (var p in new[]
        {
            Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(local, @"Google\Chrome\Application\chrome.exe"),
            Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
            Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
        })
            if (File.Exists(p)) return p;
        return null;
    }

    // ------------------------------------------------------------ Win32

    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", SetLastError = true)]
    static extern bool SystemParametersInfo(uint acao, uint param, ref RECT r, uint ini);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int MessageBoxW(IntPtr janela, string texto, string titulo, uint tipo);

    /// <summary>A área útil da tela principal (sem a barra de tarefas).</summary>
    static RECT AreaUtil()
    {
        var r = new RECT();
        const uint SPI_GETWORKAREA = 0x0030;
        if (!SystemParametersInfo(SPI_GETWORKAREA, 0, ref r, 0)) r = new RECT { Left = 0, Top = 0, Right = 1920, Bottom = 1040 };
        return r;
    }

    static void Aviso(string texto) => MessageBoxW(IntPtr.Zero, texto, "Classic Duels — celular", 0x30);
}

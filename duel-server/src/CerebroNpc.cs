using System.Collections.Generic;

namespace DuelServer
{
    /// <summary>
    /// **O que o `InteractiveDuel` pergunta a um cérebro de NPC.**
    ///
    /// Até 09/12/2026 havia UM cérebro, o `NpcBrain`, e o host o chamava direto.
    /// Ele tem cinco mil linhas e regras de tudo o que os decks publicados já
    /// pediram — ritual, fusão, Toon, o Labirinto, a Umi —, e o deck de Sincro
    /// do Yusei não precisa de nada disso: precisa de uma coisa que o `NpcBrain`
    /// nunca soube fazer, que é PLANEJAR uma Invocação-Sincro (que Tuner invocar,
    /// que materiais somam o Nível, quem reviver para fechar a conta).
    ///
    /// Esta interface é o contrato do lado do host. Quem a implementa decide;
    /// quem a chama não sabe qual cérebro está do outro lado. É ela que deixa um
    /// cérebro novo nascer AO LADO do antigo em vez de dentro dele.
    ///
    /// Qual cérebro joga é decisão do DECK (`#cerebro` no `.ydk`, `npcCerebro`
    /// no `/start`) — ver <see cref="Cerebros"/>.
    /// </summary>
    public interface ICerebroNpc
    {
        /// <summary>A corrente anterior resolveu: esquece o "já encadeei".</summary>
        void ResetCadeia();

        /// <summary>Main Phase (SELECT_IDLECMD).</summary>
        NpcBrain.Play Decide(InteractiveDuel.Question q, int me);

        /// <summary>SELECT_CARD / SELECT_TRIBUTE: os índices escolhidos.</summary>
        List<int> DecideSelect(InteractiveDuel.Question q, int me);

        /// <summary>
        /// SELECT_UNSELECT_CARD (o seletor incremental): o ÍNDICE da carta a
        /// escolher agora, ou −1 para encerrar. É por aqui que o motor pede os
        /// materiais de uma Sincro — uma carta por vez.
        /// </summary>
        int DecideUnselect(InteractiveDuel.Question q, int me);

        /// <summary>Battle Phase (SELECT_BATTLECMD).</summary>
        NpcBrain.BattlePlay DecideBattle(InteractiveDuel.Question q, int me);

        /// <summary>Janela de corrente: índice a ativar, ou −1.</summary>
        int DecideChain(InteractiveDuel.Question q, int me);

        /// <summary>O motivo da última ativação em corrente (vai para o log e a tela).</summary>
        string PorqueDaCadeia { get; }

        int DecidePosicao(uint code, byte mask, int me);
        /// <summary>Aceita o efeito opcional (o `yesno` do motor)? Ver `NpcBrain.DecideSimNao`.</summary>
        (bool sim, string porque) DecideSimNao(uint askCode, int me);
        int DecideOption(InteractiveDuel.Question q, int me);
        int DecideNumber(InteractiveDuel.Question q, int me);
        int DecideAttribute(InteractiveDuel.Question q, int me);
        /// <summary>Declarar o nome de uma carta (MSG_ANNOUNCE_CARD): devolve o CÓDIGO.</summary>
        uint DecideCard(InteractiveDuel.Question q, int me);
    }

    /// <summary>
    /// **Qual cérebro joga por um deck.** O nome vem do `.ydk` do adversário
    /// (`#cerebro sincro`), passa pelo `/start` como `npcCerebro` e é resolvido
    /// AQUI, num lugar só.
    ///
    /// Valor desconhecido — inclusive o de um cliente mais novo falando com um
    /// motor mais velho — cai no padrão. Errar para o padrão é o erro barato: o
    /// NPC joga como sempre jogou, em vez de o duelo não abrir.
    /// </summary>
    public static class Cerebros
    {
        public const string PADRAO = "";
        public const string SINCRO = "sincro";
        /// <summary>O `CerebroMajestic`: o de Sincro mais o plano do Majestic Star
        /// Dragon (a Sincro de três materiais com nome — ver o arquivo dele).</summary>
        public const string MAJESTIC = "majestic";
        /// <summary>O `CerebroDarklord`: o deck Fallen Angel do Bakura (roubar, o
        /// Zerato, as Darklord reanimadas).</summary>
        public const string DARKLORD = "darklord";

        public static string Normalizar(string nome)
        {
            string n = (nome ?? "").Trim().ToLowerInvariant();
            return n == SINCRO || n == MAJESTIC || n == DARKLORD ? n : PADRAO;
        }
    }
}

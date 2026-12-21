using System;
using System.Collections.Generic;
using System.Linq;

namespace DuelServer
{
    /// <summary>
    /// **A TORRE não se gasta** (21/12/2026). O relato do dono: *"ele tem o hábito
    /// de estar com o game sob controle, e entregar a vitória. Geralmente o NPC tem
    /// um monstro 'tower' que não sai do campo fácil (o Bakura com o The Duke of
    /// Demise, o Pegasus com os monstros ilusão e o Thousand-Eyes). Ele pega esses
    /// monstros e usa como custo pra algo (invocação tributo, ritual...)"*.
    ///
    /// O cérebro media o preço de um corpo pelo número que ele faz na batalha
    /// (`ValorDoMeuCorpo`), e o seletor de material pegava a PRIMEIRA carta
    /// oferecida (`DecideUnselect`). Nenhum dos dois sabia que um corpo que o
    /// oponente não consegue tirar é a condição de vitória do duelo.
    ///
    /// O que é torre, nas palavras dele: *"monstros que a defesa supera o ATK dos
    /// monstros do oponente (o Pegasus lê campo e mão, então ele TEM que saber),
    /// além de monstros que não morrem em batalha ou por efeito"*. As duas metades
    /// estão em <see cref="EhTorre"/>; a da DEF sai sozinha com `--sem torre-def`.
    ///
    /// A torre só é gasta se o golpe GANHA o duelo naquele turno
    /// (<see cref="MataNesteTurno"/>). Sai com `--treino ... --sem torre`.
    ///
    /// **Medida** em 1000 duelos (`--leitura`, contra o boneco do `--treino`):
    /// Pegasus (Restrição do Milênio) 752 vitórias contra 749 sem a regra, Bakura
    /// (Destiny Board) 874 contra 878 — empate, dentro do ruído (~10 em 1000). O
    /// boneco não remove nada, então o ganho que o relato descreve (a torre que o
    /// jogador NÃO consegue tirar) não aparece nele; a medida prova que a regra não
    /// piora o NPC. O que piorava saiu: o Thousand-Eyes Restrict (ver
    /// `DatabaseManager.TorrePorEfeito`, −60 vitórias), o Millennium-Eyes Restrict
    /// 0/0 e o muro de DEF em posição de ATAQUE.
    /// </summary>
    public sealed partial class NpcBrain
    {
        /// <summary>
        /// O preço de uma torre como custo: maior que qualquer corpo que exista,
        /// para ela ir para o FIM de toda fila de sacrifício e reprovar toda conta de
        /// "o que entra vale mais do que o que sai". Soma-se ao valor dela, para a
        /// ordem ENTRE duas torres continuar a de sempre.
        /// </summary>
        const int PRECO_DA_TORRE = 100_000;

        /// <summary>A Main Phase desta pergunta ainda tem batalha (é o MP1).</summary>
        bool _podeAtacarAgora;

        /// <summary>
        /// O maior ATK que o oponente tem para atacar, no campo e na MÃO (a leitura:
        /// o NPC vê a mão dele de propósito). O virado que eu não sei o que é conta
        /// 1500, como na `VarrerCompensa`. `null` quando ele não tem monstro nenhum
        /// em lugar nenhum — aí a DEF não prova nada, e chamar tudo de torre
        /// deixaria o NPC parado diante de um campo vazio.
        /// </summary>
        int? MaiorAtkDoOponente(int foe)
        {
            int? maior = null;
            foreach (var m in _todoFieldPosOf(foe))
            {
                int atk;
                if (m.code == 0) atk = 1500;
                else if (!_cards.Stats(m.code).IsMonster) continue;
                else atk = EmCampo(m.code, foe, m.seq).atk;
                maior = Math.Max(maior ?? 0, atk);
            }
            foreach (var c in _handOf(foe))
            {
                var st = _cards.Stats(c);
                if (st.IsMonster) maior = Math.Max(maior ?? 0, st.AtkValue);
            }
            return maior;
        }

        /// <summary>
        /// **Este monstro MEU, nesta zona, é uma torre?** Pelo efeito dele (não morre
        /// em batalha ou por efeito, ou trava o ataque do outro lado —
        /// `DatabaseManager.TorrePorEfeito`) ou, EM DEFESA, pela DEF de agora acima do
        /// maior ATK do oponente, campo e mão. O corpo que some hoje (roubado,
        /// condenado) nunca é torre: ele vai embora de qualquer jeito.
        ///
        /// A DEF só conta em defesa: em ataque é o ATK que apanha, e a DEF não segura
        /// nada. Sem esse corte, diante de uma mão fraca dele quase todo corpo virava
        /// torre e o NPC parava de tributar (Pegasus: 749 → 627 vitórias em 1000).
        /// </summary>
        bool EhTorre(int me, uint code, int seq)
        {
            if (!Ligado("torre") || code == 0 || seq < 0) return false;
            if (!_cards.Stats(code).IsMonster || SomeHoje(me, seq)) return false;
            if (_cards.TorrePorEfeito(code)) return true;
            if (!Ligado("torre-def")) return false;
            var aqui = _todoFieldPosOf(me).FirstOrDefault(m => m.seq == seq && m.code == code);
            if (aqui.code == 0 || (aqui.pos & (POS_DEFESA | POS_DEFESA_VIRADA)) == 0) return false;
            int? maior = MaiorAtkDoOponente(1 - me);
            return maior.HasValue && EmCampo(code, me, seq).def > maior.Value;
        }

        /// <summary>As minhas torres em campo agora (para o log e para as regras).</summary>
        List<(uint code, int pos, int seq)> MinhasTorres(int me) =>
            _todoFieldPosOf(me).Where(m => EhTorre(me, m.code, m.seq)).ToList();

        /// <summary>
        /// **O golpe que justifica gastar a torre**: ainda há batalha neste turno, o
        /// oponente não tem monstro nenhum em campo para bloquear, e o que fica de pé
        /// em ataque mais o que entra soma os LP dele. Na dúvida (há quem bloqueie),
        /// não é letal: a torre fica.
        /// </summary>
        bool MataNesteTurno(int me, int atkQueEntra, IEnumerable<int> seqsQueSaem)
        {
            if (!_podeAtacarAgora) return false;
            int foe = 1 - me;
            if (_todoFieldPosOf(foe).Any(m => m.code == 0 || _cards.Stats(m.code).IsMonster)) return false;
            var saem = seqsQueSaem.ToHashSet();
            int dano = atkQueEntra;
            foreach (var m in AbertosDe(me))
                if (!saem.Contains(m.seq) && (m.pos & POS_ATAQUE) != 0 && !_corpoCondenado(me, m.seq))
                    dano += AtkEmCampo(m.code, me, m.seq);
            return dano >= _lpOf(foe);
        }

        /// <summary>
        /// **Este ritual só fecha com a torre?** Os níveis que pago sem ela — os
        /// monstros da mão (menos o próprio corpo do ritual) e os do campo que não são
        /// torre — não alcançam o nível de nenhum corpo de ritual que esta magia
        /// invoca e que está na mão. Aproxima o "igual" pelo "pelo menos", que é o
        /// lado seguro: na dúvida, a magia fica na mão.
        /// </summary>
        bool RitualGastaTorre(int me, uint magia)
        {
            var torres = MinhasTorres(me);
            if (torres.Count == 0) return false;
            var nomeados = _cards.RitualInvoca(magia);
            var mao = _handOf(me);
            var corpos = mao.Where(c =>
            {
                var st = _cards.Stats(c);
                return st.IsMonster && (st.Type & TYPE_RITUAL) != 0 && (nomeados.Count == 0 || nomeados.Contains(c));
            }).Distinct().ToList();
            if (corpos.Count == 0) return false;

            int doCampoSemTorre = _todoFieldPosOf(me)
                .Where(m => _cards.Stats(m.code).IsMonster && !EhTorre(me, m.code, m.seq))
                .Sum(m => _cards.Stats(m.code).Level);
            foreach (var corpo in corpos)
            {
                bool pulou = false;
                int daMao = 0;
                foreach (var c in mao)
                {
                    if (c == corpo && !pulou) { pulou = true; continue; }
                    var st = _cards.Stats(c);
                    if (st.IsMonster) daMao += st.Level;
                }
                if (daMao + doCampoSemTorre >= _cards.Stats(corpo).Level) return false;
            }
            return true;
        }

        /// <summary>Esta opção do seletor é uma torre MINHA em campo?</summary>
        bool EhMinhaTorre(InteractiveDuel.Sel c, int me) =>
            c.location == MZONE && c.controller == me && EhTorre(me, c.code, c.sequence);
    }
}

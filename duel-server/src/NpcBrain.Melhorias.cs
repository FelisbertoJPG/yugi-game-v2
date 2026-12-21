using System;
using System.Collections.Generic;
using System.Linq;

namespace DuelServer
{
    /// <summary>
    /// **As jogadas que saíram do `--treino` de TODOS os decks de NPC** (17/12/2026).
    ///
    /// O dono pediu para passar ao cérebro comum as duas jogadas que o Darklord
    /// aprendeu (virar o Brain Jacker, gastar o monstro roubado antes de devolvê-lo)
    /// "e já dar uma melhorada no mesmo". Medir os 15 decks mostrou onde: o NPC
    /// BAIXAVA o monstro que ganharia a batalha com o equipamento que estava na mão,
    /// virava a Harpie Lady que ligaria a Elegant Egotist, e deixava o corpo da
    /// Instant Fusion morrer na End Phase sem servir de tributo.
    ///
    /// Cada regra tem nome em <see cref="Desligado"/>, e sai com
    /// `--treino deck.ydk --sem nome` — é assim que se sabe o que ela rende.
    /// </summary>
    public sealed partial class NpcBrain
    {
        /// <summary>Só para o arnês: desliga uma regra pelo nome.</summary>
        internal static readonly HashSet<string> Desligado = new();
        static bool Ligado(string regra) => !Desligado.Contains(regra);

        // ------------------------------------------------ o reforço que está na mão

        /// <summary>
        /// Quanto de ATK este monstro teria com TUDO o que está na minha mão:
        /// equipamentos que servem nele, reforço permanente e magia de campo.
        /// </summary>
        int ReforcoTotalNaMao(uint alvo, int me)
        {
            var st = _cards.Stats(alvo);
            if (!st.IsMonster) return 0;
            int soma = 0, campo = 0;
            foreach (var c in _handOf(me))
            {
                if (EQUIPAMENTOS.TryGetValue(c, out var e) && e.Bonus > 0 && EquipServe(e, st)) soma += e.Bonus;
                else if (c == INSECT_ARMOR_LASER && (st.Race & R_INSECT) != 0) soma += 700;
                else if ((_cards.Stats(c).Type & TYPE_CAMPO) != 0) campo = Math.Max(campo, _cards.CampoDe(c).Para(st));
                else if (Perfil(c).ReforcoMeuCampo) soma += _cards.ReforcoDeAtk(c);
            }
            return soma + campo;
        }

        int AtkComAMao(Cand c, int me) =>
            c.St.AtkValue + (Ligado("reforco") ? ReforcoTotalNaMao(c.Act.code, me) : 0);

        // ------------------------------------------------ a sonda: o virado diante de campo cheio

        /// <summary>
        /// **Bater no virado quando o campo é meu** (`sonda`, 21/12/2026). O relato:
        /// *"npc tá com muito medo de atacar os alvos face-down. E isso que é um Petit
        /// Dragon [...] um campo com 5 monstros e um face-down do meu lado amedrontar o
        /// npc é foda"*.
        ///
        /// A aposta de DEF do virado (`ApostaDeDefesa`: 2000 para um set sem tributo) é
        /// a conta certa para UM atacante, e é só metade da conta. Bater num monstro em
        /// DEFESA não custa o atacante: no pior caso custa a diferença em LP. E o que se
        /// ganha é a carta virada para cima — dali em diante cada atacante decide pela
        /// DEF real. Com mais atacantes do que monstros do outro lado, quem sonda abre o
        /// caminho dos outros; os dinossauros de 1600 do Rex nunca batiam num Petit
        /// Dragon de 700 porque, um por um, nenhum passava da aposta.
        ///
        /// A medição, e as três condições têm de valer juntas:
        ///   1. **o campo é meu**: mais atacantes do que monstros dele, virados inclusive;
        ///   2. **o pior caso é pequeno**: a aposta menos o meu ATK não passa de
        ///      <see cref="DANO_MAXIMO_DA_SONDA"/> (e o ATK passa do piso das cegas);
        ///   3. **o LP aguenta**: depois do pior caso sobra mais que
        ///      <see cref="LP_MINIMO_DEPOIS_DA_SONDA"/>.
        /// Quem sonda é o de MAIOR ATK: mais chance de destruir, menos dano se não der.
        ///
        /// Só o virado DESCONHECIDO entra (código 0 em `MonstrosDele`): o NPC avançado
        /// lê a carta pela DEF real e decide pela conta de sempre. Um contra um continua
        /// recusando (`--test-cegas`, o Battle Ox diante da Mystical Elf virada).
        /// </summary>
        const int DANO_MAXIMO_DA_SONDA = 1000;
        const int LP_MINIMO_DEPOIS_DA_SONDA = 1000;

        BattlePlay? SondaDoVirado(InteractiveDuel.Question q, List<(uint code, int valor)> doOponente, int me)
        {
            if (!Ligado("sonda")) return null;
            var virados = doOponente.Where(m => m.code == 0u).ToList();
            if (virados.Count == 0) return null;
            if (q.attackers.Count <= doOponente.Count) return null;

            var sonda = q.attackers.OrderByDescending(a => AtkEmCampo(a.code, me, a.sequence)).First();
            int atk = AtkEmCampo(sonda.code, me, sonda.sequence);
            int aposta = virados.Min(m => m.valor);
            int dano = Math.Max(0, aposta - atk);
            if (atk < PISO_ATAQUE_AS_CEGAS || dano > DANO_MAXIMO_DA_SONDA) return null;
            if (_lpOf(me) - dano <= LP_MINIMO_DEPOIS_DA_SONDA) return null;

            // O alvo é escolhido na pergunta seguinte: com a marca do atacante, a carta
            // virada (que vale 0 ali) é a vencível que sobra quando nenhuma de face para
            // cima cabe no meu ATK.
            _atacanteAtk = atk;
            return new BattlePlay(true, sonda.index,
                $"{q.attackers.Count} atacantes contra {doOponente.Count} monstro(s) dele — sondo a carta " +
                $"virada com o maior ({sonda.code}, ATK {atk}): no pior caso (DEF {aposta}) levo {dano} " +
                "de dano e ela fica de face para cima para os outros");
        }

        // ------------------------------------------------ quem some no fim do turno

        /// <summary>O corpo não chega ao turno dele: roubado, condenado (Instant
        /// Fusion) ou o que morre na End Phase (Swing of Memories).</summary>
        bool SomeHoje(int me, int seq) =>
            _voltaAoDono(me, seq) || _corpoCondenado(me, seq) || _morreNoFim(me, seq);

        bool TenhoQuemSome(int me) => AbertosDe(me).Any(m => SomeHoje(me, m.seq));

        /// <summary>
        /// Main Phase 2: o corpo que vai embora paga alguma coisa antes. O tributo é da
        /// regra 6 (ele custa zero na conta dela); aqui são as cartas que cobram um
        /// monstro do campo e devolvem carta.
        /// </summary>
        Play? GastaQuemSome(InteractiveDuel.Question q, int me)
        {
            if (!Ligado("gasta") || q.canBattle) return null;
            var some = AbertosDe(me).FirstOrDefault(m => SomeHoje(me, m.seq));
            if (some.code == 0) return null;
            var a = q.activatable.FirstOrDefault(x => Perfil(x.code).Compra
                && (Perfil(x.code).CustoPodeVirDoCampo || _cards.CustaCorpoMeu(x.code)));
            if (a.code == 0) return null;
            _pagaComZona = some.seq;
            return new Play("activate", a.index,
                $"{a.code}: paga com o {some.code}, que ia embora hoje de qualquer jeito");
        }

        /// <summary>O corpo que pagaria ainda tem batalha pela frente (ou é o que segura o turno dele).</summary>
        bool GuardaOCorpo(InteractiveDuel.Question q, int me, int foe)
        {
            var meus = AbertosDe(me);
            if (meus.Count == 0) return false;
            var barato = meus.OrderBy(m => ValorDoMeuCorpo(me, m.code, m.seq)).First();
            if (_corpoCondenado(me, barato.seq)) return false;
            int atk = AtkEmCampo(barato.code, me, barato.seq);
            var dele = MonstrosDele(foe);
            if (q.canBattle && (barato.pos & POS_ATAQUE) != 0 && (dele.Count == 0 || dele.Any(d => d.valor < atk))) return true;
            // Sozinho e segurando o campo dele: duas cartas não pagam o campo aberto.
            return !SomeHoje(me, barato.seq) && meus.Count == 1
                   && ValorNaBatalha(barato.code, barato.pos, me, barato.seq) >= MaiorAtkEmCampo(foe) && dele.Count > 0;
        }

        /// <summary>A zona do corpo que deve pagar o próximo custo (−1 = a conta de sempre).</summary>
        int _pagaComZona = -1;

        /// <summary>
        /// O roubado que bate MAIS que a grande que ele pagaria: ele ataca primeiro, e a
        /// invocação fica para a Main Phase 2.
        /// </summary>
        bool EsperaABatalha(InteractiveDuel.Question q, int me, int foe, Play plano, List<Cand> altas)
        {
            if (!Ligado("espera") || !q.canBattle) return false;
            var paga = AbertosDe(me).Where(m => (_voltaAoDono(me, m.seq) || _morreNoFim(me, m.seq))
                                                && (m.pos & POS_ATAQUE) != 0)
                                    .Select(m => AtkEmCampo(m.code, me, m.seq)).DefaultIfEmpty(-1).Max();
            if (paga < 0) return false;
            var dele = MonstrosDele(foe);
            if (dele.Count > 0 && dele.All(d => d.valor >= paga)) return false;
            int entra = plano.Action == "summon"
                ? altas.Where(c => c.Act.index == plano.Index).Select(c => c.St.AtkValue).FirstOrDefault() : -1;
            return paga >= entra;
        }

        // ------------------------------------------------ virar

        /// <summary>
        /// VIRAR para usar o efeito. O Brain Jacker só rouba assim: atacado, ele morre na
        /// batalha e o efeito não acontece. Quem DESTRÓI ao ser virado abre o caminho do
        /// ataque deste turno.
        /// </summary>
        Play? ViraParaUsar(InteractiveDuel.Question q, int me, int foe)
        {
            if (!Ligado("vira") || q.repositionable.Count == 0) return null;
            bool temAberto = AbertosDe(foe).Count > 0;
            foreach (var a in q.repositionable)
            {
                if (a.location != MZONE) continue;
                var m = _todoFieldPosOf(me).FirstOrDefault(x => x.seq == a.sequence);
                if (m.code != a.code || (m.pos & (POS_ATAQUE | POS_DEFESA)) != 0) continue;
                switch (_cards.AoVirar(a.code))
                {
                    case DatabaseManager.EfeitoDeVirar.Rouba when temAberto:
                        return new Play("reposition", a.index,
                            $"vira o {a.code}: ele toma o {MelhorAbertoDele(foe).code} — atacado, ele morreria sem roubar");
                    case DatabaseManager.EfeitoDeVirar.Destroi when temAberto:
                        return new Play("reposition", a.index,
                            $"vira o {a.code}: destroi o {MelhorAbertoDele(foe).code} e abre o caminho do ataque");
                }
            }
            return null;
        }

        /// <summary>
        /// Quem rouba ou destrói ao ser virado não desvira só para bater: sem alvo do
        /// outro lado o efeito se perde (o Brain Jacker de 200 gastava o roubo por 200 de dano).
        /// </summary>
        bool GuardaOVirado(InteractiveDuel.Act a, int me) =>
            Ligado("guardavirado")
            && _cards.AoVirar(a.code) is DatabaseManager.EfeitoDeVirar.Rouba or DatabaseManager.EfeitoDeVirar.Destroi
            && _todoFieldPosOf(me).Any(m => m.seq == a.sequence && (m.pos & (POS_ATAQUE | POS_DEFESA)) == 0);

        /// <summary>Um monstro cujo valor está em ser VIRADO não entra com a face para cima.</summary>
        bool SoValeVirado(uint code) =>
            Ligado("setavirar") && _cards.AoVirar(code) != DatabaseManager.EfeitoDeVirar.Nada
            && _cards.Stats(code).AtkValue < 1500;

        // ------------------------------------------------ a magia que pede um nome em campo

        /// <summary>
        /// A magia da mão que só liga com um monstro de NOME certo aberto em campo (a
        /// Elegant Egotist pede a Harpie Lady): invoco esse monstro de pé. Baixado
        /// virado ele não conta, e a carta morre na mão.
        /// </summary>
        Play? InvocaQuemLiga(InteractiveDuel.Question q, int me, int foe)
        {
            if (!Ligado("liga") || q.summonable.Count == 0) return null;
            foreach (var magia in _handOf(me).Distinct())
            {
                if (!_cards.Stats(magia).IsSpell) continue;
                var nomes = _cards.NomesPedidosEmCampo(magia);
                if (nomes.Count == 0 || AbertosDe(me).Any(m => nomes.Contains(_cards.NomeComo(m.code)))) continue;
                var p = Perfil(magia);
                bool rende = p.InvocaEspecial || (p.DestroiMonstro && QtdMonstros(foe) > 0)
                             || (p.DestroiSt && _stCountOf(foe) > 0);
                if (!rende) continue;
                var quem = q.summonable.Where(a => _cards.Stats(a.code).Level <= 4 && nomes.Contains(_cards.NomeComo(a.code)))
                                       .OrderByDescending(a => _cards.Stats(a.code).AtkValue).FirstOrDefault();
                if (quem.code == 0) continue;
                return new Play("summon", quem.index,
                    $"{quem.code} de pe': a {magia} da minha mao pede esse nome com a face para cima");
            }
            return null;
        }

        // ------------------------------------------------ posição e batalha

        /// <summary>No fim do turno: quem está de pé e perde para o campo dele deita.</summary>
        Play? DeitaNoFim(InteractiveDuel.Question q, int me, int foe)
        {
            if (!Ligado("deita") || q.repositionable.Count == 0) return null;
            int ameaca = MaiorAtkEmCampo(foe);
            var alvo = AbertosDe(me)
                .Where(m => (m.pos & POS_ATAQUE) != 0 && !SomeHoje(me, m.seq) && !_cards.CresceACadaAtaque(m.code)
                            && AtkEmCampo(m.code, me, m.seq) <= ameaca)
                .OrderByDescending(m => EmCampo(m.code, me, m.seq).def).FirstOrDefault();
            if (alvo.code == 0) return null;
            var a = q.repositionable.FirstOrDefault(x => x.location == MZONE && x.sequence == alvo.seq);
            if (a.code == 0) return null;
            return new Play("reposition", a.index,
                $"deita {alvo.code}: {AtkEmCampo(alvo.code, me, alvo.seq)} de ATK perde para {ameaca} no turno dele");
        }

        /// <summary>Ainda há o que fazer depois da batalha?</summary>
        bool ValeMain2(int me, int foe)
        {
            if (!Ligado("mp2")) return false;
            if (TenhoQuemSome(me)) return true;
            int ameaca = MaiorAtkEmCampo(foe);
            return Ligado("deita") && AbertosDe(me).Any(m => (m.pos & POS_ATAQUE) != 0
                                                             && AtkEmCampo(m.code, me, m.seq) <= ameaca);
        }

        BattlePlay FimDaBatalha(InteractiveDuel.Question q, int me, string porque) =>
            q.canMain2 && ValeMain2(me, 1 - me)
                ? new BattlePlay(false, 0, porque + " — vai para a Main Phase 2", main2: true)
                : new BattlePlay(false, 0, porque);

        // ------------------------------------------------ o que eu baixo, e o que eu trago

        /// <summary>
        /// QUEM BAIXAR quando nada segura: se a maior DEF da mão também cai, vai o que
        /// menos faz falta (ou quem rende ao cair), e o bom fica para quando vier o
        /// equipamento ou o tributo.
        /// </summary>
        Cand DefensorQueSeBaixa(List<Cand> setaveis, int ameaca, int me)
        {
            var maior = setaveis.OrderByDescending(c => c.St.DefValue).FirstOrDefault();
            if (!Ligado("chump") || !maior.Ok || maior.St.DefValue >= ameaca || setaveis.Count < 2) return maior;
            int Falta(Cand c) =>
                _cards.AoVirar(c.Act.code) != DatabaseManager.EfeitoDeVirar.Nada ? -2
                : Perfil(c.Act.code).Busca ? -1
                : Math.Max(c.St.AtkValue, c.St.DefValue);
            return setaveis.OrderBy(Falta).First();
        }

        /// <summary>
        /// O corpo da Instant/Ready Fusion não ataca e some hoje: ele serve de TRIBUTO (uma
        /// grande na mão e tributo faltando), ou para encher o cemitério de quem vai reanimar.
        /// A segunda fusão no mesmo turno eram 1000 LP e uma carta por nada.
        /// </summary>
        bool CorpoCondenadoServe(InteractiveDuel.Question q, int me)
        {
            if (!Ligado("fusaoseca")) return true;
            var mao = _handOf(me).Where(c => _cards.Stats(c).IsMonster).Select(c => _cards.Stats(c)).ToList();
            bool normalLivre = q.summonable.Count > 0 || q.settable.Count > 0 || mao.All(s => s.Level >= 5);
            var tributos = mao.Where(s => s.Level >= 5).Select(s => TributosPara(s.Level)).ToList();
            if (normalLivre && tributos.Count > 0 && _todoFieldPosOf(me).Count(m => SomeHoje(me, m.seq)) < tributos.Min())
                return true;
            bool reanima = _handOf(me).Concat(_setStOf(me)).Any(c => Perfil(c).ReanimaDoCemiterio);
            int melhor = (_cemiterioDe?.Invoke(me) ?? Array.Empty<uint>()).Where(c => _cards.Stats(c).IsMonster)
                .Select(c => _cards.Stats(c).AtkValue).DefaultIfEmpty(0).Max();
            return reanima && melhor < 1900;
        }

        /// <summary>
        /// Baixar uma grande cuja DEF não segura o campo dele é entregá-la: com uma pequena
        /// para pôr no lugar, a grande espera a vez de atacar.
        /// </summary>
        bool GrandeQueMorreBaixada(Cand c, List<Cand> setaveis, int ameaca) =>
            Ligado("altamorta") && c.St.DefValue < ameaca && setaveis.Any(s => s.St.Level <= 4);
    }
}

// OS CHEFES DE DADOS da Mesa do Mestre: os golpes próprios de cada um, no lugar dos do Tipo
// e do Atributo dele. Puro como o resto das regras: sem DOM, sem Math.random, sem relógio.
//
// A ideia (o dono, 19/12/2026): não é para passar sem estratégia, itens e recursos. Por isso
// todo golpe forte do chefe AVISA antes, e tem uma resposta certa:
//  - a COURAÇA: cada placa tira 1 de todo ataque. Só magia quebra placa (ou o chifre cravado);
//  - o GOLPE DO REI: leva um turno erguendo o chifre. Quem está com escudo quando ele cai leva
//    muito menos, e o chifre crava: ele perde a vez e uma placa. Quem não está, quase morre;
//  - a FÚRIA: na metade da vida ele se livra do que tinha de ruim, refaz placas e ganha 1 dado.
import { dadosDe } from './batalha.js';

export const PLACAS_MAX = 3;
// 1 dado a mais na Fúria, e outro se quem chegou é de nível 7 ou mais (o Ultra Raro)
const mais = (l) => (l.furia ? 1 : 0) + (l.bruto ? 1 : 0);
const ds = (n) => `${n} dado${n > 1 ? 's' : ''}`;

export const CHEFES = {
  hercules: {
    carta: 52584282, titulo: 'Rei da Clareira',
    // cresce com quem chega (o nível, e cada dado de ataque a mais): um Game Master raro não passa por cima
    vida: (heroi) => 22 + heroi.nv * 4 + (dadosDe(heroi.atk) - 1) * 24,
    ataque: 2, defesa: 2, placas: PLACAS_MAX,
    golpes: {
      atacar: { nome: 'Chifrada', ic: 'atacante', dados: (l) => 1 + mais(l), bonus: 2,
        faz: (l) => `Ataca com ${ds(1 + mais(l))} e soma 2. O seu escudo segura primeiro.`,
        joga: (j) => { j.de.flat = 2; j.golpe(1 + mais(j.de)); } },
      hab: { nome: 'Enxame Real', ic: 'sorte', dados: (l) => 3 + mais(l),
        faz: (l) => `Rola ${3 + mais(l)} dados e soma só os pares. Pode errar tudo, pode doer muito. O escudo segura.`,
        joga: (j) => j.golpe(3 + mais(j.de), { pares: true }) },
      magia: { nome: 'Muro de pedra', ic: 'terra', dados: (l) => 1 + mais(l),
        faz: (l) => `${ds(1 + mais(l))} de dano que passa pelo seu escudo, e o mesmo valor vira escudo dele.`,
        joga: (j) => { const p = j.golpe(1 + mais(j.de), { magia: true }); j.de.escudo += p.dano; j.nota(`escudo de ${p.dano}`); } },
      defender: { nome: 'Casca nova', ic: 'tanque', dados: () => 1,
        faz: () => 'Rola 1 dado de escudo e refaz uma placa da couraça.',
        joga: (j) => { j.escudo(1); if (j.de.placas < PLACAS_MAX) { j.de.placas++; j.nota('refez uma placa'); } } },
      ergue: { nome: 'Ergue o chifre', ic: 'atacante', dados: () => 0,
        faz: () => 'Neste turno ele não bate: toma impulso. No próximo vem o Golpe do Rei.',
        joga: (j) => j.nota('o Golpe do Rei vem no próximo turno') },
      rei: { nome: 'Golpe do Rei', ic: 'atacante', dados: (l) => 4 + mais(l),
        faz: (l) => `${4 + mais(l)} dados. Com escudo de pé, só ${2 + mais(l)}, e o chifre crava: ele perde a vez. Defenda-se.`,
        joga: (j) => {
          if (j.em.escudo <= 0) { j.golpe(4 + mais(j.de)); return; }
          j.golpe(2 + mais(j.de));
          j.de.atordoado = true; j.nota('o chifre cravou no escudo, e ele perde a próxima vez');
          if (j.de.placas > 0) { j.de.placas--; j.nota('uma placa quebrou'); }
        } },
    },
    // A cada quatro vezes ele ergue o chifre, e na seguinte vem o Golpe do Rei. O resto é sorteio.
    plano(l, antes, sorte) {
      if (antes === 'ergue') return 'rei';
      l.conta = antes === 'rei' ? 1 : (l.conta ?? 0) + 1;
      if (l.conta > 3) return 'ergue';
      const pode = [['atacar', 4]];
      if (!l.recarga) pode.push(['hab', 3.5]);
      if (l.energia + 1 >= 2 && antes !== 'magia') pode.push(['magia', 2.5]);
      if (l.placas < PLACAS_MAX && antes !== 'defender') pode.push(['defender', l.placas ? 1 : 2]);
      let x = sorte() * pode.reduce((s, [, p]) => s + p, 0);
      return (pode.find(([, p]) => (x -= p) < 0) ?? pode[0])[0];
    },
    recarga: 2,
  },
};
export const golpeDoChefe = (l, tipo) => (l?.chefe ? CHEFES[l.chefe]?.golpes[tipo] ?? null : null);

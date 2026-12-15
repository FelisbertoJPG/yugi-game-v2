// OS VALORES DA LUTA da Mesa do Mestre, num lugar só (MESA-ONLINE.md §2.3).
//
// Este módulo e o `luta.js` são a FONTE das regras: a Edge Function `mesa-luta`,
// os testes em Node, o protótipo (`tools/prototipo-mesa.html`) e o mapa da batalha
// (`tools/mapa-batalha.html`) rodam o mesmo código. O protótipo e o mapa abrem por
// file://, onde o navegador não importa módulo de outro arquivo: eles leem
// `tools/prototipo-mesa-batalha.js`, que é GERADO daqui por
// `node tools/mesa-classico.mjs` (nunca editado à mão).
//
// Puro: sem DOM, sem Math.random, sem relógio.
//
// Decidido pelo dono em 14/12/2026:
//  - a vida é 5 por nível, igual para quem joga e para o monstro (nível 4 = 20);
//  - o ATK diz quantos dados de dano (menos de 2000: 1; 2000: 2; 3000: 3), a DEF diz
//    quantos de escudo, na mesma régua; vale o que sair no dado, sem soma nenhuma;
//  - o Tipo e o Atributo dão as habilidades, e os dois têm círculo de vantagem;
//  - quem joga não escolhe o monstro: ele sai num sorteio com raridade, e quanto
//    maior o nível, mais raro.

export const dadosDe = (valor) => (valor >= 3000 ? 3 : valor >= 2000 ? 2 : 1);
export const recargaDe = (nv) => (nv <= 2 ? 2 : nv <= 4 ? 3 : 4);
export const ENERGIA_MAX = 3;
export const CUSTO_DA_MAGIA = 2;
// Vantagem e fraqueza não mexem nos dados (regra do dono, 14/12/2026): cada vantagem
// soma 2 no total, cada fraqueza tira 2, e um golpe nunca dá menos de 1.
export const MAIS_DA_VANTAGEM = 2;

/**
 * Os números que o BANCO também usa (a vida por nível, a cura da poção, o sorteio
 * do Game Master). Online, a verdade deles é `conteudo/mesa`: o banco lê de lá, e
 * a luta recebe o `cfg` retratado no começo (§10.8). Esta cópia existe só para o
 * protótipo, que abre offline, e para os testes. `npm run mesa:check` compara as
 * duas e AVISA quando divergem: é o jeito de saber que o protótipo está
 * balanceando com outros números que os do jogo.
 *
 * As raridades: nível 1 e 2 não saem (com 5 e 10 de vida, não passariam da
 * primeira luta), nem o UR sem ATK (2000 ou mais). As cores são as da revelação
 * de booster do jogo (dourado no UR, lilás no SR).
 */
export const CFG_DO_PROTOTIPO = Object.freeze({
  vida_por_nivel: 5,
  pocao_cura: 8,
  raridades: [
    { cod: 'UR', nome: 'Ultra Rara', chance: 4, cor: '#e8c46a', nv_min: 7, nv_max: 12, atk_min: 2000 },
    { cod: 'SR', nome: 'Super Rara', chance: 16, cor: '#cbb7ff', nv_min: 5, nv_max: 6, atk_min: 0 },
    { cod: 'R', nome: 'Rara', chance: 35, cor: '#86b9e4', nv_min: 4, nv_max: 4, atk_min: 0 },
    { cod: 'N', nome: 'Normal', chance: 45, cor: '#c3c7cb', nv_min: 3, nv_max: 3, atk_min: 0 },
  ],
});

/** A vida cheia de um nível, pelo `cfg` (o de `conteudo/mesa`, online). */
export const vida = (nv, cfg) => nv * cfg.vida_por_nivel;
/** O monstro `m` ({nv, atk}) serve para a raridade `r`? A mesma conta do banco (`mesa_comecar`). */
// (`atk_min` 0 não confere o ATK: o "?" do formato é -2, e ele serve como sempre serviu.)
export const serveRaridade = (r, m) => m.nv >= r.nv_min && m.nv <= r.nv_max && (!r.atk_min || m.atk >= r.atk_min);

export const ATRIBUTOS = {
  FIRE: { nome: 'Fogo', vence: ['WIND'], magia: 'Queimadura', faz: 'Dano, e metade dele de novo no próximo turno', curto: 'queima' },
  WIND: { nome: 'Vento', vence: ['EARTH'], magia: 'Rajada', faz: 'Dano, e a sua próxima jogada tem vantagem', curto: 'dá vantagem' },
  EARTH: { nome: 'Terra', vence: ['WATER'], magia: 'Muro de pedra', faz: 'Dano, e o mesmo valor vira escudo', curto: 'vira escudo' },
  WATER: { nome: 'Água', vence: ['FIRE'], magia: 'Maré', faz: 'Dano, cura metade dele e limpa o que houver de ruim em você', curto: 'cura e limpa' },
  LIGHT: { nome: 'Luz', vence: ['DARK'], magia: 'Clarão', faz: 'Dano, e ele joga a próxima com desvantagem', curto: 'ofusca' },
  DARK: { nome: 'Trevas', vence: ['LIGHT'], magia: 'Dreno', faz: 'Dano, metade vira vida sua, e ele perde 1 de energia', curto: 'rouba vida' },
};

// Cada tipo vence dois e perde para dois, sem par que se vença dos dois lados.
// `media`: quanto a habilidade rende com 1 dado de ATK e 1 de DEF (o ataque comum rende 3,5).
// `ataca`: a habilidade bate, e então o círculo dos tipos vale nela como no Atacar.
export const TIPOS = {
  Warrior: { nome: 'Guerreiro', arte: 30113682, vence: ['Dragon', 'Beast'], hab: 'Corte duplo', faz: 'Ataca duas vezes', curto: 'ataca 2 vezes', media: 7, ataca: true },
  Dragon: { nome: 'Dragão', arte: 17658803, vence: ['Beast-Warrior', 'Dinosaur'], hab: 'Sopro', faz: 'Ataca com 1 dado a mais', curto: '1 dado a mais', media: 7, ataca: true },
  Dinosaur: { nome: 'Dinossauro', arte: 6631034, vence: ['Reptile', 'Sea Serpent'], hab: 'Pisão', faz: 'Quebra o escudo dele inteiro e ataca com vantagem', curto: 'quebra o escudo', media: 4.5, ataca: true },
  'Sea Serpent': { nome: 'Serpente Marinha', arte: 76634149, vence: ['Dragon', 'Pyro'], hab: 'Redemoinho', faz: 'Ataca, e ele não pode defender por 2 turnos', curto: 'ele não defende', media: 5, ataca: true },
  Pyro: { nome: 'Piro', arte: 31477025, vence: ['Plant', 'Insect'], hab: 'Explosão', faz: 'Ataca com 2 dados a mais, e você perde 1 dado de vida', curto: '+2 dados, e te fere', media: 7, ataca: true },
  Plant: { nome: 'Planta', arte: 4179849, vence: ['Aqua', 'Rock'], hab: 'Raízes', faz: 'Cura 1 dado agora e 1 no próximo turno', curto: 'cura agora e depois', media: 7 },
  Aqua: { nome: 'Aqua', arte: 11714098, vence: ['Pyro', 'Machine'], hab: 'Bolha', faz: 'Escudo de 2 dados; o que sobrar dele vira vida', curto: 'escudo que cura', media: 7 },
  Machine: { nome: 'Máquina', arte: 48766543, vence: ['Fairy', 'Beast'], hab: 'Blindagem', faz: 'Rola a defesa duas vezes, e o escudo dura 2 turnos', curto: 'escudo dobrado', media: 7 },
  Fairy: { nome: 'Fada', arte: 31122090, vence: ['Fiend', 'Zombie'], hab: 'Bênção', faz: 'Cura 2 dados', curto: 'cura 2 dados', media: 7 },
  Zombie: { nome: 'Zumbi', arte: 24530661, vence: ['Warrior', 'Psychic'], hab: 'Volta da cova', faz: 'Uma vez por luta: se cair, levanta com 2 dados de vida', curto: 'levanta se cair', media: 7 },
  Psychic: { nome: 'Psíquico', arte: 49036338, vence: ['Beast-Warrior', 'Thunder'], hab: 'Domínio', faz: 'Rola 1 dado: com 3 ou mais, a próxima jogada dele acerta ele mesmo', curto: 'ele se acerta', media: 4.7 },
  Thunder: { nome: 'Trovão', arte: 54620698, vence: ['Machine', 'Fish'], hab: 'Descarga', faz: 'Ataca por cima do escudo; com 5 ou 6, ele perde a vez', curto: 'fura escudo, atordoa', media: 4.7, ataca: true },
  Fish: { nome: 'Peixe', arte: 78060096, vence: ['Aqua', 'Sea Serpent'], hab: 'Cardume', faz: 'Ataca; se sair par, ataca de novo, até 3 vezes', curto: 'até 3 ataques', media: 6.1, ataca: true },
  Beast: { nome: 'Besta', arte: 27054370, vence: ['Winged Beast', 'Fish'], hab: 'Fúria', faz: 'Ataca com vantagem; com metade da vida ou menos, com 1 dado a mais', curto: 'vantagem, e mais ferido', media: 5.7, ataca: true },
  'Winged Beast': { nome: 'Besta Alada', arte: 35712107, vence: ['Insect', 'Reptile'], hab: 'Rasante', faz: 'Ataca por cima do escudo, e ele joga a próxima com desvantagem', curto: 'fura escudo, ofusca', media: 4.5, ataca: true },
  Insect: { nome: 'Inseto', arte: 52584282, vence: ['Plant', 'Zombie'], hab: 'Enxame', faz: 'Rola 3 dados e soma só os pares', curto: '3 dados, só os pares', media: 6, ataca: true },
  Reptile: { nome: 'Réptil', arte: 49003308, vence: ['Spellcaster', 'Fairy'], hab: 'Veneno', faz: 'Ele perde 1 dado de vida no começo dos próximos 2 turnos', curto: 'veneno, 2 turnos', media: 7 },
  Spellcaster: { nome: 'Mago', arte: 49563947, vence: ['Warrior', 'Rock'], hab: 'Sobrecarga', faz: 'Enche a energia, e a próxima jogada tem vantagem', curto: 'energia cheia', media: 4.5 },
  Rock: { nome: 'Rocha', arte: 13039848, vence: ['Thunder', 'Winged Beast'], hab: 'Couraça', faz: 'Defende, e devolve a ele o dano que o escudo segurar', curto: 'escudo que devolve', media: 6 },
  Fiend: { nome: 'Demônio', arte: 70781052, vence: ['Spellcaster', 'Psychic'], hab: 'Pacto', faz: 'Ataca com 2 dados a mais e perde 3 de vida', curto: '+2 dados, perde 3', media: 7.5, ataca: true },
  'Beast-Warrior': { nome: 'Besta-Guerreira', arte: 26378150, vence: ['Fiend', 'Dinosaur'], hab: 'Investida', faz: 'Ataca e defende na mesma jogada', curto: 'ataca e defende', media: 7, ataca: true },
};
// Tipos com uma ou poucas cartas entram no círculo como o parente mais próximo.
export const PARENTE = { Wyrm: 'Dragon', Cyberse: 'Machine', Illusion: 'Spellcaster' };
export const tipoDe = (raca) => PARENTE[raca] ?? raca;

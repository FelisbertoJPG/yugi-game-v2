/**
 * **Qual EFEITO da carta o motor está oferecendo.**
 *
 * O `ocgcore` não oferece cartas, oferece efeitos: uma carta com dois efeitos
 * ativáveis aparece DUAS vezes na mesma pergunta, com o mesmo código e a mesma
 * arte. O que separa as duas é a `description` que vem junto (o
 * `aux.Stringid(code, i)` do script, resolvido no servidor contra a tabela
 * `texts` do `cards.cdb` — ver `DatabaseManager.TextoDoEfeito`).
 *
 * O relato que originou este módulo: a Forgotten Temple of the Deep tem dois
 * efeitos ("banir 1 peixe" e "Invocar Especialmente o banido"), o jogador quer
 * o segundo, clica na única linha que a tela mostrava e resolve o primeiro.
 *
 * Mora fora do `duel.html` porque é REGRA, não desenho: o teste
 * (`node web/js/ofertas.test.mjs`) a usa de verdade, em vez de reimplementá-la.
 */

// As localizações do motor moram num lugar só (`alvos.js`, módulo puro como
// este). `LOCATION_MAO` continua exportado com o nome de sempre porque já tem
// quem o importe.
import { LOCAL } from './alvos.js';

/** Localização "mão" no protocolo do motor (LOCATION_HAND). */
export const LOCATION_MAO = LOCAL.MAO;

/**
 * O que o efeito oferecido vai fazer, na frase do próprio motor.
 *
 * Vazio quando o motor não mandou descrição (efeito sem texto próprio, ou um
 * texto de sistema que não mora no banco de cartas) — aí a tela não diz nada,
 * em vez de dizer algo inventado.
 */
export function textoDoEfeito(o) {
  const t = o && o.descText;
  return typeof t === 'string' && t.trim() ? t.trim() : '';
}

/**
 * As ofertas de ativação de cada posição da MÃO, uma LISTA por posição.
 *
 * Guardar um índice por posição (o que o `mapList` fazia) perdia o segundo
 * efeito: ele simplesmente não tinha como ser ativado da mão, em silêncio, com
 * o menu prometendo um "Ativar" que sempre resolvia o mesmo. É o mesmo problema
 * que o campo já resolvia guardando uma lista por zona.
 *
 * Filtra a mão de propósito: `activatable` traz o CAMPO junto, e uma carta em
 * campo com o mesmo código de uma da mão roubava a posição dela — o clique na
 * mão mandava o índice da outra.
 *
 * @param {number[]} mao    códigos na mão, na ordem em que a tela desenha
 * @param {Array}    lista  `question.activatable` do motor
 * @returns {Array<Array>}  uma lista de ofertas por posição da mão
 */
export function ofertasPorMao(mao, lista) {
  return ofertasPorLugar(mao, lista, LOCATION_MAO);
}

/**
 * A mesma repartição da mão, para uma PILHA — o Cemitério e as banidas.
 *
 * O relato: *"o Stardust Synchron não ativa o efeito estando no GY, apenas na
 * mão"*. O motor OFERECIA (`37799519@0x10` em `activatable`, medido em
 * `--test-gatilhos`), mas a tela só procurava oferta na mão (`ofertasPorMao`) e
 * nas zonas da mesa (`acoesDeCampo`); a pilha do Cemitério abria uma janela só
 * de leitura. A oferta chegava e não tinha onde ser desenhada — sem erro, com a
 * carta parecendo simplesmente não ter efeito ali. O mesmo buraco engolia o
 * Quillbolt Hedgehog, que só faz alguma coisa DO Cemitério.
 *
 * Reparte por CÓDIGO, como na mão, e não pela `sequence`: a pilha da tela é
 * montada pelos eventos `move` e duas cópias da mesma carta podem estar em
 * ordem diferente da do motor. Ofertas do mesmo código são o mesmo efeito de
 * cópias iguais, então qualquer uma das cópias ativar é legítimo.
 *
 * @param {number[]} codigos  códigos da pilha, na ordem em que a tela desenha
 * @param {Array}    lista    `question.activatable` do motor
 * @param {number}   local    `LOCAL.MAO`, `LOCAL.CEMITERIO`, `LOCAL.BANIDA`…
 */
export function ofertasPorLugar(codigos, lista, local) {
  const cartas = codigos || [];
  const out = Array.from({ length: cartas.length }, () => []);
  const porCodigo = new Map();
  for (const a of lista || []) {
    if (a.location !== local) continue;
    if (!porCodigo.has(a.code)) porCodigo.set(a.code, []);
    porCodigo.get(a.code).push(a);
  }
  for (const [code, acts] of porCodigo) {
    const posicoes = [];
    for (let h = 0; h < cartas.length; h++) if (cartas[h] === code) posicoes.push(h);
    if (!posicoes.length) continue;
    // Divisível: cada cópia fica com a sua fatia, na ordem — 1 cópia com 2
    // efeitos recebe as duas ofertas; 2 cópias com 1 efeito cada recebem uma
    // cada. Quando não divide, toda cópia recebe a lista inteira: são ofertas
    // da MESMA carta, então qualquer índice ativa um efeito legítimo dela — o
    // que é melhor do que esconder um.
    const porCopia = acts.length % posicoes.length === 0 ? acts.length / posicoes.length : 0;
    posicoes.forEach((h, i) => {
      out[h] = porCopia ? acts.slice(i * porCopia, (i + 1) * porCopia) : acts.slice();
    });
  }
  return out;
}

/**
 * As ofertas de invocar/baixar DA MÃO, sem as do campo.
 *
 * `summonable` mistura os dois lugares: o Gemini virado para cima em campo (o
 * Darkstorm Dragon) recebe ali a segunda Invocação-Normal, com `location` de
 * campo. Casando só pelo código, a cópia da mão aparecia com "Invocar" e o
 * clique invocava a do campo.
 */
export function soDaMao(lista) {
  return (lista || []).filter((a) => a.location === LOCAL.MAO);
}

/**
 * Os monstros JÁ em campo que o motor deixa Invocar por Invocação-Normal de
 * novo: os Gemini. O relato (19/12/2026): *"dei special do Darkstorm Dragon e
 * não consegui fazer a normal dele"*. O motor oferecia (`--test-gemini`) e a
 * tela só procurava esta lista na mão.
 *
 * @returns {Map<string, number>} `"local:sequência"` da zona → índice da oferta
 */
export function invocaveisEmCampo(lista, dono = 0) {
  return new Map((lista || [])
    .filter((a) => a.location === LOCAL.MZONE && (a.controller ?? dono) === dono)
    .map((a) => [`${a.location}:${a.sequence}`, a.index]));
}

/**
 * As ofertas de Invocação-Especial, cada uma no lugar em que a TELA a desenha.
 *
 * `spSummonable` mistura o Extra (Sincro, Xyz) com quem se invoca sozinho da mão
 * (o Cyber Dragon) ou do Cemitério. A tela punha tudo na pilha do Extra, e o
 * relato (19/12/2026) foi esse: *"brilha o Extra e geralmente é efeito da mão
 * pra se invocar"*. A que sai de um lugar sem desenho próprio continua no Extra:
 * oferta sem onde clicar é jogada que some calada.
 */
export function especiaisPorLugar(lista) {
  const temLugar = [LOCAL.MAO, LOCAL.CEMITERIO, LOCAL.BANIDA];
  return (lista || []).map((a) => (temLugar.includes(a.location) ? a : { ...a, location: LOCAL.EXTRA }));
}

/**
 * Os códigos da janela do Extra: quem pode ser invocado agora vem na frente, e a
 * carta que o motor oferece mas a tela não conhecia entra também.
 */
export function extraComAsOfertas(cartas, ofertas) {
  const prontas = new Set((ofertas || []).filter((a) => a.location === LOCAL.EXTRA).map((a) => a.code));
  const todas = cartas || [];
  return [...[...prontas].filter((c) => !todas.includes(c)),
          ...todas.filter((c) => prontas.has(c)), ...todas.filter((c) => !prontas.has(c))];
}

/**
 * Quantos efeitos de `dono` o motor oferece neste lugar — é o que acende a
 * PILHA na mesa. Sem o aviso a oferta existiria só dentro da janela do
 * Cemitério, e ninguém abre o Cemitério para conferir se, por acaso, alguma
 * carta dali ficou ativável.
 */
export function quantasOfertasEm(lista, local, dono = 0) {
  return (lista || []).filter((a) => a.location === local && (a.controller ?? dono) === dono).length;
}

/**
 * O rótulo de cada linha de "Ativar" no menu da carta.
 *
 * Uma oferta só: "Ativar", como sempre foi. Duas ou mais: o texto do motor
 * quando ele veio, e a ORDEM em que ele ofereceu quando não veio — numerar não
 * diz o que cada um faz, mas é honesto e separa as linhas, que é o mínimo para
 * a escolha deixar de ser no escuro.
 *
 * @returns {{index:number, texto:string|null, sub:string}[]} `texto` null =
 *          use o rótulo padrão da ação.
 */
export function linhasDeAtivacao(ofertas) {
  const n = (ofertas || []).length;
  return (ofertas || []).map((a, i) => {
    const sub = textoDoEfeito(a);
    return { index: a.index, texto: n > 1 && !sub ? `Ativar (efeito ${i + 1})` : null, sub };
  });
}

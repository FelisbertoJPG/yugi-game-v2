/**
 * DECLARAR UMA CARTA — a pergunta `announcecard` do motor
 * (MSG_ANNOUNCE_CARD, 142). É o "declare o nome de 1 Monstro Normal" da Primite
 * Howl, e o de toda carta que chama `Duel.AnnounceCard` (Prohibition, Mind
 * Crush).
 *
 * O filtro do script (`{TYPE_NORMAL, OPCODE_ISTYPE}`) NÃO chega aqui: quem o
 * avalia é o SERVIDOR (`DeclararCarta.cs`), carta a carta do cards.cdb como o
 * motor faria, e a pergunta traz os códigos aceitos em `declaraveis`. Os OPCODE
 * passam de 2^53 e chegariam tortos a um `Number`; e o índice do navegador não
 * tem os bits de tipo que o filtro pergunta.
 *
 * A resposta é o CÓDIGO da carta — nem o índice da lista (a vizinha "declare
 * um número"), nem uma máscara (a do atributo). Quem confere por último é o
 * servidor (`CartaDeclaravel`), que recusa e devolve a MESMA pergunta.
 *
 * Sem DOM: a tela busca pelo nome, e o nome vem de quem chama (`nomeDe`, o
 * índice de cartas da página).
 */

/** Minúsculas, sem acento e com um espaço só: "Dark  Magician" acha "dark magician". */
export function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * As cartas que a pergunta deixa declarar: `[{ id, nome }]`, em ordem
 * alfabética. Código sem nome no índice fica de fora (não há como buscá-lo), e
 * o mesmo nome aparece uma vez só — o servidor já tira as artes alternativas,
 * mas um nome repetido na lista seriam dois botões iguais.
 */
export function cartasDeclaraveis(q, nomeDe) {
  const codigos = Array.isArray(q?.declaraveis) ? q.declaraveis : [];
  const vistos = new Set();
  const lista = [];
  for (const bruto of codigos) {
    const id = Number(bruto);
    if (!Number.isInteger(id) || id <= 0) continue;
    const nome = typeof nomeDe === 'function' ? nomeDe(id) : null;
    if (typeof nome !== 'string' || !nome.trim()) continue;
    const chave = normalizar(nome);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    lista.push({ id, nome, chave });
  }
  lista.sort((a, b) => a.chave.localeCompare(b.chave, 'en'));
  return lista.map(({ id, nome }) => ({ id, nome }));
}

/**
 * Busca pelo nome: toda palavra digitada tem de estar no nome, em qualquer
 * ordem ("magician dark" acha o Dark Magician). Quem COMEÇA com o texto vem
 * primeiro. Texto vazio devolve o começo da lista. No máximo `limite` cartas:
 * a lista inteira pode ter 13 mil nomes (a Prohibition aceita qualquer carta).
 */
export function buscarDeclaraveis(lista, texto, limite = 40) {
  const todas = Array.isArray(lista) ? lista : [];
  const busca = normalizar(texto);
  if (!busca) return todas.slice(0, limite);
  const palavras = busca.split(' ');
  const comeca = [], contem = [];
  for (const c of todas) {
    const n = normalizar(c.nome);
    if (!palavras.every((p) => n.includes(p))) continue;
    (n.startsWith(busca) ? comeca : contem).push(c);
    if (comeca.length >= limite) break;
  }
  return comeca.concat(contem).slice(0, limite);
}

/** A resposta do motor: o código, ou `null` quando ele não está entre os aceitos. */
export function respostaDaCarta(id, q) {
  const code = Number(id);
  if (!Number.isInteger(code) || code <= 0) return null;
  const aceitos = Array.isArray(q?.declaraveis) ? q.declaraveis : [];
  return aceitos.some((c) => Number(c) === code) ? code : null;
}

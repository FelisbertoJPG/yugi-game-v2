/**
 * DECLARAR UMA CARTA (a Primite Howl: "declare o nome de 1 Monstro Normal").
 *
 *     node web/js/declararcarta.test.mjs
 *
 * O relato (18/12/2026): um jogador ativou a Primite Howl na arena e a tela
 * mostrou "ação não suportada (msg 142)"; o duelo parou ali. Que o motor lê o
 * CÓDIGO declarado e invoca a carta certa quem prova é o `--test-primite-howl`.
 * Aqui fica a busca da tela, IMPORTADA de `declararcarta.js`, e a última parte
 * confere que o `duel.html` usa esta regra.
 */
import { readFileSync } from 'node:fs';
import { normalizar, cartasDeclaraveis, buscarDeclaraveis, respostaDaCarta } from './declararcarta.js';

let ok = 0, falhou = 0;
const t = (nome, cond) => {
  if (cond) { ok++; console.log('  OK   ' + nome); }
  else { falhou++; console.log('  FALHOU ' + nome); }
};
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const OX = 5053103, DM = 46986414, DMG = 38033121, MAMMOTH = 59197169, SEM_NOME = 12345;
const NOMES = new Map([
  [OX, 'Battle Ox'],
  [DM, 'Dark Magician'],
  [DMG, 'Dark Magician Girl'],
  [MAMMOTH, 'Mammoth Graveyard'],
]);
const nomeDe = (id) => NOMES.get(id) ?? null;

// A pergunta como o servidor a manda: os códigos que o filtro aceita.
const howl = { kind: 'announcecard', player: 0, askCode: 41488249, declaraveis: [MAMMOTH, DM, OX, SEM_NOME, DMG] };

// ---- a lista ----
const lista = cartasDeclaraveis(howl, nomeDe);
t('a lista sai em ordem alfabética, com id e nome',
  igual(lista.map((c) => c.nome), ['Battle Ox', 'Dark Magician', 'Dark Magician Girl', 'Mammoth Graveyard']));
t('código sem nome no índice fica de fora (não há como buscá-lo)', !lista.some((c) => c.id === SEM_NOME));
t('o mesmo nome duas vezes vira UM botão',
  cartasDeclaraveis({ declaraveis: [OX, OX] }, nomeDe).length === 1);
t('sem declaraveis, lista vazia (e não uma exceção)', cartasDeclaraveis(null, nomeDe).length === 0);
t('lixo na lista (zero, texto) não vira carta', cartasDeclaraveis({ declaraveis: [0, 'x', -3, OX] }, nomeDe).length === 1);

// ---- a busca ----
t('normalizar tira acento, caixa e espaço duplo', normalizar('  Dárk   MAGICIAN ') === 'dark magician');
t('busca vazia devolve o começo da lista', igual(buscarDeclaraveis(lista, '', 2).map((c) => c.id), [OX, DM]));
t('"magician" acha os dois Magician',
  igual(buscarDeclaraveis(lista, 'magician').map((c) => c.id), [DM, DMG]));
t('palavras em qualquer ordem: "girl dark" acha a Dark Magician Girl',
  igual(buscarDeclaraveis(lista, 'girl dark').map((c) => c.id), [DMG]));
t('quem COMEÇA com o texto vem antes de quem só contém',
  buscarDeclaraveis([{ id: 1, nome: 'Mystical Ox' }, { id: 2, nome: 'Ox Rider' }], 'ox')[0].id === 2);
t('nada achado, lista vazia', buscarDeclaraveis(lista, 'blue-eyes').length === 0);
t('o limite corta a lista', buscarDeclaraveis(lista, '', 3).length === 3);

// ---- a resposta: o CÓDIGO ----
t('clicar no Battle Ox responde o código dele', respostaDaCarta(OX, howl) === OX);
t('o índice do botão NÃO é resposta (o índice 1 não é carta aceita)', respostaDaCarta(1, howl) === null);
t('carta fora dos aceitos não vira resposta', respostaDaCarta(89631139, howl) === null);
t('código que chega como texto é lido como número', respostaDaCarta(String(DM), howl) === DM);

// ---- a tela usa ESTA regra ----
{
  const html = readFileSync(new URL('../duel.html', import.meta.url), 'utf8');
  t('duel.html importa a regra de web/js/declararcarta.js',
    /import\s*\{[^}]*respostaDaCarta[^}]*\}\s*from\s*'\.\/js\/declararcarta\.js'/.test(html));
  t('o quadro do sim/não desenha a pergunta announcecard',
    /\['yesno',[^\]]*'announcecard'\]\.includes\(question\.kind\)/.test(html));
  t('a resposta sai pela regra (o código), nunca pelo índice do botão',
    /respostaDaCarta\(/.test(html) && /act\('card',\s*code,/.test(html) && !/act\('card',\s*index/.test(html));
  t('a busca zera a cada pergunta nova, junto dos atributos marcados',
    /atributosMarcados = \[\];[^\n]*\n\s*buscaDeclarar = '';/.test(html));
  t('a linha de status diz que é a vez de declarar uma carta',
    /question\.kind === 'announcecard' \? 'Sua vez: declare uma carta\.'/.test(html));
}

console.log(`\n  ${ok} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);

/**
 * DECLARAR ATRIBUTO (o Genex Ally Changer: "declare 1 Atributo").
 *
 *     node web/js/atributos.test.mjs
 *
 * A resposta do motor é a MÁSCARA dos atributos declarados, e não o índice do
 * botão como no "declare um número" — mandar uma no lugar da outra declara outro
 * atributo, ou dois, sem erro nenhum na tela. Que o motor lê a máscara e que o
 * atributo muda de verdade quem prova é o `--test-genex-changer`; aqui fica a
 * conversão da tela, IMPORTADA de `atributos.js`, e a última parte confere que o
 * `duel.html` usa a mesma regra.
 */
import { readFileSync } from 'node:fs';
import { atributosOferecidos, quantosDeclarar, alternarAtributo, respostaDoAtributo } from './atributos.js';

let ok = 0, falhou = 0;
const t = (nome, cond) => {
  if (cond) { ok++; console.log('  OK   ' + nome); }
  else { falhou++; console.log('  FALHOU ' + nome); }
};
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const EARTH = 0x1, WATER = 0x2, FIRE = 0x4, WIND = 0x8, LIGHT = 0x10, DARK = 0x20, DIVINE = 0x40;

// A pergunta como o Changer a faz, MEDIDA no --test-genex-changer: todos menos
// DARK (o atributo dele), um bit por opção, pedindo 1.
const changer = { kind: 'announceattrib', player: 0, askCode: 20127343, selMin: 1, selMax: 1,
                  options: [EARTH, WATER, FIRE, WIND, LIGHT, DIVINE] };

// ---- o que a tela desenha ----

t('um botão por atributo, na ordem do motor, com o nome do dataset',
  igual(atributosOferecidos(changer).map((a) => a.nome), ['EARTH', 'WATER', 'FIRE', 'WIND', 'LIGHT', 'DIVINE']));
t('cada botão carrega o BIT do atributo',
  igual(atributosOferecidos(changer).map((a) => a.bit), [EARTH, WATER, FIRE, WIND, LIGHT, DIVINE]));
t('valor que não é um bit só (máscara inteira, zero, lixo) não vira botão',
  igual(atributosOferecidos({ options: [0x3, 0, -1, 'x', DARK] }).map((a) => a.bit), [DARK]));
t('sem opções, nenhum botão (e não uma exceção)', atributosOferecidos(null).length === 0);
t('bit fora da tabela ganha um nome honesto em vez de sumir',
  atributosOferecidos({ options: [0x80] })[0].nome === 'atributo 0x80');

t('quantos declarar vem do selMin', quantosDeclarar(changer) === 1 && quantosDeclarar({ selMin: 2 }) === 2);
t('sem selMin, um', quantosDeclarar({}) === 1 && quantosDeclarar({ selMin: 0 }) === 1);

// ---- a resposta: a MÁSCARA, não o índice ----

// O caso que separa as duas leituras: WATER é o 2º botão (índice 1), e o índice
// 1 lido como máscara é EARTH.
const aguaIdx = atributosOferecidos(changer).findIndex((a) => a.nome === 'WATER');
t('clicar WATER responde 0x2 — e não o índice do botão, que seria EARTH',
  respostaDoAtributo([WATER], changer) === WATER && aguaIdx === 1 && aguaIdx === EARTH);
// CONTROLE: o índice do 4º botão (WIND) lido como máscara são DOIS atributos.
const ventoIdx = atributosOferecidos(changer).findIndex((a) => a.nome === 'WIND');
t('CONTROLE: o índice do WIND (3) seria EARTH+WATER, que o motor recusa',
  ventoIdx === 3 && respostaDoAtributo([ventoIdx], changer) === null);
t('LIGHT responde 0x10', respostaDoAtributo([LIGHT], changer) === LIGHT);
t('DARK, que o motor NÃO ofereceu, não vira resposta', respostaDoAtributo([DARK], changer) === null);
t('dois quando pede um não vira resposta', respostaDoAtributo([LIGHT, WATER], changer) === null);
t('nenhum não vira resposta', respostaDoAtributo([], changer) === null);

const dois = { kind: 'announceattrib', selMin: 2, selMax: 2, options: [WATER, FIRE, DARK] };
t('pedindo dois, a resposta é o OR dos dois', respostaDoAtributo([WATER, DARK], dois) === (WATER | DARK));
t('pedindo dois, o mesmo marcado duas vezes não vale', respostaDoAtributo([WATER, WATER], dois) === null);
t('pedindo dois, um só não vale', respostaDoAtributo([FIRE], dois) === null);

// ---- marcar e desmarcar (declarar mais de um) ----
{
  const antes = [WATER];
  const depois = alternarAtributo(antes, FIRE, 2);
  t('marcar acrescenta', igual(depois, [WATER, FIRE]));
  t('marcar de novo desmarca', igual(alternarAtributo(depois, WATER, 2), [FIRE]));
  t('com a conta cheia, um atributo novo não entra', igual(alternarAtributo(depois, DARK, 2), [WATER, FIRE]));
  t('alternar não muda a lista de entrada', igual(antes, [WATER]));
}

// ---- a tela usa ESTA regra ----
{
  const html = readFileSync(new URL('../duel.html', import.meta.url), 'utf8');
  t('duel.html importa a regra de web/js/atributos.js',
    /import\s*\{[^}]*respostaDoAtributo[^}]*\}\s*from\s*'\.\/js\/atributos\.js'/.test(html));
  t('o quadro do sim/não desenha a pergunta announceattrib',
    /\['yesno',\s*'option',\s*'announcenumber',\s*'announceattrib'[^\]]*\]\.includes\(question\.kind\)/.test(html));
  t('a resposta sai pela regra (a máscara), nunca pelo índice do botão',
    /respostaDoAtributo\(/.test(html) && /act\('attrib',\s*mascara,/.test(html)
    && !/act\('attrib',\s*index/.test(html));
  t('a marcação zera a cada pergunta nova, junto da fila de ordenar',
    /ordemMarcada = \[\];[^\n]*\n\s*atributosMarcados = \[\];/.test(html));
  t('o quadro tem guarda de [hidden]', /#yn-overlay\[hidden\]\s*\{\s*display:\s*none/.test(html));
}

console.log(`\n  ${ok} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);

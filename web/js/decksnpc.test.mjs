/**
 * A trilha de DECKS de um adversário: qual deck está liberado, em que ordem.
 *
 *     node web/js/decksnpc.test.mjs
 *
 * A regra é IMPORTADA de `decksnpc.js` — não copiada. O painel da trilha, o
 * Deck Builder do NPC e este teste usam a MESMA função; um espelho divergiria
 * em silêncio.
 *
 * O caso do pedido é o Para & Dox: dois decks, o "Guardião do Portão" trancado
 * atrás do "Bem-vindo ao Labirinto".
 */
import {
  decksLiberados, deckPadrao, normalizarDificuldade, normalizarLibera,
  normalizarCerebro, CEREBROS,
} from './decksnpc.js';

let ok = 0, falhou = 0;
const t = (nome, cond) => {
  if (cond) { ok++; console.log('  OK   ' + nome); }
  else { falhou++; console.log('  FALHOU ' + nome); }
};

const venceu = (...nomes) => new Set(nomes);
/** `d('a>b')` = deck "a" que libera "b"; `d('c')` = deck "c" que não libera nada. */
const d = (spec) => {
  const [name, libera] = spec.split('>');
  return { name, libera: libera ?? null };
};
const nomes = (l) => l.map((x) => x.deck.name).join(',');
const abertos = (l) => l.map((x) => (x.aberto ? '1' : '0')).join('');

// ------------------------------------------------------------ o caso do pedido
{
  const paradox = [d('Bem-vindo ao Labirinto>Guardião do Portão'), d('Guardião do Portão')];

  t('sem vitoria, so o deck 1 esta aberto',
    abertos(decksLiberados(paradox, venceu())) === '10');

  t('vencido o deck 1, o deck 2 abre',
    abertos(decksLiberados(paradox, venceu('Bem-vindo ao Labirinto'))) === '11');

  t('a ordem segue a cadeia, nao a ordem alfabetica',
    nomes(decksLiberados(paradox, venceu())) === 'Bem-vindo ao Labirinto,Guardião do Portão');

  t('vencer o deck 2 nao tranca o deck 1',
    abertos(decksLiberados(paradox, venceu('Guardião do Portão'))) === '10');
}

// O deck 2 na PRIMEIRA posição do array continua sendo o segundo da cadeia: a
// ordem vem do `#libera`, não de quem foi salvo antes.
t('a cadeia manda, mesmo com o array invertido',
  nomes(decksLiberados([d('b'), d('a>b')], venceu())) === 'a,b');

// ------------------------------------------------------------------ um deck só
t('deck unico esta sempre aberto', abertos(decksLiberados([d('so')], venceu())) === '1');
t('lista vazia devolve vazio', decksLiberados([], venceu()).length === 0);
t('lista vazia nao estoura o padrao', deckPadrao([], venceu()) === null);

// --------------------------------------------------------------- cadeia longa
{
  const tres = [d('a>b'), d('b>c'), d('c')];
  t('cadeia de tres: so a raiz abre', abertos(decksLiberados(tres, venceu())) === '100');
  t('cadeia de tres: vencer a abre b, nao c',
    abertos(decksLiberados(tres, venceu('a'))) === '110');
  t('cadeia de tres: vencer a e b abre tudo',
    abertos(decksLiberados(tres, venceu('a', 'b'))) === '111');
  // Vencer o do meio sem ter vencido a raiz (por um caminho antigo, ou porque a
  // cadeia mudou depois) abre o seguinte — mas não a cadeia inteira em cascata.
  t('vencer o do meio abre o seguinte, sem cascata',
    abertos(decksLiberados(tres, venceu('b'))) === '101');
}

// -------------------------------------------------------- dois ramos irmãos
{
  // Dois decks apontam para o MESMO terceiro: vencer qualquer um dos dois abre.
  const irmaos = [d('a>final'), d('b>final'), d('final')];
  t('dois ramos: ambas as raizes abrem', abertos(decksLiberados(irmaos, venceu())) === '110');
  t('dois ramos: vencer so um ja abre o final',
    abertos(decksLiberados(irmaos, venceu('b'))) === '111');
}

// ------------------------------------------------------- configuração torta
//
// Nada aqui pode deixar um adversário INJOGÁVEL. Um erro de digitação do admin
// não pode custar o acesso ao deck.
{
  t('libera para um deck que nao existe nao tranca ninguem',
    abertos(decksLiberados([d('a>sumiu'), d('b')], venceu())) === '11');

  t('deck que libera a si mesmo continua sendo raiz',
    abertos(decksLiberados([d('a>a')], venceu())) === '1');

  // Ciclo fechado: sem salvaguarda, NENHUM deck seria raiz e o NPC ficaria
  // inalcançável para sempre.
  const ciclo = decksLiberados([d('a>b'), d('b>a')], venceu());
  t('ciclo fechado ainda abre uma porta de entrada',
    ciclo.length === 2 && ciclo.some((x) => x.aberto));

  t('ciclo fechado nao perde nenhum deck da lista', nomes(ciclo).split(',').length === 2);
}

// ------------------------------------------------------------- o deck padrão
{
  const paradox = [d('Bem-vindo ao Labirinto>Guardião do Portão'), d('Guardião do Portão')];
  t('o padrao e o primeiro ABERTO',
    deckPadrao(paradox, venceu())?.name === 'Bem-vindo ao Labirinto');
  t('o padrao continua sendo a raiz mesmo com tudo liberado',
    deckPadrao(paradox, venceu('Bem-vindo ao Labirinto'))?.name === 'Bem-vindo ao Labirinto');
}

// ------------------------------------------------------------- normalizações
t('dificuldade aceita texto livre', normalizarDificuldade(' iniciante ') === 'iniciante');
t('dificuldade numerica vira texto', normalizarDificuldade(1) === '1');
t('dificuldade nao quebra linha', normalizarDificuldade('a\nb') === 'a b');
t('dificuldade ausente vira vazio', normalizarDificuldade(undefined) === '');
t('libera vazio vira null', normalizarLibera('  ', 'a') === null);
t('libera a si mesmo vira null', normalizarLibera('a', 'a') === null);
t('libera outro deck e preservado', normalizarLibera('b', 'a') === 'b');

// ------------------------------------------------------------------- cérebro
// O `#cerebro` MUDA como o adversário joga (ao contrário da dificuldade), e o
// motor só conhece os nomes que ele mesmo lista. Nome desconhecido cai no
// padrão dos DOIS lados — é o que deixa um .ydk de front novo rodar num motor
// velho.
t('cerebro conhecido passa', normalizarCerebro('sincro') === 'sincro');
t('cerebro ignora caixa e espaco', normalizarCerebro('  Sincro ') === 'sincro');
t('cerebro desconhecido cai no padrao', normalizarCerebro('fusao') === '');
t('cerebro ausente e o padrao', normalizarCerebro(undefined) === '');
t('o padrao e a primeira opcao da lista', CEREBROS[0].id === '');

{
  // A lista do front e a do motor são escritas em duas linguagens. Uma opção que
  // só o front conhecesse seria gravada no .ydk, mandada no /start e descartada
  // CALADA pelo `Cerebros.Normalizar` — o editor diria "sincro" e o NPC jogaria
  // com o cérebro padrão. Por isso o fonte em C# é LIDO, não copiado.
  const { readFileSync } = await import('node:fs');
  const cs = readFileSync(new URL('../../duel-server/src/CerebroNpc.cs', import.meta.url), 'utf8');
  const doMotor = new Set([...cs.matchAll(/public const string \w+ = "([^"]*)";/g)].map((m) => m[1]));
  t('o motor declara cerebros (a leitura do C# achou alguma coisa)', doMotor.size >= 2);
  for (const c of CEREBROS) {
    t(`o motor conhece o cerebro "${c.id || 'padrao'}"`, doMotor.has(c.id));
  }
  // CONTROLE: um nome que o motor não tem tem de falhar a mesma pergunta,
  // senão o laço acima passaria com qualquer lista.
  t('controle: o motor NAO conhece "fusao"', !doMotor.has('fusao'));
}

console.log(`\n  ${ok} passaram, ${falhou} falharam`);
process.exit(falhou ? 1 : 0);

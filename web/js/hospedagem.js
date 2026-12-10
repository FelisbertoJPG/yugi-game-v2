/**
 * **ONDE ESTE JOGO ESTÁ RODANDO — e onde está o motor de duelo** (10/12/2026).
 *
 * O mesmo papel do `js/hospedagem.js` do MMO: um lugar só para responder a
 * pergunta, em vez de cada módulo adivinhar por conta própria. O plano inteiro
 * está em `SAIR-DO-EXE.md`.
 *
 * O jogo abre de dois jeitos, que na tela se chamam **Game Local** (`local`) e
 * **Jogar no Servidor** (`web`):
 *
 *   • **`local`** — há um servidor NOSSO nesta máquina (ou nesta rede): o
 *     `ClassicDuels.exe` (`--app`, front e motor no mesmo processo) ou o
 *     `npm run dev` (front no Node, motor num `dotnet run` à parte). O motor é
 *     procurado como sempre foi (`servidor.js`), e existem as rotas do `.exe`:
 *     `/__vivo`, `/__versao`, `/__update/*`, `/__store`, `/__decks`.
 *   • **`web`** — a página veio de um host só de ARQUIVOS (o GitHub Pages, como
 *     o MMO). Não há servidor nosso atrás dela: o motor é a ARENA
 *     ({@link ARENA_PADRAO}), e as rotas `/__*` não existem — chamá-las só
 *     enche o console de 404.
 *
 * **Quem decide é o ENDEREÇO da página, sem rede nenhuma.** O MMO pergunta a
 * uma sonda (`/__saude`); aqui não precisa: o `.exe` e o `npm run dev` sempre
 * servem em `localhost` (ou num IP da rede local, com `--lan`), e um host
 * estático nunca. Decidir sem `fetch` é o que deixa a regra ser provada em Node
 * (`hospedagem.test.mjs`) e não custa uma ida e volta no boot de cada tela.
 *
 * `file://` (as bancadas da raiz) e o Node (sem `location`) contam como
 * `local`: é o comportamento de antes deste módulo existir, que é o que eles
 * esperam.
 */

/**
 * O endereço da ARENA — o `duel-server --arena` hospedado (F1/F2 do plano).
 * É o serviço `classicduels-arena` do Render; se o painel der outro nome a ele,
 * é aqui que muda. Tem de ser `https://`: uma página `https` não fala com um
 * servidor `http`.
 */
export const ARENA_PADRAO = 'https://classicduels-arena.onrender.com';

/**
 * Endereços que só existem nesta máquina ou nesta rede: `localhost`, o
 * loopback e as três faixas privadas (o `--lan` do `.exe` é alcançado por uma
 * delas). Qualquer outro nome é um host público, e lá não há servidor nosso.
 */
const LOCAL = /^(localhost|127(\.\d{1,3}){3}|\[::1\]|::1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/i;

/**
 * `'local'` ou `'web'`. Lê `location` NA HORA da chamada (e não no import),
 * para o teste poder trocar o endereço entre um caso e outro.
 */
export function ondeEstou(loc = globalThis.location) {
  if (!loc || !/^https?:$/.test(String(loc.protocol))) return 'local';
  return LOCAL.test(String(loc.hostname ?? '')) ? 'local' : 'web';
}

/** A página veio de um host estático (o motor é a arena, sem rotas `/__*`)? */
export const ehWeb = (loc) => ondeEstou(loc) === 'web';

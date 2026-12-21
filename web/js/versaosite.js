/**
 * **A VERSÃO DO SITE, na URL** — a tela que abriu VELHA logo depois de um push se
 * conserta sozinha (21/12/2026; o dono: "n tem como forçarmos uma versão?").
 *
 * O GitHub Pages manda o navegador guardar cada arquivo por 10 minutos
 * (`max-age=600`), um por um e endereço por endereço. Nos minutos depois de um
 * push, a tela abria com a página ou o código de antes, sem erro nenhum, só sem a
 * novidade, e o Ctrl+F5 não resolvia: ele recarrega a casca, e o quadro de dentro
 * volta do cache. O `bootguard.js` já refazia a tela que QUEBRAVA por isso; esta
 * é a que não quebra.
 *
 * Como: o deploy (`tools/pages/montar-site.mjs`, `marcarVersao`) grava
 * `web/versao-site.json`, com a impressão de cada arquivo e a hora do deploy, e põe
 * em cada página a impressão DELA (`<meta name="versao-site">`). Quando a tela
 * termina de abrir, este módulo lê o json SEM cache e:
 *
 *   • passada a JANELA desde o deploy, não faz mais nada. Arquivo guardado há mais
 *     de 10 minutos o navegador já busca de novo sozinho, então não sobra velho
 *     possível — e o custo fora da janela é só o json;
 *   • dentro dela, compara a impressão da página e a de cada arquivo que ela
 *     carregou (lido de novo do cache do navegador) com a do json;
 *   • o que estiver velho é baixado de novo por fora do cache, e a tela recarrega,
 *     UMA vez por versão.
 *
 * NÃO recarrega no duelo nem nas telas que fazem alguma coisa ao abrir
 * (`NUNCA_RECARREGA`), depois do primeiro toque ou tecla, nem com âncora na URL (o
 * link de recuperar a senha). Nesses casos só baixa: a próxima tela já abre nova.
 *
 * Fora da URL (o `.exe`, o `npm run dev`) não há json nem `max-age`: não roda.
 * A regra é das funções puras daqui de cima, com teste: `node web/js/versaosite.test.mjs`.
 */
import { ehWeb } from './hospedagem.js';

/** Os 10 minutos do Pages, com folga para o CDN publicar e para a montagem. */
export const JANELA = 15 * 60 * 1000;

/** Onde o deploy grava a versão, a partir da raiz do site. */
export const ARQUIVO = 'web/versao-site.json';

/**
 * As telas que NUNCA recarregam sozinhas: o duelo (seria aberto duas vezes no
 * motor), a mesa e o multiplayer (começam partida ao abrir), a casca (recarregá-la
 * leva a tela de dentro junto), o login e a recuperação de senha, e a tela do
 * atualizador do `.exe`.
 */
export const NUNCA_RECARREGA = /(^|\/)(duel|mesa|multiplayer|jogar|login|recuperar|atualizando)\.html$/;

/** O json lido há menos que isto serve de novo: a casca e a tela abrem juntas. */
const REUSO = 60 * 1000;

// ------------------------------------------------------------ a regra (sem DOM)

/**
 * Há quanto tempo foi o deploy, pelo relógio do SERVIDOR (o cabeçalho `Date` da
 * resposta): o relógio do aparelho pode estar horas errado. Sem `em`, `Infinity`
 * (não confere nada).
 */
export function idadeDoSite(em, dataDoServidor, agora = Date.now()) {
  const n = Number(em);
  if (em == null || !Number.isFinite(n)) return Infinity;
  const servidor = Date.parse(dataDoServidor ?? '');
  return (Number.isFinite(servidor) ? servidor : agora) - n;
}

/**
 * O que está velho nesta tela: a PÁGINA (pela meta dela) e cada arquivo carregado
 * (`{caminho, impressao}`), comparados com a impressão do json. O que o json não
 * conhece (de outro site, de uma pasta que não vai para o Pages) e o que não deu
 * para ler (impressão vazia) não contam: na dúvida, não recarrega.
 */
export function velhos({ arquivos, caminho, minhaImpressao, carregados = [] }) {
  const lista = [];
  const tem = (c) => typeof arquivos?.[c] === 'string';
  if (minhaImpressao && tem(caminho) && arquivos[caminho] !== minhaImpressao) lista.push(caminho);
  for (const c of carregados) {
    if (c?.impressao && tem(c.caminho) && arquivos[c.caminho] !== c.impressao) lista.push(c.caminho);
  }
  return lista;
}

/** Esta tela pode recarregar sozinha agora? Ver `NUNCA_RECARREGA` e o comentário do topo. */
export function podeRecarregar({ caminho, mexeu = false, ancora = '', jaRecarregou = false }) {
  return !mexeu && !String(ancora).replace('#', '') && !jaRecarregou && !NUNCA_RECARREGA.test(String(caminho));
}

/**
 * A impressão dos bytes: sha1, 12 letras — a MESMA conta de `impressaoDe` no
 * montador do site (`versaosite.test.mjs` compara as duas).
 */
export async function impressao(bytes, cripto = globalThis.crypto) {
  const d = new Uint8Array(await cripto.subtle.digest('SHA-1', bytes));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12);
}

// ------------------------------------------------------------ na página

// A raiz do site: dois `..` a partir de `web/js/`. Escrito assim, e não como
// `'../../'`, porque a conferência do montador lê todo texto `'../…'` como um
// caminho saindo da PÁGINA (`caminhosQueSaem`), e este sairia do repositório.
const RAIZ = new URL('..', new URL('..', import.meta.url));

/** O caminho a partir da raiz do site, ou `null` se a URL é de fora dele. */
function caminhoDe(url) {
  const u = new URL(url, RAIZ);
  if (u.origin !== RAIZ.origin || !u.pathname.startsWith(RAIZ.pathname)) return null;
  try { return decodeURIComponent(u.pathname.slice(RAIZ.pathname.length)); } catch { return null; }
}

let tocou = false;
for (const gesto of ['pointerdown', 'keydown']) globalThis.addEventListener?.(gesto, () => { tocou = true; }, true);

/** O json da versão, com a idade do deploy já medida. `null` se não deu para ler. */
async function lerVersao() {
  const CHAVE = 'ygo:versao-site';
  try {
    const g = JSON.parse(sessionStorage.getItem(CHAVE) ?? 'null');
    const passou = Date.now() - Number(g?.lidoEm);
    if (g?.site && passou >= 0 && passou < REUSO) return { ...g.site, idade: g.idade + passou };
  } catch { /* sem o guardado, lê de novo */ }

  const ctl = new AbortController();
  const prazo = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await fetch(new URL(ARQUIVO, RAIZ), { cache: 'no-store', signal: ctl.signal });
    if (!r.ok) return null;
    const site = await r.json();
    const idade = idadeDoSite(site?.em, r.headers.get('date'));
    try { sessionStorage.setItem(CHAVE, JSON.stringify({ site, idade, lidoEm: Date.now() })); } catch { /* só não reaproveita */ }
    return { ...site, idade };
  } catch {
    return null;
  } finally {
    clearTimeout(prazo);
  }
}

/**
 * Confere esta tela contra a versão publicada. Chamada pelo `bootguard.js` depois
 * do `load`, quando a lista do que a tela carregou está completa. `mexeu` diz se a
 * pessoa já tocou na tela antes de este módulo chegar.
 */
export async function conferirVersao(w = globalThis, mexeu = () => false) {
  if (!ehWeb(w.location) || !w.crypto?.subtle) return;
  const site = await lerVersao();
  if (!site?.arquivos || !(site.idade < JANELA)) return;
  const caminho = caminhoDe(w.location.href);
  if (!caminho) return;

  const minhaImpressao = w.document.querySelector('meta[name="versao-site"]')?.content ?? '';
  const urls = new Map();   // caminho -> a URL exata que a tela pediu (com a busca, se houver)
  for (const { name } of w.performance.getEntriesByType('resource')) {
    const c = caminhoDe(name);
    if (c && typeof site.arquivos[c] === 'string' && !urls.has(c)) urls.set(c, name);
  }
  const carregados = await Promise.all([...urls].map(async ([c, url]) => {
    try {
      const r = await fetch(url, { cache: 'force-cache' });
      return { caminho: c, url, impressao: r.ok ? await impressao(await r.arrayBuffer(), w.crypto) : '' };
    } catch {
      return { caminho: c, url, impressao: '' };
    }
  }));

  const lista = velhos({ arquivos: site.arquivos, caminho, minhaImpressao, carregados });
  if (!lista.length) return;
  console.warn('[versao] esta tela abriu com arquivos de antes do ultimo deploy:', lista.join(', '));

  const baixar = new Set();
  for (const c of lista) {
    if (c === caminho) {
      baixar.add(w.location.href.split('#')[0]);
      baixar.add(new URL(c, RAIZ).href);
    } else {
      baixar.add(carregados.find((x) => x.caminho === c)?.url ?? new URL(c, RAIZ).href);
    }
  }
  const pronto = Promise.all([...baixar].map((u) => fetch(u, { cache: 'reload' }).catch(() => null)));
  await Promise.race([pronto, new Promise((r) => setTimeout(r, 8000))]);

  const CHAVE = `ygo:versao-recarregou:${caminho}`;
  let jaRecarregou = true;   // sem onde anotar, recarregar seria um laço
  try { jaRecarregou = sessionStorage.getItem(CHAVE) === site.versao; } catch { /* fica true */ }
  if (!podeRecarregar({ caminho, mexeu: tocou || mexeu(), ancora: w.location.hash, jaRecarregou })) return;
  try { sessionStorage.setItem(CHAVE, site.versao); } catch { return; }
  w.location.reload();
}

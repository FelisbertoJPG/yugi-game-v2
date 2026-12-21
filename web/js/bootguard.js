/**
 * **A REDE DE SEGURANÇA DO BOOT.**
 *
 * Toda página deste jogo é um `<script type="module">` que começa com uma
 * corrente de `await` no TOPO: sessão, carteira, decks, perfil. Um `throw` em
 * qualquer elo para o módulo ali mesmo — e essa é a parte cara:
 *
 *   • o que já foi desenhado FICA na tela, então a página parece viva;
 *   • o que não foi nunca vem, então os "carregando…" que o HTML traz de fábrica
 *     ficam ali para sempre;
 *   • não há erro em lugar nenhum que o jogador ou o dono do jogo veja — o
 *     `duel-server.log` é do servidor, e isto acontece no navegador.
 *
 * Do lado de quem abriu, o resultado é *"o jogo trava numa home eternamente
 * carregando"*, que foi literalmente como o problema chegou em 23/08/2026. Duas
 * pessoas presas, nada nos logs do Supabase (todas as respostas 200) e nada para
 * perguntar a elas além de "e aí, o que aparece?" — nada aparecia.
 *
 * **Isto não conserta causa nenhuma**, e é de propósito: cada causa se guarda no
 * lugar dela (o `req` que não deixa mais exceção escapar, as hidratações que são
 * cache e falham como cache, os decks que são lidos um a um). Isto conserta o
 * SILÊNCIO — inclusive o das falhas que ainda não aconteceram.
 *
 * **Por que um módulo e não um `try` em cada página.** São nove páginas com
 * `await` de topo. Nove cópias divergiriam na primeira correção, e a que ficasse
 * para trás voltaria a falhar calada — que é o erro que este projeto já pagou
 * caro (`chancesDe` × `chancesDoPacote`). Uma linha por página, como o
 * `vivo.js`.
 *
 * **Precisa vir ANTES do módulo da página.** Os `<script type="module">` rodam
 * na ordem do documento, então a tag que importa isto tem de estar acima da tag
 * que boota a tela — senão a falha que ele existe para mostrar acontece antes
 * de ele existir.
 */

/** Já mostrei alguma coisa? O primeiro erro é a causa; os seguintes são efeito. */
let mostrado = false;

/**
 * Paradas de PROPÓSITO. Várias páginas terminam o boot com um `throw` depois de
 * mandar o navegador para outro lugar (`requireLogin`, `requireAdmin`, o link de
 * recuperação) — é assim que elas param a corrente de `await` sem executar o
 * resto. Elas chegam aqui como qualquer outra rejeição, e anunciar "falhou" por
 * cima de um redirect em andamento seria transformar o caminho normal em erro na
 * cara de quem está só sendo levado para o login.
 */
const DE_PROPOSITO = /redirecionando|recuperacao|indo para/i;

/**
 * **Avisos do navegador que NÃO são falha de boot.**
 *
 * `ResizeObserver loop completed with undelivered notifications` (e a variante
 * `…loop limit exceeded`) é o navegador dizendo que um callback de
 * `ResizeObserver` mexeu no layout durante a entrega e sobrou notificação para
 * o quadro seguinte. Ele chega como um `ErrorEvent` na `window` — sem objeto
 * `Error`, sem pilha, sem nada quebrado — e a página segue funcionando.
 *
 * Isto não é hipótese: aconteceu. A Trilha de Duelos ganhou um observador para
 * refazer a serpentina quando a janela muda de tamanho, e o aviso subiu até
 * aqui e cobriu o jogo com "esta tela nao terminou de abrir" — o oposto exato
 * do que este arquivo existe para fazer, porque a tela tinha aberto inteira.
 *
 * A causa foi corrigida onde ela mora (o redesenho saiu de dentro da entrega,
 * ver `agendarRedesenho` em `trilha.js`). Isto aqui é a outra metade: **um
 * aviso benigno do navegador nunca pode trancar o jogo**, venha ele de um
 * observador que ainda não existe, de outra tela ou de um navegador que
 * resolva ser mais barulhento. Um guarda que grita em falso deixa de ser lido.
 */
const RUIDO_DO_NAVEGADOR = /ResizeObserver loop/i;

/**
 * **A VERSÃO MISTURADA, que se conserta sozinha** (19/12/2026).
 *
 * O GitHub Pages manda o navegador guardar cada arquivo por 10 minutos, um por
 * um. Logo depois de uma publicação dá para ter a página VELHA com o código NOVO:
 * ele procura um botão que aquela página não tem, e a tela para em "Cannot set
 * properties of null". Aconteceu com o Deck Builder minutos depois de subir, e
 * fechar e abrir não resolvia — o navegador devolvia a mesma página guardada.
 *
 * Então, na URL, a falha que tem essa cara baixa os arquivos da tela de novo, por
 * fora do cache, e recarrega. UMA vez: se o erro volta, é defeito de verdade, e a
 * faixa aparece. Fica de fora:
 *   • depois do primeiro toque ou tecla — recarregar jogaria fora o que a pessoa fez;
 *   • o duelo, que seria aberto duas vezes no motor;
 *   • a falha de rede, que não é versão e repetiria à toa.
 */
const REFEITO_POR = 15 * 60 * 1000;
let mexeu = false;
for (const gesto of ['pointerdown', 'keydown']) window.addEventListener(gesto, () => { mexeu = true; }, true);

function pareceVersaoMisturada(x) {
  return (x instanceof TypeError || x instanceof ReferenceError || x instanceof SyntaxError)
    && !/fetch|network|load failed/i.test(x.message);
}

/** Pode tentar de novo? Responde `true` uma vez por tela a cada 15 minutos. */
function podeRefazer(x) {
  const l = globalThis.location;
  if (mexeu || l?.protocol !== 'https:' || /duel\.html$/.test(l.pathname) || !pareceVersaoMisturada(x)) return false;
  try {
    const chave = `ygo:boot-refeito:${l.pathname}`;
    if (Date.now() - Number(sessionStorage.getItem(chave) ?? 0) < REFEITO_POR) return false;
    sessionStorage.setItem(chave, String(Date.now()));
    return true;
  } catch { return false; }   // sem onde anotar, seria um laço
}

async function refazer(motivo) {
  mostrado = true;
  console.warn('[boot] versao misturada, buscando os arquivos de novo:', motivo);
  const daqui = new Set([location.href.split('#')[0]]);
  for (const { name } of performance.getEntriesByType('resource')) {
    if (new URL(name).origin === location.origin && /\.(js|css)(\?|$)/.test(name)) daqui.add(name);
  }
  const baixar = Promise.all([...daqui].map((u) => fetch(u, { cache: 'reload' }).catch(() => null)));
  await Promise.race([baixar, new Promise((r) => setTimeout(r, 8000))]);
  location.reload();
}

function mostrar(motivo, erro) {
  if (mostrado) return;
  if (RUIDO_DO_NAVEGADOR.test(motivo)) { console.warn('[boot]', motivo); return; }
  if (podeRefazer(erro)) return void refazer(motivo);
  mostrado = true;

  const faixa = document.createElement('div');
  faixa.id = 'bootguard';
  faixa.setAttribute('role', 'alert');
  // Estilo inline: uma folha nova é mais um arquivo para chegar, e este aviso
  // precisa funcionar justamente quando algo não chegou.
  faixa.style.cssText = [
    'position:fixed', 'left:0', 'right:0', 'top:0', 'z-index:99999',
    'background:#3a0d0d', 'color:#ffd7d7', 'border-bottom:1px solid #a33',
    'font:12px/1.5 monospace', 'padding:10px 14px', 'white-space:pre-wrap',
  ].join(';');

  const titulo = document.createElement('b');
  titulo.textContent = 'esta tela nao terminou de abrir';
  const corpo = document.createElement('div');
  // `textContent`: a mensagem vem de uma exceção, e uma delas pode carregar
  // texto vindo do servidor.
  corpo.textContent = motivo;
  const ajuda = document.createElement('div');
  ajuda.style.cssText = 'margin-top:6px;opacity:.75';
  ajuda.textContent = 'feche e abra o jogo. Se continuar, mande esta mensagem — '
                    + 'ela diz onde parou.';

  faixa.append(titulo, corpo, ajuda);
  (document.body ?? document.documentElement).prepend(faixa);

  // No console também: quem tem o F12 aberto quer a pilha, não a faixa.
  console.error('[boot] a pagina parou antes de terminar:', motivo);
}

function motivoDe(x) {
  if (x instanceof Error) return `${x.name}: ${x.message}`;
  const s = String(x ?? '');
  return s || 'erro desconhecido';
}

window.addEventListener('unhandledrejection', (e) => {
  const motivo = motivoDe(e?.reason);
  if (DE_PROPOSITO.test(motivo)) return;
  mostrar(motivo, e?.reason);
});

/**
 * **A VERSÃO DO SITE** (21/12/2026). Na URL, a tela que abriu com arquivos de
 * antes do último deploy, mas SEM quebrar, os baixa de novo e recarrega uma vez:
 * `versaosite.js`. Roda depois do `load`, quando a lista do que a tela carregou
 * está completa, e por import DINÂMICO: se aquele módulo faltar ou falhar, esta
 * rede de segurança continua de pé. A lista do navegador guarda 250 arquivos por
 * padrão, e uma tela com muitas imagens a encheria antes dos módulos.
 */
try { performance.setResourceTimingBufferSize?.(2000); } catch { /* fica a de fábrica */ }
const conferirVersao = () => {
  import('./versaosite.js').then((m) => m.conferirVersao(globalThis, () => mexeu)).catch(() => {});
};
if (document.readyState === 'complete') conferirVersao();
else window.addEventListener('load', conferirVersao, { once: true });

// Erro SÍNCRONO — inclusive o `import` que não resolveu, que é como uma página
// morre quando um módulo novo não viajou no `game.zip`. Nesse caso não há sequer
// a primeira linha do script da página: sem isto, tela parada e console vazio
// para quem não sabe abrir o F12.
window.addEventListener('error', (e) => {
  // Imagem/arte que não carregou dispara `error` com `target` sendo o elemento,
  // e não é uma falha de boot: as artes vêm da internet e faltam o tempo todo.
  if (e?.target && e.target !== window) return;
  mostrar(motivoDe(e?.error ?? e?.message), e?.error);
});

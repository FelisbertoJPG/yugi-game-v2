/**
 * **O DUELO NA ARENA** — a metade de `duel.html` que fala com o
 * `duel-server --arena` quando o jogo roda na URL (`ondeEstou() === 'web'`,
 * `hospedagem.js`). Plano em `SAIR-DO-EXE.md`, F2.
 *
 * No Game Local a tela MANDA o duelo inteiro ao motor da máquina dela: o deck,
 * o do NPC, o nível, o campo, as cartas do Card Builder. Num servidor público
 * isso seria deixar quem joga escolher o próprio adversário — então a arena
 * recebe só o ID do duelo registrado e monta o resto LENDO DO BANCO
 * (`arena_montar_duelo`). E ela não ignora o que sobra: RECUSA com 400 qualquer
 * chave a mais, para um front velho não sair achando que escolheu o deck.
 *
 * Por isso o corpo de cada rota sai daqui, filtrado, e não do `duel.html`. As
 * chaves aceitas são as do `SoEstasChaves(...)` de `WebServer.Arena.cs`, e
 * `arena.test.mjs` as LÊ de lá — escritas à mão nos dois idiomas, divergiriam
 * no primeiro campo novo, e o sintoma seria toda jogada voltando 400.
 *
 * Sem DOM: a tela passa o `fetch` e o relógio quando precisa (`acordarArena`).
 */

/** O que a JOGADA leva além do `duelo` — o resto (`jogador`, `sala`) é do Game Local. */
export const CHAVES_DA_JOGADA = Object.freeze(['action', 'arg', 'args']);

/**
 * O corpo que a arena aceita em cada rota, ou `null` quando a rota não existe
 * nela (`/espiar` — o raio-x é diagnóstico do motor LOCAL; numa arena ele leria a
 * mão do adversário de um servidor que qualquer um alcança).
 *
 * `duelo` é o id que `iniciar_duelo` devolveu. Sem ele não há o que mandar: a
 * arena não abre duelo que o banco não registrou.
 */
export function corpoDaArena(caminho, corpo, duelo) {
  if (!duelo) return null;
  if (caminho === '/start') return { duelo };
  if (caminho === '/respond') {
    const out = { duelo };
    for (const k of CHAVES_DA_JOGADA) if (corpo?.[k] !== undefined) out[k] = corpo[k];
    return out;
  }
  return null;
}

/**
 * O adeus da tela (`pagehide`, desistir, voltar para a home): a arena grava
 * `abandonado` se o duelo ainda estava vivo e solta o motor.
 *
 * O TOKEN vai no CORPO porque quem manda é o `sendBeacon`, e ele não manda
 * cabeçalho nenhum. Sem token não há adeus: a arena recusaria (401), e a sala
 * parada é recolhida pela faxina dela em `ARENA_OCIOSA_MIN` de qualquer jeito.
 */
export function corpoDoAdeus(duelo, token) {
  if (!duelo || !token) return null;
  return { duelo, token };
}

/**
 * O `Blob` do adeus, como `text/plain`.
 *
 * `application/json` num beacon para OUTRA origem não é um tipo "simples" do
 * CORS: o navegador teria de pedir licença antes (preflight), e um beacon não
 * pede — o Chrome simplesmente não o envia, calado. `text/plain` é simples e
 * passa direto; a arena lê o corpo como JSON sem olhar o `Content-Type`.
 */
export const TIPO_DO_ADEUS = 'text/plain;charset=UTF-8';

/**
 * A frase para a tela quando a arena recusa. O corpo dela é `{error}` com o
 * motivo já escrito para quem joga ("a arena está cheia agora…", "este duelo
 * já foi encerrado…") — mostrá-lo vale mais que um "http 409".
 */
export function motivoDaRecusa(status, corpo) {
  const dito = typeof corpo?.error === 'string' && corpo.error.trim() ? corpo.error.trim() : '';
  if (status === 401) return dito || 'sua sessão expirou — entre de novo';
  if (dito) return dito;
  if (status === 503) return 'o servidor de duelo está ocupado agora — tente de novo em instantes';
  if (status >= 500) return 'o servidor de duelo falhou — comece outro duelo';
  return `o servidor de duelo recusou (${status})`;
}

/**
 * **Acordar a arena antes do `/start`.**
 *
 * O plano grátis do Render DORME depois de 15 minutos sem ninguém e leva perto
 * de um minuto para voltar. O primeiro duelo do dia ficaria esse tempo com a
 * mesa vazia e nenhuma palavra — e o jogador conclui que travou e fecha. Então a
 * tela pergunta primeiro se ela está de pé e, se a resposta não vier logo
 * (`avisoMs`), ACENDE o aviso (`aoDemorar`), uma vez só.
 *
 * **A pergunta vai à RAIZ, e nunca ao `/health`** (19/12/2026). A EasyPrivacy,
 * a lista que o bloqueador do Opera e o uBlock usam, tem a regra
 * `||onrender.com/health`: o pedido morria dentro do navegador, a tela concluía
 * que a arena dormia e gastava o `prazoMs` inteiro (2 min) em TODO duelo, com
 * ela acordada. A raiz não existe na arena, e é o 404 DELA que prova que está de
 * pé: o proxy do Render, enquanto a acorda, não manda o CORS, e aí o `fetch`
 * lança. O `/health` continua sendo do Render (`healthCheckPath`).
 *
 * Tenta até `prazoMs`. Não acordando, devolve `false` e a tela tenta o `/start`
 * assim mesmo — é ele que dá a mensagem de erro de verdade.
 *
 * `fetch`, `agora` e `esperar` vêm de fora para o teste rodar sem rede e sem
 * relógio de verdade.
 */
export async function acordarArena(base, {
  aoDemorar = () => {},
  fetch: buscar = globalThis.fetch,
  agora = () => Date.now(),
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  avisoMs = 2500,
  prazoMs = 120_000,
  intervaloMs = 3000,
  tentativaMs = 15_000,
} = {}) {
  const inicio = agora();
  let avisou = false;
  const talvezAvisar = () => {
    if (!avisou && agora() - inicio >= avisoMs) { avisou = true; aoDemorar(); }
  };

  // O aviso não pode esperar a PRIMEIRA tentativa voltar: num servidor
  // dormindo é ela que demora o minuto inteiro.
  const relogio = setInterval(talvezAvisar, 500);
  try {
    for (;;) {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const corte = ctl ? setTimeout(() => ctl.abort(), tentativaMs) : null;
      try {
        const r = await buscar(`${base}/`, { cache: 'no-store', signal: ctl?.signal });
        if (r?.ok || r?.status === 404) return true;
      } catch { /* dormindo, ou a rede piscou: tenta de novo */ }
      finally { if (corte) clearTimeout(corte); }

      talvezAvisar();
      if (agora() - inicio >= prazoMs) return false;
      await esperar(intervaloMs);
    }
  } finally {
    if (relogio) clearInterval(relogio);
  }
}

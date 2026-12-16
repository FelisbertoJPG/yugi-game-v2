/**
 * **O DUELO ENTRE JOGADORES NA ARENA**, o lado da tela (etapa 3 do PVP,
 * 16/12/2026). O servidor é `src/arena/WebServer.ArenaPvp.cs` (etapa 2).
 *
 * Tem a MESMA cara da ponte (`abrirPonte`, `ponte.js`), de propósito: o
 * `duel.html` já sabe jogar contra gente por ela — `responder`, a visão chegando
 * pelo callback, o fim pelo `aoEncerrar` — e trocar só o canal mantém um caminho
 * de desenho só. A diferença é de quem é o motor:
 *
 *   - na PONTE o motor roda no `.exe` de quem desafiou, e a visão do outro viaja
 *     pelo Supabase;
 *   - aqui o motor é do SERVIDOR. Cada um recebe só a própria visão, pela espera
 *     longa (`/pvp/aguardar`, até 15 s), numerada: quem perde uma volta pede
 *     "desde N" e recebe o que faltou, na ordem.
 *
 * O fim é do servidor (motor, desistência, 2 min sem jogar, queda). Esta tela
 * NÃO grava vencedor nenhum — o banco recusaria (`encerrar_partida`, 0077).
 *
 * As visões chegam na numeração do motor (jogador 0 = `jogador_a`) e saem daqui
 * já viradas para quem olha (`espelharVisao`), como na ponte.
 */
import { tokenValido, sessao } from './supabase.js';
import { espelharVisao } from './ponte.js';
import { motivoDaRecusa, TIPO_DO_ADEUS } from './arena.js';

/**
 * As chaves que cada rota aceita — as do `SoChaves(corpo, …)` de
 * `WebServer.ArenaPvp.cs`. A arena RECUSA chave a mais (400), e o
 * `arena.test.mjs` confere esta lista contra o C#.
 */
export const CHAVES_PVP = Object.freeze({
  entrar: ['partida'],
  jogar: ['partida', 'action', 'arg', 'args'],
  aguardar: ['partida', 'desde'],
  sair: ['partida', 'token'],
});

/** Quanto esperar para tentar de novo quando a rede pisca (a arena decide a queda, não a tela). */
const NOVA_TENTATIVA_MS = 1500;

/**
 * O fim que a arena manda (`{vencedor: assento|null, motivo}`) no formato da
 * ponte (`{vencedor: id da conta|null, motivo}`), que é o que `desfechoDoFim`
 * e o quadro de fim já entendem.
 */
export function fimNaLinguaDaSala(fim, sala) {
  if (!fim) return null;
  const v = fim.vencedor;
  return {
    vencedor: v === 0 ? sala.jogador_a : v === 1 ? sala.jogador_b : null,
    motivo: fim.motivo ?? null,
  };
}

/**
 * A frase do POR QUÊ no quadro de fim. `null` quando o tabuleiro já contou (o LP
 * zerou na frente dos dois).
 */
export function textoDoMotivo(motivo, venci) {
  switch (motivo) {
    case 'desistencia': return venci ? 'seu adversário desistiu' : 'você desistiu';
    case 'tempo': return venci ? 'o tempo do adversário acabou' : 'seu tempo acabou: 2 minutos sem jogar';
    case 'queda': return venci ? 'seu adversário saiu do duelo' : 'você ficou sem conexão com o duelo';
    case 'travou': return 'o duelo travou no servidor';
    case 'perdida': return 'o servidor reiniciou e o duelo se perdeu';
    case 'fim': case 'empate': return null;
    default: return 'a partida foi encerrada';
  }
}

/**
 * Abre o canal com a sala da arena.
 *
 * @param {object} sala         o que `carregarPartida` devolveu (`modo: 'arena'`)
 * @param {(visao) => void} aoAtualizar  cada visão nova PARA MIM, já virada
 * @param {(info) => void} aoEncerrar    o fim, no formato da ponte; uma vez só
 * @param {object} op
 * @param {string} op.base               o endereço da arena (`acharServidor()`)
 * @param {(r: {minhaVez: boolean|null, restamMs: number|null}) => void} [op.aoRelogio]
 * @param {(texto: string) => void} [op.aoAviso]  rede piscando, sessão vencida
 */
export function abrirArenaPvp(sala, aoAtualizar, aoEncerrar = () => {}, {
  base, aoRelogio = () => {}, aoAviso = () => {},
  fetch: buscar = (...a) => globalThis.fetch(...a),
  token = tokenValido,
} = {}) {
  let vivo = true;        // o laço ainda pergunta
  let terminou = false;   // a partida acabou para esta tela (fim recebido, ou eu desisti)
  let desde = 0;
  let laco = null;

  const entregar = (visao) => aoAtualizar(espelharVisao(visao, sala.meuJogador));

  function encerrarLocal(info) {
    if (terminou) return;
    vivo = false;
    terminou = true;
    aoRelogio({ minhaVez: null, restamMs: null });
    aoEncerrar(info ?? {});
  }

  /** Um pedido à arena. Recusa vira `Error` com a frase dela e o `status`. */
  async function pedir(rota, corpo) {
    const headers = { 'Content-Type': 'application/json' };
    const t = await token();
    if (t) headers.Authorization = `Bearer ${t}`;
    const r = await buscar(`${base}/pvp/${rota}`, { method: 'POST', headers, body: JSON.stringify(corpo) });
    let j = null;
    try { j = await r.json(); } catch { /* corpo que não é JSON */ }
    if (!r.ok) throw Object.assign(new Error(motivoDaRecusa(r.status, j)), { daArena: true, status: r.status });
    return j;
  }

  /** Entra na sala (a primeira entrada monta o duelo no servidor) e começa a ouvir. */
  async function iniciar() {
    await pedir('entrar', { partida: sala.id });
    laco ??= ouvir();
  }

  /**
   * O laço: pergunta "desde N" e espera. Cada volta traz as visões novas, o
   * relógio da vez e, no fim, o desfecho. Falha de rede não encerra nada — tenta
   * de novo; quem decide que a conexão caiu é a arena (30 s sem notícia).
   */
  async function ouvir() {
    while (vivo) {
      let pacote;
      try {
        pacote = await pedir('aguardar', { partida: sala.id, desde });
      } catch (e) {
        if (!vivo) return;
        // 404: a sala não existe mais na arena (o servidor reiniciou). Não há
        // como voltar a ela — o duelo morreu com o processo.
        if (e.status === 404) { encerrarLocal({ vencedor: null, motivo: 'perdida' }); return; }
        if (e.status === 403) { encerrarLocal({ vencedor: null, motivo: null }); return; }
        aoAviso(e.daArena ? e.message : 'a conexão com o servidor piscou — tentando de novo…');
        await new Promise((r) => setTimeout(r, NOVA_TENTATIVA_MS));
        continue;
      }
      if (!vivo) return;
      aoAviso('');
      for (const v of pacote?.visoes ?? []) entregar(v);
      if (Number.isInteger(pacote?.versao)) desde = pacote.versao;
      const vez = pacote?.relogio?.vez;
      aoRelogio({
        minhaVez: vez === 0 || vez === 1 ? vez === sala.meuJogador : null,
        restamMs: Number.isFinite(pacote?.relogio?.restamMs) ? pacote.relogio.restamMs : null,
      });
      if (pacote?.fim) { encerrarLocal(fimNaLinguaDaSala(pacote.fim, sala)); return; }
    }
  }

  /**
   * Eu joguei. A visão NÃO volta por aqui: chega pelo laço, como a do outro —
   * um caminho de desenho só. A exceção é a RECUSA (não era a minha vez, ação
   * que não combina com a pergunta): ela vem só para mim, e é aplicada aqui
   * para a pergunta voltar à tela.
   */
  async function responder(action, arg, args) {
    const corpo = { partida: sala.id, action, arg };
    if (args) corpo.args = args;
    const j = await pedir('jogar', corpo);
    if (j?.recusado && j.visao) entregar(j.visao);
  }

  /** O botão de desistir: o servidor fecha a partida e avisa o outro na hora. */
  async function desistir() {
    try { await pedir('sair', { partida: sala.id }); }
    finally { vivo = false; terminou = true; aoRelogio({ minhaVez: null, restamMs: null }); }
  }

  /**
   * A página está indo embora no meio do duelo (fechou a aba, voltou): conta
   * como desistência. `sendBeacon` porque `fetch` morre com a página; o token vai
   * no CORPO (o beacon não manda cabeçalho) e o tipo é `text/plain` (o
   * `application/json` para outra origem pediria licença ao CORS, e o beacon
   * não pede — simplesmente não sairia).
   *
   * Olha `terminou`, e não `vivo`: o `duel.html` chama `fechar()` no
   * `beforeunload`, que vem ANTES do `pagehide` — com `vivo`, o adeus nunca sairia.
   */
  function adeus() {
    if (terminou) return;
    vivo = false;
    terminou = true;
    const tok = sessao()?.access_token;
    if (!tok) return;
    const texto = JSON.stringify({ partida: sala.id, token: tok });
    try {
      if (!navigator.sendBeacon(`${base}/pvp/sair`, new Blob([texto], { type: TIPO_DO_ADEUS }))) {
        fetch(`${base}/pvp/sair`, { method: 'POST', keepalive: true, body: texto }).catch(() => {});
      }
    } catch { /* sem rede: a arena fecha por queda em 30 s */ }
  }

  return {
    iniciar,
    responder,
    desistir,
    adeus,
    souAnfitriao: false,
    naArena: true,
    meuJogador: sala.meuJogador,
    fechar() { vivo = false; },
  };
}

/**
 * O painel DUELISTAS da home (16/12/2026) — a porta do duelo entre jogadores.
 *
 * Nasceu da demo aprovada (`tools/prototipo-pvp.html`): o botão de Amigos do pé
 * da home virou um painel sempre aberto, com as abas [Online] e [Amigos].
 *
 *   - A home mostra só uma PRÉVIA (5 por aba, amigos antes) e o resumo contado.
 *     [Ver todos] abre uma tela PAGINADA, 20 por vez. Pedido do dono: a home não
 *     pode carregar 2 mil jogadores. Quem filtra, busca, ordena e conta é o banco
 *     (`duelistas_online`, migration 0076); daqui só sai "me dê a página N".
 *   - Tocar em alguém abre a FICHA (placar, o seu deck para o duelo, desafiar,
 *     conversar, adicionar ou remover amigo). Quem está em duelo aparece, mas não
 *     responde ao toque: não dá para chamar quem já joga.
 *   - Quem desafia ESPERA numa janela com a contagem do convite (30 s, o banco é
 *     quem diz quanto falta) e [Cancelar]. Quem é desafiado recebe a JANELA do
 *     convite por cima da tela, na hora, com [Recusar] e [Aceitar].
 *
 * O desafio aceito leva os dois ao `duel.html?partida=…` — o mesmo destino do
 * Multiplayer de sempre. Hoje esse duelo roda na PONTE (o motor no `.exe` de quem
 * desafiou), então na URL o [Desafiar] e o [Aceitar] ficam desligados com um
 * aviso: o duelo pelo navegador é a fase F4 (a arena), que vem depois.
 *
 * Texto de outra pessoa (nome, etiqueta) só entra por nó de texto, nunca por
 * `innerHTML`.
 */
import {
  duelistasOnline, desafiarJogador, estadoDaPartida, modoDaPartida, abandonar,
  pedirAmizade, removerAmigo, minhaPartida,
} from './multiplayer.js';
import { artesDe, caminhoDoIcone, PADRAO } from './icones.js';
import { textoVistoEm } from './vistoem.js';
import { ehWeb } from './hospedagem.js';

export const PREVIA = 5;          // quantos a home mostra por aba
export const POR_PAGINA = 20;     // quantos o "ver todos" traz por vez
const PRAZO_PADRAO_MS = 30_000;   // só se o banco não disser (servidor sem a 0076)
const RELER_MS = 30_000;          // a prévia se relê sozinha; a página paginada, não

const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Cria um elemento. Filho string vira NÓ DE TEXTO — é o que deixa nome de gente seguro. */
function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const f of filhos.flat(Infinity)) {
    if (f == null || f === false) continue;
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return el;
}

/**
 * `replaceChildren` com a MESMA regra do `h()`: as listas viram filhos e o
 * `null` some. O nativo não faz nenhuma das duas — escrevia "null" e
 * "[object HTMLButtonElement],…" no painel (16/12/2026), porque os itens vêm de
 * `.map()` e os blocos opcionais de `cond ? x : null`.
 */
function por(el, ...filhos) {
  el.replaceChildren(...filhos.flat(Infinity).filter((f) => f != null && f !== false));
}

// ------------------------------------------------------------ os ícones de quem aparece
// `duelistas_online` devolve o `icone_id`, não a arte (a policy de `perfis` não
// deixaria). As artes são pedidas só para quem está NA TELA, e guardadas.
const artes = new Map();
async function garantirArtes(ids) {
  const faltam = [...new Set(ids.filter((id) => id && !artes.has(id)))];
  if (!faltam.length) return;
  try {
    const m = await artesDe(faltam);
    for (const id of faltam) artes.set(id, m?.get?.(id) ?? null);
  } catch { for (const id of faltam) artes.set(id, null); }
}
function imgIcone(iconeId) {
  const img = h('img', { alt: '', loading: 'lazy', src: caminhoDoIcone(artes.get(iconeId)) });
  img.onerror = () => { img.onerror = null; img.src = PADRAO; };
  return img;
}
const avatar = (iconeId) => h('span', { class: 'dl-av' }, imgIcone(iconeId));

function estadoEmTexto(j) {
  if (j.estado === 'offline') {
    const v = textoVistoEm(j.visto_em);
    return [h('i', { class: 'dl-ponto fora' }), v ? `fora do jogo · visto ${v}` : 'fora do jogo'];
  }
  if (j.estado === 'duelo') return [h('i', { class: 'dl-ponto duelo' }), j.contra ? `em duelo contra ${j.contra}` : 'em duelo'];
  return [h('i', { class: 'dl-ponto livre' }), `disponível · ${fmt(j.vitorias)} V · ${fmt(j.derrotas)} D`];
}

/**
 * @param {object} op
 * @param {HTMLElement} op.raiz               onde o painel mora na home
 * @param {() => string[]} op.decks           os nomes dos decks salvos no banco
 * @param {() => string|null} op.deckAtivo    o deck em uso (vem escolhido)
 * @param {(t: string) => void} op.toast
 * @param {(j: object) => void} op.abrirConversa
 * @param {(n: object, deck?: string) => Promise<{ok, erro, ir}>} op.aceitar   o de notificacoesvivo.js
 * @param {(n: object) => Promise<{ok, erro}>} op.recusar
 * @param {() => void} op.abrirBuscaAmigo     a busca por nome/etiqueta que já existe na lateral
 * @param {() => void} op.aoMudarAmigos       para a lateral se redesenhar
 */
export function montarDuelistas(op) {
  const naWeb = ehWeb();
  const est = { aba: 'online', dados: null, pedidos: [], deck: null, seq: 0 };

  // ------------------------------------------------------------ o painel na home
  const contaOnline = h('b');
  const contaAmigos = h('b');
  const contaPedidos = h('span', { class: 'dl-cont', hidden: true });
  const abaOnline = h('button', { class: 'dl-aba', role: 'tab', onclick: () => trocarAba('online') }, 'Online ', contaOnline);
  const abaAmigos = h('button', { class: 'dl-aba', role: 'tab', onclick: () => trocarAba('amigos') }, 'Amigos ', contaAmigos, contaPedidos);
  const corpo = h('div', { class: 'dl-lista' }, h('p', { class: 'dl-vazio' }, 'carregando…'));
  op.raiz.classList.add('dl-painel');
  por(op.raiz, h('div', { class: 'dl-abas', role: 'tablist' }, abaOnline, abaAmigos), h('div', { class: 'dl-corpo' }, corpo));

  function trocarAba(a) { est.aba = a; pintarAbas(); atualizar(); }
  function pintarAbas() {
    abaOnline.classList.toggle('sel', est.aba === 'online');
    abaAmigos.classList.toggle('sel', est.aba === 'amigos');
    const d = est.dados;
    contaOnline.textContent = d ? fmt(d.online) : '';
    contaAmigos.textContent = d ? `${fmt(d.amigos_no_jogo)}/${fmt(d.amigos)}` : '';
    abaAmigos.title = d ? `${d.amigos_no_jogo} de ${d.amigos} no jogo agora` : '';
    contaPedidos.hidden = !est.pedidos.length;
    contaPedidos.textContent = String(est.pedidos.length);
  }

  async function atualizar() {
    const meu = ++est.seq;
    const r = await duelistasOnline({ filtro: est.aba === 'online' ? 'livre' : 'amigos', limite: PREVIA });
    if (meu !== est.seq) return;   // resposta velha chegando depois não pinta
    if (!r.ok) {
      if (!est.dados) por(corpo, h('p', { class: 'dl-vazio' }, 'Não consegui ler quem está online agora.'));
      return;
    }
    est.dados = r.dados ?? null;
    await garantirArtes((est.dados?.itens ?? []).map((j) => j.icone_id));
    if (meu !== est.seq) return;
    pintarPainel();
  }

  const titulo = (t, n) => h('div', { class: 'dl-tit' }, h('span', {}, t), h('span', { class: 'dl-n' }, fmt(n)));
  const verTodos = (texto, qual) => h('button', { class: 'dl-ver', onclick: () => abrirTodos(qual) }, texto);

  function linha(j, { selo = false } = {}) {
    const toca = j.estado !== 'duelo';
    return h('button', { class: `dl-jog ${j.estado}`, disabled: !toca, onclick: () => abrirFicha(j) },
      avatar(j.icone_id),
      h('span', { class: 'dl-quem' },
        h('b', { class: 'dl-nm' }, j.usuario ?? '?', h('small', {}, `#${j.etiqueta ?? ''}`),
          // o nível de quem está na lista (0091: `duelistas_online` devolve `nivel`)
          j.nivel ? h('span', { class: 'nv-selo' }, `NV ${j.nivel}`) : null,
          selo && j.amigo ? h('span', { class: 'dl-amigo' }, 'amigo') : null),
        h('span', { class: 'dl-st' }, estadoEmTexto(j))),
      toca ? h('span', { class: 'dl-vai' }) : h('span', { class: 'dl-selo' }, 'em duelo'));
  }

  function linhaPedido(n) {
    const responder = async (aceita, botao) => {
      botao.disabled = true;
      const r = aceita ? await op.aceitar(n) : await op.recusar(n);
      botao.disabled = false;
      if (!r.ok) { op.toast(r.erro ?? 'não deu certo'); return; }
      est.pedidos = est.pedidos.filter((x) => x.chave !== n.chave);
      op.toast(aceita ? `${n.quem.usuario} agora é seu amigo` : 'pedido recusado');
      op.aoMudarAmigos?.();
      atualizar();
    };
    const sim = h('button', { class: 'dl-sim', 'aria-label': 'Aceitar' });
    const nao = h('button', { class: 'dl-nao', 'aria-label': 'Recusar' });
    sim.onclick = () => responder(true, sim);
    nao.onclick = () => responder(false, nao);
    return h('div', { class: 'dl-pedido' },
      avatar(null),
      h('span', { class: 'dl-quem' },
        h('b', { class: 'dl-nm' }, n.quem.usuario ?? '?', h('small', {}, `#${n.quem.etiqueta ?? ''}`)),
        h('span', { class: 'dl-st' }, 'quer ser seu amigo')),
      sim, nao);
  }

  function pintarPainel() {
    pintarAbas();
    const d = est.dados ?? { itens: [], online: 0, livres: 0, em_duelo: 0, amigos: 0, amigos_no_jogo: 0 };
    const itens = d.itens ?? [];
    if (est.aba === 'online') {
      por(corpo,
        titulo('Disponíveis agora', d.livres),
        itens.length ? itens.map((j) => linha(j, { selo: true }))
          : h('p', { class: 'dl-vazio' }, 'Ninguém disponível agora. Quem sair de um duelo aparece aqui.'),
        h('p', { class: 'dl-resumo' }, `${fmt(d.livres)} disponíveis · ${fmt(d.em_duelo)} em duelo`),
        d.online > 0 ? verTodos(`Ver todos os ${fmt(d.online)} online`, 'online') : null);
    } else {
      por(corpo,
        est.pedidos.length ? [titulo('Pedidos de amizade', est.pedidos.length), est.pedidos.map(linhaPedido)] : null,
        titulo('Seus amigos', d.amigos),
        itens.length ? itens.map((j) => linha(j))
          : h('p', { class: 'dl-vazio' }, 'Você ainda não tem amigos. Adicione alguém pela ficha dele ou pela busca.'),
        d.amigos ? h('p', { class: 'dl-resumo' }, `${fmt(d.amigos_no_jogo)} no jogo · ${fmt(d.amigos - d.amigos_no_jogo)} fora`) : null,
        d.amigos > PREVIA ? verTodos(`Ver todos os ${fmt(d.amigos)} amigos`, 'amigos') : null,
        h('button', { class: 'dl-ver dl-busca-amigo', onclick: () => op.abrirBuscaAmigo?.() }, 'Buscar e adicionar amigo'));
    }
  }

  // ------------------------------------------------------------ o seletor de deck
  function deckEscolhido() {
    const lista = op.decks?.() ?? [];
    if (est.deck && lista.includes(est.deck)) return est.deck;
    const ativo = op.deckAtivo?.();
    return ativo && lista.includes(ativo) ? ativo : (lista[0] ?? null);
  }
  function pintarDecks(alvo) {
    const lista = op.decks?.() ?? [];
    const sel = deckEscolhido();
    por(alvo, lista.length
      ? lista.map((nome) => h('button', {
          class: `dl-deck${nome === sel ? ' sel' : ''}`,
          onclick: () => { est.deck = nome; for (const el of document.querySelectorAll('.dl-decks')) pintarDecks(el); },
        }, nome))
      : h('p', { class: 'dl-vazio' }, 'Nenhum deck salvo. Monte um no Deck Builder para duelar.'));
  }

  // ------------------------------------------------------------ camadas por cima
  function camada(classe, ...filhos) {
    const c = h('div', { class: `dl-camada ${classe}`, hidden: true }, ...filhos);
    document.body.append(c);
    return c;
  }
  const abrir = (c) => { c.hidden = false; };
  const fechar = (c) => { c.hidden = true; };

  // ------------------------------------------------------------ a ficha
  const fi = {
    img: h('img', { alt: '' }), nome: h('b'), tag: h('small'), nv: h('span', { class: 'nv-selo' }), estado: h('p', { class: 'dl-fi-estado' }),
    v: h('b'), d: h('b'), taxa: h('b'), extra: h('div', { class: 'dl-extra' }),
    decks: h('div', { class: 'dl-decks so-online' }), erro: h('p', { class: 'dl-erro' }),
    desafiar: h('button', { class: 'dl-btn prim' }, 'Desafiar'),
  };
  fi.img.onerror = () => { fi.img.onerror = null; fi.img.src = PADRAO; };
  const folha = h('div', { class: 'dl-folha' },
    h('div', { class: 'dl-faixa' }, fi.img, h('div', { class: 'dl-sobre' }, fi.nome, fi.tag, fi.nv)),
    h('button', { class: 'dl-x', 'aria-label': 'Fechar', onclick: () => fecharFicha() }),
    h('div', { class: 'dl-fi-corpo' },
      fi.estado,
      h('div', { class: 'dl-numeros' },
        h('span', {}, fi.v, h('small', {}, 'vitórias')),
        h('span', {}, fi.d, h('small', {}, 'derrotas')),
        h('span', {}, fi.taxa, h('small', {}, 'aproveitamento'))),
      fi.extra,
      h('h3', { class: 'dl-rot so-online' }, 'Seu deck neste duelo'),
      fi.decks,
      h('p', { class: 'dl-regras so-online' }, 'Duelo valendo para o placar dos dois.'),
      fi.erro,
      h('div', { class: 'dl-botoes' }, h('button', { class: 'dl-btn sec', onclick: () => fecharFicha() }, 'Fechar'), fi.desafiar)));
  const cFicha = camada('dl-de-baixo', folha);
  cFicha.addEventListener('click', (e) => { if (e.target === cFicha) fecharFicha(); });
  let alvo = null;

  function abrirFicha(j) {
    alvo = j;
    const fora = j.estado === 'offline', livre = j.estado === 'livre';
    fi.img.src = caminhoDoIcone(artes.get(j.icone_id));
    fi.nome.textContent = j.usuario ?? '?';
    fi.tag.textContent = `#${j.etiqueta ?? ''}`;
    fi.nv.textContent = j.nivel ? `NÍVEL ${j.nivel}` : '';
    fi.nv.hidden = !j.nivel;
    const v = textoVistoEm(j.visto_em);
    fi.estado.textContent = fora ? (v ? `fora do jogo · visto ${v}` : 'fora do jogo')
      : livre ? 'disponível agora' : (j.contra ? `em duelo contra ${j.contra}` : 'em duelo');
    fi.estado.classList.toggle('ocupado', !livre && !fora);
    const total = (j.vitorias ?? 0) + (j.derrotas ?? 0);
    fi.v.textContent = fmt(j.vitorias); fi.d.textContent = fmt(j.derrotas);
    fi.taxa.textContent = total ? `${Math.round((100 * (j.vitorias ?? 0)) / total)}%` : '—';
    folha.classList.toggle('dl-fora', fora);
    por(fi.erro);
    pintarExtra(j);
    pintarDecks(fi.decks);
    fi.desafiar.disabled = !livre;
    fi.desafiar.textContent = fora ? 'Fora do jogo' : 'Desafiar';
    abrir(cFicha);
  }
  function fecharFicha() { fechar(cFicha); alvo = null; }

  function pintarExtra(j) {
    const bts = [];
    if (j.amigo) {
      if (j.estado !== 'offline') bts.push(h('button', { onclick: () => { fecharFicha(); op.abrirConversa?.(j); } }, 'Conversar'));
      const rem = h('button', { class: 'mal' }, 'Remover amigo');
      // Dois toques, sem janela do navegador: o primeiro arma, o segundo remove.
      rem.onclick = async () => {
        if (!rem.dataset.armado) { rem.dataset.armado = '1'; rem.textContent = 'Toque de novo para remover'; return; }
        rem.disabled = true;
        const r = await removerAmigo(j.id);
        if (!r.ok) { rem.disabled = false; fi.erro.textContent = r.erro; return; }
        op.toast(`${j.usuario} saiu da sua lista de amigos`);
        fecharFicha(); op.aoMudarAmigos?.(); atualizar();
      };
      bts.push(rem);
    } else {
      const add = h('button', {}, 'Adicionar amigo');
      add.onclick = async () => {
        add.disabled = true;
        const r = await pedirAmizade(j.etiqueta);
        if (!r.ok) { add.disabled = false; fi.erro.textContent = r.erro; return; }
        add.textContent = 'Pedido de amizade enviado';
      };
      bts.push(add);
    }
    por(fi.extra, ...bts);
  }

  fi.desafiar.onclick = async () => {
    const j = alvo;
    if (!j) return;
    const deck = deckEscolhido();
    if (!deck) { fi.erro.textContent = 'Salve um deck no Deck Builder para desafiar.'; return; }
    fi.desafiar.disabled = true;
    por(fi.erro);
    const r = await desafiarJogador(j.id, deck);
    fi.desafiar.disabled = false;
    if (!r.ok) {
      por(fi.erro, r.erro ?? 'não deu certo');
      // "Já está numa partida" agora é sempre uma partida VIVA: a parada o banco
      // fechou antes de recusar (0078). Então a saída é ir até ela — o duelo em
      // andamento, ou cancelar a sala que eu mesmo abri e ainda espera alguém.
      if (/ja esta numa partida/.test(r.erro ?? '')) {
        const p = await minhaPartida();
        if (p?.estado === 'em_andamento') {
          const ir = h('button', { class: 'dl-link' }, 'Voltar para o seu duelo');
          ir.onclick = () => { location.href = `duel.html?partida=${encodeURIComponent(p.id)}`; };
          fi.erro.append(' ', ir);
        } else if (p?.estado === 'aguardando') {
          const cancelar = h('button', { class: 'dl-link' }, 'Cancelar a sua sala e desafiar');
          cancelar.onclick = async () => {
            cancelar.disabled = true;
            await abandonar(p.id);
            fi.desafiar.click();
          };
          fi.erro.append(' ', cancelar);
        }
      }
      return;
    }
    fecharFicha();
    esperar(j, r.dados?.partida, r.dados?.restam_ms ?? PRAZO_PADRAO_MS);
  };

  // ------------------------------------------------------------ prazo (a barra que esvazia)
  function prazo() {
    const barra = h('i'), tempo = h('b');
    return { el: h('div', { class: 'dl-prazo' }, h('span', { class: 'dl-barra' }, barra), tempo),
      pintar(restam, total) { tempo.textContent = mmss(restam); barra.style.width = `${Math.max(0, Math.min(100, (100 * restam) / total))}%`; } };
  }

  // ------------------------------------------------------------ quem desafiou espera
  const es = { img: h('img', { alt: '' }), nome: h('b'), txt: h('p'), prazo: prazo(), cancelar: h('button', { class: 'dl-btn sec dl-largo' }, 'Cancelar desafio') };
  es.img.onerror = () => { es.img.onerror = null; es.img.src = PADRAO; };
  const cEspera = camada('dl-meio',
    h('div', { class: 'dl-caixa' },
      h('div', { class: 'dl-faixa' }, es.img, h('div', { class: 'dl-sobre' }, es.nome, h('small', {}, 'recebeu o seu desafio'))),
      h('div', { class: 'dl-caixa-corpo' }, h('span', { class: 'dl-chamada' }, 'Desafio enviado'), es.txt, es.prazo.el, es.cancelar)));
  let esperando = false;

  function esperar(j, partida, restamMs) {
    if (!partida) return;
    esperando = true;
    const total = Math.max(1000, restamMs), fim = Date.now() + total;
    es.img.src = caminhoDoIcone(artes.get(j.icone_id));
    es.nome.textContent = j.usuario ?? '?';
    es.txt.textContent = `Esperando ${j.usuario ?? 'o outro jogador'} aceitar. Se aceitar, o duelo começa na hora para os dois.`;
    es.prazo.pintar(total, total);
    abrir(cEspera);
    let acabou = false;
    const parar = () => { acabou = true; esperando = false; clearInterval(relogio); clearInterval(consulta); fechar(cEspera); };
    const irAoDuelo = () => { parar(); location.href = `duel.html?partida=${encodeURIComponent(partida)}`; };
    const relogio = setInterval(async () => {
      const r = fim - Date.now();
      es.prazo.pintar(r, total);
      if (r > 0 || acabou) return;
      clearInterval(relogio);
      // O aceite pode ter chegado no último instante: confere antes de desistir.
      if ((await estadoDaPartida(partida)) === 'em_andamento') return void irAoDuelo();
      parar();
      await abandonar(partida);
      op.toast(`${j.usuario} não respondeu a tempo`);
    }, 200);
    const consulta = setInterval(async () => {
      const e = await estadoDaPartida(partida);
      if (acabou) return;
      if (e === 'em_andamento') irAoDuelo();
      else if (e === 'abandonada' || e === 'encerrada') { parar(); op.toast(`${j.usuario} recusou o desafio`); atualizar(); }
    }, 1500);
    es.cancelar.onclick = async () => {
      parar();
      await abandonar(partida);
      op.toast('desafio cancelado');
    };
  }

  // ------------------------------------------------------------ quem foi desafiado decide
  const cv = {
    img: h('img', { alt: '' }), nome: h('b'), txt: h('p'), decks: h('div', { class: 'dl-decks' }),
    aviso: h('p', { class: 'dl-erro' }), prazo: prazo(),
    recusar: h('button', { class: 'dl-btn sec' }, 'Recusar'), aceitar: h('button', { class: 'dl-btn prim' }, 'Aceitar'),
  };
  cv.img.onerror = () => { cv.img.onerror = null; cv.img.src = PADRAO; };
  const cConvite = camada('dl-meio',
    h('div', { class: 'dl-caixa dele' },
      h('div', { class: 'dl-faixa' }, cv.img, h('div', { class: 'dl-sobre' }, cv.nome, h('small', {}, 'quer duelar com você'))),
      h('div', { class: 'dl-caixa-corpo' },
        h('span', { class: 'dl-chamada' }, 'Desafio para duelar'), cv.txt,
        h('h3', { class: 'dl-rot' }, 'Seu deck neste duelo'), cv.decks, cv.aviso, cv.prazo.el,
        h('div', { class: 'dl-botoes' }, cv.recusar, cv.aceitar))));
  let convite = null;

  /**
   * Chamado pela home quando uma notificação de DUELO é nova. Devolve se abriu a
   * janela — SÍNCRONO de propósito: com `false` (já há uma janela aberta, ou eu
   * mesmo estou esperando resposta) a home avisa por toast e o convite fica no sino.
   */
  function receberDesafio(n) {
    if (!n?.partida || convite || esperando) return false;
    const quando = Date.parse(n.quando ?? '');
    const restam = Number.isFinite(n.restamMs) ? n.restamMs
      : Number.isFinite(quando) ? PRAZO_PADRAO_MS - (Date.now() - quando) : PRAZO_PADRAO_MS;
    if (restam < 1000) return false;
    mostrarConvite(n, restam);
    return true;
  }

  async function mostrarConvite(n, restam) {
    const total = restam, fim = Date.now() + restam;
    convite = { n, fim, encerrar: null };
    fecharFicha();
    await garantirArtes([n.icone]);
    cv.img.src = caminhoDoIcone(artes.get(n.icone));
    cv.nome.textContent = n.quem?.usuario ?? '?';
    cv.txt.textContent = `${n.quem?.usuario ?? 'Alguém'} quer duelar com você agora.`;
    pintarDecks(cv.decks);
    // O duelo roda onde quem desafiou estava: 'arena' (URL) ou 'ponte' (.exe).
    // Aceitar do outro lugar abriria uma tela que não consegue jogar — então o
    // botão só acende quando o modo bate. Sem resposta do banco, deixa tentar.
    cv.aviso.textContent = '';
    cv.aceitar.disabled = true;
    modoDaPartida(n.partida).then((modo) => {
      if (convite?.n !== n) return;
      const daqui = modo === null || (modo === 'arena') === naWeb;
      cv.aceitar.disabled = !daqui;
      if (!daqui) {
        cv.aviso.textContent = modo === 'arena'
          ? 'Este duelo roda no servidor: aceite pelo jogo no navegador (a URL).'
          : 'Este duelo roda no jogo do PC: aceite por ele.';
      }
    }).catch(() => { if (convite?.n === n) cv.aceitar.disabled = false; });
    cv.prazo.pintar(total, total);
    abrir(cConvite);
    navigator.vibrate?.([90, 60, 90]);

    const encerrar = () => { clearInterval(relogio); convite = null; fechar(cConvite); };
    convite.encerrar = encerrar;
    const relogio = setInterval(() => {
      const r = fim - Date.now();
      cv.prazo.pintar(r, total);
      if (r <= 0) { encerrar(); op.toast(`O desafio de ${n.quem?.usuario ?? 'alguém'} expirou`); }
    }, 200);
    cv.aceitar.onclick = async () => {
      const deck = deckEscolhido();
      if (!deck) { cv.aviso.textContent = 'Salve um deck no Deck Builder para aceitar.'; return; }
      cv.aceitar.disabled = true;
      const r = await op.aceitar(n, deck);
      if (!r.ok) { cv.aceitar.disabled = false; cv.aviso.textContent = r.erro ?? 'não deu certo'; return; }
      encerrar();
      if (r.ir) location.href = r.ir;
    };
    cv.recusar.onclick = async () => { encerrar(); await op.recusar(n); };
  }

  // ------------------------------------------------------------ ver todos: UMA página por vez
  const T = { aba: 'online', filtro: 'livre', busca: '', pagina: 1, dados: null, seq: 0 };
  const td = {
    tit: h('b'), sub: h('small'), lista: h('div', { class: 'dl-todos-lista' }),
    pg: h('span'), ant: h('button', { class: 'dl-pg ant', 'aria-label': 'Página anterior' }),
    prox: h('button', { class: 'dl-pg prox', 'aria-label': 'Próxima página' }), nota: h('p', { class: 'dl-nota' }),
    busca: h('input', { class: 'dl-busca', type: 'search', placeholder: 'buscar por nome ou #etiqueta', autocomplete: 'off' }),
    abaOn: h('button', { class: 'dl-aba', role: 'tab' }, 'Online'), abaAm: h('button', { class: 'dl-aba', role: 'tab' }, 'Amigos'),
    chips: h('div', { class: 'dl-chips' },
      ...[['livre', 'Disponíveis'], ['duelo', 'Em duelo'], ['todos', 'Todos']].map(([f, t]) => h('button', { 'data-f': f }, t))),
  };
  const cTodos = camada('dl-todos',
    h('header', { class: 'dl-todos-topo' },
      h('button', { class: 'dl-ic volta', 'aria-label': 'Voltar', onclick: () => fecharTodos() }),
      h('div', { class: 'dl-todos-tit' }, td.tit, td.sub),
      h('button', { class: 'dl-ic atualiza', 'aria-label': 'Atualizar', onclick: () => carregarPagina() })),
    h('div', { class: 'dl-abas', role: 'tablist' }, td.abaOn, td.abaAm),
    h('div', { class: 'dl-todos-ctl' }, td.chips, td.busca),
    td.lista,
    h('div', { class: 'dl-pager' }, td.ant, td.pg, td.prox),
    td.nota);

  td.abaOn.onclick = () => { T.aba = 'online'; T.pagina = 1; carregarPagina(); };
  td.abaAm.onclick = () => { T.aba = 'amigos'; T.pagina = 1; carregarPagina(); };
  for (const b of td.chips.children) b.onclick = () => { T.filtro = b.dataset.f; T.pagina = 1; carregarPagina(); };
  td.ant.onclick = () => { if (T.pagina > 1) { T.pagina--; carregarPagina(); } };
  td.prox.onclick = () => { T.pagina++; carregarPagina(); };
  let buscaT = 0;
  td.busca.addEventListener('input', () => {
    clearTimeout(buscaT);
    buscaT = setTimeout(() => { T.busca = td.busca.value.trim(); T.pagina = 1; carregarPagina(); }, 300);
  });

  function abrirTodos(qual) {
    Object.assign(T, { aba: qual, filtro: 'livre', busca: '', pagina: 1, dados: null });
    td.busca.value = '';
    pintarTodos();
    abrir(cTodos);
    carregarPagina();
  }
  function fecharTodos() { fechar(cTodos); atualizar(); }

  async function carregarPagina() {
    const meu = ++T.seq;
    pintarControles();
    td.lista.classList.add('carregando');
    const r = await duelistasOnline({
      filtro: T.aba === 'online' ? T.filtro : 'amigos', busca: T.busca,
      limite: POR_PAGINA, offset: (T.pagina - 1) * POR_PAGINA,
    });
    if (meu !== T.seq) return;
    if (!r.ok) {
      td.lista.classList.remove('carregando');
      por(td.lista, h('p', { class: 'dl-vazio' }, 'Não consegui carregar agora. Toque em atualizar.'));
      return;
    }
    const paginas = Math.max(1, Math.ceil((r.dados?.total ?? 0) / POR_PAGINA));
    if (T.pagina > paginas) { T.pagina = paginas; carregarPagina(); return; }
    await garantirArtes((r.dados?.itens ?? []).map((j) => j.icone_id));
    if (meu !== T.seq) return;
    T.dados = r.dados;
    td.lista.classList.remove('carregando');
    pintarTodos();
  }

  function pintarControles() {
    const online = T.aba === 'online';
    td.abaOn.classList.toggle('sel', online);
    td.abaAm.classList.toggle('sel', !online);
    td.chips.hidden = !online;
    for (const b of td.chips.children) b.classList.toggle('sel', b.dataset.f === T.filtro);
    td.tit.textContent = online ? 'Online agora' : 'Seus amigos';
  }

  function pintarTodos() {
    pintarControles();
    const online = T.aba === 'online';
    const d = T.dados;
    if (!d) { td.sub.textContent = ''; por(td.lista, h('p', { class: 'dl-vazio' }, 'carregando…')); td.pg.textContent = ''; td.nota.textContent = ''; td.ant.disabled = td.prox.disabled = true; return; }
    const paginas = Math.max(1, Math.ceil(d.total / POR_PAGINA));
    td.sub.textContent = online ? `${fmt(d.online)} no jogo neste momento` : `${fmt(d.amigos_no_jogo)} no jogo agora`;
    por(td.lista, d.itens.length
      ? d.itens.map((j) => linha(j, { selo: online }))
      : h('p', { class: 'dl-vazio' }, T.busca ? `Ninguém com "${T.busca}".` : online ? 'Ninguém aqui agora.' : 'Você ainda não tem amigos.'));
    td.lista.scrollTop = 0;
    const rotulo = online ? ({ livre: 'disponíveis', duelo: 'em duelo', todos: 'online' })[T.filtro] : 'amigos';
    por(td.pg, `${fmt(T.pagina)} de ${fmt(paginas)}`, h('small', {}, `${fmt(d.total)} ${rotulo}`));
    td.ant.disabled = T.pagina <= 1;
    td.prox.disabled = T.pagina >= paginas;
    td.nota.textContent = `Na tela: ${d.itens.length} de ${fmt(d.total)}. O resto fica no servidor até você pedir a página.`;
  }

  // ------------------------------------------------------------ teclado e relógio da prévia
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!cFicha.hidden) fecharFicha();
    else if (!cTodos.hidden) fecharTodos();
  });
  setInterval(() => { if (!document.hidden && cTodos.hidden) atualizar(); }, RELER_MS);

  pintarAbas();
  atualizar();

  return {
    atualizar,
    receberDesafio,
    abrirFicha,
    /** A janela de espera, para quem desafiou por outro caminho (o cartão de amigo da lateral). */
    esperarResposta: esperar,
    /**
     * A lista inteira das notificações, a cada vez que ela muda. Dali saem os
     * pedidos de amizade (`meus_amigos`, não esta lista) e o FIM do convite
     * aberto: se ele sumiu antes do prazo, quem desafiou cancelou.
     */
    sincronizar(lista) {
      est.pedidos = (lista ?? []).filter((n) => n.tipo === 'amizade');
      pintarPainel();
      if (convite && !(lista ?? []).some((n) => n.tipo === 'duelo' && n.partida === convite.n.partida)) {
        const quem = convite.n.quem?.usuario ?? 'O outro jogador';
        const quase = convite.fim - Date.now() < 2000;   // sumiu por ter vencido: o relógio avisa
        convite.encerrar?.();
        if (!quase) op.toast(`${quem} cancelou o desafio`);
      }
    },
  };
}

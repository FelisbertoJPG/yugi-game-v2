/**
 * AS ANIMAÇÕES EM ANDAMENTO — propostas que ainda NÃO estão no jogo (13/12/2026).
 *
 * Moram em `tools/`, e não em `web/js/`, de propósito: nada daqui viaja no
 * Release. A bancada (`node tools/bancada-animacoes.mjs` → `animacoes.html`)
 * mostra estas propostas na parte "Em andamento", em cima das aprovadas.
 *
 * Mesmo contrato de `web/js/efeitostela.js`: cada uma recebe a CAMADA onde
 * desenhar, retângulos em pixels dessa camada e `aoTocar`, e não sabe de duelo
 * nem de som. Por isso, aprovada, ela MUDA de casa sem ser reescrita: a função
 * vai para `efeitostela.js`, o CSS de `ESTILO` vai para `css/efeitos.css`, e a
 * cena dela na bancada continua de pé, agora na parte "Aprovado".
 *
 * O que falta para cada uma ir ao jogo está escrito na página, no quadro dela.
 * É lá que se decide, e duas listas divergiriam.
 */

import { invocar, pousar, batida, PESOS } from '../web/js/efeitostela.js';

// O pouso com peso, a batida (a onda e os feixes) e os pesos são os da INVOCAÇÃO
// COM ONDA, aprovada em 13/12/2026 e hoje em `efeitostela.js`.

const VERSO = 'assets/back_card.png';   // pela PÁGINA, que mora sempre em `web/`
const acaso = (a, b) => a + Math.random() * (b - a);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const anda = (el, quadros, o) => el.animate(quadros, { fill: 'both', easing: 'ease-out', ...(typeof o === 'number' ? { duration: o } : o) }).finished.catch(() => {});
const noLugar = (r) => `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
const treme = (mesa, n) => mesa?.animate([0, n, -n * .7, n * .5, -n * .3, 0].map((v) => ({ translate: `${v}px ${-v * .6}px` })), 230);
const centro = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
function caixa(pai, css, html = '') {
  const e = document.createElement('div');
  e.className = 'efx';
  e.style.cssText = css;
  e.innerHTML = html;
  pai.append(e);
  return e;
}
/** A carta de pé no lugar `r` (a mesma de `efeitostela.js`: aprovada, esta cópia some). */
function carta(pai, r, arte, { deitada = false } = {}) {
  const e = caixa(pai, noLugar(r), '<div class="efx-c"><div class="efx-f"></div><div class="efx-f efx-v"></div></div>');
  const [frente, verso] = e.firstChild.children;
  frente.style.backgroundImage = `url("${arte || VERSO}")`;
  verso.style.backgroundImage = `url("${VERSO}")`;
  if (deitada) e.firstChild.style.transform = 'rotate(90deg) scale(.82)';
  return e;
}


// ==================================================================
// O ALVO — proposta de 13/12/2026
// ==================================================================
//
// O pedido: *"uma animação pra quando uma carta for alvo de efeito ou de escolha
// do player"*, com o Monster Reborn de exemplo — *"ativar, dar alvo, oponente
// recebe a info do alvo, 'revela', e então o monstro entra (com animação também,
// pode ser até uma diferente quando o efeito for de card que ativa revivendo
// outro)"*.
//
// A MIRA diz "isto vai em cima daquilo", que é o que a seta do ataque já diz: por
// isso tem a cor dela (`--red`, que muda com o estilo e com a cor do campo). Um
// fio sai da carta que ativou e corre até o alvo, e quatro cantos se fecham em
// volta dele.
//
// O alvo do Monster Reborn está DENTRO do Cemitério, e quem está do outro lado não
// tem como saber qual é: ele sai da pilha e se mostra no meio da mesa aos dois,
// com a mira junto. E RENASCE: sai do Cemitério sem cor, porque estava morto, e a
// cor volta quando ele bate na mesa.

const MIRA = 'var(--red, #e8472f)';

/** Até onde ir de `a` na direção `u` para sair do retângulo `r` (com folga). */
const borda = (r, u, folga) => Math.min(Math.abs(u.x) > 1e-6 ? (r.width / 2 + folga) / Math.abs(u.x) : Infinity, Math.abs(u.y) > 1e-6 ? (r.height / 2 + folga) / Math.abs(u.y) : Infinity);
const comFolga = (r, f) => ({ left: r.left - f, top: r.top - f, width: r.width + f * 2, height: r.height + f * 2 });

/**
 * A MIRA: o efeito tomando `alvo` (um retângulo: uma carta, ou a pilha do
 * Cemitério) a partir de `de` (a carta que ativou). O fio corre de uma borda à
 * outra, e na chegada os quatro cantos se fecham sobre o alvo com o som `alvo`.
 * O fio some; os cantos ficam. Devolve `levar(r, ms)`, que os leva junto com a
 * carta (o alvo que sai do Cemitério), e `soltar()`, que os apaga.
 */
export async function mirar(camada, { de, alvo, aoTocar = () => {} }) {
  const k = de.width / 84, a = centro(de), b = centro(alvo), d = Math.hypot(b.x - a.x, b.y - a.y) || 1, u = { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
  const ini = borda(de, u, 2 * k), fim = d - borda(alvo, u, 7 * k), L = Math.max(0, fim - ini), g = Math.atan2(u.y, u.x), th = 2.2 * k;
  const fio = caixa(camada, `left:${a.x + u.x * ini}px;top:${a.y + u.y * ini - th / 2}px;width:${L}px;height:${th}px;transform-origin:0 50%;z-index:7;border-radius:${th}px;background:linear-gradient(90deg,transparent,${MIRA} 35%);filter:drop-shadow(0 0 ${1.5 * k}px #000c)`);
  const ponta = caixa(camada, `left:${a.x + u.x * ini - 3.5 * k}px;top:${a.y + u.y * ini - 3.5 * k}px;width:${7 * k}px;height:${7 * k}px;border-radius:50%;z-index:8;background:#fff;box-shadow:0 0 0 ${1.6 * k}px ${MIRA}`);
  let r = comFolga(alvo, 5 * k);
  const caixaDaMira = caixa(camada, `${noLugar(r)}z-index:8;opacity:0;filter:drop-shadow(0 0 ${1.2 * k}px #000)`,
    ['left:0;top:0;border-width:var(--t) 0 0 var(--t)', 'right:0;top:0;border-width:var(--t) var(--t) 0 0', 'left:0;bottom:0;border-width:0 0 var(--t) var(--t)', 'right:0;bottom:0;border-width:0 var(--t) var(--t) 0']
      .map((c) => `<i style="position:absolute;${c};width:26%;aspect-ratio:1;border-style:solid;border-color:${MIRA}"></i>`).join(''));
  caixaDaMira.style.setProperty('--t', `${2.6 * k}px`);
  anda(fio, [{ transform: `rotate(${g}rad) scaleX(0)` }, { transform: `rotate(${g}rad) scaleX(1)` }], { duration: 280, easing: 'cubic-bezier(.5,0,.3,1)' });
  await anda(ponta, [{ transform: 'none' }, { transform: `translate(${u.x * L}px,${u.y * L}px)` }], { duration: 280, easing: 'cubic-bezier(.5,0,.3,1)' });
  aoTocar('alvo');
  anda(ponta, [{ opacity: 1, transform: `translate(${u.x * L}px,${u.y * L}px) scale(1)` }, { opacity: 0, transform: `translate(${u.x * L}px,${u.y * L}px) scale(2.4)` }], 220).then(() => ponta.remove());
  await anda(caixaDaMira, [{ opacity: 0, transform: 'scale(1.55)' }, { opacity: 1, transform: 'scale(.96)', offset: .75 }, { opacity: 1, transform: 'scale(1)' }], { duration: 230, easing: 'cubic-bezier(.3,.6,.4,1)' });
  anda(fio, [{ opacity: 1 }, { opacity: 0 }], { duration: 260, delay: 120 }).then(() => fio.remove());
  return {
    /** Leva os cantos para `novo` em `ms`, com a mesma curva da carta. */
    levar: (novo, ms, easing = 'cubic-bezier(.25,.8,.3,1)') => {
      const de0 = r; r = comFolga(novo, 5 * k * novo.width / alvo.width);
      return anda(caixaDaMira, [{ left: `${de0.left}px`, top: `${de0.top}px`, width: `${de0.width}px`, height: `${de0.height}px` },
        { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` }], { duration: ms, easing });
    },
    soltar: () => anda(caixaDaMira, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(1.12)' }], 200).then(() => caixaDaMira.remove()),
  };
}

/**
 * O ALVO NO CEMITÉRIO VOLTA À MESA (o Monster Reborn, o Call of the Haunted). Três
 * tempos, cada um avisado em `aoPasso`:
 *
 * 1. `revelar`: a carta sai da pilha (`de`) e vem para o meio da mesa, grande,
 *    aberta para os dois, com a mira junto (`mira`, o que `mirar` devolveu) e a
 *    mesa escurecendo por trás. É a parte "o adversário recebe a informação";
 * 2. segura (`segura` ms) e a mira se solta;
 * 3. `entrar`: desce para a zona (`para`). Em `renascer` ela veio SEM COR do
 *    Cemitério e a cor volta na batida, com a onda (e os `feixes`, se ligados);
 *    em `deck` ela se mostra com cor e entra com a invocação do deck (`estilo`).
 *
 * `palco`: a mesa inteira, para achar o meio. A carta da animação sai no fim:
 * quem chama desenha a de verdade.
 */
export async function reviverAlvo(camada, { de, para, palco, arte, mira = null, como = 'renascer', estilo = 'mesa', feixes: comFeixes = true, elemento = 'luz', corDaOnda = 'atributo', peso = 'leve', vizinhas = [], segura = 700, mesa = null, aoTocar = () => {}, aoPasso = () => {} }) {
  const w = para.width, h = para.height, k = w / 84, a = centro(de), m = centro(palco), s = Math.min(1.9, palco.height * .62 / h), s0 = de.width / w;
  const no = (p, esc = 1) => `translate(${p.x - a.x}px,${p.y - a.y}px) scale(${esc})`;
  const naOrigem = { left: a.x - w / 2, top: a.y - h / 2, width: w, height: h };
  const c = carta(camada, naOrigem, arte);
  c.style.zIndex = 6;
  const frente = c.firstChild.firstChild, morto = 'grayscale(1) brightness(.78) contrast(.95)';
  if (como === 'renascer') frente.style.filter = morto;
  const sombra = caixa(camada, `${noLugar(naOrigem)}z-index:5;border-radius:6px;background:#000;filter:blur(${w * .12}px);opacity:0`);
  const veu = caixa(camada, 'inset:0;z-index:4;background:#05070a;opacity:0');
  try {
    // 1. sai do Cemitério e se mostra
    aoPasso('revelar');
    aoTocar('comprar');
    anda(veu, [{ opacity: 0 }, { opacity: .42 }], 360);
    anda(sombra, [{ transform: no(a, s0), opacity: 0 }, { transform: `${no(m, s * .96)} translate(0px,${h * .08}px)`, opacity: .5 }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
    mira?.levar({ left: m.x - w * s / 2, top: m.y - h * s / 2, width: w * s, height: h * s }, 420);
    await anda(c, [{ transform: no(a, s0) }, { transform: no(m, s) }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
    aoTocar('levantar');
    await espera(segura);
    // 2. a informação foi dada: a mira se solta
    mira?.soltar();
    anda(veu, [{ opacity: .42 }, { opacity: 0 }], 300);
    anda(sombra, [{ opacity: .5 }, { opacity: 0 }], 200);
    aoPasso('entrar');
    const meio = { left: m.x - w * s / 2, top: m.y - h * s / 2, width: w * s, height: h * s };
    if (como !== 'renascer') {
      c.remove();
      await invocar(camada, { de: meio, para, arte, estilo, mesa, aoTocar });
      return;
    }
    // 3. renasce: desce, bate, e a cor volta
    const b = centro(para), P = PESOS[peso] ?? PESOS.leve, acima = (y) => `translate(${b.x - a.x}px,${b.y - a.y - y * k}px) scale(${1 + y / 90})`;
    await anda(c, [{ transform: no(m, s) }, { transform: acima(P.sobe) }], { duration: 420, easing: 'cubic-bezier(.45,.05,.35,1)' });
    const { tremendo } = await pousar(camada, c, para, { acima, fim: no(b), k, mesa, peso, vizinhas, aoTocar: (som) => { aoTocar(som); aoTocar('renascer'); } });
    frente.animate([{ filter: morto }, { filter: 'grayscale(0) brightness(1.35) contrast(1)', offset: .35 }, { filter: 'grayscale(0) brightness(1) contrast(1)' }], { duration: 520, easing: 'ease-out', fill: 'both' });
    const D = para.height * 2.7 * P.onda;
    batida(camada, para, { elemento, corDaOnda, comFeixes, D, antes: c, k });
    await Promise.all([espera(520), tremendo]);
  } finally {
    c.remove(); sombra.remove(); veu.remove();
  }
}

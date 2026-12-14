/**
 * AS ANIMAÇÕES DAS CARTAS — comprar, invocar, atacar, ativar e ser destruída
 * (12/12/2026, as que o dono escolheu em `sons.html`), entrar na mão e
 * embaralhar, e as Espadas da Luz Reveladora (13/12/2026, aprovadas na bancada
 * `animacoes.html`).
 *
 * Cada uma recebe a CAMADA onde desenhar (no duelo o `#fx`; na Loja e no Deck
 * Builder o palco da prévia), retângulos em pixels dessa camada e a arte. Nenhuma
 * sabe de duelo, de som ou de quem está jogando: o som sai por `aoTocar`, no
 * instante em que tem de soar. É o que faz a prévia da Loja ser a MESMA animação
 * que se compra.
 *
 * As medidas foram desenhadas para uma carta de 84px; `k` acerta o resto.
 * As peças saem do documento sozinhas no fim, inclusive se algo falhar no meio.
 */
import { acender, CORES } from './elementos.js';

const VERSO = 'assets/back_card.png';   // pela PÁGINA, que mora sempre em `web/`
const acaso = (a, b) => a + Math.random() * (b - a);
export const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const anda = (el, quadros, o) => el.animate(quadros, { fill: 'both', easing: 'ease-out', ...(typeof o === 'number' ? { duration: o } : o) }).finished.catch(() => {});
const centro = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

function caixa(pai, css, html = '') {
  const e = document.createElement('div');
  e.className = 'efx';
  e.style.cssText = css;
  e.innerHTML = html;
  pai.append(e);
  return e;
}
const noLugar = (r) => `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;

/** A carta de pé no lugar `r`, com frente e verso. `arte` vazia = só o verso. */
function carta(pai, r, arte, { virada = false, deitada = false } = {}) {
  const e = caixa(pai, noLugar(r), '<div class="efx-c"><div class="efx-f"></div><div class="efx-f efx-v"></div></div>');
  const [frente, verso] = e.firstChild.children;
  frente.style.backgroundImage = `url("${arte || VERSO}")`;
  verso.style.backgroundImage = `url("${VERSO}")`;
  e.firstChild.style.transform = `${deitada ? 'rotate(90deg) scale(.82) ' : ''}rotateY(${virada ? 180 : 0}deg)`;
  return e;
}

const treme = (mesa, n) => mesa?.animate([0, n, -n * .7, n * .5, -n * .3, 0].map((v) => ({ translate: `${v}px ${-v * .6}px` })), 230);

// ------------------------------------------------------------------ comprar

/** A carta sai do monte e chega na mão. Com `arte` ela vira no caminho (a minha). */
export async function comprar(camada, { de, para, arte = null, aoTocar = () => {} }) {
  const c = carta(camada, de, arte, { virada: true });
  const a = centro(de), b = centro(para), dx = b.x - a.x, dy = b.y - a.y, s = para.width / de.width;
  aoTocar('comprar');
  if (arte) c.firstChild.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], { duration: 280, fill: 'both' });
  await anda(c, [{ transform: 'none' }, { transform: `translate(${dx * .55}px,${dy * .45}px) scale(${(1 + s) / 2 * 1.14})`, offset: .5 }, { transform: `translate(${dx}px,${dy}px) scale(${s})` }], { duration: 330, easing: 'cubic-bezier(.3,.7,.3,1)' });
  c.remove();
}

// ------------------------------------------------------------------ invocar

/**
 * A carta sobe e desce na mesa. `estilo`: `mesa` (seca, a padrão), `pancada` (cai
 * do alto, com poeira) ou `energia` (pancada com anéis de luz).
 */
export async function invocar(camada, { de, para, arte = null, estilo = 'mesa', deitada = false, mesa = null, aoTocar = () => {} }) {
  const k = para.width / 84, forte = estilo !== 'mesa', lixo = [];
  const guarda = (css) => { const e = caixa(camada, css); lixo.push(e); return e; };
  const c = carta(camada, para, arte, { deitada });
  const a = centro(de ?? para), b = centro(para), alto = forte ? `translateY(${-17 * k}px) scale(1.42)` : `translateY(${-7 * k}px) scale(1.12)`;
  try {
    await anda(c, [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${de ? de.width / para.width : 1})` }, { transform: alto }], { duration: 230, easing: 'cubic-bezier(.3,.6,.4,1)' });
    if (forte) await espera(60);
    aoTocar(`invocacao-${estilo}`);
    await anda(c, [{ transform: alto }, { transform: 'none' }], { duration: forte ? 75 : 90, easing: 'ease-in' });
    if (!forte) return;
    treme(mesa, 5);
    for (let i = 0; i < 14; i++) {
      const g = i / 14 * 6.28, e = guarda(`left:${b.x}px;top:${b.y + para.height * .42}px;width:${9 * k}px;height:${9 * k}px;border-radius:50%;background:${estilo === 'energia' ? '#ffd25e' : '#b9b2a3'}`);
      anda(e, [{ transform: 'scale(1)', opacity: .8 }, { transform: `translate(${Math.cos(g) * acaso(60, 100) * k}px,${(Math.sin(g) * 24 - 8) * k}px) scale(.2)`, opacity: 0 }], acaso(300, 480));
    }
    if (estilo === 'energia') for (const atraso of [0, 110]) {
      const e = guarda(`${noLugar(para)}border:${3 * k}px solid #ffc21f;border-radius:6px;box-shadow:0 0 ${14 * k}px #ffb700`);
      anda(e, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.7,1.45)', opacity: 0 }], { duration: 480, delay: atraso });
    }
  } finally {
    c.remove();
    setTimeout(() => lixo.forEach((e) => e.remove()), 700);
  }
}

// ------------------------------------------------------------------ invocar com onda
//
// APROVADA na bancada em 13/12/2026 (era proposta em `tools/animacoes-em-andamento.js`).
//
// A ideia é do dono, vinda do jogo de Yu-Gi-Oh de um colega (um vídeo de tela,
// medido quadro a quadro): quando a carta BATE na mesa, sai dela uma ONDA — um
// anel de luz claro e translúcido, de bordas desfocadas e um véu fraco por
// dentro, que se abre do tamanho da carta até mais ou menos o dobro e some em
// pouco mais de meio segundo, com um segundo anel mais fraco logo atrás. O
// círculo de runas e o facho de luz de lá são a cara do jogo dele e ficaram de
// fora; os hologramas (a arte saindo da moldura) são outra ideia, para depois.
//
// O pouso é o da invocação de hoje (`invocar`, estilo `mesa`), um pouco mais
// alto, para a batida ter de onde vir. A luz é do branco quente da paleta
// grafite, nada de dourado.
//
// Os FEIXES vieram logo depois, do mesmo vídeo (lá eles sobem brancos): riscos
// de luz que sobem de trás da carta na batida, na cor do ATRIBUTO do monstro.

//
// É a invocação PADRÃO do jogo (o estilo `mesa`): quem comprou outro estilo na
// Loja continua com o dele (`invocar`). A carta que chega VIRADA também fica no
// `invocar` de sempre — a onda na cor do atributo e o peso pelo nível contariam
// ao adversário o que ela é.

/** A onda BRANCA: o branco quente da paleta (`--ink` #ece7db), um pouco mais aceso. */
const BRANCA = ['#fff6e0', '#fff6e0'];
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
/**
 * As cores da onda: as do ATRIBUTO, as mesmas dos feixes e do ataque (pedido do
 * dono, 13/12/2026), ou a branca. O miolo claro faz a borda; o meio, o véu e o
 * brilho em volta dela.
 */
const coresDaOnda = (elemento, cor = 'atributo') => (cor === 'branca' ? BRANCA : (CORES[elemento] ?? CORES.luz));

/**
 * Um anel de luz centrado em `b`, que se abre de `de` até 1 (em fração de `D`)
 * e apaga. O desenho é um degradê radial: vazio no meio, um véu fraco, a borda
 * clara e fina, e o desfoque por cima. `achatar` < 1 deita o anel no plano da
 * mesa. Entra ANTES da carta no documento: passa por baixo dela.
 */
function anelDaOnda(camada, b, D, { de = .34, forca = .95, atraso = 0, ms = 600, achatar = 1, k = 1, antes = null, cores = BRANCA }) {
  const [miolo, meio] = cores;
  const e = caixa(camada, `left:${b.x - D / 2}px;top:${b.y - D / 2}px;width:${D}px;height:${D}px;border-radius:50%;opacity:0;`
    + `background:radial-gradient(closest-side,${rgba(meio, 0)} 58%,${rgba(meio, .12)} 78%,${rgba(meio, .6)} 90%,${rgba(miolo, .95)} 94.5%,${rgba(meio, .35)} 97.5%,${rgba(meio, 0)});`
    + `filter:blur(${1.1 * k}px)`);
  if (antes) camada.insertBefore(e, antes);
  anda(e, [
    { transform: `scale(${de},${de * achatar})`, opacity: forca },
    { transform: `scale(${(de + 1) / 2},${(de + 1) / 2 * achatar})`, opacity: forca * .7, offset: .45 },
    { transform: `scale(1,${achatar})`, opacity: 0 },
  ], { duration: ms, delay: atraso, easing: 'cubic-bezier(.15,.6,.35,1)' }).then(() => e.remove());
  return e;
}

/**
 * O PESO da batida (pedido do dono, 13/12/2026): *"quando for uma invocação
 * tributo, ou um monstro de nível 7 ou mais, os cards ao redor balançarem e darem
 * uma leve chacoalhada, como se fosse um tremor no campo… carta de nível 4 ou
 * menos pode não ter tanto impacto (só um pouquinho pra não ficar sem sal)"*.
 *
 * - `leve`: a queda com peso e a mesa tremendo de leve;
 * - `tremor`: a mesma queda, e as cartas em volta chacoalham (`tremor`);
 * - `pesado`: a carta sobe mais, paira mais e cai mais forte, com o baque da
 *   Pancada e a onda abrindo maior; e as cartas da mesa SALTAM e caem de volta
 *   (do vídeo de um Slifer que o dono mandou: *"os cards literalmente balançam e
 *   levantam com o peso da summon"*). Só as das ZONAS: a mão e as pilhas (Deck,
 *   Cemitério, banidas, Extra) ficam paradas — pedido do dono.
 *
 * Quem escolhe é o NÍVEL (`pesoDoNivel`, em `efeitosduelo.js`; decidido pelo dono
 * na bancada, 13/12/2026): até 4 é `leve`, 5 e 6 é `tremor`, 7 ou mais é `pesado`.
 */
export const PESOS = {
  leve: { sobe: 18, paira: 21, pairaMs: 120, quedaMs: 150, quique: .975, mesa: 2.5, cartas: 0, som: 'invocacao-mesa', onda: 1 },
  tremor: { sobe: 18, paira: 21, pairaMs: 120, quedaMs: 150, quique: .97, mesa: 3.5, cartas: 1, salto: false, som: 'invocacao-mesa', onda: 1.1 },
  pesado: { sobe: 32, paira: 37, pairaMs: 200, quedaMs: 175, quique: .95, mesa: 4, cartas: 1.5, salto: true, som: 'invocacao-pancada', onda: 1.25 },
};
/** Quanto do som passa até o baque, medido no arquivo (o `invocar` usa os mesmos). */
const ATE_O_BAQUE = { 'invocacao-mesa': 85, 'invocacao-pancada': 75 };

/**
 * A INVOCAÇÃO COM ONDA. Mesmo contrato de `invocar` (a camada, de onde a carta
 * sai, para onde vai, a arte, `aoTocar`), mais `onda`:
 *
 * - `uma`: um anel só;
 * - `dupla`: um anel e outro mais fraco 110 ms atrás (como no jogo do colega);
 * - `deitada`: os dois achatados no plano da mesa, com uma poça de luz que
 *   acende embaixo da carta.
 *
 * `feixes` liga os riscos de luz na cor de `elemento` (o de `elementos.js`), e a
 * onda tem a mesma cor (`corDaOnda`: `atributo` ou `branca`). Os DEUSES têm
 * os deles: o aro de símbolos no lugar da onda, e os símbolos subindo no lugar
 * dos feixes (`batida`).
 *
 * A carta tem PESO (pedido do dono, 13/12/2026: *"ele desce meio rápido, sem
 * peso"*): sobe, paira um instante, cai acelerando com a sombra fechando embaixo
 * dela, e a mesa treme na batida. `peso` é um de `PESOS`; no `tremor` e no
 * `pesado` as cartas de `vizinhas` (os elementos delas na mesa) chacoalham.
 *
 * Na batida a carta acende um instante e a onda sai de baixo dela. A promessa
 * termina quando a carta assenta; a onda e os feixes seguem sozinhos e se apagam.
 */
export async function invocarComOnda(camada, { de, para, arte = null, deitada = false, mesa = null, onda = 'dupla', feixes: comFeixes = false, elemento = 'luz', corDaOnda = 'atributo', peso = 'leve', vizinhas = [], aoTocar = () => {} }) {
  const k = para.width / 84, P = PESOS[peso] ?? PESOS.leve, cores = coresDaOnda(elemento, corDaOnda);
  const c = carta(camada, para, arte, { deitada });
  const a = centro(de ?? para), b = centro(para), acima = (y) => `translateY(${-y * k}px) scale(${1 + y / 90})`;
  try {
    // sobe da mão devagar no fim, paira e CAI (`pousar`)
    await anda(c, [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${de ? de.width / para.width : 1})` }, { transform: acima(P.sobe) }], { duration: 300 + P.sobe * 3, easing: 'cubic-bezier(.2,.7,.3,1)' });
    const { tremendo } = await pousar(camada, c, para, { acima, k, mesa, peso, vizinhas, aoTocar });
    // a batida: o clarão na carta e a onda saindo de baixo dela
    const clarao = caixa(c, `inset:0;border-radius:4px;background:${cores[0]};${deitada ? 'transform:rotate(90deg) scale(.82);' : ''}`);
    anda(clarao, [{ opacity: 0 }, { opacity: .55, offset: .2 }, { opacity: 0 }], 260);
    const D = para.height * 2.7 * P.onda, achatar = onda === 'deitada' ? .56 : 1;
    if (onda === 'deitada') {
      const poca = caixa(camada, `left:${b.x - para.height * .85}px;top:${b.y - para.height * .48}px;width:${para.height * 1.7}px;height:${para.height * .96}px;border-radius:50%;opacity:0;background:radial-gradient(closest-side,${rgba(cores[1], .6)},${rgba(cores[1], 0)})`);
      camada.insertBefore(poca, c);
      anda(poca, [{ opacity: 0 }, { opacity: .7, offset: .15 }, { opacity: 0 }], 520).then(() => poca.remove());
    }
    batida(camada, para, { elemento, corDaOnda, onda, comFeixes, D, achatar, antes: c, k });
    await Promise.all([espera(260), tremendo]);   // a carta fica por cima enquanto o anel passa por ela, e a vez só volta quando a mesa assentou (ver `pousar`)
  } finally {
    c.remove();
  }
}

/**
 * O POUSO COM PESO: a carta `c` já está em `acima(sobe)`, acima da zona `para`
 * (`acima(y)` é a transformação dela a `y` de altura). Ela PAIRA um instante
 * (sobe mais um pouco, devagar) e CAI acelerando, como quem tem massa; a sombra
 * embaixo dela começa larga e fraca e fecha escura na batida. Bate, assenta num
 * quique curto, a mesa dá um tranco e, no `tremor` e no `pesado`, as `vizinhas`
 * chacoalham. Devolve `{ tremendo }`, que só se cumpre quando a última vizinha
 * assentou: quem chama ESPERA por ele antes de devolver a vez, porque a mesa é
 * redesenhada depois da invocação e o redesenho troca os elementos — e com eles
 * as animações. Foi o que fez o salto parecer um tremelique: ele era cortado
 * 260 ms depois do pouso, e as cartas longe nem saíam do lugar. `fim` é a transformação dela já na zona (vazia quando a carta
 * nasceu na própria zona). O som sai `ATE_O_BAQUE` antes do impacto.
 */
export async function pousar(camada, c, para, { acima, fim = '', k, mesa, peso = 'leve', vizinhas = [], aoTocar }) {
  const P = PESOS[peso] ?? PESOS.leve, f = P.sobe / 18;
  const sombra = caixa(camada, `${noLugar(para)}border-radius:6px;background:#000;filter:blur(${6 * k * f}px);opacity:0`);
  camada.insertBefore(sombra, c);
  const longe = `translate(${5 * k * f}px,${16 * k * f}px) scale(${1 + .14 * f})`, queda = 'cubic-bezier(.55,0,1,.45)', fraca = .3 / Math.sqrt(f);
  anda(sombra, [{ opacity: 0, transform: longe }, { opacity: fraca, transform: longe }], P.pairaMs);
  await anda(c, [{ transform: acima(P.sobe) }, { transform: acima(P.paira) }], { duration: P.pairaMs, easing: 'ease-in-out' });
  const cai = anda(c, [{ transform: acima(P.paira) }, { transform: fim || 'none' }], { duration: P.quedaMs, easing: queda });
  anda(sombra, [{ opacity: fraca, transform: longe }, { opacity: .62, transform: 'scale(.99)' }], { duration: P.quedaMs, easing: queda });
  await espera(Math.max(0, P.quedaMs - (ATE_O_BAQUE[P.som] ?? 85)));
  aoTocar(P.som);
  await cai;
  treme(mesa, P.mesa);
  const tremendo = P.cartas ? tremor(centro(para), vizinhas, { forca: P.cartas, salto: P.salto, k }) : Promise.resolve();
  anda(c, [{ transform: `${fim} scale(${P.quique})` }, { transform: `${fim} scale(${1 + (1 - P.quique) * .4})`, offset: .55 }, { transform: fim || 'none' }], { duration: 160 + (1 - P.quique) * 800, easing: 'ease-out' });
  anda(sombra, [{ opacity: .62 }, { opacity: 0 }], { duration: 320, delay: 60 }).then(() => sombra.remove());
  return { tremendo };
}

/**
 * O TREMOR NO CAMPO: as cartas da mesa (`vizinhas`, os elementos delas)
 * se mexem, e o abalo CORRE pela mesa junto com a onda: a mais perto do impacto
 * `b` começa primeiro, mas TODAS se mexem (o dono: *"a ideia é balançar todos os
 * cards em campo"*).
 *
 * Com `salto` é o abalo de uma PEDRA caindo na arena, e o que o faz pesado é o
 * TEMPO, não a força (o dono, depois de conferir: *"elas se tremem muito rápido,
 * não parece que caiu uma pedra"*): a carta é jogada para cima e um pouco para
 * LONGE do impacto, quase não para no alto, toca a mesa perto de 0,4 s depois,
 * dá um quique baixo e assenta inclinando devagar — 1,3 s no total. (Foi a
 * 2,3 s e alto demais, depois a 1,6 s com 0,65 s no ar; o dono: *"foi até
 * demais… eles podem cair um pouco mais rápido"*, e *"os cards flutuam muito
 * tempo no ar"*.) Sem `salto` é o chacoalhar curto.
 *
 * Mexe só nas propriedades `rotate`, `translate` e `scale`, que se somam ao
 * `transform` da carta: a deitada em defesa continua deitada, a da mão continua
 * no leque, e nada precisa ser desfeito no fim. Devolve a promessa de quando a
 * última assentou.
 */
function tremor(b, vizinhas, { forca = 1, salto = false, k = 1 }) {
  const subida = 'cubic-bezier(.15,.75,.35,1)', flutua = 'ease-in-out', queda = 'cubic-bezier(.55,0,.85,.4)';
  const fins = [];
  for (const el of vizinhas) {
    const r = el.getBoundingClientRect(), dx = r.left + r.width / 2 - b.x, dy = r.top + r.height / 2 - b.y, d = Math.hypot(dx, dy) || 1, espera0 = d / (1.5 * k);
    const lado = Math.random() < .5 ? -1 : 1;
    let quadros, duracao;
    if (salto) {
      const perto = Math.max(.75, 1 - d / (900 * k)), a = 4 * forca * perto * lado * acaso(.8, 1.2), y = 18 * forca * perto * k * acaso(.85, 1.15), s = 1 + .07 * perto;
      const ex = dx / d * 5 * k * perto, ey = dy / d * 3 * k * perto;   // o empurrão, para longe do impacto
      const em = (fx, fy, sobe) => `${(ex * fx).toFixed(1)}px ${(ey * fy - sobe).toFixed(1)}px`;
      quadros = [
        { rotate: '0deg', translate: '0 0', scale: '1', easing: subida },
        { rotate: `${a * .7}deg`, translate: em(.8, .8, y * .9), scale: `${1 + (s - 1) * .9}`, offset: .11, easing: flutua },
        { rotate: `${a}deg`, translate: em(1, 1, y), scale: `${s}`, offset: .17, easing: queda },
        { rotate: `${-a * .35}deg`, translate: em(.7, .7, 0), scale: '1', offset: .3, easing: subida },
        { rotate: `${-a * .4}deg`, translate: em(.55, .55, y * .18), scale: `${1 + (s - 1) * .2}`, offset: .38, easing: queda },
        { rotate: `${a * .15}deg`, translate: em(.35, .35, 0), scale: '1', offset: .47, easing: flutua },
        { rotate: `${-a * .05}deg`, translate: em(.1, .1, 0), scale: '1', offset: .72, easing: flutua },
        { rotate: '0deg', translate: '0 0', scale: '1' },
      ];
      duracao = 1300 + acaso(-60, 60);
    } else {
      const perto = Math.max(.5, 1 - d / (560 * k)), a = 2.4 * forca * perto * lado * acaso(.75, 1.15), y = 2.6 * forca * perto * k;
      quadros = [
        { rotate: '0deg', translate: '0 0' },
        { rotate: `${a}deg`, translate: `0 ${-y}px`, offset: .16 },
        { rotate: `${-a * .7}deg`, translate: `0 ${y * .45}px`, offset: .38 },
        { rotate: `${a * .4}deg`, translate: `0 ${-y * .25}px`, offset: .6 },
        { rotate: `${-a * .15}deg`, translate: '0 0', offset: .8 },
        { rotate: '0deg', translate: '0 0' },
      ];
      duracao = 480 + 100 * forca;
    }
    fins.push(el.animate(quadros, { duration: duracao, delay: espera0, easing: salto ? 'linear' : 'ease-out' }).finished.catch(() => {}));
  }
  return Promise.all(fins);
}

// ------------------------------------------------------------------ os Deuses
// O segundo pedido do vídeo do Slifer: *"divinos, o aro pode ser arcos com
// escrituras e símbolos egípcios; o mesmo vale pra aura que ele levanta (levantar
// só os símbolos)"*. Vale para o atributo DIVINO (`elemento: 'divino'`).

/**
 * Os SÍMBOLOS, desenhados aqui em traço (o celular não tem a fonte dos
 * hieróglifos, e uma fonte que falta vira quadradinho). Caixa de 20 × 24.
 * São motivos do Egito antigo, de domínio comum: ankh, olho, djed, água, sol,
 * pena, cetro, junco, anel shen, ave, serpente.
 */
const GLIFOS = [
  'M10 2C6.5 2 6.5 9 10 10C13.5 9 13.5 2 10 2ZM10 10V22M4.5 12.5H15.5',
  'M2 9Q10 3 18 9Q10 14 2 9ZM10 9.2m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M8 13L6 20M12.5 12.5Q15.5 17 18 15.5',
  'M5 22H15M8 22V6M12 22V6M4.5 6H15.5M4.5 9H15.5M4.5 12H15.5',
  'M1 13L4 10L7 13L10 10L13 13L16 10L19 13M1 18L4 15L7 18L10 15L13 18L16 15L19 18',
  'M10 11m-5.5 0a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M10 11m-1.2 0a1.2 1.2 0 1 0 2.4 0a1.2 1.2 0 1 0-2.4 0M3 21H17',
  'M10 22V3Q15.5 6.5 13.5 14Q11.5 18.5 10 19.5',
  'M9 22V6L12.5 3L14 5.5M9 22L6.5 19.5M9 22L11.5 19.5',
  'M9 22V3Q14.5 5 12.5 10.5Q11 12.5 9 12M9 16L13 14.5',
  'M10 10m-5.5 0a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0M3 19.5H17',
  'M3 15Q7 6 13 8L18 6L16 10.5Q12.5 16.5 4.5 16.5ZM7.5 16.5V21M11 16V21',
  'M2 17Q5 10.5 8 17T14 17Q17 17 18 13L16 11.5',
];

/** O ponto do círculo de raio `r` no ângulo `g` (graus, zero em cima, no sentido do relógio). */
const noCirculo = (r, g) => [r * Math.sin(g * Math.PI / 180), -r * Math.cos(g * Math.PI / 180)];
const arcoDoAro = (r, g0, g1) => { const [x0, y0] = noCirculo(r, g0), [x1, y1] = noCirculo(r, g1); return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${g1 - g0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`; };

/**
 * O ARO DOS DEUSES: no lugar do anel de luz, ARCOS com uma faixa de símbolos
 * entre duas linhas finas. São três arcos, com três falhas entre eles, e o aro
 * GIRA enquanto se abre e apaga. Mesmo tamanho e mesmo lugar do `anel`.
 * `gira` é o sentido (o segundo aro gira ao contrário, mais por dentro).
 */
function aroDivino(camada, b, D, { k = 1, antes = null, cores = CORES.divino, atraso = 0, ms = 1150, forca = 1, gira = 1, simbolos = true }) {
  const [miolo, meio] = cores, N = 18, passo = 360 / N, falhas = [4, 10, 16];
  let tracos = '', faixa = '';
  falhas.forEach((f, i) => {
    const g0 = f * passo + passo / 2, g1 = falhas[(i + 1) % falhas.length] * passo - passo / 2 + (i === falhas.length - 1 ? 360 : 0);
    tracos += `<path d="${arcoDoAro(97, g0, g1)}"/><path d="${arcoDoAro(77, g0, g1)}"/>`;
  });
  if (simbolos) {
    for (let i = 0; i < N; i++) if (!falhas.includes(i)) faixa += `<g transform="rotate(${i * passo}) translate(0 -87) scale(.62) translate(-10 -12)"><path d="${GLIFOS[(i * 5) % GLIFOS.length]}"/></g>`;
  } else {
    tracos = `<circle r="90" stroke-dasharray="6 9"/>`;   // o aro de dentro: só um traço partido
  }
  const e = caixa(camada, `left:${b.x - D / 2}px;top:${b.y - D / 2}px;width:${D}px;height:${D}px;opacity:0;filter:drop-shadow(0 0 ${2.2 * k}px ${rgba(meio, .75)})`,
    `<svg viewBox="-100 -100 200 200" width="100%" height="100%" fill="none" stroke="${miolo}" stroke-linecap="round" stroke-linejoin="round"><g stroke-width="1.3">${tracos}</g><g stroke-width="2.4">${faixa}</g></svg>`);
  if (antes) camada.insertBefore(e, antes);
  anda(e, [
    { transform: `scale(.3) rotate(0deg)`, opacity: 0 },
    { transform: `scale(.5) rotate(${6 * gira}deg)`, opacity: forca, offset: .15 },
    { transform: `scale(.82) rotate(${16 * gira}deg)`, opacity: forca * .85, offset: .55 },
    { transform: `scale(1) rotate(${24 * gira}deg)`, opacity: 0 },
  ], { duration: ms, delay: atraso, easing: 'cubic-bezier(.15,.6,.35,1)' }).then(() => e.remove());
  return e;
}

/**
 * A AURA DOS DEUSES: no lugar dos feixes, só os SÍMBOLOS sobem, de trás da carta,
 * devagar, cada um no seu tempo, e somem no alto.
 */
function simbolosSobem(camada, r, { antes = null, cores = CORES.divino }) {
  const [miolo, meio] = cores, k = r.width / 84, n = 10;
  for (let i = 0; i < n; i++) {
    const t = (i + acaso(-.4, .4)) / (n - 1), w = acaso(18, 24) * k, x = r.left + r.width * (.08 + .84 * Math.min(1, Math.max(0, t))), y = r.top + r.height * acaso(-.05, .25), H = r.height * acaso(.9, 1.7), dx = acaso(-7, 7) * k;
    const e = caixa(camada, `left:${x - w / 2}px;top:${y - w * .6}px;width:${w}px;height:${w * 1.2}px;opacity:0;filter:drop-shadow(0 0 ${1.8 * k}px ${rgba(meio, .8)})`,
      `<svg viewBox="0 0 20 24" width="100%" height="100%" fill="none" stroke="${miolo}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${GLIFOS[(i * 3 + Math.floor(acaso(0, 3))) % GLIFOS.length]}"/></svg>`);
    if (antes) camada.insertBefore(e, antes);
    anda(e, [
      { opacity: 0, transform: 'translate(0,0) scale(.75)' },
      { opacity: .95, transform: `translate(${dx * .2}px,${-H * .18}px) scale(.95)`, offset: .2 },
      { opacity: .8, transform: `translate(${dx * .6}px,${-H * .6}px) scale(1.02)`, offset: .62 },
      { opacity: 0, transform: `translate(${dx}px,${-H}px) scale(1.06)` },
    ], { duration: acaso(1500, 2100), delay: acaso(0, 420), easing: 'cubic-bezier(.25,.6,.35,1)' }).then(() => e.remove());
  }
}

/** A onda e a aura da batida, para qualquer atributo: os Deuses têm as deles. */
export function batida(camada, para, { elemento, corDaOnda, onda = 'dupla', comFeixes, D, achatar = 1, antes, k }) {
  const b = centro(para), cores = coresDaOnda(elemento, corDaOnda);
  if (elemento === 'divino') {
    if (comFeixes) simbolosSobem(camada, para, { antes, cores });
    aroDivino(camada, b, D * 1.05, { k, antes, cores });
    if (onda !== 'uma') aroDivino(camada, b, D * .78, { k, antes, cores, atraso: 140, forca: .6, ms: 1050, gira: -1, simbolos: false });
    return;
  }
  if (comFeixes) feixes(camada, para, { elemento, antes });
  anelDaOnda(camada, b, D, { k, achatar, antes, cores });
  if (onda !== 'uma') anelDaOnda(camada, b, D * .9, { k, achatar, antes, cores, atraso: 110, forca: .5, ms: 640 });
}

/**
 * Os FEIXES: riscos de luz na cor do ATRIBUTO, que sobem de trás da carta na
 * batida. As cores são as do ataque (`CORES`, em `elementos.js`): o verde do
 * vento, o azul da água, o roxo das trevas. Ficam ATRÁS da carta (`antes`) e
 * saem por cima dela, sem cobrir a arte; os do meio sobem mais alto. Duram
 * mais de um segundo e sobem devagar (pedido do dono: *"um lifetime maior e um
 * pouco mais lenta a movimentação"*). Um véu largo
 * e fraco por trás deles é o que faz parecer luz, e não linhas.
 */
function feixes(camada, r, { elemento = 'luz', antes = null }) {
  const [miolo, meio] = CORES[elemento] ?? CORES.luz, k = r.width / 84, base = r.top + r.height * .14, n = 7;
  const poe = (css) => { const e = caixa(camada, `${css};transform-origin:50% 100%;opacity:0;mix-blend-mode:screen`); if (antes) camada.insertBefore(e, antes); return e; };
  const veu = poe(`left:${r.left + r.width * .1}px;top:${base - r.height * 1.6}px;width:${r.width * .8}px;height:${r.height * 1.6}px;filter:blur(${7 * k}px);background:linear-gradient(to top,${meio}00,${meio}66 35%,${meio}00)`);
  anda(veu, [{ opacity: 0, transform: 'scaleY(.3)' }, { opacity: .8, transform: 'scaleY(1)', offset: .22 }, { opacity: .55, transform: 'scaleY(1.05)', offset: .6 }, { opacity: 0, transform: 'scaleY(1.12)' }], 1500).then(() => veu.remove());
  for (let i = 0; i < n; i++) {
    const t = Math.min(1, Math.max(0, (i + acaso(-.35, .35)) / (n - 1))), centro = 1 - Math.abs(t - .5) * 1.4;
    const w = acaso(1.6, 3.6) * k * (.7 + centro * .5), H = r.height * acaso(.9, 1.3) * (.8 + centro * .9), x = r.left + r.width * (.1 + .8 * t);
    const e = poe(`left:${x - w / 2}px;top:${base - H}px;width:${w}px;height:${H}px;border-radius:${w}px;filter:blur(${.5 * k}px);background:linear-gradient(to top,${meio}00,${meio} 18%,${miolo} 58%,${miolo}00)`);
    anda(e, [
      { opacity: 0, transform: 'translateY(0) scaleY(.08)' },
      { opacity: .95, transform: `translateY(${-H * .04}px) scaleY(1)`, offset: .22 },
      { opacity: .75, transform: `translateY(${-H * .14}px) scaleY(1.02)`, offset: .6 },
      { opacity: 0, transform: `translateY(${-H * .3}px) scaleY(.75)` },
    ], { duration: acaso(1100, 1500), delay: acaso(0, 260), easing: 'cubic-bezier(.25,.6,.35,1)' }).then(() => e.remove());
  }
}

// ------------------------------------------------------------------ atacar

/** Quanto tempo do som do golpe passa até o baque (medido no arquivo). */
const BAQUE = 270;

/**
 * O golpe: a carta LEVANTA, recua na diagonal enquanto o elemento se junta em
 * volta, voa até o alvo, bate e volta. `aoBater` é o instante do impacto; quem
 * chama faz a carta atingida quebrar ali. A promessa termina com ela de volta.
 *
 * Ela encosta no alvo e não para em cima dele: cobrindo a carta atacada, parecia
 * que era a ATACADA que saía voando (o relato "o card alvejado vai pra mão do
 * oponente").
 */
export async function golpear(camada, { de, alvo, arte, elemento = 'luz', mesa = null, aoTocar = () => {}, aoBater = () => {} }) {
  const k = de.width / 84, a = centro(de), b = centro(alvo), dist = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(dist > 1)) return;                         // sem direção não há golpe, e 0/0 sumiria com a carta
  const ux = (b.x - a.x) / dist, uy = (b.y - a.y) / dist, lado = ux >= 0 ? -1 : 1;
  // recua para trás E para o lado: a diagonal que arma o salto
  const rx = -ux * de.height * .46 + uy * lado * de.width * .42, ry = -uy * de.height * .46 - ux * lado * de.width * .42;
  const corrida = Math.max(dist * .35, dist - de.height * .62), fx = ux * corrida, fy = uy * corrida;
  const sombra = caixa(camada, `${noLugar(de)}z-index:2;border-radius:8px;background:#000;filter:blur(${9 * k}px)`);
  const c = carta(camada, de, arte); c.style.zIndex = 4;
  const [claro, cor] = CORES[elemento] ?? CORES.luz;
  c.firstChild.style.boxShadow = `0 0 ${5 * k}px ${1.5 * k}px ${claro}, 0 0 ${24 * k}px ${7 * k}px ${cor}`;
  const aura = acender(camada, elemento, {
    w: de.width, h: de.height,
    onde: () => { const r = c.getBoundingClientRect(), o = camada.getBoundingClientRect(); return r.width ? { x: r.left - o.left + r.width / 2, y: r.top - o.top + r.height / 2 } : null; },
  });
  aura.forca(1);
  try {
    const armado = `translate(${rx}px,${ry}px) scale(1.3) rotate(${lado * 13}deg)`, armado2 = `translate(${rx * 1.18}px,${ry * 1.18}px) scale(1.34) rotate(${lado * 16}deg)`;
    const bate = `translate(${fx}px,${fy}px) scale(1.14) rotate(${-lado * 7}deg)`;
    anda(sombra, [{ opacity: .15, transform: 'none' }, { opacity: .5, transform: `translate(${rx * .5}px,${ry * .5 + 14 * k}px) scale(.94)` }], 320);
    await anda(c, [{ transform: 'none' }, { transform: armado }], { duration: 320, easing: 'cubic-bezier(.2,.8,.3,1)' });
    const voo = 165, pausa = 130;
    setTimeout(() => aoTocar(`golpe-${elemento}`), Math.max(0, pausa + voo - BAQUE));
    await anda(c, [{ transform: armado }, { transform: armado2 }], { duration: pausa, easing: 'ease-in-out' });
    anda(sombra, [{ opacity: .5 }, { opacity: 0 }], voo);
    await anda(c, [{ transform: armado2 }, { transform: bate }], { duration: voo, easing: 'cubic-bezier(.6,0,1,.6)' });
    aura.explode(a.x + ux * (dist - de.height * .18), a.y + uy * (dist - de.height * .18));
    treme(mesa, 8); aoBater();
    aura.forca(.25);
    await anda(c, [{ transform: bate }, { transform: `translate(${fx - ux * 14 * k}px,${fy - uy * 14 * k}px) scale(1.16) rotate(${-lado * 2}deg)` }], 110);
    aura.forca(0);
    await anda(c, [{ transform: `translate(${fx - ux * 14 * k}px,${fy - uy * 14 * k}px) scale(1.16) rotate(${-lado * 2}deg)` }, { transform: 'none' }], { duration: 290, easing: 'cubic-bezier(.4,0,.3,1)' });
  } finally {
    aura.apaga(); c.remove(); sombra.remove();
  }
}

// ------------------------------------------------------------------ ativar

/**
 * A carta que ATIVA um efeito: levanta do lugar com o brilho dourado, chama e
 * volta. `origem` é `campo` (a mesa, e também o Cemitério e as banidas) ou `mao`.
 *
 * Da mão ela também se REVELA: a minha dá a volta completa, mostrando a frente
 * para quem está do outro lado; a dele sobe de costas e vira para mim. Uma carta
 * baixada (`virada`) abre enquanto sobe. Com `para`, ela desce noutro lugar em vez
 * de voltar: a magia que sai da mão direto para a mesa.
 */
export async function ativar(camada, r, { arte, origem = 'campo', minha = true, virada = false, deitada = false, segura = 480, para = null, aoTocar = () => {} }) {
  const k = r.width / 84, mao = origem === 'mao', sobe = (mao ? -r.height * .62 : -r.height * .2) * (mao && !minha ? -1 : 1);
  const sombra = caixa(camada, `${noLugar(r)}z-index:2;border-radius:8px;background:#000;filter:blur(${9 * k}px);opacity:0`);
  const c = carta(camada, r, arte, { deitada }); c.style.zIndex = 4;
  const miolo = c.firstChild, reto = deitada ? 'rotate(90deg) scale(.82) ' : '';
  const halo = document.createElement('div');
  halo.className = 'efx-halo';
  halo.innerHTML = '<i></i><i></i><i></i><b></b>';
  halo.style.setProperty('--k', k);
  miolo.append(halo);
  const alto = `translateY(${sobe}px) scale(${mao ? 1.42 : 1.3})`;
  try {
    aoTocar('ativar');
    if (!mao) anda(sombra, [{ opacity: 0 }, { opacity: .55, transform: `translateY(${10 * k}px) scale(.95)` }], 260);
    const abre = virada || (mao && !minha) ? [180, 0] : mao ? [-360, 0] : null;
    if (abre) miolo.animate(abre.map((g) => ({ transform: `${reto}rotateY(${g}deg)` })), { duration: mao && minha ? 460 : 330, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' });
    await anda(c, [{ transform: 'none' }, { transform: alto }], { duration: mao ? 400 : 270, easing: 'cubic-bezier(.2,.9,.3,1.15)' });
    await espera(segura);
    halo.classList.add('sai');
    anda(sombra, [{ opacity: .55 }, { opacity: 0 }], 200);
    const a = centro(r), b = centro(para ?? r), volta = `translate(${b.x - a.x}px,${b.y - a.y}px) scale(${(para ?? r).width / r.width})`;
    if (para) setTimeout(() => aoTocar('invocacao-mesa'), 190);
    await anda(c, [{ transform: alto }, { transform: volta }], { duration: para ? 250 : 210, easing: 'ease-in' });
  } finally {
    c.remove(); sombra.remove();
  }
}

// ------------------------------------------------------------------ destruir

/**
 * A carta destruída. `estilo` é um de `DESTRUICOES` (efeitosduelo.js); `gy` é o
 * lugar para onde ela vai, e só a `rachada` (a padrão) faz a viagem à vista: ela
 * racha e segue rachada para o Cemitério. Nas outras não sobra carta para viajar.
 */
export async function destruir(camada, r, { arte, estilo = 'rachada', deitada = false, gy = null, mesa = null, aoTocar = () => {} }) {
  const k = r.width / 84, W = r.width, H = r.height, lixo = [];
  const raiz = caixa(camada, `${noLugar(r)}z-index:5`);
  if (deitada) raiz.style.transform = 'rotate(90deg) scale(.82)';
  // um deslocamento da TELA, nas medidas da carta: deitada, o "para baixo" dela é outro
  const d = (x, y) => (deitada ? `${y / .82}px,${-x / .82}px` : `${x}px,${y}px`);
  const paraCima = deitada ? 'to left' : 'to top';
  const novo = (css, html) => caixa(raiz, css, html);
  const pedaco = (clip) => novo(`inset:0;background:url("${arte || VERSO}") center/100% 100%;clip-path:${clip}`);
  const inteira = () => pedaco('inset(0 round 4px)');
  const solto = (x, y, w, h, css) => novo(`left:${x}px;top:${y}px;width:${w}px;height:${h}px;${css}`);
  const clarao = (cor, ms, raio) => anda(solto(W / 2 - raio, H / 2 - raio, raio * 2, raio * 2, `border-radius:50%;background:radial-gradient(circle,${cor},#fff0 68%)`), [{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], ms);
  aoTocar(`destruicao-${estilo}`);
  try {
    await ({ rachada, estilhaco, queima, corte, explosao, dissolver }[estilo] ?? rachada)();
  } finally {
    raiz.remove(); lixo.forEach((e) => e.remove());
  }

  /** Racha a partir de um ponto, abre as frestas, e vai assim para o Cemitério. */
  async function rachada() {
    const P = [W * acaso(.38, .62), H * acaso(.34, .52)], n = 8, borda = [], meio = [];
    for (let i = 0; i < n; i++) {
      const g = i / n * 6.283 + acaso(-.2, .2), c = Math.cos(g), s = Math.sin(g);
      const t = Math.min(c > 0 ? (W - P[0]) / c : c < 0 ? -P[0] / c : 1e9, s > 0 ? (H - P[1]) / s : s < 0 ? -P[1] / s : 1e9);
      borda.push([P[0] + c * t, P[1] + s * t, g]);
      meio.push([.34, .68].map((q) => [P[0] + c * t * q - s * acaso(-7, 7) * k, P[1] + s * t * q + c * acaso(-7, 7) * k]));
    }
    const cantos = [[0, 0], [W, 0], [W, H], [0, H]].map(([x, y]) => [x, y, (Math.atan2(y - P[1], x - P[0]) + 6.283) % 6.283]);
    const px = (l) => `polygon(${l.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
    const cunhas = borda.map((b, i) => {
      const j = (i + 1) % n, f = borda[j], a1 = (b[2] + 6.283) % 6.283, a2 = (f[2] + 6.283) % 6.283;
      const dentro = cantos.filter(([, , g]) => (a1 <= a2 ? g > a1 && g < a2 : g > a1 || g < a2)).sort((p, q) => ((p[2] - a1 + 6.283) % 6.283) - ((q[2] - a1 + 6.283) % 6.283));
      return { p: px([P, ...meio[i], b, ...dentro, f, ...[...meio[j]].reverse()]), g: (a1 + ((a2 - a1 + 6.283) % 6.283) / 2) };
    });
    const c = inteira();
    const tr = borda.map((b, i) => `M${P.map((v) => v.toFixed(1))}L${[...meio[i], b].map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`).join('');
    const riscos = novo('inset:0', `<svg width="${W}" height="${H}" style="display:block"><g fill="none" stroke-linejoin="round"><path d="${tr}" stroke="#05060a" stroke-width="${3.4 * k}" pathLength="100" stroke-dasharray="100"/><path d="${tr}" stroke="#fff" stroke-width="${1.1 * k}" pathLength="100" stroke-dasharray="100"/></g></svg>`);
    for (const p of riscos.querySelectorAll('path')) p.animate([{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 130, fill: 'both' });
    raiz.animate([0, 3, -3, 2, -2, 0].map((v) => ({ translate: `${v * k}px ${-v * .5 * k}px` })), 210);
    clarao('#ffffffaa', 240, 62 * k);
    await espera(190);
    c.remove(); riscos.remove();
    // as frestas: cada pedaço se afasta um pouco, e fica assim até o fim
    const maço = novo(`inset:0;transform-origin:50% 50%;filter:drop-shadow(0 ${3 * k}px ${4 * k}px #000a)`);
    cunhas.forEach(({ p, g }) => {
      const e = caixa(maço, `inset:0;background:linear-gradient(#0002,#0005),url("${arte || VERSO}") center/100% 100%;clip-path:${p};transform-origin:${P[0]}px ${P[1]}px`);
      anda(e, [{ transform: 'none' }, { transform: `translate(${Math.cos(g) * 3.6 * k}px,${Math.sin(g) * 3.6 * k}px) rotate(${acaso(-3.5, 3.5)}deg)` }], 150);
    });
    for (let i = 0; i < 9; i++) { const t = acaso(2, 5) * k, e = solto(P[0], P[1], t, t, 'background:#d9d2c3;clip-path:polygon(0 20%,80% 0,100% 100%)'); anda(e, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(acaso(-60, 60) * k, acaso(20, 85) * k)}) rotate(${acaso(-300, 300)}deg)`, opacity: 0 }], acaso(320, 560)); }
    await espera(190);
    if (!gy) { await anda(maço, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(0, 26 * k)}) scale(.8)`, opacity: 0 }], { duration: 280, easing: 'ease-in' }); return; }
    const a = centro(r), b = centro(gy), dx = b.x - a.x, dy = b.y - a.y, s = gy.width / r.width, volta = deitada ? ' rotate(-90deg)' : '', esc = deitada ? s / .82 : s;
    await anda(maço, [{ transform: 'none' }, { transform: `translate(${d(dx * .4, dy * .4 - 24 * k)}) scale(1.08) rotate(${dx > 0 ? 9 : -9}deg)`, offset: .4 }, { transform: `translate(${d(dx, dy)}) scale(${esc})${volta}` }], { duration: 400, easing: 'cubic-bezier(.4,0,.7,1)' });
  }

  async function estilhaco() {
    const cols = 4, lin = 6, P = [], tri = [];
    for (let j = 0; j <= lin; j++) for (let i = 0; i <= cols; i++) P.push([(i / cols + (i && i < cols ? acaso(-.08, .08) : 0)) * W, (j / lin + (j && j < lin ? acaso(-.055, .055) : 0)) * H]);
    for (let j = 0; j < lin; j++) for (let i = 0; i < cols; i++) { const a = j * (cols + 1) + i; tri.push(...(Math.random() < .5 ? [[a, a + 1, a + cols + 1], [a + 1, a + cols + 2, a + cols + 1]] : [[a, a + 1, a + cols + 2], [a, a + cols + 2, a + cols + 1]])); }
    const c = inteira();
    const t = novo('inset:0', `<svg width="${W}" height="${H}" style="display:block;overflow:visible"><g fill="none" stroke="#fff" stroke-width="${1.3 * k}">${tri.map((q) => `<path d="M${q.map((i) => P[i].map((v) => v.toFixed(1))).join('L')}z"/>`).join('')}</g></svg>`);
    await anda(t, [{ opacity: 0 }, { opacity: 1 }], { duration: 100, easing: 'steps(3)' });
    c.remove(); t.remove(); treme(mesa, 5); clarao('#ffffffcc', 260, 110 * k);
    await Promise.all(tri.map((q) => {
      const v = q.map((i) => P[i]), cx = (v[0][0] + v[1][0] + v[2][0]) / 3, cy = (v[0][1] + v[1][1] + v[2][1]) / 3;
      const e = pedaco(`polygon(${v.map(([a, b]) => `${a}px ${b}px`).join(',')})`); e.style.transformOrigin = `${cx}px ${cy}px`;
      const sx = deitada ? -(cy - H / 2) : cx - W / 2, sy = deitada ? cx - W / 2 : cy - H / 2;
      const vx = sx * acaso(1.1, 2.4), vy = sy * acaso(.5, 1.2) - acaso(8, 46) * k, g = acaso(-400, 400);
      return anda(e, [{ transform: 'none', filter: 'brightness(1.9)' }, { transform: `translate(${d(vx * .6, vy)}) rotate3d(${acaso(0, 1)},1,.4,${g * .45}deg)`, filter: 'brightness(1.2)', offset: .35, easing: 'ease-in' }, { transform: `translate(${d(vx * 1.25, vy + acaso(120, 190) * k)}) rotate3d(1,.6,.4,${g}deg) scale(.75)`, filter: 'brightness(.7)', opacity: 0 }], acaso(640, 900));
    }));
  }

  async function queima() {
    const ms = 900, c = inteira(), risco = 'efx-fogo';
    if (!document.getElementById(risco)) document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><filter id="${risco}" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="3" seed="4"/><feDisplacementMap in="SourceGraphic" scale="26" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
    const fogo = novo(`inset:${-6 * k}px;filter:url(#${risco}) drop-shadow(0 0 ${7 * k}px #ff7a1a)`), t0 = performance.now();
    await new Promise((pronto) => {
      const passo = (t) => {
        const q = Math.min(1, (t - t0) / ms), v = q * 125 - 8;
        c.style.webkitMaskImage = c.style.maskImage = `linear-gradient(${paraCima},#0000 ${v}%,#000 ${v + 5}%)`;
        c.style.filter = `brightness(${1 + q * .5}) sepia(${q * .7})`;
        fogo.style.background = `linear-gradient(${paraCima},#0000 ${v - 9}%,#3a0d02cc ${v - 5}%,#ff5a12 ${v - 1}%,#ffd66b ${v + 2}%,#fff3c4 ${v + 3}%,#0000 ${v + 8}%)`;
        if (q < .95 && Math.random() < .7) {
          const t2 = acaso(2, 5) * k, e = deitada ? solto(W * (v / 100), acaso(0, H), t2, t2, '') : solto(acaso(0, W), H * (1 - v / 100), t2, t2, '');
          e.style.cssText += `;border-radius:50%;background:#ffd76b;box-shadow:0 0 ${6 * k}px ${2 * k}px #ff6a14`;
          anda(e, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(acaso(-26, 26) * k, acaso(-95, -45) * k)}) scale(.2)`, opacity: 0 }], acaso(380, 650)).then(() => e.remove());
        }
        if (q < 1 && raiz.isConnected) requestAnimationFrame(passo); else pronto();
      };
      requestAnimationFrame(passo);
    });
    c.remove(); fogo.remove(); await espera(220);
  }

  async function corte() {
    const c = inteira(), L = 210 * k, l = solto(W / 2 - L / 2, H / 2 - 3 * k, L, 6 * k, `background:linear-gradient(90deg,#fff0,#fff 30% 70%,#fff0);box-shadow:0 0 ${16 * k}px ${4 * k}px #cfe6ff;border-radius:50%`);
    await anda(l, [{ transform: `rotate(-32deg) translateX(${-120 * k}px) scaleX(0)` }, { transform: 'rotate(-32deg) scaleX(1.15)' }], 110);
    c.remove();
    const a = pedaco('polygon(0 0,100% 0,100% 28.5%,0 71.5%)'), b = pedaco('polygon(0 71.5%,100% 28.5%,100% 100%,0 100%)');
    anda(l, [{ opacity: 1, transform: 'rotate(-32deg) scaleX(1.15)' }, { opacity: 0, transform: 'rotate(-32deg) scaleX(1.3) scaleY(.1)' }], 260);
    await espera(95);
    const cai = (e, x1, y1, g1, x2, y2, g2) => anda(e, [{ transform: 'none', opacity: 1 }, { transform: `translate(${d(x1 * k, y1 * k)}) rotate(${g1}deg)`, opacity: 1, offset: .5 }, { transform: `translate(${d(x2 * k, y2 * k)}) rotate(${g2}deg)`, opacity: 0 }], { duration: 700, easing: 'ease-in' });
    await Promise.all([cai(a, -26, 10, -7, -46, 52, -19), cai(b, 20, 16, 4, 34, 78, 11)]);
  }

  async function explosao() {
    const c = inteira();
    await anda(c, [{ filter: 'brightness(1)' }, { filter: 'brightness(3.2) saturate(0)', transform: 'scale(1.07)' }], 80);
    c.remove(); treme(mesa, 10); clarao('#fff', 330, 190 * k); clarao('#ff9a3cdd', 560, 150 * k);
    const o = solto(W / 2 - 70 * k, H / 2 - 70 * k, 140 * k, 140 * k, `border:${5 * k}px solid #ffe0b0;border-radius:50%`);
    anda(o, [{ transform: 'scale(.2)', opacity: 1 }, { transform: 'scale(2.2)', opacity: 0 }], 480);
    for (let i = 0; i < 6; i++) { const s = solto(W / 2 - 40 * k + acaso(-26, 26) * k, H / 2 - 40 * k + acaso(-34, 34) * k, 80 * k, 80 * k, 'border-radius:50%;background:radial-gradient(circle,#57504aa8,#57504a00 70%)'); anda(s, [{ transform: 'scale(.4)', opacity: .9 }, { transform: `translate(${d(0, acaso(-60, -25) * k)}) scale(1.7)`, opacity: 0 }], acaso(600, 900)); }
    for (let i = 0; i < 20; i++) { const a = acaso(0, 6.28), s = solto(W / 2, H / 2, acaso(10, 22) * k, 2.5 * k, 'background:#ffd79a;transform-origin:0 50%'); anda(s, [{ transform: `rotate(${a}rad) translateX(${10 * k}px)`, opacity: 1 }, { transform: `rotate(${a}rad) translateX(${acaso(80, 190) * k}px) scaleX(.2)`, opacity: 0 }], acaso(260, 480)); }
    const E = [];
    for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) {
      const e = pedaco(`polygon(${i / 3 * 100 + acaso(0, 6)}% ${j * 25 + acaso(0, 5)}%,${(i + 1) / 3 * 100}% ${j * 25}%,${(i + 1) / 3 * 100 - acaso(0, 7)}% ${(j + 1) * 25}%,${i / 3 * 100}% ${(j + 1) * 25 - acaso(0, 6)}%)`);
      const cx = (i + .5) / 3 - .5, cy = (j + .5) / 4 - .5; e.style.transformOrigin = `${(i + .5) / 3 * 100}% ${(j + .5) * 25}%`;
      E.push(anda(e, [{ transform: 'none', filter: 'brightness(2.4)', opacity: 1 }, { transform: `translate(${cx * acaso(340, 520) * k}px,${cy * acaso(260, 400) * k}px) rotate(${acaso(-460, 460)}deg) scale(.5)`, filter: 'brightness(.45)', opacity: 0 }], { duration: acaso(560, 760), easing: 'cubic-bezier(.12,.7,.4,1)' }));
    }
    await Promise.all(E);
  }

  async function dissolver() {
    const cols = 9, lin = 13;
    await Promise.all(Array.from({ length: cols * lin }, (_, n) => {
      const i = n % cols, j = (n / cols) | 0;
      const e = solto(i * W / cols, j * H / lin, W / cols + .6, H / lin + .6, `background:url("${arte || VERSO}") ${-i * W / cols}px ${-j * H / lin}px/${W}px ${H}px`);
      return anda(e, [{ transform: 'none', opacity: 1, filter: 'brightness(1)' }, { transform: 'scale(.9)', opacity: 1, filter: 'brightness(2.6) saturate(.4)', offset: .3 }, { transform: `translate(${d(acaso(-16, 16) * k, acaso(-85, -35) * k)}) scale(.15)`, opacity: 0, filter: 'brightness(3) saturate(.2)' }], { duration: acaso(420, 600), delay: (deitada ? i * 36 : (lin - j) * 25) + acaso(0, 80) });
    }));
  }
}

// ------------------------------------------------------------------ a mão: entrar e embaralhar

const vira = (c, de, para, ms) => c.firstChild.animate([{ transform: `rotateY(${de}deg)` }, { transform: `rotateY(${para}deg)` }], { duration: ms, fill: 'both', easing: 'cubic-bezier(.3,.7,.3,1)' }).finished.catch(() => {});

/**
 * A carta que ENTRA NA MÃO sem ser compra: buscada no deck, recuperada do
 * Cemitério ou das banidas, devolvida do campo (13/12/2026, aprovada na bancada
 * como "Adicionar à mão"; o pedido do dono foi que valha para QUALQUER entrada).
 * Ela vem para o meio da mesa, grande e aberta para os dois, com a mesa
 * escurecendo um pouco por trás; segura e desce para a vaga dela. A do
 * adversário volta a ficar de costas no caminho. Sem brilho nem faísca: o peso
 * está no movimento e na sombra.
 *
 * `de`: onde ela estava (`virada` se estava de costas, como no deck); `para`: a
 * vaga na mão, sem o giro do leque, e `angulo`, o giro (`vagaDaMao`, em
 * `mao.js`); `palco`: a mesa. Sem `arte` (a carta dele que entra sem código) não
 * há o que mostrar: ela só voa para a mão. `aoFim` roda um instante antes de a
 * carta da animação sair: é onde a de verdade aparece, sem um quadro vazio.
 */
export async function entrarNaMao(camada, { de, para, angulo = 0, palco, arte = null, virada = false, minha = true, segura = 650, aoTocar = () => {}, aoFim = () => {} }) {
  const w = para.width, h = para.height, a = centro(de), b = centro(para), s0 = de.width / w;
  const no = (p, s = 1, g = 0) => `translate(${p.x - a.x}px,${p.y - a.y}px) rotate(${g}deg) scale(${s})`;
  const naOrigem = { left: a.x - w / 2, top: a.y - h / 2, width: w, height: h };
  const c = carta(camada, naOrigem, arte, { virada: virada || !arte });
  c.style.zIndex = 6;
  const lixo = [c];
  try {
    aoTocar('comprar');
    if (!arte) {
      await anda(c, [{ transform: no(a, s0) }, { transform: no(b, 1, angulo) }], { duration: 330, easing: 'cubic-bezier(.3,.7,.3,1)' });
      return;
    }
    const m = centro(palco), s = Math.min(1.9, palco.height * .62 / h);
    const sombra = caixa(camada, `${noLugar(naOrigem)}z-index:5;border-radius:6px;background:#000;filter:blur(${w * .12}px);opacity:0`);
    const veu = caixa(camada, 'inset:0;z-index:4;background:#05070a;opacity:0');
    lixo.push(sombra, veu);
    anda(veu, [{ opacity: 0 }, { opacity: .42 }], 360);
    if (virada) vira(c, 180, 0, 380);
    anda(sombra, [{ transform: no(a, s0), opacity: 0 }, { transform: `${no(m, s * .96)} translate(0px,${h * .08}px)`, opacity: .5 }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
    await anda(c, [{ transform: no(a, s0) }, { transform: no(m, s) }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
    aoTocar('levantar');
    await espera(segura);
    if (!minha) vira(c, 0, 180, 260);
    anda(veu, [{ opacity: .42 }, { opacity: 0 }], 300);
    anda(sombra, [{ opacity: .5 }, { opacity: 0 }], 200);
    await anda(c, [{ transform: no(m, s) }, { transform: no(b, 1, angulo) }], { duration: 300, easing: 'cubic-bezier(.5,0,.75,.4)' });
  } finally {
    try { aoFim(); } finally { for (const e of lixo) e.remove(); }
  }
}

/**
 * A mão EMBARALHA: junta num monte, é cortada três vezes e abre de novo em outra
 * ordem. `cartas`: cada carta da mão agora, `{ r, angulo, arte }` (as vagas de
 * `vagaDaMao`; `arte` vazia = verso); `ordem[i]`: a vaga para onde vai a carta
 * `i` (`ordemNova`, em `mao.js`). `minha`: o monte sobe da minha mão e desce da
 * dele. O som toca no primeiro corte. `aoFim`: como em `entrarNaMao`, é onde a
 * mão na ordem nova aparece.
 */
export async function embaralharMao(camada, { cartas, ordem, minha = true, aoTocar = () => {}, aoFim = () => {} }) {
  const lado = minha ? -1 : 1, w = cartas[0].r.width, h = cartas[0].r.height;
  const gs = cartas.map((k, i) => { const g = carta(camada, k.r, k.arte); g.style.zIndex = 6 + i; g.style.boxShadow = '-2px 2px 8px #0009'; g.style.transform = `rotate(${k.angulo}deg)`; return g; });
  const base = (i) => centro(cartas[i].r);
  const em = (i, p, g) => { const o = base(i); return `translate(${p.x - o.x}px,${p.y - o.y}px) rotate(${g}deg)`; };
  const cs = cartas.map((_, i) => base(i)), monte = { x: cs.reduce((s, p) => s + p.x, 0) / cs.length, y: cs.reduce((s, p) => s + p.y, 0) / cs.length + lado * h * .42 };
  const torto = cartas.map(() => ({ dx: acaso(-2, 2), g: acaso(-3, 3) }));
  const noMonte = (i, dx = 0) => em(i, { x: monte.x + torto[i].dx + dx, y: monte.y - i * .6 }, torto[i].g);
  try {
    await Promise.all(gs.map((g, i) => anda(g, [{ transform: em(i, base(i), cartas[i].angulo) }, { transform: noMonte(i) }], { duration: 200, delay: i * 22, easing: 'cubic-bezier(.4,0,.2,1)' })));
    aoTocar('embaralhar');
    let pilha = gs.map((_, i) => i);
    for (let corte = 0; corte < 3; corte++) {
      const meio = Math.max(1, Math.floor(pilha.length / 2 + acaso(-1, 1))), cima = pilha.slice(meio), baixo = pilha.slice(0, meio);
      const sai = w * (.55 + acaso(0, .1)) * (corte % 2 ? -1 : 1);
      await Promise.all(cima.map((i) => anda(gs[i], [{ transform: noMonte(i) }, { transform: noMonte(i, sai) }], { duration: 80, easing: 'ease-out' })));
      pilha = [...cima, ...baixo];
      pilha.forEach((i, z) => { gs[i].style.zIndex = 6 + z; });
      await Promise.all(cima.map((i) => anda(gs[i], [{ transform: noMonte(i, sai) }, { transform: noMonte(i) }], { duration: 80, easing: 'ease-in' })));
    }
    ordem.forEach((d, i) => { gs[i].style.zIndex = 6 + d; });
    await Promise.all(gs.map((g, i) => anda(g, [{ transform: noMonte(i) }, { transform: em(i, centro(cartas[ordem[i]].r), cartas[ordem[i]].angulo) }], { duration: 240, delay: ordem[i] * 22, easing: 'cubic-bezier(.2,.8,.3,1)' })));
  } finally {
    try { aoFim(); } finally { for (const g of gs) g.remove(); }
  }
}

// ==================================================================
// ESPADAS DA LUZ REVELADORA (72302403) — aprovada na bancada em 13/12/2026
// ==================================================================
//
// Quatro versões até o dono dizer "agora sim ficou perfeito":
// 1. "cara de IA": brilho dourado em volta de tudo, clarão, anel e faísca a cada
//    impacto, uma faixa de luz varrendo o campo, contador de bolinha, tudo
//    pulsando parado.
// 2. peso e sombra no lugar do brilho, três espadas de aço em volta dos monstros.
// 3. "uma espada em cada zona de monstro, uma de cada vez, e que se SINTA o
//    impacto" — a parada seca na batida, a carta afundando, a poeira, a mesa
//    tremendo. Isso ficou.
// 4. "de luz", e a aura em volta delas ficou CÚBICA (o contorno desfocado de um
//    desenho em peças). A que ficou segue a ARTE da carta: cada espada é UMA forma
//    de luz, sem peças, com o miolo branco e a borda em CHAMA verde-clara que vive
//    como fogo sagrado; e o ARCO DE LUZ da arte (a estrela com os anéis) se abre
//    acima do campo dele e é de lá que as espadas saem.
//
// Quem decide QUANDO cada parte acontece no duelo é `web/js/espadas.js`; aqui
// mora só o desenho. A bancada (`animacoes.html`, parte "Aprovado") roda esta
// mesma função.

/** Uma peça das Espadas: as classes delas (`.esp`, `.esp-chao`, `.esp-arco`) moram em `css/efeitos.css`. */
function caixaEsp(pai, cls, css, html = '') {
  const e = document.createElement('div');
  e.className = cls;
  e.style.cssText = css;
  e.innerHTML = html;
  pai.append(e);
  return e;
}
const quieto = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

/** Onde a lâmina entra na mesa, em fração da altura da espada. Abaixo disso ela some (a máscara de `.esp svg`, em `css/efeitos.css`, corta no MESMO 90%). */
const PONTA = 0.9;

/** As cores da ARTE da carta: o miolo branco, a chama verde-clara das bordas e o lilás dos anéis. */
const COR = { miolo: '#ffffff', chama: '#e8ffd9', chama2: '#9be86f', arco: '#e2b6f2', fenda: '#3d5a2c', poeira: '#a9aeb4' };

/** A força parada da chama de fora; a cada turno dele ela cai junto com as rachaduras. */
const CHAMA = .72;

// ---------------------------------------------------------------- o desenho da espada

/**
 * A meia-largura da espada em cada altura, no desenho de 40×120 (o meio é x=20):
 * a ponta do pomo, o punho, a guarda em cruz e a lâmina que afina até a ponta.
 * Uma forma só, sem peças: as chamas seguem este contorno.
 */
function meiaLargura(y) {
  if (y < 4) return 0;
  if (y < 10) return (y - 4) / 6 * 2.6;
  if (y < 13) return 2.6 - (y - 10) / 3 * .9;
  if (y < 20) return 1.7;
  if (y < 22.5) return 1.7 + (y - 20) / 2.5 * 8.3;
  if (y < 25.5) return 10 - (y - 22.5) / 3 * 5.4;
  if (y < 100) return 4.6 - (y - 25.5) / 74.5 * 1.3;
  if (y < 116) return 3.3 * (116 - y) / 16;
  return 0;
}

/** Quantos desenhos a chama tem por volta; o navegador vai de um ao outro suavemente. */
const QUADROS = 8;

/**
 * Uma camada de CHAMA em volta da espada: `escala` afasta a borda do miolo e
 * `amp` é o tamanho das línguas. Cada língua cresce e encolhe fora de compasso
 * com a vizinha, e o compasso anda da ponta para o punho: a chama SOBE, como
 * fogo, mesmo com a espada de ponta para baixo. Na guarda ela sai de lado.
 * Devolve os QUADROS desenhos, todos com o mesmo número de pontos (é o que deixa
 * o navegador passar de um ao outro sem saltar).
 */
function chama(escala, amp, semente) {
  const passo = 3, ys = [];
  for (let y = 4; y <= 116; y += passo) ys.push(y);
  const sorte = (j, lado) => .5 + .5 * Math.abs(Math.sin((j + lado * 101) * 12.9898 + semente * 78.233));
  const quadros = [];
  for (let q = 0; q < QUADROS; q++) {
    const t = q / QUADROS * Math.PI * 2, esq = [], dir = [];
    ys.forEach((y, j) => {
      const hw = meiaLargura(y) * escala + .4, ym = y + passo / 2, hm = meiaLargura(ym) * escala + .4;
      const guarda = y > 18 && y < 27;
      esq.push([20 - hw, y]); dir.push([20 + hw, y]);
      for (const [lado, pontos, sinal] of [[0, esq, -1], [1, dir, 1]]) {
        const a = amp * sorte(j, lado) * (.5 + .5 * Math.sin(t + j * .9 + lado * 2.1 + semente));
        pontos.push([20 + sinal * (hm + a), ym - (guarda ? a * .15 : a * .95)]);
      }
    });
    quadros.push([...esq, ...dir.reverse()].map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' '));
  }
  return quadros;
}

/**
 * A espada de LUZ inteira: a chama verde de fora (desfocada de leve), a chama
 * clara de dentro, e o miolo branco liso por cima, com as duas rachaduras
 * desenhadas e apagadas (são a contagem dos turnos). `viva`: as chamas se mexem
 * (fora disso, para quem pede menos movimento, elas ficam paradas).
 */
function desenho(semente, viva) {
  const anima = (q, dur) => viva ? `<animate attributeName="points" values="${[...q, q[0]].join(';')}" dur="${dur}s" begin="-${(semente * .37 % 1 * dur).toFixed(2)}s" repeatCount="indefinite"/>` : '';
  const fora = chama(1.9, 3.4, semente), dentro = chama(1.35, 1.9, semente + 5), miolo = chama(1, 0, 0)[0];
  return `<svg class="esp-chama" viewBox="0 0 40 120" preserveAspectRatio="none" aria-hidden="true"><polygon points="${fora[0]}" fill="${COR.chama2}">${anima(fora, .9)}</polygon></svg>`
    + `<svg class="esp-corpo" viewBox="0 0 40 120" preserveAspectRatio="none" aria-hidden="true">`
    + `<polygon points="${dentro[0]}" fill="${COR.chama}">${anima(dentro, .68)}</polygon>`
    + `<polygon points="${miolo}" fill="${COR.miolo}"/>`
    + `<g class="racha1" fill="none" stroke="${COR.fenda}" stroke-width="1.1" stroke-linejoin="bevel"><path d="M20.4 31l-2.3 7 2.9 6-2.1 8 1.4 5"/></g>`
    + `<g class="racha2" fill="none" stroke="${COR.fenda}" stroke-width="1.1" stroke-linejoin="bevel"><path d="M20.3 57l2.8 7-2.2 6 2.6 9-2 7"/><path d="M18.1 38l-2.6 3.6"/><path d="M21 44l3.1 2.8"/><path d="M21.1 70l-3.4 4 1.2 6"/></g></svg>`;
}

/**
 * ONDE cada espada crava: no meio de cada zona de monstro dele, um pouco abaixo
 * do centro (a lâmina sobe pela carta e os números de ATK/DEF, embaixo, ficam à
 * vista). E de ONDE ela vem: do arco de luz, acima do campo dele, no meio. Ela
 * voa na direção do arco até a zona e crava ainda um pouco inclinada para fora,
 * como as espadas da arte. A ORDEM é a do meio primeiro e depois alternando os
 * lados, cada vez mais perto uma da outra.
 */
function plano(zonas) {
  const n = zonas.length, zw = zonas.reduce((s, z) => s + z.width, 0) / n, zh = zonas.reduce((s, z) => s + z.height, 0) / n;
  const k = zw / 84, h = zh * 1.2, w = h / 3, meio = (n - 1) / 2;
  const topo = Math.min(...zonas.map((z) => z.top));
  const cx = zonas.reduce((s, z) => s + z.left + z.width / 2, 0) / n, cy = topo - zh * 1.55, r = zh * .85;
  const ordem = [...zonas.keys()].sort((a, b) => Math.abs(a - meio) - Math.abs(b - meio) || a - b);
  const intervalos = [0, 340, 310, 285, 265];
  let quando = 0;
  return { k, w, h, zh, cx, cy, r, espadas: ordem.map((z, i) => {
    quando += intervalos[Math.min(i, intervalos.length - 1)];
    const q = zonas[z], x = q.left + q.width / 2, y = q.top + q.height * .62;
    const voo = -Math.atan2(x - cx, y - cy) * 180 / Math.PI;
    return { zona: z, x, y, voo, inclina: voo * .22, atraso: quando, semente: z * 3.7 + 1, lado: z < meio ? -1 : z > meio ? 1 : (Math.random() < .5 ? -1 : 1), ultima: i === n - 1 };
  }) };
}

/**
 * O ARCO DE LUZ da arte, que invoca as espadas: uma estrela branca de oito
 * raios, com o miolo aceso, girando devagar, e anéis lilás que se abrem dela. Ela
 * pulsa e solta um anel a cada espada que sai, e se apaga depois da última.
 */
function arcoDeLuz(camada, cx, cy, r, k) {
  const raios = `<svg viewBox="-50 -50 100 100" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible" aria-hidden="true">`
    + [0, 90].map((g) => `<path d="M0-50L2.4 0 0 50-2.4 0z" fill="#fff" transform="rotate(${g})"/>`).join('')
    + [45, 135].map((g) => `<path d="M0-31L1.7 0 0 31-1.7 0z" fill="#f6eaff" opacity=".85" transform="rotate(${g})"/>`).join('') + '</svg>';
  const corpo = caixaEsp(camada, 'esp-arco', `left:${cx - r}px;top:${cy - r}px;width:${2 * r}px;height:${2 * r}px`);
  const miolo = caixaEsp(corpo, '', `position:absolute;left:28%;top:28%;width:44%;height:44%;border-radius:50%;background:radial-gradient(closest-side,#fff,#fff 32%,${COR.arco}99 62%,${COR.arco}00)`);
  const estrela = caixaEsp(corpo, '', 'position:absolute;inset:0', raios);
  const anel = () => {
    const R = r * 1.8, a = caixaEsp(camada, 'esp-arco', `left:${cx - R}px;top:${cy - R}px;width:${2 * R}px;height:${2 * R}px;border-radius:50%;border:${1.3 * k}px solid ${COR.arco};filter:blur(${.5 * k}px);opacity:0`);
    anda(a, [{ transform: 'scale(.22)', opacity: 0 }, { transform: 'scale(.55)', opacity: .7, offset: .25 }, { transform: 'scale(1)', opacity: 0 }], { duration: 900, easing: 'ease-out' }).then(() => a.remove());
  };
  return {
    corpo,
    async abre() {
      estrela.animate([{ rotate: '0deg' }, { rotate: '40deg' }], { duration: 3200, fill: 'both' });
      anel();
      await anda(corpo, [{ transform: 'scale(0)', opacity: 0 }, { transform: 'scale(1.12)', opacity: 1, offset: .7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.8,.3,1)' });
    },
    pulsa() {
      anel();
      anda(miolo, [{ transform: 'scale(1)' }, { transform: 'scale(1.4)', offset: .3 }, { transform: 'scale(1)' }], 260);
    },
    async apaga() {
      await anda(corpo, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.5)', opacity: 0 }], { duration: 340, easing: 'ease-in' });
      corpo.remove();
    },
  };
}

// ---------------------------------------------------------------- a animação

/**
 * As ESPADAS DA LUZ REVELADORA: o arco de luz se abre acima do campo do
 * adversário e dele sai uma espada para cada zona de monstro dele, uma de cada
 * vez. Elas FICAM, queimando.
 *
 * `zonas`: as zonas de monstro dele, da esquerda para a direita. `cartas`: o
 * elemento de cada zona (ou `null`), que afunda quando a espada bate.
 * `mesa`: o que treme. `aoPasso`: avisa 'surgir' (o arco) e 'cair' (a primeira
 * espada sai), para quem mostra os passos.
 *
 * Termina com todas cravadas e devolve o que fica: `contar(n)` (os turnos dele
 * que faltam: com 2 elas racham e a chama cai, com 1 racham mais), `lembrar()`
 * (a Batalha dele: elas vibram e a chama sobe), `quebrar()` (o último turno:
 * todas se partem), `apagar()` (a carta saiu do campo por qualquer outro
 * caminho) e `recolocar(zonas)` (a mesa mudou de lugar).
 */
export async function espadasDaLuz(camada, { zonas, cartas = [], mesa = null, aoTocar = () => {}, aoPasso = () => {} }) {
  let p = plano(zonas), k = p.k, assentadas = false;
  const pedacos = [];                                    // tudo o que está na mesa, para o apagar()
  const espadas = p.espadas.map((s) => {
    const fim = `rotate(${s.inclina}deg)`;
    const el = caixaEsp(camada, 'esp', `left:${s.x - p.w / 2}px;top:${s.y - p.h * PONTA}px;width:${p.w}px;height:${p.h}px;transform-origin:50% ${PONTA * 100}%;transform:${fim};z-index:6;visibility:hidden`, desenho(s.semente, !quieto()));
    const fogo = el.querySelector('.esp-chama');
    fogo.style.filter = `blur(${.7 * k}px)`;
    pedacos.push(el);
    return { ...s, el, fogo, fim, forca: CHAMA, de_pe: true, chao: [], carta: cartas[s.zona] ?? null };
  });
  const naMesa = (s, css) => { const e = caixaEsp(camada, 'esp-chao', `${css};z-index:4`); s.chao.push(e); pedacos.push(e); return e; };

  aoPasso('surgir');
  if (quieto()) {
    for (const s of espadas) { s.el.style.visibility = ''; marca(s, false); }
    aoTocar('espada-crava');
    aoPasso('cair');
  } else {
    const arco = arcoDeLuz(camada, p.cx, p.cy, p.r, k);
    pedacos.push(arco.corpo);
    aoTocar('espadas-surgem');
    await arco.abre();
    await espera(160);
    aoPasso('cair');
    await Promise.all(espadas.map((s) => cai(s, arco)));
    await arco.apaga();
  }
  assentadas = true;

  return {
    /** Os turnos dele que faltam (3, 2, 1). Com 2 aparece a primeira rachadura e a chama cai; com 1, as outras, e ela cai mais. */
    async contar(n) {
      const vivas = espadas.filter((s) => s.de_pe), etapa = 3 - n;
      if (!vivas.length || etapa < 1) return;
      aoTocar('espadas-racham');
      await Promise.all(vivas.map((s, i) => espera(quieto() ? 0 : i * 70).then(() => {
        for (let e = 1; e <= Math.min(etapa, 2); e++) s.el.querySelector('.racha' + e).style.opacity = 1;
        s.forca = CHAMA * (1 - .22 * Math.min(etapa, 2));
        s.fogo.style.opacity = s.forca;
        return quieto() ? null : vibra(s, .9);
      })));
    },

    /** A Batalha dele: as espadas vibram presas na mesa e a chama sobe, que é o "ninguém ataca" sem palavra. */
    async lembrar() {
      const vivas = espadas.filter((s) => s.de_pe);
      if (!vivas.length) return;
      aoTocar('espadas-lembram');
      if (quieto()) return;
      await Promise.all(vivas.map((s, i) => espera(i * 50).then(() => Promise.all([vibra(s, 1.2), acende(s, .3, 460)]))));
    },

    /** O último turno: todas se partem, na ordem inversa da queda, e a mesa fica limpa. */
    async quebrar() {
      const vivas = espadas.filter((s) => s.de_pe).reverse();
      await Promise.all(vivas.map((s, i) => espera(i * 110).then(() => parte(s, i % 2 === 0))));
      this.apagar();
    },

    /** Some na hora, sem cerimônia: a carta saiu do campo por outro caminho. */
    apagar() {
      for (const s of espadas) s.de_pe = false;
      for (const e of pedacos) { e.getAnimations().forEach((a) => a.cancel()); e.remove(); }
    },

    /**
     * A mesa mudou de lugar (o celular girou, a janela mudou de tamanho, o
     * tabuleiro foi redesenhado): cada espada vai para a zona dela de novo, sem
     * animação, e a fresta na mesa é refeita no lugar novo. As zonas vêm na MESMA
     * ordem da queda (da esquerda para a direita). Nada muda quando nada andou.
     */
    recolocar(novas) {
      if (!assentadas || !novas || novas.length !== zonas.length) return;
      const q = plano(novas), de = (s) => q.espadas.find((x) => x.zona === s.zona);
      if (Math.abs(q.h - p.h) < .5 && espadas.every((s) => Math.abs(de(s).x - s.x) < .5 && Math.abs(de(s).y - s.y) < .5)) return;
      p = q; k = q.k;
      for (const s of espadas) {
        const n = de(s);
        Object.assign(s, { x: n.x, y: n.y, voo: n.voo, inclina: n.inclina, fim: `rotate(${n.inclina}deg)` });
        for (const e of s.chao) { e.remove(); const i = pedacos.indexOf(e); if (i >= 0) pedacos.splice(i, 1); }
        s.chao = [];
        if (!s.de_pe) continue;
        Object.assign(s.el.style, { left: `${s.x - p.w / 2}px`, top: `${s.y - p.h * PONTA}px`, width: `${p.w}px`, height: `${p.h}px`, transform: s.fim });
        s.fogo.style.filter = `blur(${.7 * k}px)`;
        marca(s, false);
      }
    },
  };

  // ---------------------------------------------------------------- os passos

  /**
   * Uma espada saindo do arco para a zona dela. A luz dela chega antes e marca o
   * alvo, apertando e clareando até o impacto; o arco pulsa e a solta; ela voa
   * apontada para a zona, crescendo, acelerando até o fim, e crava ainda um pouco
   * inclinada. Na batida ela PARA SECA por um instante e a chama sobe, e só então
   * vem o resto: a carta da zona afunda, a poeira espirra, fica a fresta de luz,
   * a mesa treme e a espada balança.
   */
  async function cai(s, arco) {
    const ms = 300;
    const chega = naMesa(s, `left:${s.x - p.w * .7}px;top:${s.y - p.w * .22}px;width:${p.w * 1.4}px;height:${p.w * .44}px;background:radial-gradient(closest-side,${COR.chama},${COR.chama2}88 50%,${COR.chama2}00);opacity:0`);
    await espera(s.atraso);
    anda(chega, [{ opacity: 0, transform: 'scale(2.6)' }, { opacity: .55, transform: 'scale(1)' }], { duration: ms + 90, easing: 'cubic-bezier(.5,0,1,.5)' });
    await espera(90);                                    // a luz chega primeiro
    arco.pulsa();
    s.el.style.visibility = '';
    await anda(s.el, [
      { transform: `translate(${p.cx - s.x}px,${p.cy - s.y}px) rotate(${s.voo}deg) scale(.3)` },
      { transform: `translate(0px,0px) ${s.fim} scale(1)` },
    ], { duration: ms, easing: 'cubic-bezier(.55,0,1,.5)', fill: 'none' });
    aoTocar('espada-crava');
    marca(s, true, chega);
    impacto(s);
    acende(s);
    await espera(45);                                    // parada seca na batida
    await vibra(s, 2.6);
  }

  /** O que a batida faz em volta: a carta da zona afunda e volta, a poeira espirra rente à mesa, e a mesa treme. */
  function impacto(s) {
    s.carta?.animate([{ translate: '0 0', scale: '1' }, { translate: `0 ${2.2 * k}px`, scale: '.965' }, { translate: '0 0', scale: '1' }], { duration: 210, easing: 'cubic-bezier(.2,.9,.3,1)' });
    treme(mesa, s.ultima ? 6 : 3);
    for (let i = 0; i < 8; i++) {
      const lado = i % 2 ? 1 : -1, t = acaso(1.6, 2.8) * k;
      const grao = caixaEsp(camada, 'esp-chao', `left:${s.x - t / 2}px;top:${s.y - t / 2}px;width:${t}px;height:${t}px;background:${COR.poeira};opacity:.8;z-index:5`);
      const dx = lado * acaso(6, 20) * k, sobe = acaso(3, 9) * k, desce = acaso(1, 4) * k, ms = acaso(300, 460);
      anda(grao, [
        { transform: 'translate(0px,0px)', opacity: .8 },
        { transform: `translate(${dx * .55}px,${-sobe}px)`, opacity: .7, offset: .4 },
        { transform: `translate(${dx}px,${desce}px) scale(.6)`, opacity: 0 },
      ], { duration: ms, easing: 'linear' }).then(() => grao.remove());
    }
  }

  /** O que fica na mesa onde a lâmina entrou: uma fresta clara, a luz da lâmina vazando pelo corte. */
  function marca(s, anima, luzDaQueda = null) {
    const fresta = naMesa(s, `left:${s.x - p.w * .3}px;top:${s.y - .7 * k}px;width:${p.w * .6}px;height:${1.4 * k}px;background:radial-gradient(closest-side,${COR.miolo},${COR.chama2}bb 55%,${COR.chama2}00);opacity:.8`);
    if (!anima) return;
    anda(fresta, [{ transform: 'scaleX(0)', opacity: 1 }, { transform: 'scaleX(1)', opacity: 1, offset: .3 }, { transform: 'scaleX(1)', opacity: .8 }], { duration: 300, easing: 'ease-out' });
    if (luzDaQueda) anda(luzDaQueda, [{ opacity: .55 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
  }

  /** A chama sobe um instante e volta (a batida, a Batalha dele): ela cresce e clareia, nada aparece em volta. */
  function acende(s, mais = .28, ms = 340) {
    return anda(s.fogo, [
      { opacity: s.forca, transform: 'scale(1)' },
      { opacity: Math.min(1, s.forca + mais), transform: 'scale(1.3,1.12)', offset: .18 },
      { opacity: s.forca, transform: 'scale(1)' },
    ], { duration: ms, fill: 'none' });
  }

  /** A espada presa na mesa balança e para: o giro é em volta do ponto onde ela entrou. */
  function vibra(s, graus, atraso = 0) {
    const g = [0, graus, -graus * .65, graus * .38, -graus * .16, 0];
    return anda(s.el, g.map((v) => ({ transform: `${s.fim} rotate(${v * s.lado}deg)` })), { duration: 440, delay: atraso, easing: 'ease-out', fill: 'none' });
  }

  /**
   * Uma espada se PARTE onde rachou: a parte de cima tomba para fora e a luz se
   * desfaz enquanto cai (perde o foco e apaga), três lascas de luz caem junto, e
   * o toco se apaga na mesa.
   */
  async function parte(s, comSom = true) {
    if (!s.de_pe) return;
    s.de_pe = false;
    if (comSom) aoTocar('espadas-quebram');
    if (quieto()) { s.el.remove(); s.chao.forEach((e) => e.remove()); return; }
    const corte = acaso(.42, .52);
    const pedaco = (clip) => { const c = s.el.cloneNode(true); c.style.clipPath = clip; c.style.visibility = 'visible'; camada.append(c); return c; };
    const cima = pedaco(`inset(0 -80% ${(1 - corte) * 100}% -80%)`), toco = pedaco(`inset(${corte * 100}% -80% 0 -80%)`);
    s.el.remove();
    const voos = [
      anda(cima, [
        { transform: s.fim, opacity: 1, filter: 'blur(0px)' },
        { transform: `${s.fim} rotate(${s.lado * 22}deg)`, opacity: 1, filter: 'blur(0px)', offset: .35 },
        { transform: `${s.fim} translate(${s.lado * p.w * 1.4}px,${p.h * .3}px) rotate(${s.lado * 80}deg)`, opacity: 0, filter: `blur(${3 * k}px)` },
      ], { duration: 680, easing: 'cubic-bezier(.5,0,.9,.6)' }),
      anda(toco, [{ transform: s.fim, opacity: 1, filter: 'blur(0px)' }, { transform: `${s.fim} rotate(${-s.lado * 3}deg)`, opacity: 1, filter: 'blur(0px)', offset: .2 }, { transform: s.fim, opacity: 0, filter: `blur(${2 * k}px)` }], 560),
    ];
    const y = s.y - p.h * PONTA + p.h * corte;
    for (let i = 0; i < 3; i++) {
      const t = acaso(2.2, 3.6) * k;
      const l = caixaEsp(camada, 'esp-chao', `left:${s.x}px;top:${y}px;width:${t}px;height:${t * 1.8}px;border-radius:0;clip-path:polygon(50% 0,100% 100%,0 70%);background:${i ? COR.chama2 : COR.miolo};z-index:7`);
      const dx = (s.lado * acaso(.4, 1.6) + acaso(-.6, .6)) * 10 * k, dy = acaso(14, 26) * k;
      voos.push(anda(l, [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px,${dy}px) rotate(${acaso(-200, 200)}deg)`, opacity: 0 }], { duration: acaso(420, 620), easing: 'cubic-bezier(.4,0,.9,.6)' }).then(() => l.remove()));
    }
    for (const e of s.chao) voos.push(anda(e, [{ opacity: getComputedStyle(e).opacity }, { opacity: 0 }], { duration: 520, delay: 160, fill: 'forwards' }));
    await Promise.all(voos);
    cima.remove(); toco.remove(); s.chao.forEach((e) => e.remove());
  }
}

// ==================================================================
// O ALVO — aprovado na bancada em 13/12/2026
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

// ==================================================================
// A CARTA CONTÍNUA AGINDO — aprovada na bancada em 13/12/2026
// ==================================================================
//
// Veio de um relato com a Bad Reaction to Simochi: *"era pra tá transformando meu
// aumento de vida em dano, e ficou só lá parada"*. A carta faz o que diz (o ganho
// de vida do ADVERSÁRIO de quem a controla vira dano), mas mesmo quando ela age a
// tela não mostra: depois de aberta, a contínua não ativa mais nada — o efeito age
// sozinho, e o motor só manda a perda de vida. O pedido do dono: *"quando uma trap
// contínua ativa efeito, ela tem que ter aquela animação de card sendo ativado"*.
//
// A animação da carta é a de ATIVAR que já está no jogo (`ativar`, do campo). O
// que se propõe aqui é o NÚMERO: a cura que nasce verde no meio da mesa e VIRA
// dano quando a carta acende, em vez de o dano chegar pronto.

/**
 * O NÚMERO QUE VIRA: nasce `+valor` verde no meio da tela, como o número de vida
 * do duelo (`voarNumeroLp`, a mesma classe `lp-voa` e o mesmo CSS), e espera.
 * `virar()` o faz tremer, piscar e trocar para `−valor` vermelho; `voar()` o leva
 * até `para` (a caixa dos LP de quem sofre) e o apaga ao encostar.
 */
export function numeroQueVira(camada, { valor, para }) {
  const el = document.createElement('div');
  el.className = 'lp-voa cura';
  el.textContent = `+${valor}`;
  const cx = innerWidth / 2, cy = innerHeight / 2;
  el.style.cssText = `left:${cx}px;top:${cy}px;opacity:0;transform:translate(-50%,-50%) scale(.5)`;
  camada.append(el);
  const quadro = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const aparece = (async () => {
    await quadro();
    el.style.setProperty('--fxdur', '190ms');
    el.style.opacity = '1';
    el.style.transform = 'translate(-50%,-50%) scale(1.12)';
    await espera(210);
    el.style.transform = 'translate(-50%,-50%) scale(1)';
    await espera(120);
  })();
  return {
    aparece,
    async virar() {
      await aparece;
      // treme, como quem resiste, e vira no meio do tremor
      anda(el, [0, 5, -5, 4, -4, 3, -2, 0].map((x) => ({ translate: `${x}px 0` })), { duration: 380, easing: 'linear' });
      await espera(170);
      el.className = 'lp-voa dano';
      el.textContent = `−${valor}`;
      anda(el, [{ scale: '1.35', filter: 'brightness(2.6)' }, { scale: '1', filter: 'brightness(1)' }], { duration: 320, easing: 'cubic-bezier(.2,.7,.3,1)' });
      await espera(420);
    },
    async voar() {
      const dx = (para.left + para.width / 2) - cx, dy = (para.top + para.height / 2) - cy;
      el.style.setProperty('--fxdur', '420ms');
      el.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.42)`;
      await espera(330);
      el.style.opacity = '0';
      await espera(120);
      el.remove();
    },
  };
}

// ------------------------------------------------------------------ o pacote, o drop e a virada

// Aprovados na bancada em 14/12/2026 (pedido do dono em 13/12: "uma animação de
// booster sendo aberto e de drop do NPC"). São a ENTRADA da revelação que já
// existe (`revelacao.js`): terminam com as cartas VIRADAS pousadas exatamente nas
// vagas da grade de verdade — quem chama monta a grade, esconde as vagas, mede-as
// e as acende no `aoPousar`. A virada continua sendo a de sempre.

/** A luz de cada raridade: as MESMAS cores de `css/revelacao.css` e das gavetas,
 *  para uma UR de pacote e uma UR de drop acenderem igual. */
export const LUZ_DA_RARIDADE = { UR: '#e8c46a', SR: '#cbb7ff', R: '#7fd0ff', N: '#cfd6de' };
const LUZ_BRANCA = BRANCA[0];   // o mesmo branco quente da onda

/** A melhor raridade de uma lista (UR → SR → R → N). */
export function melhorRaridade(raridades) {
  for (const r of ['UR', 'SR', 'R', 'N']) if (raridades.includes(r)) return r;
  return 'N';
}

function peca(pai, css, classe) {
  const e = caixa(pai, css);
  e.className = `efx ${classe}`;
  return e;
}
/** A carta VIRADA que voa: o verso do jogo, do tamanho da vaga. */
function versoVoando(pai, r, z) {
  const e = peca(pai, `${noLugar(r)}z-index:${z}`, 'efx-pc-carta');
  e.style.backgroundImage = `url("${VERSO}")`;
  return e;
}
const doisQuadros = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

/**
 * O contorno serrilhado do pacote e a linha IRREGULAR do rasgo, a `corte` % da
 * altura. A tampa e o corpo são o MESMO desenho recortado em dois: a arte segue
 * inteira de um para o outro, sem conta de deslocamento de fundo.
 */
function recortes(corte) {
  const dentes = 22, d = 1.3, cima = [], baixo = [], rasgo = [];
  for (let i = 0; i <= dentes; i++) {
    const x = (i / dentes * 100).toFixed(2);
    cima.push(`${x}% ${i % 2 ? d : 0}%`);
    baixo.push(`${x}% ${i % 2 ? 100 - d : 100}%`);
  }
  for (let i = 0; i <= 16; i++) rasgo.push(`${(i / 16 * 100).toFixed(2)}% ${(corte + (i % 2 ? 1 : -1) * acaso(0.4, 1.5)).toFixed(2)}%`);
  const volta = (l) => [...l].reverse();
  return {
    serrilha: `polygon(${[...cima, ...volta(baixo)].join(',')})`,
    tampa: `polygon(${[...cima, ...volta(rasgo)].join(',')})`,
    corpo: `polygon(${[...rasgo, ...volta(baixo)].join(',')})`,
  };
}

/**
 * **O pacote abrindo** (a Loja). Ele sai da capa tocada, vem para o meio, treme
 * com a luz escapando pelo lacre e espera o jogador PUXAR: o dedo (ou o mouse)
 * arrasta pela costura de cima e, passando de 70%, o resto rasga sozinho. Um
 * toque também abre — ninguém pode ficar preso num pacote que não entendeu. As
 * cartas sobem de dentro dele e voam, viradas, para as vagas da grade.
 *
 * - `de`: a capa do booster (sem ela, o pacote nasce no meio);
 * - `arte`: a capa SEM moldura; `nome`: o booster;
 * - `vagas`: o retângulo de cada carta na grade, na ordem do sorteio;
 * - `raridades`: a de cada carta. A luz é a da MELHOR — a dourada já conta que
 *   veio uma UR antes de virar;
 * - `pacotes`: 1 ou 10 (o [abrir 10] sai do mesmo maço, mais depressa);
 * - `modo`: `puxar` (o do jogo) ou `rasgar` (abre sozinho);
 * - `recorte`: a parte VISÍVEL da lista (as 50 de um [abrir 10] passam da tela);
 * - `aoPasso(k)`: chega, treme, rasga, saem, voam; `aoPousar(i)`: acenda a vaga i.
 *
 * **A grade acende de UMA vez, no fim, com tudo parado** — e só voam as cartas
 * das vagas à vista. Acender cada vaga no instante do pouso foi o que travou o
 * [abrir 10] (relato do dono, 14/12/2026: "o som, o leque de cards travados e dá
 * pra ver o fps descendo"): cada carta da revelação é uma carta 3D, com frente e
 * verso, e acender as 50 uma a uma derrubava quadros de 100 a 250 ms, três ou
 * quatro vezes. Sem acender nada durante o voo, o pior quadro mediu 7 ms. As
 * cartas que voaram ficam paradas no lugar até a grade acender por baixo delas.
 */
export async function rasgarPacote(camada, {
  de = null, arte = '', nome = '', vagas = [], raridades = [], pacotes = 1,
  modo = 'puxar', recorte = null,
  aoTocar = () => {}, aoPasso = () => {}, aoPousar = () => {},
} = {}) {
  const W = camada.clientWidth, H = camada.clientHeight, lixo = [];
  const guarda = (e) => { lixo.push(e); return e; };
  const w = Math.min(210, W * 0.54), h = w * 1.55;
  const alvo = { left: (W - w) / 2, top: H * 0.45 - h / 2, width: w, height: h };
  const m = centro(alvo), corte = 15, yC = alvo.top + h * corte / 100;
  const cor = LUZ_DA_RARIDADE[melhorRaridade(raridades)] ?? LUZ_BRANCA, dez = pacotes > 1, n = vagas.length;
  const { serrilha, tampa: rTampa, corpo: rCorpo } = recortes(corte);

  // Por ordem de pintura: os raios atrás, as cartas, o pacote, a luz por cima.
  const R = w * 1.5;
  const raios = guarda(peca(camada, `left:${m.x - R}px;top:${yC - R}px;width:${R * 2}px;height:${R * 2}px;--cor:${cor};opacity:0;z-index:1`, 'efx-pc-raios'));
  const pac = guarda(peca(camada, `${noLugar(alvo)}z-index:3;--arte:url("${arte}");--cor:${cor};--y:${corte}%;--serrilha:${serrilha}`, 'efx-pc'));
  pac.innerHTML = (dez ? '<i class="atras a2"></i><i class="atras a1"></i>' : '')
    + `<i class="corpo" style="clip-path:${rCorpo}"><b class="brilho"></b><span class="rotulo"></span><i class="lacre baixo"></i></i>`
    + `<i class="tampa" style="clip-path:${rTampa}"><i class="lacre cima"></i></i>`
    + '<i class="costura"></i>';
  const rotulo = pac.querySelector('.rotulo'), tampa = pac.querySelector('.tampa'), costura = pac.querySelector('.costura');
  rotulo.textContent = nome;
  rotulo.append(Object.assign(document.createElement('b'), { textContent: dez ? `${pacotes} pacotes · ${n} cartas` : `${n} cartas` }));
  const brilho = guarda(peca(camada, `left:${m.x - w * 0.8}px;top:${yC - 40}px;width:${w * 1.6}px;height:80px;--cor:${cor};opacity:0;z-index:4`, 'efx-pc-luz'));

  try {
    // 1. chega: da capa tocada para o meio da tela
    aoPasso('chega');
    aoTocar('levantar');
    const o = de ? centro(de) : m, s0 = de ? de.width / w : 0.3;
    await anda(pac, [
      { transform: `translate(${o.x - m.x}px,${o.y - m.y}px) scale(${s0})`, opacity: de ? 1 : 0 },
      { transform: 'translate(0,-10px) scale(1.04) rotate(-3deg)', opacity: 1, offset: 0.7 },
      { transform: 'none', opacity: 1 },
    ], { duration: 540, easing: 'cubic-bezier(.2,.75,.3,1)' });
    anda(pac.querySelector('.brilho'), [{ transform: 'translateX(-120%)' }, { transform: 'translateX(120%)' }], { duration: 650, easing: 'ease-in-out' });
    await espera(330);

    // 2. treme, e a luz escapa pelo lacre
    aoPasso('treme');
    aoTocar('pacote-luz');
    anda(brilho, [{ opacity: 0, transform: 'scale(.6,.4)' }, { opacity: 0.6, transform: 'scale(.95,.6)' }], 600);
    const tremor = [0, -2.5, 2.5, -2, 2, -1.5, 1.5, -1].map((g, i) => ({ transform: `rotate(${g}deg) translateY(${i % 2 ? -1 : 1}px)` }));
    await anda(pac, [...tremor, { transform: 'none' }], { duration: 560, easing: 'linear' });

    // 3. abre
    aoPasso('rasga');
    const ja = modo === 'puxar' ? await puxarLacre(pac, { w, tampa, costura }) : 0;
    await rasgarLacre(camada, pac, { alvo, w, h, yC, ja, dez, tampa, costura, raios, brilho, guarda, aoTocar });

    // 4. as cartas sobem de dentro do pacote
    aoPasso('saem');
    const cw = w * 0.8, ch = cw * 86 / 59, quantas = Math.min(n, 5), pilha = [];
    for (let k = 0; k < quantas; k++) {
      const desvio = k - (quantas - 1) / 2;
      const r = { left: m.x - cw / 2 + desvio * 5, top: yC + 10 - ch * 0.62 - k * 2, width: cw, height: ch };
      const c = guarda(versoVoando(camada, r, 2));
      c.style.rotate = `${desvio * 2.5}deg`;
      pilha.push({ c, r, gira: desvio * 2.5 });
      anda(c, [{ transform: `translateY(${ch * 0.62}px)` }, { transform: 'none' }], { duration: 420, delay: k * 70, easing: 'cubic-bezier(.25,.8,.3,1)' });
    }
    await espera(420 + quantas * 70);

    // 5. voam, viradas, uma a uma, para as vagas à vista; o pacote vazio cai
    aoPasso('voam');
    anda(pac, [{ transform: 'none', opacity: 1 }, { transform: `translateY(${h * 0.35}px) scale(.92)`, opacity: 0 }], { duration: 520, easing: 'ease-in' });
    anda(raios, [{ opacity: 0.85 }, { opacity: 0 }], { duration: 900, delay: 300 });
    anda(brilho, [{ opacity: 0.8 }, { opacity: 0 }], { duration: 500 });
    const avista = vagas.map((v, i) => i).filter((i) => {
      const c = centro(vagas[i]);
      return !recorte || (c.y > recorte.top && c.y < recorte.top + recorte.height);
    });
    const passo = dez ? 75 : 130, voo = dez ? 360 : 430, pousos = [];
    // O [abrir 10] é um maço sendo distribuído: um som só, e não cinquenta.
    if (dez) aoTocar('embaralhar');
    for (const [k, i] of avista.entries()) {
      const topo = pilha[pilha.length - 1];
      if (avista.length - k <= pilha.length) { pilha.pop(); topo.c.remove(); }
      const v = vagas[i], g = guarda(versoVoando(camada, v, 5)), a = centro(topo.r), b = centro(v), s = topo.r.width / v.width;
      if (!dez) aoTocar('comprar');
      pousos.push(anda(g, [
        { transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${s}) rotate(${topo.gira}deg)` },
        { transform: `translate(${(a.x - b.x) * 0.4}px,${(a.y - b.y) * 0.4 - 30}px) scale(${(1 + s) / 2}) rotate(${acaso(-12, 12)}deg)`, offset: 0.5 },
        { transform: 'none' },
      ], { duration: voo, easing: 'cubic-bezier(.3,.7,.3,1)' }));
      await espera(passo);
    }
    for (const { c } of pilha) c.remove();
    await Promise.all(pousos);
    // Tudo parado: a grade acende de uma vez por baixo das cartas que voaram, e
    // elas só saem dois quadros depois, quando a grade já está pintada.
    for (let i = 0; i < n; i++) aoPousar(i);
    await doisQuadros();
  } finally {
    for (const e of lixo) e.remove();
  }
}

/** O lacre rasga da esquerda para a direita (de onde o dedo parou, `ja`), a tampa
 *  dobra na ponta que ainda segura e voa, e a luz sai pela boca do pacote. */
async function rasgarLacre(camada, pac, { alvo, w, h, yC, ja, dez, tampa, costura, raios, brilho, guarda, aoTocar }) {
  aoTocar('pacote-rasga');
  const resto = Math.round(280 * (1 - ja)) + 40;
  if (dez) for (const a of pac.querySelectorAll('.atras')) anda(a, [{ opacity: 1 }, { opacity: 0 }], 260);
  anda(costura, [{ transform: `scaleX(${ja})` }, { transform: 'scaleX(1)' }], { duration: resto, easing: 'ease-in' });
  await anda(tampa, [{ transform: `rotate(${-8 * ja}deg)` }, { transform: 'rotate(-8deg)' }], { duration: resto, easing: 'ease-in' });
  for (let i = 0; i < 10; i++) {
    const p = guarda(peca(camada, `left:${alvo.left + acaso(0.05, 0.95) * w}px;top:${yC - 2}px;width:${acaso(4, 8)}px;height:${acaso(3, 5)}px;z-index:6`, 'efx-pc-papel'));
    anda(p, [{ transform: 'none', opacity: 1 }, { transform: `translate(${acaso(-40, 70)}px,${acaso(-100, -30)}px) rotate(${acaso(-220, 220)}deg)`, opacity: 0 }], { duration: acaso(500, 800), easing: 'cubic-bezier(.2,.7,.4,1)' });
  }
  anda(tampa, [{ transform: 'rotate(-8deg)', opacity: 1 }, { transform: `translate(${w * 0.55}px,${-h * 0.4}px) rotate(-34deg)`, opacity: 0 }], { duration: 480, easing: 'cubic-bezier(.3,.6,.4,1)' });
  anda(costura, [{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 150 });
  anda(brilho, [{ opacity: 0.6, transform: 'scale(.95,.6)' }, { opacity: 1, transform: 'scale(1.35,1.7)', offset: 0.4 }, { opacity: 0.8, transform: 'scale(1.1,1.2)' }], 520);
  anda(raios, [{ opacity: 0, transform: 'scale(.4) rotate(0deg)' }, { opacity: 0.85, transform: 'scale(1) rotate(30deg)', offset: 0.3 }, { opacity: 0.85, transform: 'scale(1.05) rotate(90deg)' }], { duration: 2600, easing: 'linear' });
  await espera(220);
}

/**
 * O jogador abre: arrasta pela costura, da esquerda para a direita. Passando de
 * 70% o resto rasga sozinho; um TOQUE também abre; soltar no meio faz a costura
 * voltar. Devolve até onde o dedo chegou, para o rasgo continuar dali.
 *
 * **Segurar não pode virar "selecionar"** (relato do dono, 14/12/2026): no
 * celular, o dedo parado no pacote era um toque longo — o navegador selecionava o
 * nome do booster e abria o menu da página. O CSS tira a seleção e o menu de
 * imagem (`.efx-pc`, em `css/efeitos.css`); aqui o pacote recusa o menu, o
 * arrasto de imagem, e a seleção que começaria no documento enquanto o dedo anda.
 */
function puxarLacre(pac, { w, tampa, costura }) {
  return new Promise((pronto) => {
    const dica = document.createElement('i');
    dica.className = 'dica';
    dica.innerHTML = '<i></i><span>arraste para abrir</span>';
    pac.append(dica);
    pac.classList.add('puxar');
    const nada = (e) => e.preventDefault();
    for (const ev of ['contextmenu', 'dragstart', 'selectstart']) pac.addEventListener(ev, nada);
    document.addEventListener('selectstart', nada);
    let x0 = null, p = 0, andou = false;
    const mostra = (v) => { costura.style.transform = `scaleX(${v})`; tampa.style.transform = `rotate(${-8 * v}deg)`; };
    const fim = () => {
      pac.onpointerdown = pac.onpointermove = pac.onpointerup = pac.onpointercancel = null;
      document.removeEventListener('selectstart', nada);
      pac.classList.remove('puxar');
      dica.remove();
      pronto(p);
    };
    pac.onpointerdown = (e) => {
      e.preventDefault();
      x0 = e.clientX; andou = false;
      pac.setPointerCapture?.(e.pointerId);
    };
    pac.onpointermove = (e) => {
      if (x0 === null) return;
      const v = Math.max(0, Math.min(1, (e.clientX - x0) / (w * 0.8)));
      if (v > 0.06) { andou = true; dica.style.opacity = '0'; }
      p = v; mostra(p);
      if (p >= 0.7) fim();
    };
    pac.onpointerup = pac.onpointercancel = () => {
      if (x0 === null) return;
      x0 = null;
      if (!andou) { fim(); return; }
      // soltou no meio: a costura volta, e o pacote espera o próximo puxão
      costura.animate([{ transform: `scaleX(${p})` }, { transform: 'scaleX(0)' }], 200);
      tampa.animate([{ transform: `rotate(${-8 * p}deg)` }, { transform: 'none' }], 200);
      p = 0; mostra(0); dica.style.opacity = '';
    };
  });
}

/**
 * **O drop chegando** (o fim de duelo): um anel acende no rosto do adversário
 * (`de`) e as cartas saem dele, uma a uma, girando até as vagas da grade. Cada uma
 * pousa com um anel na cor da raridade. `aoPousar(i)`: acenda a vaga i — aqui uma
 * a uma, porque são três ou quatro cartas e nada mais se mexe na tela.
 */
export async function chegarDrop(camada, {
  de = null, vagas = [], raridades = [],
  aoTocar = () => {}, aoPousar = () => {},
} = {}) {
  const lixo = [], pousos = [];
  const guarda = (e) => { lixo.push(e); return e; };
  try {
    const o = de ? centro(de) : { x: camada.clientWidth / 2, y: 40 };
    if (de) {
      const a = guarda(peca(camada, `left:${o.x - de.height / 2}px;top:${o.y - de.height / 2}px;width:${de.height}px;height:${de.height}px;--cor:${LUZ_BRANCA};z-index:4`, 'efx-pc-anel'));
      anda(a, [{ transform: 'scale(.8)', opacity: 0.9 }, { transform: 'scale(2.2)', opacity: 0 }], 600);
      await espera(200);
    }
    for (let i = 0; i < vagas.length; i++) {
      const v = vagas[i], c = centro(v), g = guarda(versoVoando(camada, v, 5)), dx = o.x - c.x, dy = o.y - c.y, gira = (i % 2 ? -1 : 1) * 360, s = 0.4;
      aoTocar('comprar');
      pousos.push(anda(g, [
        { transform: `translate(${dx}px,${dy}px) scale(${s}) rotate(${gira}deg)`, opacity: 0 },
        { transform: `translate(${dx * 0.45}px,${dy * 0.45 - 60}px) scale(${(1 + s) / 2 * 1.15}) rotate(${gira * 0.3}deg)`, opacity: 1, offset: 0.5 },
        { transform: 'translateY(-6px) scale(1.06)', opacity: 1, offset: 0.86 },
        { transform: 'none', opacity: 1 },
      ], { duration: 720, easing: 'cubic-bezier(.25,.7,.3,1)' }).then(() => {
        aoTocar('drop-pousa');
        const a = peca(camada, `${noLugar({ left: c.x - v.width * 0.6, top: c.y - v.width * 0.6, width: v.width * 1.2, height: v.width * 1.2 })}--cor:${LUZ_DA_RARIDADE[raridades[i]] ?? LUZ_BRANCA};z-index:4`, 'efx-pc-anel');
        anda(a, [{ transform: 'scale(.7)', opacity: 0.9 }, { transform: 'scale(1.6)', opacity: 0 }], 480).then(() => a.remove());
        aoPousar(i);
        g.remove();
      }));
      await espera(280);
    }
    await Promise.all(pousos);
    await espera(500);
  } finally {
    for (const e of lixo) e.remove();
  }
}

/**
 * A carta acabou de VIRAR e é rara: um estouro na cor dela, atrás e em volta.
 * UR: clarão, raios, anel e faíscas; SR: clarão, anel e menos faíscas; R: só o
 * anel; N: nada. `r` é a vaga da carta.
 */
export function anunciarRaridade(camada, r, { raridade, aoTocar = () => {} } = {}) {
  if (!['UR', 'SR', 'R'].includes(raridade)) return Promise.resolve();
  const cor = LUZ_DA_RARIDADE[raridade], c = centro(r), ur = raridade === 'UR', sr = raridade === 'SR', lixo = [];
  const guarda = (e) => { lixo.push(e); return e; };
  if (ur || sr) aoTocar(ur ? 'rara-ur' : 'rara-sr');
  const atraso = 150;   // a meia virada: a frente acabou de aparecer
  const tam = r.height * (ur ? 2.9 : sr ? 2.2 : 1.7);
  const anel = guarda(peca(camada, `left:${c.x - tam / 2}px;top:${c.y - tam / 2}px;width:${tam}px;height:${tam}px;--cor:${cor};z-index:4;opacity:0`, 'efx-pc-anel'));
  anda(anel, [{ transform: 'scale(.35)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], { duration: ur ? 750 : 560, delay: atraso, easing: 'cubic-bezier(.2,.7,.3,1)' });
  if (ur) {
    const L = r.height * 3.4, buraco = 40;
    const raios = guarda(peca(camada, `left:${c.x - L / 2}px;top:${c.y - L / 2}px;width:${L}px;height:${L}px;--cor:${cor};z-index:3;opacity:0`, 'efx-pc-raios'));
    raios.style.mask = raios.style.webkitMask = `radial-gradient(closest-side, #0000 ${buraco}%, #000 ${buraco + 8}%, #0000 100%)`;
    anda(raios, [{ opacity: 0, transform: 'scale(.6) rotate(0deg)' }, { opacity: 0.95, transform: 'scale(1) rotate(20deg)', offset: 0.3 }, { opacity: 0, transform: 'scale(1.1) rotate(55deg)' }], { duration: 1300, delay: atraso, easing: 'ease-out' });
  }
  if (ur || sr) {
    const b = guarda(peca(camada, `${noLugar({ left: c.x - r.width * 0.8, top: c.y - r.height * 0.8, width: r.width * 1.6, height: r.height * 1.6 })}--cor:${cor};z-index:6;opacity:0`, 'efx-pc-brilho'));
    anda(b, [{ opacity: 0 }, { opacity: ur ? 0.95 : 0.7, offset: 0.2 }, { opacity: 0 }], { duration: 520, delay: atraso });
    for (let i = 0, n = ur ? 16 : 9; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + acaso(-0.2, 0.2), d = r.height * acaso(0.75, ur ? 1.5 : 1.15), t = acaso(3, 5.5);
      const f = guarda(peca(camada, `left:${c.x - t / 2}px;top:${c.y - t / 2}px;width:${t}px;height:${t}px;--cor:${cor};z-index:6;opacity:0`, 'efx-pc-faisca'));
      anda(f, [{ transform: 'none', opacity: 1 }, { transform: `translate(${Math.cos(ang) * d}px,${Math.sin(ang) * d}px) scale(.4)`, opacity: 0 }], { duration: acaso(600, 1000), delay: atraso + acaso(0, 80), easing: 'cubic-bezier(.2,.8,.3,1)' });
    }
  }
  return espera(atraso + (ur ? 1350 : 1000)).then(() => { for (const e of lixo) e.remove(); });
}

/** A carta rara ainda virada brilha pelo verso (UR e SR; as outras ficam lisas).
 *  Some sozinho quando ela vira: a regra é `:not(.aberta)`, no CSS. */
export function marcarVersoRaro(botao, raridade) {
  if (raridade === 'UR' || raridade === 'SR') botao.classList.add(`efx-verso-${raridade}`);
}

/**
 * **A virada com som**, igual na Loja e no fim de duelo: toda carta que vira soa
 * o papel (pedido do dono, 14/12/2026: "dar um som pra cada carta que for
 * virada"), e a rara se anuncia. Devolve:
 *
 * - `aoAbrir(i)` — o da revelação (`montarRevelacao`);
 * - `emLote(faz)` — para o [revelar rápido] e o [organizar], que abrem várias de
 *   uma vez: UM som e só a MELHOR das que viraram se anuncia. Cinquenta papéis e
 *   cinquenta estouros no mesmo instante seriam ruído, não cerimônia.
 *
 * `botoes()` dá as cartas NA ORDEM DOS ITENS (o `botoes` da revelação): a ordem
 * da tela muda no [organizar], e o índice do `aoAbrir` é o do item.
 */
export function viradasComSom(camada, { botoes, raridades, aoTocar = () => {} }) {
  let lote = null;
  const anuncia = (i) => anunciarRaridade(camada, botoes()[i].getBoundingClientRect(), { raridade: raridades[i], aoTocar });
  return {
    aoAbrir(i) {
      if (lote) { lote.push(i); return; }
      aoTocar('comprar');
      anuncia(i);
    },
    emLote(faz) {
      lote = [];
      let viraram;
      try { faz(); } finally { viraram = lote; lote = null; }
      if (!viraram.length) return;
      aoTocar('comprar');
      const melhor = melhorRaridade(viraram.map((i) => raridades[i]));
      anuncia(viraram.find((i) => raridades[i] === melhor));
    },
  };
}

// ------------------------------------------------------------------ a carta virando e mudando de posição

/**
 * A CARTA VIRANDO E MUDANDO DE POSIÇÃO NA MESA (aprovada na bancada em 14/12/2026). Um gesto
 * só para os quatro casos: abrir (invocação-flip, o virado atacado), deitar em
 * defesa, levantar em ataque e voltar a ficar virada (o Livro da Lua). Quem
 * anda é uma carta de mentira DENTRO da zona, então o giro acontece no plano da
 * mesa inclinada, e não numa camada chapada por cima dela (é o que o
 * `virarNaZona` do duelo faz hoje). O conteúdo da zona fica escondido enquanto
 * isso; quem chama redesenha a zona no fim.
 *
 * `antes`/`depois`: `{ virada, deitada }`. `estilo`: 'levanta' (a carta sobe
 * na direção de quem olha, vira no ar e bate na mesa) ou 'lugar' (vira e deita
 * ali mesmo, sem sair da zona).
 */
export async function virarCarta(zona, { antes, depois, arte, verso = VERSO, estilo = 'levanta', aoTocar = () => {} }) {
  if (!zona) return;
  const DEITADA = 'rotate(90deg) scale(.82)';
  const abre = antes.virada && !depois.virada, fecha = !antes.virada && depois.virada;
  const gira = abre || fecha, deita = antes.deitada !== depois.deitada;
  const ladoY = (virada) => (virada ? 'rotateY(0deg)' : 'rotateY(180deg)');
  const caixa = document.createElement('div');
  caixa.style.cssText = 'position:absolute;inset:0;z-index:6;pointer-events:none;perspective:520px';
  const corpo = document.createElement('div');
  corpo.style.cssText = `position:absolute;inset:0;transform:${antes.deitada ? DEITADA : 'none'}`;
  const giro = document.createElement('div');
  giro.style.cssText = `position:absolute;inset:0;transform-style:preserve-3d;transform:${ladoY(antes.virada)}`;
  const face = (css) => { const f = document.createElement('div'); f.style.cssText = `position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:3px;overflow:hidden;${css}`; return f; };
  const costas = face(`background:#3a2410 url('${verso}') center/cover`);
  const frente = face('transform:rotateY(180deg)');
  frente.innerHTML = `<img src="${arte}" alt="" style="width:100%;height:100%;object-fit:cover;display:block">`;
  giro.append(costas, frente);
  corpo.append(giro);
  caixa.append(corpo);
  const escondidos = [...zona.children];
  for (const f of escondidos) f.style.visibility = 'hidden';
  zona.append(caixa);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  try {
    const sobe = estilo === 'levanta';
    const T = sobe ? 520 : 420;
    if (gira) aoTocar('comprar');
    else if (sobe) aoTocar('levantar');
    // A carta sobe (só no 'levanta'), vira e deita AO MESMO TEMPO, e bate.
    const alto = sobe ? 'translateZ(46px) scale(1.06)' : 'translateZ(0) scale(1)';
    const anda = [
      corpo.animate([
        { transform: antes.deitada ? DEITADA : 'none' },
        { transform: depois.deitada ? DEITADA : 'none' },
      ], { duration: deita ? T : 1, easing: 'cubic-bezier(.45,.05,.3,1)', fill: 'forwards' }),
      giro.animate([
        { transform: `translateZ(0) ${ladoY(antes.virada)}` },
        { transform: `${alto} ${gira ? 'rotateY(90deg)' : ladoY(antes.virada)}`, offset: 0.5 },
        { transform: `translateZ(0) ${ladoY(depois.virada)}` },
      ], { duration: T, easing: 'cubic-bezier(.4,0,.25,1)', fill: 'forwards' }),
    ];
    await Promise.all(anda.map((a) => a.finished));
    // O pouso: um tranco curto e um anel que corre pela mesa.
    aoTocar('drop-pousa');
    const anel = document.createElement('div');
    anel.style.cssText = `position:absolute;inset:-6%;border:2px solid ${abre ? '#ffd36e' : '#ffffffaa'};border-radius:6px;pointer-events:none;transform:${depois.deitada ? DEITADA : 'none'}`;
    caixa.append(anel);
    anel.animate([{ opacity: 0.9, scale: '1' }, { opacity: 0, scale: '1.35' }], { duration: 380, easing: 'ease-out', fill: 'forwards' });
    await corpo.animate([{ scale: '1' }, { scale: sobe ? '.94' : '.97' }, { scale: '1' }], { duration: sobe ? 200 : 150, easing: 'ease-out' }).finished;
    await new Promise((r) => setTimeout(r, 120));
  } catch (e) {
    // Deu errado no meio: a zona volta como estava. Deu certo, a carta de
    // mentira FICA, já no estado novo, até quem chamou redesenhar a zona —
    // devolver a antiga aqui piscaria a carta velha por um quadro.
    caixa.remove();
    for (const f of escondidos) f.style.visibility = '';
    throw e;
  }
}

// ------------------------------------------------------------------ as escolhas ao lado da carta

/**
 * AS ESCOLHAS AO LADO DA CARTA (aprovadas na bancada em 14/12/2026, a partir de
 * um vídeo do Duel Links que o dono mandou). O menu da carta da mão abria preso
 * a um canto e, para a magia de campo, longe dela. Aqui os botões são redondos
 * e nascem COLADOS na carta (embaixo; em cima se não couber), o texto da carta
 * sobe sozinho numa faixa no alto, o [Detalhes] abre a carta grande sem
 * desfazer a escolha, e tocar fora (ou o Esc) desiste.
 *
 * `carta`: o retângulo onde a carta fica enquanto se escolhe. `arte`: se vier,
 * a carta é desenhada ali, assentada. `acoes`: `[{ rotulo, icone, sub, faz,
 * fica }]` — `sub` é a segunda linha (o que o efeito faz, na frase do motor: é
 * ela que separa dois "Ativar"), `fica` não fecha as escolhas ao tocar (o
 * [Detalhes]). `detalhe`: `{ nome, linha, texto }`. Devolve `{ fechar }`, que
 * some com tudo SEM chamar o `aoFechar`.
 */
export function escolhasNaCarta(camada, { carta, arte = null, acoes, detalhe = null, aoFechar = () => {} }) {
  const doc = camada.ownerDocument ?? camada, W = doc.documentElement.clientWidth, H = doc.documentElement.clientHeight;
  const raiz = doc.createElement('div');
  raiz.style.cssText = 'position:fixed;inset:0;z-index:80;touch-action:none;user-select:none;-webkit-user-select:none';
  const esc = (e) => { if (e.key !== 'Escape' || !raiz.isConnected) return; e.stopPropagation(); fechar(); aoFechar(); };
  const fechar = () => { raiz.remove(); doc.removeEventListener('keydown', esc, true); };
  // Tocar FORA desiste, e o toque é engolido: não pode cair numa carta por baixo.
  raiz.addEventListener('pointerdown', (e) => { if (e.target !== raiz) return; e.preventDefault(); e.stopPropagation(); fechar(); aoFechar(); });
  raiz.addEventListener('contextmenu', (e) => e.preventDefault());
  doc.addEventListener('keydown', esc, true);
  const el = (tag, css, texto) => { const x = doc.createElement(tag); x.style.cssText = css; if (texto != null) x.textContent = texto; return x; };

  if (arte) {
    const img = el('img', `position:absolute;left:${carta.left}px;top:${carta.top}px;width:${carta.width}px;height:${carta.height}px;object-fit:cover;border-radius:3px;box-shadow:0 0 0 2px #ffd36e,0 0 18px #ffd36e99,0 10px 26px #000c;pointer-events:none`);
    img.src = arte; img.alt = '';
    raiz.append(img);
    img.animate([{ transform: 'scale(.9)', opacity: .6 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: 'ease-out' });
  }

  if (detalhe) {
    const faixa = el('div', 'position:absolute;left:10px;right:10px;top:10px;max-height:34vh;overflow:auto;touch-action:pan-y;padding:10px 12px;border:1px solid #5fd0c8aa;border-radius:6px;background:#0b171bee;box-shadow:0 10px 28px #000b;color:#e6f0f0;font:14px/1.35 "Barlow",system-ui,sans-serif;text-align:left');
    faixa.append(el('b', 'display:block;font-size:17px;color:#fff', detalhe.nome));
    if (detalhe.linha) faixa.append(el('div', 'color:#8fe3da;margin-top:2px', detalhe.linha));
    if (detalhe.texto) faixa.append(el('div', 'margin-top:5px;color:#c6d3d3;white-space:pre-line', detalhe.texto));
    raiz.append(faixa);
    faixa.animate([{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
  }

  const B = 56, comSub = acoes.some((a) => a.sub), PASSO = comSub ? 108 : B + 16, n = acoes.length;
  const largura = (n - 1) * PASSO + B;
  const x0 = Math.min(Math.max(8, carta.left + carta.width / 2 - largura / 2), W - largura - 8);
  let y = carta.top + carta.height + 10;
  if (y + B + (comSub ? 52 : 22) > H - 6) y = carta.top - B - (comSub ? 60 : 30);   // não coube embaixo: vai para cima
  acoes.forEach((a, i) => {
    const bt = el('button', `position:absolute;left:${x0 + i * PASSO}px;top:${y}px;width:${B}px;height:${B}px;padding:0;border-radius:50%;border:2px solid #8fe3da;background:radial-gradient(circle at 50% 35%,#2a6f74,#0d2a2f);box-shadow:0 0 14px #5fd0c880,0 4px 10px #000a;color:#fff;font-size:24px;line-height:1;cursor:pointer;clip-path:none`);
    bt.type = 'button';
    bt.append(el('span', '', a.icone));
    const rot = el('span', `position:absolute;left:50%;top:${B + 3}px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:2px;width:${Math.max(B, PASSO - 6)}px;font:700 13px/1 "Barlow",system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;pointer-events:none`);
    rot.append(el('span', 'white-space:nowrap', a.rotulo));
    if (a.sub) rot.append(el('span', 'font-weight:400;font-size:11px;line-height:1.15;color:#c6d3d3;text-align:center;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden', a.sub));
    bt.append(rot);
    bt.addEventListener('click', (e) => { e.stopPropagation(); if (!a.fica) fechar(); a.faz(); });
    raiz.append(bt);
    bt.animate([{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 200, delay: i * 50, easing: 'cubic-bezier(.3,1.5,.5,1)', fill: 'backwards' });
  });
  doc.body.append(raiz);
  return { fechar };
}

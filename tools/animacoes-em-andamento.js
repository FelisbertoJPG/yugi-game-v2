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

const acaso = (a, b) => a + Math.random() * (b - a);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const anda =(el, quadros, o) => el.animate(quadros, { fill: 'both', easing: 'ease-out', ...(typeof o === 'number' ? { duration: o } : o) }).finished.catch(() => {});
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const noLugar = (r) => `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
function caixa(pai, cls, css, html = '') {
  const e = document.createElement('div');
  e.className = cls;
  e.style.cssText = css;
  e.innerHTML = html;
  pai.append(e);
  return e;
}
const treme = (mesa, n) => mesa?.animate([0, n, -n * .7, n * .5, -n * .3, 0].map((v) => ({ translate: `${v}px ${-v * .6}px` })), 230);

// ==================================================================
// ESPADAS DA LUZ REVELADORA (72302403)
// ==================================================================

/** As três maneiras de cair, para o dono escolher uma. A primeira é a sugerida. */
export const VARIANTES_DAS_ESPADAS = [
  { id: 'cerca', nome: 'Cerca', diz: 'Seis espadas caem uma atrás da outra nos vãos entre os monstros dele e uma linha de luz liga as pontas. Lê-se como grade: não passa. É a que menos cobre as cartas.' },
  { id: 'coroa', nome: 'Coroa', diz: 'Um anel de oito espadas desce girando do alto, como na arte da carta, e crava de uma vez em volta dos monstros dele.' },
  { id: 'chuva', nome: 'Chuva', diz: 'Dez espadas chovem inclinadas, em rajada, na frente e atrás dos monstros dele. A mais violenta, e a que mais enche a mesa.' },
];

/** Onde a lâmina entra no chão, em fração da altura da espada (o desenho vai até 0,98). */
const PONTA = 0.86;

/** O que é parado mora aqui; o movimento, no JavaScript. Aprovada, vai para `css/efeitos.css`. */
const ESTILO = `
.esp{position:absolute;pointer-events:none}
.esp svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;-webkit-mask:linear-gradient(#000 79%,#0000 92%);mask:linear-gradient(#000 79%,#0000 92%)}
.esp-rastro{position:absolute;left:32%;width:36%;bottom:84%;height:150%;border-radius:50% 50% 0 0/18% 18% 0 0;background:linear-gradient(#fff2c000,#ffe08ab8);opacity:0}
.esp-efx{position:absolute;pointer-events:none;z-index:7}
.esp-conta{display:grid;place-items:center;border-radius:50%;background:#20170a;color:#fff2c0;font-family:"Saira Extra Condensed",sans-serif;font-weight:700;line-height:1}`;

const LAMINA = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="esp-lamina" x1="0" x2="1">'
  + '<stop offset="0" stop-color="#ffc21f"/><stop offset=".36" stop-color="#fff4c8"/><stop offset=".5" stop-color="#fff"/><stop offset=".64" stop-color="#fff4c8"/><stop offset="1" stop-color="#ffc21f"/>'
  + '</linearGradient></defs></svg>';

/** A espada, de ponta para baixo: pomo, punho, guarda e a lâmina de luz. */
const ESPADA = '<i class="esp-rastro"></i><svg viewBox="0 0 24 120" preserveAspectRatio="none" aria-hidden="true">'
  + '<path d="M7.4 27h9.2l-1.3 72L12 118l-3.3-19z" fill="url(#esp-lamina)"/>'
  + '<path d="M12 30v64" stroke="#fff" stroke-width=".9" opacity=".85"/>'
  + '<path d="M1 23.6Q12 19 23 23.6v3.3Q12 23.2 1 26.9z" fill="#ffd257"/>'
  + '<rect x="10" y="9" width="4" height="13" rx="1" fill="#e0a92a"/>'
  + '<circle cx="12" cy="5.6" r="3.6" fill="#ffd257"/></svg>';

function preparar() {
  if (document.getElementById('esp-estilo')) return;
  document.head.insertAdjacentHTML('beforeend', `<style id="esp-estilo">${ESTILO}</style>`);
  document.body.insertAdjacentHTML('beforeend', LAMINA);
}

/**
 * ONDE cada espada crava, e de onde ela vem. Só geometria: as zonas já chegam na
 * perspectiva da mesa, então a espada de trás sai menor sozinha.
 */
function plano(variante, zonas) {
  const n = zonas.length, esq = zonas[0], dir = zonas[n - 1];
  const zw = zonas.reduce((s, z) => s + z.width, 0) / n, zh = zonas.reduce((s, z) => s + z.height, 0) / n;
  const k = zw / 84, h = zh * 1.25, w = h / 5;
  const topo = Math.min(...zonas.map((z) => z.top)), chao = Math.max(...zonas.map((z) => z.top + z.height)) + 2 * k;
  const borda = esq.left - 3 * k, fim = dir.left + dir.width + 3 * k;
  // os vãos: antes da primeira zona, entre cada par, e depois da última
  const vaos = [borda, ...zonas.slice(1).map((z, i) => (zonas[i].left + zonas[i].width + z.left) / 2), fim];
  const queda = (x, y, ang) => { const a = ang * Math.PI / 180, d = y + h * 1.2; return { x: Math.sin(a) * d, y: -Math.cos(a) * d }; };
  const p = { k, w, h, zh, chao, topo, vaos, espadas: [] };

  if (variante === 'coroa') {
    const cx = (borda + fim) / 2, cy = (topo + chao) / 2 + zh * .08, rx = (fim - borda) / 2 + zw * .08, ry = zh * .7;
    Object.assign(p, { cx, cy, rx, ry });
    for (let i = 0; i < 8; i++) {
      const t = i / 8 * Math.PI * 2 + Math.PI / 8;
      p.espadas.push({ x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t), t, ang: Math.cos(t) * 6, escala: .84 + .16 * (1 + Math.sin(t)) / 2, atras: Math.sin(t) < 0 });
    }
  } else if (variante === 'chuva') {
    const frente = vaos.map((x) => ({ x: x + acaso(-4, 4) * k, y: chao + acaso(-1, 3) * k, escala: 1 }));
    const atras = vaos.slice(1, -1).map((x) => ({ x: x + acaso(-6, 6) * k, y: topo - 2 * k, escala: .88, atras: true }));
    const todas = [...frente, ...atras].sort(() => Math.random() - .5);
    todas.forEach((s, i) => { s.ang = acaso(12, 20); s.atraso = i * 52 + acaso(0, 24); s.de = queda(s.x, s.y, s.ang); });
    p.espadas = todas;
  } else {
    p.espadas = vaos.map((x, i) => ({ x, y: chao, ang: 0, escala: 1, atraso: i * 78, de: queda(x, chao, 0) }));
  }
  return p;
}

/**
 * As ESPADAS DA LUZ REVELADORA: as espadas de luz caem do alto e cravam no campo
 * do adversário, uma luz varre o campo dele, e elas FICAM. A luz é o que
 * "revela"; as cartas viradas abrem depois, pela virada que o jogo já tem
 * (`virarNaZona`, com os POS_CHANGE que o motor manda).
 *
 * `zonas`: as zonas de monstro do adversário, da esquerda para a direita.
 * `campo`: o retângulo do campo dele (magias e monstros), por onde a luz passa.
 * `carta`: o lugar das Espadas, onde mora a contagem dos turnos.
 *
 * Termina com elas cravadas e devolve o que fica: `contar(n)` (os turnos que
 * faltam), `lembrar()` (a Batalha dele: elas acendem), `quebrar()` (o terceiro
 * turno) e `apagar()` (a carta saiu do campo por qualquer outro caminho).
 */
export async function espadasDaLuz(camada, { zonas, campo, carta = null, variante = 'cerca', mesa = null, aoTocar = () => {} }) {
  preparar();
  const p = plano(variante, zonas), k = p.k, g = 4 * k;
  const brilho = (n = 1, raio = g) => `drop-shadow(0 0 ${raio}px #ffc21f) brightness(${n})`;
  const fica = [];                                       // o que continua na mesa
  const espadas = p.espadas.map((s) => {
    const el = caixa(camada, 'esp', `left:${s.x - p.w / 2}px;top:${s.y - p.h * PONTA}px;width:${p.w}px;height:${p.h}px;transform-origin:50% ${PONTA * 100}%;z-index:${s.atras ? 5 : 6}`, ESPADA);
    const svg = el.querySelector('svg');
    svg.style.filter = brilho();
    return { ...s, el, svg, rastro: el.querySelector('.esp-rastro'), fim: `rotate(${s.ang}deg) scale(${s.escala})` };
  });
  const pousa = (s) => { s.el.style.transform = s.fim; };

  if (quieto()) {
    for (const s of espadas) { pousa(s); anda(s.el, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, fill: 'none' }); }
    aoTocar('espada-crava');
  } else if (variante === 'coroa') {
    await desceACoroa();
  } else {
    await Promise.all(espadas.map(cai));
  }
  if (!quieto()) {
    if (variante === 'cerca') linha();
    if (variante === 'coroa') elipse();
    await espera(120);
    await varre();
  }

  // ---------------------------------------------------------------- o que fica
  let conta = null, agora = 0, sumiu = false;
  const intensidade = (n) => ({ 3: .84, 2: .64, 1: .45 })[n] ?? 1;
  const pecas = () => [...espadas.map((s) => s.el), ...fica];
  function respira(base) {
    pecas().forEach((e, i) => {
      e.vive?.cancel();
      if (quieto()) { e.style.opacity = base; return; }
      e.vive = e.animate([{ opacity: base }, { opacity: base * .72 }], { duration: 1700 + i * 130, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' });
    });
  }

  return {
    /** Os turnos do adversário que faltam (3, 2, 1). Cada um tira um pouco da luz. */
    async contar(n) {
      if (sumiu) return;
      if (carta && !conta) {
        const t = 24 * k;
        conta = caixa(camada, 'esp-efx esp-conta', `left:${carta.left + carta.width - t * .6}px;top:${carta.top - t * .4}px;width:${t}px;height:${t}px;font-size:${18 * k}px;border:${1.6 * k}px solid #ffd257;box-shadow:0 0 ${8 * k}px #ffb700a6`);
      }
      if (conta) {
        conta.textContent = n;
        anda(conta, [{ transform: 'scale(1.8)', opacity: .3 }, { transform: 'scale(1)', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' });
      }
      const de = intensidade(agora || 4), para = intensidade(n);
      agora = n;
      if (!quieto()) await Promise.all(pecas().map((e) => anda(e, [{ opacity: de }, { opacity: .1, offset: .3 }, { opacity: para * 1.15, offset: .6 }, { opacity: para }], { duration: 420, fill: 'none' })));
      respira(para);
    },

    /** A Batalha do adversário: elas acendem, que é o "ninguém ataca" sem palavra. */
    async lembrar() {
      if (sumiu) return;
      aoTocar('espadas-lembram');
      if (quieto()) return;
      await Promise.all(espadas.map((s, i) => anda(s.svg, [
        { filter: brilho(), transform: 'none' },
        { filter: brilho(2.3, g * 2.2), transform: `translateY(${-4 * k}px)`, offset: .3 },
        { filter: brilho(), transform: 'none' },
      ], { duration: 560, delay: i * 40, fill: 'none' })));
    },

    /** O terceiro turno: cada espada se parte em três e os pedaços sobem apagando. */
    async quebrar() {
      if (sumiu) return;
      sumiu = true;
      aoTocar('espadas-quebram');
      const voos = [];
      if (conta) voos.push(anda(conta, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.2)', opacity: 0 }], 260));
      for (const e of fica) { const o = getComputedStyle(e).opacity; e.vive?.cancel(); voos.push(anda(e, [{ opacity: o }, { opacity: 0 }], 360)); }
      espadas.forEach((s, i) => {
        s.el.vive?.cancel();
        if (quieto()) return;
        for (const [de, ate] of [[0, 32], [32, 64], [64, 100]]) {
          const c = s.el.cloneNode(true);
          c.querySelector('.esp-rastro')?.remove();
          c.style.clipPath = `inset(${de}% -40% ${100 - ate}% -40%)`;
          camada.append(c);
          const lado = acaso(-1, 1), ms = acaso(560, 820), atraso = i * 28;
          // o pedaço é LUZ: acende, voa ainda claro e só apaga no fim do voo
          anda(c, [{ opacity: 1, filter: `brightness(2.6) drop-shadow(0 0 ${6 * k}px #ffc21f)` }, { opacity: .9, offset: .55 }, { opacity: 0, filter: `brightness(1.6) drop-shadow(0 0 ${2 * k}px #ffc21f)` }], { duration: ms, delay: atraso, easing: 'linear' });
          voos.push(anda(c, [
            { transform: `translate(0px,0px) ${s.fim} rotate(0deg)` },
            { transform: `translate(${lado * acaso(14, 34) * k}px,${-acaso(26, 70) * k}px) ${s.fim} rotate(${lado * acaso(40, 160)}deg)` },
          ], { duration: ms, delay: atraso, easing: 'cubic-bezier(.2,.6,.4,1)' }).then(() => c.remove()));
        }
        s.el.style.visibility = 'hidden';
      });
      await Promise.all(voos);
      this.apagar();
    },

    /** Some na hora, sem cerimônia: a carta saiu do campo por outro caminho. */
    apagar() {
      sumiu = true;
      for (const e of pecas()) { e.vive?.cancel(); e.remove(); }
      conta?.remove();
    },
  };

  // ---------------------------------------------------------------- os passos

  /** Uma espada caindo do alto, na direção da própria lâmina. */
  async function cai(s) {
    const queda = s.el.animate([
      { transform: `translate(${s.de.x}px,${s.de.y}px) ${s.fim}` },
      { transform: `translate(0px,0px) ${s.fim}` },
    ], { duration: 230, delay: s.atraso, easing: 'cubic-bezier(.55,0,1,.45)', fill: 'both' });
    anda(s.rastro, [{ opacity: .95 }, { opacity: .95 }], { duration: 230, delay: s.atraso });
    await queda.finished.catch(() => {});
    pousa(s); queda.cancel();
    anda(s.rastro, [{ opacity: .95 }, { opacity: 0 }], 170);
    crava(s.x, s.y, s.escala);
  }

  /** O anel desce girando um quarto de volta, para no ar e crava de uma vez. */
  async function desceACoroa() {
    const passos = 18, alto = p.cy + p.ry + p.h * 1.3, paira = -p.h * .2;
    await Promise.all(espadas.map((s) => {
      const quadros = [];
      for (let q = 0; q <= passos; q++) {
        const f = q / passos, e = 1 - (1 - f) ** 2.2;   // freia chegando
        const t = s.t - (1 - e) * Math.PI / 2, abre = .5 + .5 * e;
        const x = p.cx + p.rx * abre * Math.cos(t), y = p.cy + p.ry * abre * Math.sin(t) - (1 - e) * alto + e * paira;
        const fundo = .84 + .16 * (1 + Math.sin(t)) / 2;
        quadros.push({ offset: f, opacity: Math.min(1, f / .18), zIndex: Math.sin(t) < 0 ? 5 : 6,
          transform: `translate(${x - s.x}px,${y - s.y}px) rotate(${Math.cos(t) * 6}deg) scale(${fundo * (.7 + .3 * e)})` });
      }
      return anda(s.el, quadros, { duration: 820, easing: 'linear' });
    }));
    await espera(90);
    await Promise.all(espadas.map((s, i) => anda(s.el, [
      { transform: `translate(0px,${paira}px) ${s.fim}`, opacity: 1 },
      { transform: `translate(0px,0px) ${s.fim}`, opacity: 1 },
    ], { duration: 110, delay: i * 14, easing: 'cubic-bezier(.6,0,1,.5)' })));
    for (const s of espadas) { s.el.getAnimations().forEach((a) => a.cancel()); pousa(s); s.el.style.zIndex = s.atras ? 5 : 6; }
    espadas.forEach((s) => crava(s.x, s.y, s.escala, false));
    aoTocar('espada-crava');
    treme(mesa, 6);
  }

  /** O impacto: um clarão no chão, um anel achatado e faíscas. */
  function crava(x, y, escala = 1, comSom = true) {
    if (comSom) aoTocar('espada-crava');
    const r = 24 * k * escala, voos = [];
    const luz = caixa(camada, 'esp-efx', `left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px;border-radius:50%;background:radial-gradient(circle,#fff,#ffd25e99 35%,#ffd25e00 70%)`);
    const anel = caixa(camada, 'esp-efx', `left:${x - r * 1.4}px;top:${y - r * 1.4}px;width:${2.8 * r}px;height:${2.8 * r}px;border-radius:50%;border:${2 * k}px solid #ffe28a;box-shadow:0 0 ${6 * k}px #ffb700`);
    voos.push(anda(luz, [{ transform: 'scale(.3)', opacity: 1 }, { transform: 'scale(1)', opacity: 0 }], 280));
    voos.push(anda(anel, [{ transform: 'scale(.15,.05)', opacity: 1 }, { transform: 'scale(1,.34)', opacity: 0 }], 430));
    for (let i = 0; i < 5; i++) {
      const t = acaso(2, 3.5) * k, a = acaso(-2.7, -.45);
      const f = caixa(camada, 'esp-efx', `left:${x}px;top:${y}px;width:${t}px;height:${t}px;border-radius:50%;background:#fff3c0;box-shadow:0 0 ${5 * k}px ${1.5 * k}px #ffb700`);
      voos.push(anda(f, [{ transform: 'none', opacity: 1 }, { transform: `translate(${Math.cos(a) * acaso(14, 34) * k}px,${Math.sin(a) * acaso(14, 40) * k}px) scale(.3)`, opacity: 0 }], acaso(280, 460)).then(() => f.remove()));
    }
    Promise.all(voos).then(() => { luz.remove(); anel.remove(); });
    // o brilho no chão onde a lâmina entrou, que fica
    const b = caixa(camada, 'esp-efx', `left:${x - p.w * .8 * escala}px;top:${y - p.w * .24 * escala}px;width:${p.w * 1.6 * escala}px;height:${p.w * .48 * escala}px;border-radius:50%;background:radial-gradient(closest-side,#ffe9a6,#ffc21f88 45%,#ffc21f00);z-index:${4}`);
    fica.push(b);
    treme(mesa, 2.5);
  }

  /** CERCA: a linha de luz que liga as pontas, da esquerda para a direita. */
  function linha() {
    const x0 = p.vaos[0], x1 = p.vaos[p.vaos.length - 1], e = 2.4 * k;
    const l = caixa(camada, 'esp-efx', `left:${x0}px;top:${p.chao - e / 2}px;width:${x1 - x0}px;height:${e}px;border-radius:${e}px;transform-origin:0 50%;z-index:5;background:linear-gradient(90deg,#ffc21f00,#ffe28a 8% 92%,#ffc21f00);box-shadow:0 0 ${8 * k}px #ffb700`);
    anda(l, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 280, easing: 'cubic-bezier(.3,.7,.3,1)' });
    fica.push(l);
  }

  /** COROA: a elipse de luz no chão, abrindo de onde as espadas entraram. */
  function elipse() {
    const l = caixa(camada, 'esp-efx', `left:${p.cx - p.rx}px;top:${p.cy - p.ry}px;width:${2 * p.rx}px;height:${2 * p.ry}px;border-radius:50%;z-index:4;border:${2 * k}px solid #ffe28acc;box-shadow:0 0 ${10 * k}px #ffb700,inset 0 0 ${10 * k}px #ffb70088`);
    anda(l, [{ transform: 'scale(.6)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], 320);
    fica.push(l);
  }

  /** A luz que REVELA: uma faixa clara cruza o campo dele e cada espada acende quando ela passa. */
  async function varre() {
    aoTocar('espadas-revelam');
    const moldura = caixa(camada, 'esp-efx', `${noLugar(campo)}overflow:hidden;z-index:6`);
    const L = campo.width * .5, ms = 660;
    const faixa = caixa(moldura, '', `position:absolute;top:-10%;bottom:-10%;left:0;width:${L}px;background:linear-gradient(100deg,#fff0,#fff3c055 34%,#fffbe6c4 50%,#fff3c055 66%,#fff0)`);
    const vai = anda(faixa, [{ transform: `translateX(${-L}px) skewX(-14deg)` }, { transform: `translateX(${campo.width}px) skewX(-14deg)` }], { duration: ms, easing: 'cubic-bezier(.4,0,.6,1)' });
    for (const s of espadas) {
      const q = (s.x - campo.left + L / 2) / (campo.width + L);
      anda(s.svg, [{ filter: brilho() }, { filter: brilho(2.2, g * 2) }, { filter: brilho() }], { duration: 320, delay: Math.max(0, q * ms - 160), fill: 'none' });
    }
    await vai;
    moldura.remove();
  }
}

// ==================================================================
// ADICIONAR À MÃO: a carta buscada se mostra e a mão embaralha
// ==================================================================
//
// Hoje a carta que sai do deck para a mão (o Rei do Pântano buscando a
// Polimerização) só VOA em 300 ms, seca. Na regra, a carta buscada é mostrada
// ao adversário e a mão é embaralhada depois. Aqui é isso, sem brilho nem
// faísca: o peso está no movimento, na sombra e no som de carta de verdade.

/** As escolhas, para o dono decidir uma de cada linha. A primeira é a sugerida. */
export const VARIANTES_DA_BUSCA = {
  revelar: [
    { id: 'meio', nome: 'No meio', diz: 'A carta sai do deck, vem para o meio da mesa grande, aberta para os dois, e a mesa escurece um pouco por trás. Segura e desce para a mão. A do adversário volta a ficar de costas no caminho.' },
    { id: 'mao', nome: 'Na mão', diz: 'A carta vem do deck como na compra e, já na mão, sobe e vira para quem não é o dono: a minha mostra as costas (a frente está virada para ele); a dele mostra a frente para mim. Mais curta, e a mesa não para.' },
  ],
  embaralhar: [
    { id: 'junta', nome: 'Junta e abre', diz: 'A mão se junta num monte, é cortada três vezes e abre de novo em outra ordem.' },
    { id: 'troca', nome: 'Troca de lugar', diz: 'As cartas trocam de lugar em arco, duas vezes, sem se juntar. Mais rápida.' },
  ],
  som: [
    { id: 'embaralhar-passadas', nome: 'Três passadas', diz: 'Três gestos de embaralhar, um para cada corte.' },
    { id: 'embaralhar-leque', nome: 'Leque', diz: 'Um leque de cartas passando entre os dedos, num fôlego só.' },
    { id: 'embaralhar-curto', nome: 'Curto', diz: 'Um gesto só, para não pesar quando a busca se repete.' },
  ],
};

const VERSO = "assets/back_card.png";   // aspas duplas de propósito: o gerador da bancada troca a de aspas simples
const centroDe = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** Uma carta de pé com o centro em `c` e o tamanho `w`×`h`, com frente e verso. */
function cartaEm(pai, c, w, h, arte, { virada = false, angulo = 0 } = {}) {
  const e = caixa(pai, 'efx', `left:${c.x - w / 2}px;top:${c.y - h / 2}px;width:${w}px;height:${h}px;z-index:6`, '<div class="efx-c"><div class="efx-f"></div><div class="efx-f efx-v"></div></div>');
  const [frente, verso] = e.firstChild.children;
  frente.style.backgroundImage = `url("${arte || VERSO}")`;
  verso.style.backgroundImage = `url("${VERSO}")`;
  e.firstChild.style.transform = `rotateY(${virada ? 180 : 0}deg)`;
  e.style.transform = `rotate(${angulo}deg)`;
  return e;
}
const vira = (e, de, para, ms) => e.firstChild.animate([{ transform: `rotateY(${de}deg)` }, { transform: `rotateY(${para}deg)` }], { duration: ms, fill: 'both', easing: 'cubic-bezier(.3,.7,.3,1)' }).finished.catch(() => {});

/**
 * A carta buscada sai do deck e se MOSTRA. `de`: o monte; `para`: a vaga dela na
 * mão (tamanho da carta da mão, sem o giro do leque); `angulo`: o giro da vaga;
 * `palco`: a mesa, para a revelação no meio; `minha`: a minha fica aberta, a dele
 * volta de costas. `variante`: `meio` ou `mao`. `aoFim` roda um instante antes de
 * a carta falsa sair: é onde a de verdade aparece na mão, sem um quadro vazio.
 */
export async function revelarBusca(camada, { de, para, angulo = 0, palco, arte, minha = true, variante = 'meio', segura = 650, aoTocar = () => {}, aoFim = () => {} }) {
  const w = para.width, h = para.height, a = centroDe(de), b = centroDe(para), lado = minha ? -1 : 1;
  const c = cartaEm(camada, a, w, h, arte, { virada: true }), sombra = caixa(camada, 'efx', `left:${a.x - w / 2}px;top:${a.y - h / 2}px;width:${w}px;height:${h}px;z-index:5;border-radius:6px;background:#000;filter:blur(${w * .12}px);opacity:0`);
  const no = (p, s = 1, g = 0) => `translate(${p.x - a.x}px,${p.y - a.y}px) rotate(${g}deg) scale(${s})`, s0 = de.width / w;
  const lixo = [c, sombra];
  try {
    aoTocar('comprar');
    if (variante === 'meio' && !quieto()) {
      const m = centroDe(palco), s = Math.min(1.9, palco.height * .62 / h);
      const veu = caixa(camada, 'efx', `inset:0;z-index:4;background:#05070a;opacity:0`); lixo.push(veu);
      anda(veu, [{ opacity: 0 }, { opacity: .42 }], 360);
      vira(c, 180, 0, 380);
      anda(sombra, [{ transform: no(a, s0), opacity: 0 }, { transform: `${no(m, s * .96)} translate(0px,${h * .08}px)`, opacity: .5 }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
      await anda(c, [{ transform: no(a, s0) }, { transform: no(m, s) }], { duration: 420, easing: 'cubic-bezier(.25,.8,.3,1)' });
      aoTocar('levantar');
      await espera(segura);
      if (!minha) vira(c, 0, 180, 260);
      anda(veu, [{ opacity: .42 }, { opacity: 0 }], 300);
      anda(sombra, [{ opacity: .5 }, { opacity: 0 }], 200);
      await anda(c, [{ transform: no(m, s) }, { transform: no(b, 1, angulo) }], { duration: 300, easing: 'cubic-bezier(.5,0,.75,.4)' });
      return;
    }
    // `mao` (e o modo quieto): chega como na compra e se mostra no lugar
    if (minha) vira(c, 180, 0, 280);
    await anda(c, [{ transform: no(a, s0) }, { transform: no(b, 1, angulo) }], { duration: 330, easing: 'cubic-bezier(.3,.7,.3,1)' });
    if (quieto()) return;
    const alto = `${no(b, 1, angulo)} translate(0px,${lado * h * .55}px) scale(1.25)`;
    aoTocar('levantar');
    anda(sombra, [{ transform: no(b, 1, angulo), opacity: 0 }, { transform: `${no(b, 1, angulo)} translate(0px,${lado * h * .38}px) scale(1.15)`, opacity: .45 }], 220);
    await anda(c, [{ transform: no(b, 1, angulo) }, { transform: alto }], { duration: 220, easing: 'cubic-bezier(.2,.9,.3,1.1)' });
    // virar para quem não é o dono: a minha mostra as costas, a dele mostra a frente
    await vira(c, minha ? 0 : 180, minha ? 180 : 0, 300);
    await espera(minha ? 260 : segura);
    vira(c, minha ? 180 : 0, minha ? 360 : 180, 300);
    anda(sombra, [{ opacity: .45 }, { opacity: 0 }], 260);
    await anda(c, [{ transform: alto }, { transform: no(b, 1, angulo) }], { duration: 300, delay: 120, easing: 'ease-in' });
  } finally {
    try { aoFim(); } finally { for (const e of lixo) e.remove(); }
  }
}

/**
 * A mão EMBARALHA. `cartas`: cada carta da mão agora, `{ r, angulo, arte }` (`r`
 * sem o giro do leque, `arte` vazia = verso); `vagas`: as vagas da mão depois, na
 * mesma forma; `ordem[i]`: a vaga para onde vai a carta `i`. `minha`: o monte
 * sobe da minha mão e desce da dele. `variante`: `junta` ou `troca`. `som`: o nome
 * do som de embaralhar. `aoFim`: como em `revelarBusca`, é onde a mão nova aparece.
 */
export async function embaralharMao(camada, { cartas, vagas, ordem, minha = true, variante = 'junta', som = 'embaralhar-passadas', aoTocar = () => {}, aoFim = () => {} }) {
  const lado = minha ? -1 : 1, w = cartas[0].r.width, h = cartas[0].r.height;
  const gs = cartas.map((k, i) => { const g = cartaEm(camada, centroDe(k.r), w, h, k.arte, { angulo: k.angulo }); g.style.zIndex = 6 + i; g.style.boxShadow = '-2px 2px 8px #0009'; return g; });
  const base = (i) => centroDe(cartas[i].r);
  const em = (i, p, g, s = 1) => { const o = base(i); return `translate(${p.x - o.x}px,${p.y - o.y}px) rotate(${g}deg) scale(${s})`; };
  try {
    if (quieto()) { aoTocar(som); return; }
    if (variante === 'troca') {
      // duas rodadas: uma ordem de passagem qualquer, e a final
      const n = cartas.length, meio = [...Array(n).keys()].sort(() => Math.random() - .5);
      const etapas = [meio, ordem];
      let onde = cartas.map((k) => ({ p: centroDe(k.r), g: k.angulo }));
      aoTocar(som);
      for (const [e, destino] of etapas.entries()) {
        const vai = destino.map((d) => ({ p: centroDe(vagas[d].r), g: vagas[d].angulo }));
        await Promise.all(gs.map((g, i) => {
          g.style.zIndex = 6 + Math.floor(Math.random() * n);
          // o arco passa por cima da minha mão e por baixo da dele
          const ys = [onde[i].p.y, vai[i].p.y], arco = { x: (onde[i].p.x + vai[i].p.x) / 2, y: (minha ? Math.min(...ys) : Math.max(...ys)) + lado * h * acaso(.3, .45) };
          return anda(g, [{ transform: em(i, onde[i].p, onde[i].g) }, { transform: em(i, arco, (onde[i].g + vai[i].g) / 2, 1.04), offset: .5 }, { transform: em(i, vai[i].p, vai[i].g) }], { duration: e ? 300 : 260, delay: i * 25, easing: 'ease-in-out' });
        }));
        onde = vai;
      }
      return;
    }
    // `junta`: o monte, três cortes, e abre na ordem nova
    const xs = cartas.map((k) => centroDe(k.r)), monte = { x: xs.reduce((s, p) => s + p.x, 0) / xs.length, y: xs.reduce((s, p) => s + p.y, 0) / xs.length + lado * h * .42 };
    const torto = cartas.map(() => ({ dx: acaso(-2, 2), g: acaso(-3, 3) }));
    const noMonte = (i, dx = 0) => em(i, { x: monte.x + torto[i].dx + dx, y: monte.y - i * .6 }, torto[i].g);
    await Promise.all(gs.map((g, i) => anda(g, [{ transform: em(i, base(i), cartas[i].angulo) }, { transform: noMonte(i) }], { duration: 200, delay: i * 22, easing: 'cubic-bezier(.4,0,.2,1)' })));
    aoTocar(som);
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
    await Promise.all(gs.map((g, i) => anda(g, [{ transform: noMonte(i) }, { transform: em(i, centroDe(vagas[ordem[i]].r), vagas[ordem[i]].angulo) }], { duration: 240, delay: ordem[i] * 22, easing: 'cubic-bezier(.2,.8,.3,1)' })));
  } finally {
    try { aoFim(); } finally { for (const g of gs) g.remove(); }
  }
}

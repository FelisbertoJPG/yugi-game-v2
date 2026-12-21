/**
 * **A BARRA DE XP** (21/12/2026) — desenhar e ANIMAR. Pedido do dono: "sempre
 * que ganhar XP, animação da barra crescendo".
 *
 * A barra enche trecho a trecho (`passosDoGanho`, em niveis.js): cada nível
 * cruzado enche até o fim, dá um tranco no número e recomeça do zero; o último
 * trecho vai até o XP de chegada. O número de XP conta junto. Quem pediu ao
 * sistema menos movimento vê o estado final direto.
 *
 * A animação de LEVEL UP (a tela inteira) não é daqui: é `levelup.js`, e quem a
 * chama é a tela, DEPOIS de a barra terminar — uma vez só, com todos os níveis
 * cruzados juntos.
 */
import {
  passosDoGanho, niveisCruzados, custoDoNivel, xpAteONivel, ultimoVisto, marcarVisto,
} from './niveis.js';
import { NIVEL_MAXIMO } from './boosters.js';

const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
const pct = (f) => `${(Math.max(0, Math.min(1, f)) * 100).toFixed(2)}%`;
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const reduzido = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * O elemento da barra. `href` a transforma em link (na home ela leva à tela de
 * progressão); `classe` escolhe o tamanho (`grande`).
 */
export function criarBarraXp({ classe = '', href = null } = {}) {
  const el = document.createElement(href ? 'a' : 'div');
  el.className = `xpbar ${classe}`.trim();
  if (href) el.href = href;
  const nv = document.createElement('span');
  nv.className = 'xp-nv';
  nv.append(Object.assign(document.createElement('small'), { textContent: 'NV' }), document.createElement('b'));
  const trilho = document.createElement('span');
  trilho.className = 'xp-trilho';
  trilho.append(Object.assign(document.createElement('span'), { className: 'xp-cheio' }));
  el.append(nv, trilho, Object.assign(document.createElement('span'), { className: 'xp-txt' }));
  return el;
}

/** Desenha um estado parado: `{nivel, xp, custo}`. */
export function pintarBarra(el, { nivel, xp, custo }) {
  const maximo = nivel >= NIVEL_MAXIMO;
  el.querySelector('.xp-nv b').textContent = String(nivel);
  el.querySelector('.xp-cheio').style.transition = 'none';
  el.querySelector('.xp-cheio').style.width = pct(maximo ? 1 : xp / Math.max(1, custo));
  el.querySelector('.xp-txt').textContent = maximo ? 'nível máximo' : `${fmt(xp)} / ${fmt(custo)} XP`;
  el.title = maximo ? 'nível máximo' : `nível ${nivel} · faltam ${fmt(custo - xp)} XP para o nível ${nivel + 1}`;
}

/** O "+N XP" que sobe e some ao lado da barra. */
function mostrarGanho(el, ganho) {
  if (!(ganho > 0)) return;
  el.querySelector('.xp-ganho')?.remove();
  const g = Object.assign(document.createElement('span'), { className: 'xp-ganho', textContent: `+${fmt(ganho)} XP` });
  el.append(g);
  setTimeout(() => g.remove(), 1600);
}

/** Conta o texto "x / custo XP" de `de` até `ate` em `ms`. */
function contar(txt, custo, de, ate, ms) {
  const t0 = performance.now();
  return new Promise((pronto) => {
    const quadro = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      txt.textContent = `${fmt(Math.round((de + (ate - de) * k) * custo))} / ${fmt(custo)} XP`;
      if (k < 1) requestAnimationFrame(quadro); else pronto();
    };
    requestAnimationFrame(quadro);
  });
}

/**
 * Anima de `de` até `para` (`{nivel, xp}`). `custoDe(n)` é o tamanho de cada
 * nível — o do servidor no fim do duelo, o da curva nas outras telas.
 */
export async function animarBarra(el, { custoDe, de, para, ganho = 0 }) {
  const final = { nivel: para.nivel, xp: para.xp, custo: custoDe(para.nivel) };
  mostrarGanho(el, ganho);
  if (reduzido()) { pintarBarra(el, final); return; }
  const passos = passosDoGanho(custoDe, de, para);
  const cheio = el.querySelector('.xp-cheio'), nv = el.querySelector('.xp-nv b'), txt = el.querySelector('.xp-txt');
  // Muitos níveis de uma vez (o admin deu XP de sobra): cada trecho fica curto,
  // para a barra não passar meio minuto enchendo.
  const porTrecho = passos.length > 4 ? 320 : 950;
  el.classList.add('xp-andando');
  for (const p of passos) {
    const custo = custoDe(p.nivel);
    nv.textContent = String(p.nivel);
    cheio.style.transition = 'none';
    cheio.style.width = pct(p.de);
    void cheio.offsetWidth;
    const ms = Math.max(220, Math.round(porTrecho * (p.ate - p.de)));
    cheio.style.transition = `width ${ms}ms cubic-bezier(.25, .7, .35, 1)`;
    cheio.style.width = pct(p.ate);
    await contar(txt, custo, p.de, p.ate, ms);
    if (p.subiu) {
      el.classList.remove('xp-subiu');
      void el.offsetWidth;
      nv.textContent = String(p.nivel + 1);
      el.classList.add('xp-subiu');
      await esperar(380);
    }
  }
  el.classList.remove('xp-andando');
  pintarBarra(el, final);
}

/**
 * A barra de quem está NESTA tela, animada do último estado visto por este
 * navegador até o atual. Devolve os níveis cruzados (vazio = nada a festejar).
 *
 * A primeira vez numa máquina não anima nada: sem o "visto" não há de onde
 * partir, e animar do zero mostraria como ganho o XP de sempre.
 */
export async function animarDesdeOVisto(el, { uid, atual, cfg }) {
  const custoDe = (n) => custoDoNivel(cfg, n);
  const visto = ultimoVisto(uid);
  marcarVisto(uid, atual);
  if (!visto || (visto.nivel === atual.nivel && visto.xp === atual.xp)) {
    pintarBarra(el, { ...atual, custo: custoDe(atual.nivel) });
    return [];
  }
  const ganho = (xpAteONivel(cfg, atual.nivel) + atual.xp) - (xpAteONivel(cfg, visto.nivel) + visto.xp);
  await animarBarra(el, { custoDe, de: visto, para: atual, ganho });
  return niveisCruzados(visto, atual);
}

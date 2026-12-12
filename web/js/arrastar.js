/**
 * ARRASTAR A CARTA COM O DEDO (12/12/2026).
 *
 * O pedido: *"segurar o card e arrastar até a zona que quer pôr ele"*. No PC isso
 * já existia pelo arrasto do navegador (`draggable`), que no toque não começa. Aqui
 * é o mesmo gesto feito à mão, com os eventos de ponteiro; as regras (quais zonas
 * aceitam a carta, o que acontece ao soltar) continuam sendo as do duel.html.
 *
 *   • encostar e ARRASTAR pega a carta na hora: não é preciso esperar;
 *   • encostar e FICAR parado continua abrindo os detalhes, como sempre;
 *   • tocar e soltar continua abrindo o menu.
 *
 * O MOUSE fica de fora: para ele o arrasto do navegador funciona, e ligar os dois
 * soltaria a carta duas vezes.
 */

/** Quanto o dedo anda até virar arrasto. Menos que isto é tremida de um toque. */
export const FOLGA = 10;

/** Até que distância da borda a zona ainda "puxa" a carta. Dedo não é ponteiro. */
export const ALCANCE = 26;

const distancia = (r, x, y) => Math.hypot(
  Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));

/**
 * Sobre qual alvo a carta está: o que a contém, ou o mais perto até `ALCANCE`.
 * @param {Array<{rect: {left,top,right,bottom}}>} alvos
 */
export function alvoSobACarta(alvos, x, y, alcance = ALCANCE) {
  let melhor = null, menor = Infinity;
  for (const a of alvos) {
    const d = distancia(a.rect, x, y);
    if (d < menor) { menor = d; melhor = a; }
  }
  return menor <= alcance ? melhor : null;
}

/**
 * Liga o arrasto do dedo em `el`.
 *
 * `caixa` é quem segura o ponteiro durante o arrasto: um elemento que NÃO é
 * refeito quando a mesa se redesenha. Se fosse a própria carta, um redesenho no
 * meio do gesto a levaria embora e o navegador pararia de mandar os eventos, com a
 * carta colada no dedo para sempre.
 *
 * @param {{caixa: Element, janela?: Window, aoPegar: Function, aoMover: Function,
 *          aoSoltar: Function, aoFim: Function}} o
 *   `aoPegar()` devolve `false` para recusar (o motor mudou a pergunta). `aoSoltar`
 *   só vem ao levantar o dedo; `aoFim` vem SEMPRE que pegou, também se o sistema
 *   tomar o gesto (uma ligação, a barra de notificações).
 * @returns {() => boolean} `arrastou()`: houve arrasto desde a última pergunta? É o
 *   que o clique consulta, para soltar a carta não abrir o menu dela logo atrás.
 */
export function ligarArrasto(el, { caixa, janela = globalThis, aoPegar, aoMover, aoSoltar, aoFim }) {
  let houve = false;
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || e.isPrimary === false) return;
    houve = false;
    const { pointerId: id, clientX: x0, clientY: y0 } = e;
    let pegou = false;

    const solta = () => {
      for (const [ev, f] of [['pointermove', move], ['pointerup', sobe], ['pointercancel', cancela]]) {
        janela.removeEventListener(ev, f);
      }
    };
    const move = (m) => {
      if (m.pointerId !== id) return;
      if (!pegou) {
        if (Math.hypot(m.clientX - x0, m.clientY - y0) < FOLGA) return;
        if (aoPegar() === false) { solta(); return; }
        pegou = houve = true;
        try { caixa.setPointerCapture(id); } catch { /* o ponteiro já saiu */ }
      }
      aoMover(m.clientX, m.clientY);
    };
    const sobe = (m) => {
      if (m.pointerId !== id) return;
      solta();
      if (!pegou) return;
      try { aoSoltar(m.clientX, m.clientY); } finally { aoFim(); }
    };
    const cancela = (m) => {
      if (m.pointerId !== id) return;
      solta();
      if (pegou) aoFim();
    };
    janela.addEventListener('pointermove', move);
    janela.addEventListener('pointerup', sobe);
    janela.addEventListener('pointercancel', cancela);
  });
  return () => { const r = houve; houve = false; return r; };
}

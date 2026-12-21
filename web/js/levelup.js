/**
 * **LEVEL UP** (21/12/2026, pedido do dono: "animação pra lv up"; a recompensa
 * chega "na hora, dentro da animação").
 *
 * A tela inteira: a faixa vermelha entra na diagonal e para seco, o número do
 * nível cai em cima com um tranco, lascas chapadas saltam e caem com gravidade,
 * e embaixo vem o que cada nível deu — DP, cartas, ícone, deck estrutural — e os
 * boosters que a Loja destrancou. Uma vez só, com TODOS os níveis cruzados: subir
 * três de uma vez é uma festa com três prêmios, não três festas seguidas.
 *
 * Quem credita é o servidor (`ganhar_xp`, 0091), antes desta tela existir. Aqui é
 * só a notícia: fechar não muda nada.
 *
 * Arte e nomes chegam pelas funções de quem chama (`arte`, `nomeDe`,
 * `imagemDoItem`, `nomeDoItem`, `boostersDe`): cada tela já sabe desenhar carta do
 * seu jeito, inclusive as do Card Builder.
 */

const reduzido = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};

const TONS = ['#e8472f', '#c93a25', '#ff6a4f', '#ece7db', '#d5d0c4'];

/** As lascas: chapadas, cada uma num tom, saltando do número e caindo. */
function cacos(camada) {
  if (reduzido() || typeof camada.animate !== 'function') return;
  for (let i = 0; i < 34; i++) {
    const c = el('span', 'lvup-caco');
    c.style.background = TONS[i % TONS.length];
    c.style.opacity = String(0.65 + Math.random() * 0.35);
    const ang = (Math.PI * 2 * i) / 34 + Math.random() * 0.4;
    const forca = 110 + Math.random() * 190;
    const dx = Math.cos(ang) * forca, dy = Math.sin(ang) * forca * 0.7 - 60;
    const gira = (Math.random() - 0.5) * 900;
    const ms = 900 + Math.random() * 700;
    camada.append(c);
    c.animate([
      { transform: 'translate(-50%, -50%) rotate(0deg)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx * 0.6}px), calc(-50% + ${dy * 0.6}px)) rotate(${gira * 0.5}deg)`, opacity: 1, offset: 0.35 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy + 320}px)) rotate(${gira}deg)`, opacity: 0 },
    ], { duration: ms, delay: 330, easing: 'cubic-bezier(.2,.6,.5,1)', fill: 'both' })
      .finished.then(() => c.remove()).catch(() => c.remove());
  }
}

/** O que um nível deu, em peças. Vazio quando não deu nada (nem booster). */
function pecasDoNivel(n, recompensa, op) {
  const pecas = [];
  if (recompensa?.dp) pecas.push(el('span', 'lvup-dp', `+${fmt(recompensa.dp)} DP`));
  for (const c of recompensa?.cartas ?? []) {
    const caixa = el('span', 'lvup-carta');
    const img = el('img');
    img.alt = op.nomeDe?.(c.id) ?? '';
    img.title = img.alt;
    img.src = op.arte(c.id);
    caixa.append(img);
    if ((c.qtd ?? 1) > 1) caixa.append(el('b', null, `×${c.qtd}`));
    pecas.push(caixa);
  }
  for (const it of recompensa?.itens ?? []) {
    const caixa = el('span', 'lvup-item');
    const src = op.imagemDoItem?.(it);
    if (src) { const img = el('img'); img.alt = ''; img.src = src; caixa.append(img); }
    const txt = el('span', null, it.nome || it.deck || op.nomeDoItem?.(it) || it.id);
    txt.prepend(el('small', null, it.tipo === 'icone' ? 'ícone novo' : it.tipo === 'estrutural' ? 'deck estrutural' : it.tipo));
    caixa.append(txt);
    pecas.push(caixa);
  }
  for (const nome of op.boostersDe?.(n) ?? []) {
    const b = el('span', 'lvup-booster', nome);
    b.prepend(el('small', null, 'liberado na Loja'));
    pecas.push(b);
  }
  return pecas;
}

/**
 * Abre a tela e devolve uma Promise que resolve em [continuar] (ou Esc/Enter).
 *
 * `niveis`: `[{nivel, recompensa}]`, em ordem — `recompensa` é o que o servidor
 * entregou (`ganhar_xp`) ou, fora do fim de duelo, o que a configuração promete.
 */
export function mostrarLevelUp({ niveis, arte, nomeDe, imagemDoItem, nomeDoItem, boostersDe } = {}) {
  const lista = (niveis ?? []).filter((x) => Number.isInteger(x?.nivel));
  if (!lista.length) return Promise.resolve();
  const final = lista[lista.length - 1].nivel;
  const op = { arte: arte ?? (() => ''), nomeDe, imagemDoItem, nomeDoItem, boostersDe };

  return new Promise((pronto) => {
    const camada = el('div', 'lvup');
    camada.setAttribute('role', 'dialog');
    camada.setAttribute('aria-modal', 'true');
    camada.setAttribute('aria-label', `Você subiu para o nível ${final}`);
    const voam = el('div', 'lvup-cacos');
    const caixa = el('div', 'lvup-caixa');
    const faixa = el('div', 'lvup-faixa');
    faixa.append(el('span', 'lvup-rot', 'NÍVEL'), el('b', 'lvup-num', String(final)));
    caixa.append(faixa, el('p', 'lvup-sub', lista.length > 1 ? `VOCÊ SUBIU ${lista.length} NÍVEIS` : 'VOCÊ SUBIU DE NÍVEL'));

    const premios = el('div', 'lvup-premios');
    let atraso = 760;
    for (const { nivel, recompensa } of lista) {
      const pecas = pecasDoNivel(nivel, recompensa, op);
      if (!pecas.length) continue;
      const bloco = el('section', 'lvup-nivel');
      bloco.style.animationDelay = `${atraso}ms`;
      atraso += 160;
      if (lista.length > 1) bloco.append(el('h3', null, `NÍVEL ${nivel}`));
      const itens = el('div', 'lvup-itens');
      itens.append(...pecas);
      bloco.append(itens);
      premios.append(bloco);
    }
    if (premios.children.length) caixa.append(premios);

    const ok = el('button', 'lvup-ok', 'continuar');
    ok.type = 'button';
    ok.style.animationDelay = `${atraso + 80}ms`;
    caixa.append(ok);
    camada.append(voam, caixa);

    const fechar = () => {
      document.removeEventListener('keydown', tecla, true);
      camada.remove();
      pronto();
    };
    const tecla = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); fechar(); }
    };
    ok.onclick = fechar;
    document.addEventListener('keydown', tecla, true);
    document.body.append(camada);
    cacos(voam);
    // O foco só depois da entrada: [Enter] logo de cara pularia a festa inteira.
    setTimeout(() => ok.focus({ preventScroll: true }), reduzido() ? 0 : atraso);
  });
}

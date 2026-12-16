/**
 * **A COLEÇÃO EM PASTA** (16/12/2026, demo aprovada em
 * `tools/demo-colecao-pasta.mjs`): a aba CARDS do inventário como um fichário
 * de folhas de 9 bolsos, ou como lista — o jogador escolhe, e vale para as
 * duas fontes (as cartas dele e a banlist).
 *
 * Na PASTA a carta sai do bolso puxada pelo lado (ou num toque), é erguida por
 * cima do plástico e cresce até o meio da tela, como se viesse para perto; só
 * então assenta no lugar da imagem do popup de detalhes (`carddetail.js`), que
 * abre em volta dela. Fechar o popup faz o caminho de volta para o bolso. Na
 * LISTA não há bolso: a miniatura da linha é que vem para perto.
 *
 * O popup é aberto uma vez ESCONDIDO (`medirDetalhe`, a classe `medindo` em
 * `css/colecao.css`) para medir onde a imagem dele vai ficar: o `<dialog>`
 * modal mora na camada de cima da página, e nada desenhado na página passa por
 * cima dele — a carta tem de chegar ao lugar ANTES de ele abrir. A medida
 * espera o texto da carta chegar (o banco completo, na primeira vez), porque o
 * popup cresce com o texto e a imagem muda de lugar.
 *
 * Os efeitos são chapados (a regra da roupa grafite): sombra sem desfoque,
 * escurecimento sem blur.
 */

const POR_FOLHA = 9;
const PUXA = 0.46;   // quanto da carta sai do bolso antes de ela ser erguida

const div = (cls) => { const e = document.createElement('div'); e.className = cls; return e; };
const pos = (e, r) => Object.assign(e.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
const quadro = (r, dx = 0) => ({ left: `${r.left + dx}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
const desloca = (r, dx) => ({ left: r.left + dx, top: r.top, width: r.width, height: r.height });
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * @param {object} o
 * @param {HTMLElement} o.pane    o painel da aba (ganha `vista-lista`)
 * @param {HTMLElement} o.pasta   onde a folha é desenhada
 * @param {HTMLElement} o.lista   onde a lista é desenhada
 * @param {{ant: HTMLElement, prox: HTMLElement, rot: HTMLElement}} o.nav
 * @param {(id:number) => string} o.arte
 * @param {(id:number) => string} o.nomeDe
 * @param {(id:number) => string} o.tipoDe
 * @param {(id:number, temRaridade:boolean) => string} [o.selo]  HTML do selo de limite
 * @param {(id:number) => Promise<void>} o.abrirDetalhe          o `showCardDetail`
 */
export function criarColecao({ pane, pasta, lista, nav, arte, nomeDe, tipoDe, selo, abrirDetalhe }) {
  /** [{id, qtd (0 = não tem), rar|null, lim|null}] */
  let entradas = [];
  let vista = 'pasta';
  let grupoDe = null;
  let grupoNaFolha = false;
  let vazio = 'Nenhuma carta com esse filtro.';
  let folha = 0;
  let ocupado = false;
  let pendente = null;

  const folhas = () => Math.max(1, Math.ceil(entradas.length / POR_FOLHA));
  const entradaDe = (id) => entradas.find((e) => e.id === id);

  function mostrar(novas, op = {}) {
    // Redesenhar no meio de uma animação arrancaria o bolso de baixo da carta.
    if (ocupado) { pendente = [novas, op]; return; }
    entradas = novas;
    vista = op.vista ?? vista;
    grupoDe = op.grupoDe ?? null;
    grupoNaFolha = !!op.grupoNaFolha;
    vazio = op.vazio ?? 'Nenhuma carta com esse filtro.';
    if (op.doInicio) folha = 0;
    folha = Math.min(folha, folhas() - 1);
    pane.classList.toggle('vista-lista', vista === 'lista');
    if (vista === 'pasta') { pasta.replaceChildren(montarFolha(folha)); pintarNav(); }
    else montarLista();
  }
  function livre() {
    ocupado = false;
    if (pendente) { const [a, b] = pendente; pendente = null; mostrar(a, b); }
  }

  function pintarNav() {
    let rot = entradas.length ? `página ${folha + 1} de ${folhas()}` : vazio;
    const primeira = entradas[folha * POR_FOLHA];
    if (grupoNaFolha && grupoDe && primeira) rot += ` · ${grupoDe(primeira)}`;
    nav.rot.textContent = rot;
    nav.ant.disabled = folha === 0;
    nav.prox.disabled = folha >= folhas() - 1;
  }

  function montarFolha(n) {
    const f = div('pasta-folha');
    const aneis = div('pasta-aneis');
    aneis.append(document.createElement('i'), document.createElement('i'), document.createElement('i'));
    f.append(aneis);
    for (let i = 0; i < POR_FOLHA; i++) {
      const e = entradas[n * POR_FOLHA + i];
      const b = div('bolso');
      if (e) {
        const tem = e.qtd > 0;
        b.classList.add('tem');
        if (!tem) b.classList.add('nao-tem');
        b.dataset.id = e.id;
        const img = document.createElement('img');
        img.src = arte(e.id);
        img.alt = nomeDe(e.id);
        img.draggable = false;
        b.append(img);
        if (tem && e.rar) {
          const rar = document.createElement('span');
          rar.className = `rar ${e.rar}`;
          rar.textContent = e.rar;
          b.append(rar);
        }
        // O selo do Deck Builder: com a raridade no canto esquerdo, vai à direita.
        const s = selo?.(e.id, tem && !!e.rar);
        if (s) b.insertAdjacentHTML('beforeend', s);
        const qtd = document.createElement('span');
        qtd.className = 'qtd';
        qtd.textContent = tem ? `×${e.qtd}` : 'não tem';
        b.append(qtd);
      }
      f.append(b);
    }
    f.append(div('pasta-sombra'));
    return f;
  }

  function montarLista() {
    lista.replaceChildren();
    lista.scrollTop = 0;
    if (!entradas.length) {
      const v = div('lc-vazio');
      v.textContent = vazio;
      lista.append(v);
      return;
    }
    const tamanho = new Map();
    if (grupoDe) for (const e of entradas) tamanho.set(grupoDe(e), (tamanho.get(grupoDe(e)) ?? 0) + 1);
    let grupo = null;
    for (const e of entradas) {
      if (grupoDe && grupoDe(e) !== grupo) {
        grupo = grupoDe(e);
        const h = div('lc-grupo');
        h.textContent = grupo;
        const n = document.createElement('small');
        n.textContent = String(tamanho.get(grupo));
        h.append(n);
        lista.append(h);
      }
      const tem = e.qtd > 0;
      const linha = div(`lc-linha${tem ? '' : ' nao-tem'}`);
      linha.dataset.id = e.id;
      const img = document.createElement('img');
      img.src = arte(e.id);
      img.alt = '';
      const t = div('t');
      const b = document.createElement('b');
      b.textContent = nomeDe(e.id);
      const s = document.createElement('small');
      s.textContent = tipoDe(e.id) ?? '';
      t.append(b, s);
      const chips = div('chips');
      const chip = (cls, txt) => {
        const c = document.createElement('span');
        c.className = `lc-chip${cls ? ` ${cls}` : ''}`;
        c.textContent = txt;
        chips.append(c);
      };
      if (e.lim != null) chip(`lim${e.lim === 0 ? ' ban' : ''}`, e.lim === 0 ? 'BAN' : `L${e.lim}`);
      if (tem) { if (e.rar) chip(e.rar, e.rar); chip('', `×${e.qtd}`); }
      else chip('nao', 'não tem');
      linha.append(img, t, chips);
      lista.append(linha);
    }
  }

  /* ----------------------------------------------- folhear: a folha gira na argola */
  async function virar(dir) {
    const nova = folha + dir;
    if (ocupado || vista !== 'pasta' || nova < 0 || nova >= folhas()) return;
    ocupado = true;
    try {
      const atual = pasta.querySelector('.pasta-folha');
      const outra = montarFolha(nova);
      const giro = 'rotateY(-104deg)';
      if (dir > 0) {
        pasta.prepend(outra);
        const a = atual.animate([{ transform: 'rotateY(0)' }, { transform: giro }],
          { duration: 460, easing: 'cubic-bezier(.5,0,.75,.4)', fill: 'forwards' });
        atual.querySelector('.pasta-sombra').animate([{ opacity: 0 }, { opacity: 0.6 }], { duration: 460, fill: 'forwards' });
        await a.finished;
      } else {
        pasta.append(outra);
        const a = outra.animate([{ transform: giro }, { transform: 'rotateY(0)' }],
          { duration: 460, easing: 'cubic-bezier(.25,.6,.5,1)' });
        outra.querySelector('.pasta-sombra').animate([{ opacity: 0.6 }, { opacity: 0 }], { duration: 460 });
        await a.finished;
      }
      atual.remove();
      folha = nova;
      pintarNav();
    } finally { livre(); }
  }

  /* ------------------------------------------- tirar a carta: puxar, aproximar, abrir */
  function cartaVoando(src, r) {
    const v = div('pasta-voando');
    const img = document.createElement('img');
    img.alt = '';
    img.src = src;
    v.append(img);
    pos(v, r);
    document.body.append(v);
    return v;
  }

  /** Abre o popup escondido, espera o texto, mede a imagem e fecha. */
  async function medirDetalhe(id) {
    const abrindo = abrirDetalhe(id);
    const dlg = document.getElementById('card-dlg');
    if (!dlg) { await abrindo; return null; }
    dlg.classList.add('medindo');
    try {
      await abrindo;
      if (!dlg.open) return null;
      const r = dlg.querySelector('img')?.getBoundingClientRect() ?? null;
      const fechou = new Promise((ok) => dlg.addEventListener('close', ok, { once: true }));
      dlg.close();
      await fechou;
      return r && r.width ? r : null;
    } finally { dlg.classList.remove('medindo'); }
  }

  let quadroDoDetalhe = null;
  /**
   * A parte comum à pasta e à lista: a carta, já solta em `voando` no quadro
   * `de`, vem para perto crescendo, assenta no lugar da imagem do popup e o
   * popup abre em volta dela. Fechar o popup chama `aoFechar`.
   */
  async function erguerEAbrir(id, voando, de, aoFechar) {
    const escuro = div('pasta-escuro');
    document.body.append(escuro);
    try {
      const W = Math.min(innerWidth * 0.66, 290);
      const H = (W * 86) / 59;
      const grande = { left: (innerWidth - W) / 2, top: (innerHeight - H) / 2 - 20, width: W, height: H };
      escuro.animate([{ opacity: 0 }, { opacity: 0.7 }], { duration: 520, fill: 'forwards' });
      // A medida começa JÁ: na primeira carta ela espera o banco completo, e
      // assim ele carrega enquanto a carta cresce (o popup está escondido).
      const medida = medirDetalhe(id);
      await voando.animate([
        { ...quadro(de), transform: 'perspective(900px) rotateY(0) rotate(0)', boxShadow: '0 0 0 #0000' },
        { offset: 0.45, transform: 'perspective(900px) rotateY(16deg) rotate(-5deg)', boxShadow: '8px 10px 0 #0007' },
        { ...quadro(grande), transform: 'perspective(900px) rotateY(0) rotate(0)', boxShadow: '16px 20px 0 #0009' },
      ], { duration: 560, easing: 'cubic-bezier(.25,.75,.3,1)', fill: 'forwards' }).finished;
      await esperar(160);
      quadroDoDetalhe = await medida;
      if (quadroDoDetalhe) {
        escuro.animate([{ opacity: 0.7 }, { opacity: 0.86 }], { duration: 260, fill: 'forwards' });
        await voando.animate([
          { ...quadro(grande), boxShadow: '16px 20px 0 #0009' },
          { ...quadro(quadroDoDetalhe), boxShadow: '0 10px 0 #0000' },
        ], { duration: 280, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).finished;
      }
    } finally {
      voando.remove();
      escuro.remove();
    }
    await abrirDetalhe(id);
    const dlg = document.getElementById('card-dlg');
    if (dlg?.open) dlg.addEventListener('close', aoFechar, { once: true });
    else aoFechar();
  }

  /** O caminho de volta: do popup até o quadro `para`. Devolve a carta solta. */
  async function descer(src, para) {
    const voando = cartaVoando(src, quadroDoDetalhe ?? para);
    const escuro = div('pasta-escuro');
    escuro.style.opacity = '0.86';
    document.body.insertBefore(escuro, voando);
    escuro.animate([{ opacity: 0.86 }, { opacity: 0 }], { duration: 420, fill: 'forwards' });
    try {
      await voando.animate([
        { ...quadro(quadroDoDetalhe ?? para), boxShadow: '12px 16px 0 #0008' },
        { ...quadro(para), boxShadow: '0 0 0 #0000' },
      ], { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).finished;
    } finally { escuro.remove(); }
    return voando;
  }

  // Da PASTA: a carta sai pelo lado do bolso antes de ser erguida.
  function comecarPuxada(bolso) {
    const r = bolso.getBoundingClientRect();
    const voando = cartaVoando(bolso.querySelector('img').src, r);
    const plastico = div('pasta-plastico');
    pos(plastico, r);
    document.body.append(plastico);
    bolso.classList.add('fora');
    return { bolso, r, voando, plastico, dx: 0 };
  }
  function arrastar(p, dx) {
    p.dx = Math.max(0, Math.min(dx, p.r.width * 0.62));
    p.voando.style.left = `${p.r.left + p.dx}px`;
  }
  async function devolverAoBolso(p) {
    try {
      await p.voando.animate([{ left: `${p.r.left + p.dx}px` }, { left: `${p.r.left}px` }],
        { duration: 170, easing: 'ease-out', fill: 'forwards' }).finished;
    } finally {
      p.voando.remove(); p.plastico.remove(); p.bolso.classList.remove('fora');
      livre();
    }
  }
  async function tirarDoBolso(p) {
    ocupado = true;
    const { r, voando, plastico } = p;
    try {
      const alvo = r.width * PUXA;
      if (p.dx < alvo) {
        await voando.animate([{ left: `${r.left + p.dx}px` }, { left: `${r.left + alvo}px` }],
          { duration: 140 + 220 * (1 - p.dx / alvo), easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' }).finished;
        p.dx = alvo;
      }
      plastico.remove();   // erguida: sai da frente do plástico
      await erguerEAbrir(Number(p.bolso.dataset.id), voando, desloca(r, p.dx), () => voltarAoBolso(p));
    } catch (e) {
      console.warn('[colecao] a carta não saiu do bolso direito', e);
      voando.remove(); plastico.remove(); p.bolso.classList.remove('fora');
      livre();
    }
  }
  async function voltarAoBolso(p) {
    const { r } = p;
    let voando = null;
    let plastico = null;
    try {
      voando = await descer(p.bolso.querySelector('img').src, desloca(r, r.width * PUXA));
      plastico = div('pasta-plastico');
      pos(plastico, r);
      document.body.append(plastico);
      await voando.animate([quadro(r, r.width * PUXA), quadro(r)],
        { duration: 220, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' }).finished;
    } finally {
      voando?.remove(); plastico?.remove();
      p.bolso.classList.remove('fora');
      livre();
    }
  }

  // Da LISTA: a miniatura da linha é que vem para perto.
  lista.addEventListener('click', async (ev) => {
    const linha = ev.target.closest('.lc-linha');
    if (!linha || ocupado) return;
    ocupado = true;
    const img = linha.querySelector('img');
    const voando = cartaVoando(img.src, img.getBoundingClientRect());
    img.style.visibility = 'hidden';
    const voltar = async () => {
      try { (await descer(img.src, img.getBoundingClientRect())).remove(); }
      finally { img.style.visibility = ''; livre(); }
    };
    try {
      await erguerEAbrir(Number(linha.dataset.id), voando, img.getBoundingClientRect(), voltar);
    } catch (e) {
      console.warn('[colecao] a carta não abriu direito', e);
      voando.remove(); img.style.visibility = ''; livre();
    }
  });

  /* --------------------------------------------- o gesto: arrastar a carta ou a folha */
  let gesto = null;
  pasta.addEventListener('pointerdown', (e) => {
    if (ocupado) return;
    gesto = { x: e.clientX, y: e.clientY, bolso: e.target.closest('.bolso.tem'), modo: null, puxada: null };
    pasta.setPointerCapture(e.pointerId);
  });
  pasta.addEventListener('pointermove', (e) => {
    if (!gesto) return;
    const dx = e.clientX - gesto.x;
    const dy = e.clientY - gesto.y;
    if (!gesto.modo && Math.abs(dx) > 7 && Math.abs(dx) > Math.abs(dy)) {
      gesto.modo = gesto.bolso && dx > 0 ? 'carta' : 'folha';
      if (gesto.modo === 'carta') { ocupado = true; gesto.puxada = comecarPuxada(gesto.bolso); }
    }
    if (gesto.modo === 'carta') arrastar(gesto.puxada, dx);
  });
  pasta.addEventListener('pointerup', (e) => {
    if (!gesto) return;
    const g = gesto;
    gesto = null;
    const dx = e.clientX - g.x;
    if (g.modo === 'carta') {
      if (g.puxada.dx > g.puxada.r.width * 0.26) tirarDoBolso(g.puxada);
      else devolverAoBolso(g.puxada);
    } else if (g.modo === 'folha') {
      if (dx < -40) virar(+1);
      else if (dx > 40) virar(-1);
    } else if (g.bolso && Math.abs(e.clientY - g.y) < 8) {
      tirarDoBolso(comecarPuxada(g.bolso));   // um toque: a carta sai sozinha
    }
  });
  pasta.addEventListener('pointercancel', () => {
    if (gesto?.puxada) devolverAoBolso(gesto.puxada);
    gesto = null;
  });
  nav.ant.addEventListener('click', () => virar(-1));
  nav.prox.addEventListener('click', () => virar(+1));

  return { mostrar, ocupado: () => ocupado, entradaDe };
}

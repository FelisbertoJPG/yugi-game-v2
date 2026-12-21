/**
 * A BARRA DE FILTROS das telas que montam coisa com carta — o desenho.
 *
 * Uma montagem só para o Deck Builder (jogador e NPC), o Booster Builder, o
 * Deck Estrutural, a Banlist e as Listas. Quem decide se a carta passa é
 * `filtrocartas.js` (sem DOM, com teste); aqui só se desenha e se liga.
 *
 * A tela entrega a barra com a busca (`#f-name`) na primeira `.fb-linha` e os
 * filtros RÁPIDOS dela na segunda — tag, raridade, banlist, ordem, NV, ATK/DEF,
 * Lista 1, cada tela com os seus. O que esta montagem acrescenta é o que é
 * igual em todas: as quatro famílias, o [Filtro detalhado] (a caixa suspensa,
 * fechada até ser pedida — aberta o tempo todo ela poluía a tela), o 🗑, a lupa
 * e a linha de filtros ativos.
 *
 *   const filtro = montarFiltro({ barra, aoMudar, aoLimpar, grade, base: 76, chave: 'deck' });
 *   filtro.definirPool(cartas);           // o que o painel oferece (e o arquétipo)
 *   lista = filtro.filtrar(lista);        // busca + painel
 *   filtro.contagem(lista.length);        // o número do rodapé da caixa
 */
import * as F from './filtrocartas.js';
import { carregarTextos, textosProntos, textoMinusculo } from './textoscartas.js';

/** A partir de quantas letras a busca também lê o TEXTO do efeito. */
export const LETRAS_PARA_TEXTO = 3;

let serial = 0;

/** createElement curto: `h('button', { class: 'x', onclick }, 'texto', filho)`. */
function h(tag, attrs = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) el.append(f);
  return el;
}

const icCarta = (k) => h('span', { class: `fb-ic-c ${k}`, 'aria-hidden': 'true' });
const icAtributo = (k, kanji) => h('span', { class: `fb-ic-a ${k}`, 'aria-hidden': 'true' }, kanji);

/**
 * O `<select>` de TAG das cinco telas: "booster: todos" e um booster por linha,
 * com o NOME dele, na ordem que vier (`boostersDoFiltro()` em `boosters.js`, a
 * [ordem] da vitrine). Nada de reordenar aqui: a ordem é a do admin. A escolha
 * atual fica, se o booster ainda existe.
 *
 * @param {HTMLSelectElement} sel
 * @param {{tag: string, nome: string}[]} opcoes
 */
export function preencherTags(sel, opcoes) {
  const atual = sel.value;
  sel.replaceChildren(new Option('booster: todos', ''), ...opcoes.map(({ tag, nome }) => new Option(nome, tag)));
  sel.value = opcoes.some((o) => o.tag === atual) ? atual : '';
}

/**
 * No layout de celular a barra inteira é um dropdown, e este é o botão dele. O CSS
 * (`admin-celular.css`) o esconde fora dali. O Deck Builder e as ferramentas do
 * admin trazem o seu escrito na página: lá ele também é a alça que divide o que se
 * monta e o pool (`layoutferramenta.js`).
 */
function criarDropdown(barra) {
  const coluna = barra.parentElement;
  if (!coluna || coluna.querySelector('.filtros-toggle')) return;
  const botao = h('button', { type: 'button', class: 'filtros-toggle', 'aria-expanded': 'false',
    onclick: () => botao.setAttribute('aria-expanded', String(coluna.classList.toggle('filtros-abertos'))) },
  h('span', { class: 'seta', 'aria-hidden': 'true' }, '▾'), 'BUSCA E FILTROS');
  barra.before(botao);
}

/**
 * @param {object} o
 * @param {HTMLElement} o.barra     o contêiner `.fb-barra` da tela
 * @param {Function}    o.aoMudar   chamado a cada mudança (a tela refiltra)
 * @param {Function}   [o.aoLimpar] o 🗑 também limpa os filtros RÁPIDOS da tela
 * @param {HTMLElement}[o.grade]    a grade do pool, que a lupa aumenta
 * @param {number}     [o.base]     o tamanho de HOJE da carta na tela (px)
 * @param {string}     [o.chave]    guarda o nível da lupa por tela
 * @param {Function}   [o.textoDe]  texto de carta que não está no cards.json (Card Builder)
 */
export function montarFiltro({ barra, aoMudar, aoLimpar = null, grade = null, base = 76,
                               chave = 'pool', textoDe = null }) {
  const e = F.estadoVazio();
  const id = ++serial;
  let aberto = false;
  let aba = 'monstros';
  let presentes = null;
  let total = null;

  const busca = barra.querySelector('#f-name');
  const linha1 = busca.parentElement;
  criarDropdown(barra);
  busca.placeholder = 'buscar por nome ou texto do efeito…';

  // ------------------------------------------------------------- linha 1
  const familias = F.FAMILIAS.map((f) => h('button', {
    type: 'button', class: 'fb-fam', 'data-k': f.k, title: f.dica, 'aria-pressed': 'false',
    onclick: () => { F.alternar(e, 'familias', f.k); mudou(); },
  }, icCarta(f.icone), f.rotulo));

  const badge = h('span', { class: 'fb-badge', hidden: true });
  const seta = h('span', { class: 'fb-seta' }, '▾');
  const btnDet = h('button', {
    type: 'button', class: 'fb-btn-det', 'aria-expanded': 'false',
    title: 'tipo de card, atributo, tipo, magia/armadilha e efeito — dá para marcar mais de um',
    onclick: () => (aberto ? fechar() : abrir()),
  }, '⚲ Filtro detalhado', badge, seta);

  const btnLimpar = h('button', {
    type: 'button', class: 'fb-limpar', title: 'limpar todos os filtros',
    onclick: () => {
      F.limparTudo(e);
      busca.value = '';
      arqInput.value = '';
      aoLimpar?.();
      mudou();
    },
  }, '🗑');

  linha1.append(
    h('span', { class: 'fb-fams' }, familias),
    h('span', { class: 'fb-sep' }),
    btnDet, btnLimpar,
  );

  // ------------------------------------------------------------- a lupa
  if (grade) {
    const CHAVE = `filtro-zoom:${chave}`;
    let nivel = F.nivelValido(localStorage.getItem(CHAVE) ?? 0);
    const barras = F.NIVEIS_ZOOM.map(() => h('i'));
    const menos = h('button', { type: 'button', title: 'cartas menores', onclick: () => zoom(-1) }, '−');
    const mais = h('button', { type: 'button', title: 'cartas maiores', onclick: () => zoom(+1) }, '+');
    const aplicar = () => {
      grade.style.setProperty('--carta-min', `${F.larguraDoZoom(base, nivel)}px`);
      barras.forEach((b, i) => b.classList.toggle('on', i <= nivel));
      menos.disabled = nivel === 0;
      mais.disabled = nivel === F.NIVEIS_ZOOM.length - 1;
    };
    function zoom(passo) {
      nivel = F.nivelValido(nivel + passo);
      try { localStorage.setItem(CHAVE, String(nivel)); } catch { /* preferência, não dado */ }
      aplicar();
    }
    linha1.append(h('span', { class: 'fb-sep' }),
      h('span', { class: 'fb-lupa', title: 'tamanho das cartas' },
        h('span', { class: 'fb-rot' }, '🔍'), menos, h('span', { class: 'fb-nivel' }, barras), mais));
    aplicar();
  }

  // ------------------------------------------------------------- a caixa
  const listaArq = `fb-arq-${id}`;
  const arqDatalist = h('datalist', { id: listaArq });
  const arqInput = h('input', {
    type: 'text', list: listaArq, autocomplete: 'off',
    placeholder: 'digite para buscar… (ex.: Stardust)',
    oninput: () => { e.arquetipo = arqInput.value; mudou(); },
  });
  const abas = F.ABAS.map((a) => h('button', {
    type: 'button', class: 'fb-aba', 'data-aba': a.k,
    onclick: () => { aba = a.k; desenharCaixa(); },
  }));
  const corpo = h('div', { class: 'fb-corpo' });
  const contaPe = h('span', { class: 'fb-n' }, '—');
  const caixa = h('div', { class: 'fb-det', hidden: true, role: 'dialog', 'aria-label': 'filtro detalhado' },
    h('div', { class: 'fb-abas' }, abas, h('span', { class: 'fb-esp' }),
      h('label', { class: 'fb-arq' }, 'ARQUÉTIPO', arqInput), arqDatalist),
    corpo,
    h('div', { class: 'fb-pe' }, contaPe, ' com esses filtros', h('span', { class: 'fb-esp' }),
      h('button', { type: 'button', title: 'desmarcar o filtro detalhado',
        onclick: () => { F.desmarcarDetalhado(e); arqInput.value = ''; mudou(); } }, '🗑 desmarcar'),
      h('button', { type: 'button', class: 'btn-primary', onclick: () => fechar() }, 'Fechar')),
  );

  const chips = h('div', { class: 'fb-chips', hidden: true });
  barra.append(chips, caixa);

  function abrir() {
    aberto = true;
    caixa.hidden = false;
    btnDet.classList.add('aberto');
    btnDet.setAttribute('aria-expanded', 'true');
    seta.textContent = '▴';
    desenharCaixa();
  }
  function fechar() {
    aberto = false;
    caixa.hidden = true;
    btnDet.classList.remove('aberto');
    btnDet.setAttribute('aria-expanded', 'false');
    seta.textContent = '▾';
  }

  // Clicar FORA da barra fecha a caixa — e esse clique é engolido: a caixa
  // está por cima das cartas, e o clique de quem só queria fechá-la cairia
  // numa carta do pool (que entraria no deck).
  // A trava zera a cada `pointerdown`: se o gesto que fechou virar ARRASTO, o
  // `click` dele nunca chega, e sem isso ela engoliria o PRÓXIMO clique — um
  // clique legítimo que não faz nada, sem erro nenhum.
  let engolir = false;
  document.addEventListener('pointerdown', (ev) => {
    engolir = false;
    if (!aberto || barra.contains(ev.target)) return;
    fechar();
    engolir = true;
    ev.stopPropagation();
    ev.preventDefault();
  }, true);
  document.addEventListener('click', (ev) => {
    if (!engolir) return;
    engolir = false;
    ev.stopPropagation();
    ev.preventDefault();
  }, true);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && aberto) fechar(); });

  // ------------------------------------------------------------- desenho
  const iconeDaOpcao = (g, op) => {
    if (g === 'tipos') return icCarta(op.icone);
    if (g === 'atributos') return icAtributo(op.k, op.kanji);
    if (g === 'magias') return icCarta('magia');
    if (g === 'armadilhas') return icCarta('armadilha');
    return null;
  };

  function opcao(g, op) {
    const on = e[g].has(op.k);
    const vazio = !on && presentes && !presentes.has(`${g}:${op.k}`);
    return h('button', {
      type: 'button', class: `fb-op${on ? ' on' : ''}${vazio ? ' vazio' : ''}`,
      'aria-pressed': on ? 'true' : 'false', disabled: vazio,
      title: vazio ? 'nenhuma carta desta tela tem isto' : null,
      onclick: () => { F.alternar(e, g, op.k); mudou(); },
    }, h('span', { class: 'fb-bola' }, on ? '✓' : ''), iconeDaOpcao(g, op), op.rotulo);
  }

  function seletorModo(g) {
    const m = e.modo[g];
    const lado = (valor, texto) => h('button', {
      type: 'button', class: m === valor ? 'on' : '', 'aria-pressed': m === valor ? 'true' : 'false',
      onclick: () => { e.modo[g] = valor; mudou(); },
    }, texto);
    return [h('span', { class: 'fb-dica' }, 'marcou mais de um?'),
      h('span', { class: 'fb-modo' }, lado('todos', 'precisa de TODOS'), lado('qualquer', 'serve QUALQUER um'))];
  }
  const umSo = () => h('span', { class: 'fb-dica' }, '— a carta tem um só, então marcar vários soma (qualquer um)');

  function secao(icone, titulo, dica, g, largo = false) {
    return h('div', { class: 'fb-secao' },
      h('div', { class: 'fb-cab' }, h('span', { class: 'fb-ic' }, icone), h('b', {}, titulo), dica),
      h('div', { class: `fb-opcoes${largo ? ' largo' : ''}` }, F.GRUPOS[g].catalogo.map((op) => opcao(g, op))));
  }

  function desenharCaixa() {
    abas.forEach((b, i) => {
      const a = F.ABAS[i];
      const n = F.contarAba(e, a.k);
      b.classList.toggle('on', a.k === aba);
      b.replaceChildren(a.rotulo, n ? h('span', { class: 'fb-badge' }, String(n)) : '');
    });
    if (aba === 'monstros') {
      corpo.replaceChildren(
        secao(icCarta('efeito'), 'Tipo de card', seletorModo('tipos'), 'tipos'),
        secao('✧', 'Habilidade', seletorModo('habilidades'), 'habilidades'),
        secao(icAtributo('LIGHT', '光'), 'Atributo', umSo(), 'atributos'),
        secao('♞', 'Tipo', umSo(), 'racas'),
      );
    } else if (aba === 'magias') {
      corpo.replaceChildren(
        secao(icCarta('magia'), 'Magia', umSo(), 'magias'),
        secao(icCarta('armadilha'), 'Armadilha', umSo(), 'armadilhas'),
        h('div', { class: 'fb-aviso' }, 'Marcar magia e armadilha juntas traz as duas. Marcar só uma esconde os monstros e a outra família.'),
      );
    } else {
      corpo.replaceChildren(
        secao('✦', 'Efeito do card', seletorModo('efeitos'), 'efeitos', true),
        h('div', { class: 'fb-aviso' }, 'Vale para monstro, magia e armadilha. Lido da marcação do banco de cartas '
          + 'e do texto de cada carta, por palavra: pode trazer uma carta a mais (um "banir" que é só custo conta '
          + 'como Banir). As cartas do Card Builder não entram.'),
      );
    }
    contaPe.textContent = total == null ? '—' : `${total} carta${total === 1 ? '' : 's'}`;
  }

  function desenharChips() {
    const lista = F.etiquetas(e);
    chips.hidden = lista.length === 0;
    chips.replaceChildren(...lista.map((t) => h('span', { class: `fb-chip${t.todos ? ' e' : ''}`,
      title: t.todos ? 'precisa ter TODOS os marcados deste grupo' : null },
      h('i', {}, `${t.titulo}:`), t.rotulo,
      h('button', { type: 'button', title: 'tirar este filtro', 'aria-label': `tirar ${t.rotulo}`,
        onclick: () => {
          if (t.grupo === 'arquetipo') { e.arquetipo = ''; arqInput.value = ''; }
          else e[t.grupo].delete(t.k);
          mudou();
        } }, '×'))));
  }

  function desenharBarra() {
    for (const b of familias) {
      const on = e.familias.has(b.dataset.k);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    const n = F.contarDetalhado(e);
    badge.hidden = n === 0;
    badge.textContent = String(n);
    btnDet.classList.toggle('marcado', n > 0);
  }

  function mudou() {
    desenharBarra();
    desenharChips();
    if (aberto) desenharCaixa();
    aoMudar();
  }

  // ------------------------------------------------------------- a busca
  busca.addEventListener('input', () => {
    // O texto do efeito (14 MB) só é buscado quando alguém digita de verdade;
    // até ele chegar a busca é pelo nome, e quando chega a lista se refaz.
    if (busca.value.trim().length >= LETRAS_PARA_TEXTO && !textosProntos()) {
      busca.classList.add('lendo');
      carregarTextos()
        .then(() => { busca.classList.remove('lendo'); aoMudar(); })
        .catch(() => {
          busca.classList.remove('lendo');
          busca.title = 'não consegui ler o texto das cartas — a busca está só no nome';
        });
    }
    aoMudar();
  });

  const textoDaCarta = (cid) => textoMinusculo(cid) ?? textoDe?.(cid)?.toLowerCase();

  desenharBarra();

  return {
    estado: e,
    /** Busca + filtro detalhado sobre a lista da tela. */
    filtrar: (lista) => F.filtrar(lista, e, { termo: busca.value, textoDe: textoDaCarta }),
    /** O número do rodapé da caixa: o resultado FINAL da tela, com os filtros rápidos. */
    contagem(n) { total = n; if (aberto) contaPe.textContent = `${n} carta${n === 1 ? '' : 's'}`; },
    /** O pool da tela: apaga as opções que não têm carta e preenche os arquétipos. */
    definirPool(lista) {
      presentes = F.presentes(lista);
      const arqs = new Set();
      for (const c of lista) for (const a of c.a ?? []) if (a) arqs.add(a);
      arqDatalist.replaceChildren(...[...arqs].sort().map((a) => h('option', { value: a })));
      if (aberto) desenharCaixa();
    },
    /** Algo marcado/digitado? */
    ativo: () => busca.value.trim() !== '' || e.familias.size > 0 || F.contarDetalhado(e) > 0,
  };
}

/**
 * Janela de detalhes da carta — a mesma do navegador de cartas, reaproveitada
 * pelo Deck Builder e pela tela de duelo.
 *
 * Ela se injeta sozinha (markup + estilo) na primeira vez que é usada, para as
 * telas não precisarem repetir o HTML. O `cards.json` completo (~14 MB) só é
 * carregado quando alguém abre um detalhe pela primeira vez — o índice enxuto
 * basta para tudo o mais.
 *
 * **Com AÇÕES (11/12/2026)** ela vira o popup da carta do Deck Builder no
 * celular: `showCardDetail(id, { enxuto, linha, acoes })` mostra menos dado (o
 * texto e os números, sem id, script nem formato), uma linha de quantidade e os
 * botões — [+ Adicionar][− Remover] —, relendo a linha e o estado dos botões a
 * cada toque. Sem `opcoes` ela é exatamente a de sempre, em toda tela.
 */

import { YgoDB } from '../../ygo-data/src/ygodb.js';

const ART = (id, small = false) =>
  `https://images.ygoprodeck.com/images/cards${small ? '_small' : ''}/${id}.jpg`;

let cfg = { db: null, artOf: null, descOf: null, full: null };
let fullDb = null;
let dlg = null;

/**
 * @param {object} o
 * @param {YgoDB}  o.db      índice já carregado pela tela (evita recarregar)
 * @param {YgoDB} [o.full]   banco COMPLETO já carregado pela tela, se ela tiver
 *                           um (o duelo tem, por causa do inspetor lateral) —
 *                           evita a segunda cópia dos mesmos 14 MB
 * @param {Function} [o.artOf]  (id) => url, para cartas customizadas
 * @param {Function} [o.descOf] (id) => texto, para cartas customizadas
 */
export function configureCardDetail(o = {}) {
  cfg = { ...cfg, ...o };
}

function build() {
  if (dlg) return dlg;

  const style = document.createElement('style');
  style.textContent = `
    #card-dlg {
      background: var(--panel, #1a2032); color: var(--ink, #dde3f0);
      border: 2px solid var(--gold, #e8c46a); padding: 0;
      max-width: 620px; width: 92%; max-height: 94vh; overflow: auto;
    }
    #card-dlg::backdrop { background: #000b; }
    #card-dlg .body { display: flex; gap: 16px; padding: 16px; }
    #card-dlg img {
      width: 180px; flex: none; align-self: flex-start;
      border: 1px solid var(--line, #38425f); background: var(--panel2, #232b41);
    }
    #card-dlg h2 { margin: 0 0 4px; font-size: 16px; color: var(--gold, #e8c46a); }
    #card-dlg .sub { color: var(--blue, #6fa8dc); font-size: 11px; margin-bottom: 10px; }
    #card-dlg dl {
      display: grid; grid-template-columns: auto 1fr; gap: 3px 12px;
      margin: 0; font-size: 11px;
    }
    #card-dlg dt { color: var(--dim, #8b95ae); }
    #card-dlg dd { margin: 0; }
    #card-dlg dl:empty { display: none; }
    /* As FICHAS do modo enxuto (11/12/2026): os números da carta em caixinhas
       lado a lado, e não uma lista de quatro linhas — a lista empurrava o texto
       para baixo e, num texto grande, o celular tinha de rolar. Elas quebram de
       linha sozinhas quando o nome do Tipo não cabe. */
    /* Seis colunas iguais e o TIPO em duas: tudo numa fileira só. Com caixas do
       tamanho do conteúdo, um Tipo longo ("Winged Beast") empurrava o DEF
       sozinho para uma segunda linha, esticado na largura inteira. */
    #card-dlg .fichas { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 5px; }
    #card-dlg .fichas:empty { display: none; }
    #card-dlg .ficha {
      min-width: 0; padding: 4px 3px 5px; text-align: center;
      background: var(--panel2, #232b41); border: 1px solid var(--line, #38425f);
    }
    #card-dlg .ficha.tipo { grid-column: span 2; }
    #card-dlg .ficha .rot { display: block; font-size: 8px; letter-spacing: 1px; color: var(--dim, #8b95ae); }
    #card-dlg .ficha .val { display: block; font-size: 12px; margin-top: 1px; white-space: nowrap;
                            overflow: hidden; text-overflow: ellipsis; }
    #card-dlg .ficha.estrela .val { color: var(--gold, #e8c46a); }
    #card-dlg .ficha.atk .val { color: #f08a7a; }
    #card-dlg .ficha.def .val { color: #7fb8f0; }
    /* A cor do atributo, como na carta — a palavra continua escrita: cor
       sozinha nunca carrega a informação. */
    #card-dlg .ficha.at-LIGHT  { border-color: #c9a93f; } #card-dlg .ficha.at-LIGHT  .val { color: #f1d36b; }
    #card-dlg .ficha.at-DARK   { border-color: #7c5aa8; } #card-dlg .ficha.at-DARK   .val { color: #c3a2f2; }
    #card-dlg .ficha.at-FIRE   { border-color: #b4523b; } #card-dlg .ficha.at-FIRE   .val { color: #f08a6a; }
    #card-dlg .ficha.at-WATER  { border-color: #3f78b0; } #card-dlg .ficha.at-WATER  .val { color: #7fb8f0; }
    #card-dlg .ficha.at-WIND   { border-color: #3f9a62; } #card-dlg .ficha.at-WIND   .val { color: #86dca2; }
    #card-dlg .ficha.at-EARTH  { border-color: #8f7448; } #card-dlg .ficha.at-EARTH  .val { color: #d3b07c; }
    #card-dlg .ficha.at-DIVINE { border-color: #c9b25a; } #card-dlg .ficha.at-DIVINE .val { color: #f5e6a8; }
    #card-dlg .desc {
      font-size: 11px; white-space: pre-wrap; margin-top: 10px; padding-top: 8px;
      border-top: 1px solid var(--line, #38425f); max-height: 34vh; overflow: auto;
    }
    /* As ações (o popup do Deck Builder no celular): a quantidade, o aviso de
       uma recusa e os botões. O [hidden] precisa do guarda — ver esconder.test. */
    #card-dlg .acoes { padding: 10px 16px; border-top: 1px solid var(--line, #38425f); }
    #card-dlg .acoes[hidden] { display: none; }
    #card-dlg .acoes .qtd { font-size: 12px; color: var(--gold, #e8c46a); margin-bottom: 4px; }
    #card-dlg .acoes .aviso { font-size: 11px; color: var(--dim, #8b95ae); min-height: 15px; margin-bottom: 6px; }
    #card-dlg .acoes .botoes { display: flex; gap: 8px; }
    #card-dlg .acoes .botoes button { flex: 1; padding: 10px 6px; font-size: 13px; }
    #card-dlg .foot {
      padding: 8px 16px; background: var(--panel2, #232b41);
      border-top: 1px solid var(--line, #38425f); text-align: right;
    }
    /* No celular a carta vai EM CIMA do texto, como no detalhe do Duel Links:
       lado a lado, numa tela de 400px, sobravam 150px para o texto. Os 880px são
       a largura de "celular" do resto do jogo (era 600, e o quadro de tablet do
       computador cairia de um lado ou do outro conforme o monitor). */
    @media (max-width: 880px) {
      #card-dlg .body { flex-direction: column; align-items: center; gap: 10px; padding: 12px; }
      #card-dlg img { width: min(220px, 60vw); align-self: center; }
      #card-dlg .body > div { width: 100%; }
      #card-dlg .desc { max-height: 30vh; }
    }`;
  document.head.append(style);

  dlg = document.createElement('dialog');
  dlg.id = 'card-dlg';
  dlg.innerHTML = `
    <div class="body">
      <img alt="">
      <div style="min-width:0">
        <h2></h2>
        <div class="sub"></div>
        <dl></dl>
        <div class="fichas"></div>
        <div class="desc"></div>
      </div>
    </div>
    <div class="acoes" hidden>
      <div class="qtd"></div>
      <div class="aviso"></div>
      <div class="botoes"></div>
    </div>
    <div class="foot"><button>fechar</button></div>`;
  dlg.querySelector('.foot button').onclick = () => dlg.close();
  // O toque que ABRIU a janela não pode fechá-la: quem segura uma carta no celular
  // ainda está com o dedo na tela quando ela aparece, e ao levantá-lo o navegador
  // manda o clique para o que está embaixo, que agora é a janela. Só vale o clique
  // que também COMEÇOU nela. O do teclado não tem ponteiro (`detail` 0) e passa.
  let comecouAqui = false;
  dlg.addEventListener('pointerdown', () => { comecouAqui = true; }, true);
  dlg.addEventListener('click', (e) => {
    const vale = comecouAqui || e.detail === 0;
    comecouAqui = false;
    if (!vale) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  // clicar fora fecha
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  return dlg;
}

/**
 * As ações da janela: a linha de quantidade e um botão por ação. Cada toque
 * roda a ação e RELÊ tudo — a linha e quais botões ainda podem —, então a
 * janela nunca fica dizendo "2 no deck" depois do terceiro toque.
 *
 * Uma ação pode devolver um texto (a recusa, ou o que aconteceu): ele aparece
 * AQUI, e não num toast — o `<dialog>` modal fica na camada de cima da página,
 * e o toast da tela ficaria escondido atrás dele.
 */
function pintarAcoes(d, { linha = null, acoes = [] } = {}) {
  const caixa = d.querySelector('.acoes');
  caixa.hidden = !acoes.length;
  if (!acoes.length) return;
  const aviso = caixa.querySelector('.aviso');
  aviso.textContent = '';
  const botoes = acoes.map((a) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = a.rotulo;
    if (a.classe) b.className = a.classe;
    return b;
  });
  const reler = () => {
    caixa.querySelector('.qtd').textContent = linha ? linha() : '';
    acoes.forEach((a, i) => { botoes[i].disabled = a.pode ? !a.pode() : false; });
  };
  acoes.forEach((a, i) => {
    botoes[i].onclick = () => {
      const msg = a.faz();
      aviso.textContent = typeof msg === 'string' ? msg : '';
      reler();
    };
  });
  caixa.querySelector('.botoes').replaceChildren(...botoes);
  reler();
}

/**
 * Abre a janela de detalhes da carta.
 *
 * @param {number} id
 * @param {{enxuto?: boolean, linha?: () => string,
 *          acoes?: Array<{rotulo: string, classe?: string, faz: () => (string|void), pode?: () => boolean}>}} [opcoes]
 *   Sem `opcoes`, a janela de sempre. `enxuto` deixa só os números e o texto.
 */
export async function showCardDetail(id, opcoes = {}) {
  id = Number(id);
  const { enxuto = false } = opcoes;
  const d = build();
  const q = (s) => d.querySelector(s);

  const brief = cfg.db?.brief(id);
  const artCustom = cfg.artOf?.(id);

  q('img').src = artCustom || ART(id);
  q('h2').textContent = brief?.name ?? String(id);
  q('.sub').textContent = brief?.tl ?? '';
  q('dl').replaceChildren();
  q('.fichas').replaceChildren();
  q('.desc').textContent = '';
  pintarAcoes(d, opcoes);
  if (!d.open) d.showModal();

  // Carta customizada não existe no cards.json: usa o que a tela souber dela.
  const descCustom = cfg.descOf?.(id);
  if (brief?.custom) {
    if (enxuto) {
      if (brief.t === 'M') {
        pintarFichas(q('.fichas'), fichasDoMonstro({
          atributo: brief.at, tipo: brief.r, nivel: brief.lv,
          atk: brief.atk ?? '?', def: brief.def ?? '?',
        }));
      }
    } else {
      linhas(q('dl'), [
        ['id', id],
        ['tipo', brief.tl],
        ...(brief.t === 'M' ? [
          ['atributo', brief.at], ['tipo/raça', brief.r],
          ['nível', brief.lv], ['ATK / DEF', `${brief.atk ?? '?'} / ${brief.def ?? '?'}`],
        ] : []),
        ['origem', 'carta customizada (sem efeito em duelo)'],
      ]);
    }
    q('.desc').textContent = descCustom || '(sem texto)';
    return;
  }

  // A tela pode ENTREGAR o banco completo já carregado (`configureCardDetail
  // ({ full })`) — é o que a tela de duelo faz, porque o inspetor lateral
  // precisa do texto de qualquer jeito. Sem isso seriam dois carregamentos dos
  // mesmos 14 MB na mesma página.
  if (cfg.full) fullDb = cfg.full;
  if (!fullDb) {
    q('.desc').textContent = 'carregando…';
    try { fullDb = await YgoDB.load('../ygo-data/data', { full: true }); }
    catch { q('.desc').textContent = '(não consegui carregar o texto da carta)'; return; }
  }

  const c = fullDb.get(id);
  if (!c) { q('.desc').textContent = descCustom || '(carta não encontrada no banco)'; return; }
  if (q('h2').textContent !== c.name) return;   // trocou de carta enquanto carregava

  q('h2').textContent = c.name;
  q('.sub').textContent = c.typeLabel;

  if (enxuto) {
    if (c.cardType === 'Monster') {
      pintarFichas(q('.fichas'), fichasDoMonstro({
        atributo: c.attribute, tipo: c.race, nivelRotulo: c.levelLabel, nivel: c.level,
        atk: c.atkLabel, def: c.defLabel,
        escalas: c.scales ? `${c.scales.left} / ${c.scales.right}` : null,
      }));
    }
    q('.desc').textContent = c.desc;
    return;
  }

  const rows = [['id', c.id]];
  if (c.cardType === 'Monster') {
    rows.push(
      ['atributo', c.attribute], ['tipo', c.race],
      [c.levelLabel.toLowerCase(), c.level],
      ['ATK / DEF', `${c.atkLabel} / ${c.defLabel ?? '—'}`]);
    if (c.scales) rows.push(['escalas', `${c.scales.left} / ${c.scales.right}`]);
    if (c.linkArrows) rows.push(['markers', c.linkArrows.join(' ')]);
  }
  if (c.archetypes?.length) {
    rows.push(['arquétipos', c.archetypes.map((a) => a.name || a.hex).join(', ')]);
  }
  rows.push(['legal em', c.legal.join(' / ') || '—']);
  // O caminho do script Lua (`scripts/official/c….lua`) saiu em 16/12/2026, a
  // pedido do dono: é coisa do motor, e para quem joga não diz nada.

  linhas(q('dl'), rows);
  q('.desc').textContent = c.desc;
}

/** O nível em português, a partir do `levelLabel` do banco (Level/Rank/Link). */
const ROTULO_NIVEL = { Level: 'NÍVEL', Rank: 'RANK', Link: 'LINK' };

/**
 * As fichas de um monstro, `[rótulo, valor, classe]`. Valor vazio fica de fora:
 * a DEF de um Link não existe, e uma ficha "DEF —" seria espaço gasto em nada.
 */
function fichasDoMonstro({ atributo, tipo, nivelRotulo = 'Level', nivel, atk, def, escalas = null }) {
  const marca = nivelRotulo === 'Rank' ? '☆ ' : nivelRotulo === 'Link' ? '' : '★ ';
  return [
    ['ATRIBUTO', atributo, atributo ? `at-${atributo}` : ''],
    ['TIPO', tipo, 'tipo'],
    [ROTULO_NIVEL[nivelRotulo] ?? String(nivelRotulo).toUpperCase(),
     nivel == null ? null : `${marca}${nivel}`, 'estrela'],
    ['ATK', atk, 'atk'],
    ['DEF', def, 'def'],
    ['ESCALA', escalas, ''],
  ];
}

function pintarFichas(alvo, itens) {
  alvo.replaceChildren(...itens
    .filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([rot, val, classe]) => {
      const el = document.createElement('div');
      el.className = 'ficha' + (classe ? ` ${classe}` : '');
      const r = document.createElement('span');
      r.className = 'rot';
      r.textContent = rot;
      const v = document.createElement('span');
      v.className = 'val';
      v.textContent = String(val);
      el.append(r, v);
      return el;
    }));
}

function linhas(dl, rows) {
  dl.replaceChildren(...rows.flatMap(([k, v]) => {
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd'); dd.textContent = v ?? '—';
    return [dt, dd];
  }));
}

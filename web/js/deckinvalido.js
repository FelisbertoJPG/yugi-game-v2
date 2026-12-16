/**
 * **O DECK INVÁLIDO** (16/12/2026): a conferência do deck do jogador ANTES de o
 * campo ser chamado, e o popup que diz o porquê carta por carta.
 *
 * O relato: o dono ficou 5 minutos na tela do Pegasus achando que o servidor
 * estava dormindo — era o deck dele, com carta fora da lista permitida. A porta
 * do duelo (`podeDuelar`) só conferia a BANLIST; a LISTA quem recusava era a
 * arena, com o NÚMERO da carta ("14558127 nao esta na lista permitida"), numa
 * linha vermelha que sumia atrás do "Iniciando batalha".
 *
 * Quem chama: a Trilha (ao tocar em duelar, antes de abrir o duelo) e o duelo
 * (a reserva, para quem chega por outro caminho, e para traduzir a recusa do
 * servidor). A marca da carta no Deck Builder usa `marcasDoDeck`.
 *
 * É a PORTA, não a fechadura: quem tranca continua sendo o servidor. Esta
 * conferência só ACRESCENTA motivo; sem lista conhecida (`fora` vazio) ela não
 * inventa nenhum. O admin é dispensado da lista pelo chamador, como no servidor.
 *
 * A parte pura (`problemasDoDeck`, `resumoDosProblemas`, `marcasDoDeck`,
 * `traduzirIds`) não toca em DOM e roda em Node.
 */
import { validateBanlist } from './banlist.js';
import { RULES } from './deck.js';

const ORDEM = { tamanho: 0, lista: 1, ban: 2, copias: 3, grupo: 4, pontos: 5 };

/**
 * Os problemas do deck, um por carta (os pontos e o tamanho, um para o deck),
 * na ordem do prejuízo. `fora` = os ids fora da lista permitida (`foraDaLista`).
 */
export function problemasDoDeck(deck, { banlist = null, fora = [], nomeDe = (id) => String(id) } = {}) {
  const ps = [];
  const main = deck?.main?.length ?? 0;
  const extra = deck?.extra?.length ?? 0;
  if (main < RULES.MAIN_MIN) {
    const f = RULES.MAIN_MIN - main;
    ps.push({ id: null, tipo: 'tamanho', chip: `${main}/${RULES.MAIN_MIN}`, linha: f === 1 ? 'falta 1 carta no Main Deck' : `faltam ${f} cartas no Main Deck` });
  } else if (main > RULES.MAIN_MAX) {
    ps.push({ id: null, tipo: 'tamanho', chip: `${main}/${RULES.MAIN_MAX}`, linha: `${main - RULES.MAIN_MAX} carta(s) a mais no Main Deck` });
  }
  if (extra > RULES.EXTRA_MAX) {
    ps.push({ id: null, tipo: 'tamanho', chip: `${extra}/${RULES.EXTRA_MAX}`, linha: 'Extra Deck cheio demais' });
  }
  for (const id of new Set((fora ?? []).map(Number))) {
    ps.push({ id, tipo: 'lista', chip: 'fora da lista', linha: 'não está na lista permitida' });
  }
  if (banlist) {
    for (const p of validateBanlist(deck, banlist).problems) {
      if (p.type === 'limit' && p.limit === 0) {
        ps.push({ id: Number(p.card), tipo: 'ban', chip: 'banida', linha: 'proibida no duelo' });
      } else if (p.type === 'limit') {
        ps.push({ id: Number(p.card), tipo: 'copias', chip: `${p.count} de ${p.limit}`, linha: `o deck tem ${p.count}, o limite é ${p.limit}` });
      } else if (p.type === 'group') {
        const ids = (p.cards ?? []).map(Number);
        ps.push({ id: ids[0] ?? null, ids, tipo: 'grupo', chip: `${p.count} de ${p.group}`,
          linha: `${ids.map(nomeDe).join(' e ')} dividem ${p.group} cópias, e o deck tem ${p.count}` });
      } else if (p.type === 'points') {
        ps.push({ id: null, tipo: 'pontos', chip: `${p.spent}/${p.budget} pts`, linha: `${p.spent} pontos, o orçamento é ${p.budget}` });
      }
    }
  }
  return ps.sort((a, b) => ORDEM[a.tipo] - ORDEM[b.tipo]);
}

/** A frase do popup: "3 cartas estão fora da lista permitida e …". */
export function resumoDosProblemas(ps, nomeDe = (id) => String(id)) {
  const n = (tipo) => ps.filter((p) => p.tipo === tipo).length;
  const partes = [];
  const tam = ps.find((p) => p.tipo === 'tamanho');
  if (tam) partes.push(tam.linha);
  if (n('lista')) partes.push(`${n('lista')} ${n('lista') === 1 ? 'carta está' : 'cartas estão'} fora da lista permitida`);
  if (n('ban')) partes.push(`${n('ban')} ${n('ban') === 1 ? 'carta está banida' : 'cartas estão banidas'}`);
  for (const p of ps.filter((x) => x.tipo === 'copias')) partes.push(`${nomeDe(p.id)} passou do limite de cópias`);
  if (n('grupo')) partes.push(n('grupo') === 1 ? 'um grupo passou do limite de cópias' : `${n('grupo')} grupos passaram do limite de cópias`);
  if (n('pontos')) partes.push('o deck passou do orçamento de pontos');
  return partes.length > 1 ? `${partes.slice(0, -1).join(', ')} e ${partes.at(-1)}` : (partes[0] ?? '');
}

/**
 * Qual carta marcar no Deck Builder, e com que rótulo. No estouro de pontos
 * são todas as que custam ponto (é entre elas que se escolhe o que tirar).
 */
export function marcasDoDeck(ps, deck, banlist = null) {
  const m = new Map();
  for (const p of ps) {
    for (const id of p.ids ?? (p.id !== null ? [p.id] : [])) if (!m.has(id)) m.set(id, p.chip);
  }
  if (ps.some((p) => p.tipo === 'pontos') && banlist?.cardPoints) {
    for (const id of new Set([...(deck?.main ?? []), ...(deck?.extra ?? [])].map(Number))) {
      const pts = Number(banlist.cardPoints[String(id)]) || 0;
      if (pts && !m.has(id)) m.set(id, `${pts} pts`);
    }
  }
  return m;
}

/** A frase do servidor traz o NÚMERO da carta; quem joga lê o nome. */
export function traduzirIds(msg, nomeDe) {
  return String(msg ?? '').replace(/\b\d{4,10}\b/g, (s) => {
    const nome = nomeDe(Number(s));
    return nome && nome !== s ? nome : s;
  });
}

/** A recusa do servidor é de DECK (e não de rede, de versão, de conta)? */
export const ehRecusaDeDeck = (msg) =>
  /lista permitida|c[oó]pias|pontos|dividem|banid|proibid/i.test(String(msg ?? ''));

// ---------------------------------------------------------------- DOM

const el = (tag, cls, txt) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
};

/**
 * O popup. `aoFechar` decide para onde o X leva (na Trilha, de volta ao
 * adversário; no duelo, para fora — o X nunca deixa ninguém no campo vazio).
 */
export function abrirDeckInvalido({
  nomeDoDeck, problemas, nomeDe, arte, frase = null,
  aoAjustar, aoOutroDeck, aoFechar,
}) {
  document.getElementById('di-camada')?.remove();
  const camada = el('div', 'di-camada');
  camada.id = 'di-camada';
  camada.setAttribute('role', 'dialog');
  camada.setAttribute('aria-modal', 'true');
  camada.setAttribute('aria-labelledby', 'di-tit');
  const caixa = el('div', 'di-caixa');
  const topo = el('div', 'di-topo');
  const t = el('span', 'di-t');
  const h2 = el('h2', null, 'Deck inválido');
  h2.id = 'di-tit';
  t.append(el('span', 'di-chamada', 'O duelo não começou'), h2);
  const xis = el('button', 'di-xis');
  xis.setAttribute('aria-label', 'Fechar');
  topo.append(el('span', 'di-sinal'), t, xis);

  const corpo = el('div', 'di-corpo');
  const lead = el('p');
  lead.append('O deck ', el('b', null, nomeDoDeck || 'Sem nome'),
    ` não pode duelar: ${frase ?? resumoDosProblemas(problemas, nomeDe)}.`);
  corpo.append(lead, el('p', 'di-nota', 'O servidor está funcionando: é só o deck que precisa de ajuste.'));

  const VISIVEIS = 4;
  const ul = el('ul', 'di-lista');
  for (const p of problemas.slice(0, VISIVEIS)) {
    const li = el('li', 'di-culpada');
    if (p.id !== null) {
      const img = el('img');
      img.src = arte(p.id);
      img.alt = '';
      li.append(img);
    } else {
      li.append(el('span', 'di-pts', p.tipo === 'pontos' ? 'PTS' : 'DECK'));
    }
    const q = el('span', 'di-q');
    q.append(el('b', null, p.id !== null ? nomeDe(p.id) : (p.tipo === 'pontos' ? 'Pontos do deck' : 'Tamanho do deck')),
      el('small', null, p.linha));
    li.append(q, el('span', 'di-chip', p.chip));
    ul.append(li);
  }
  if (problemas.length) corpo.append(ul);
  if (problemas.length > VISIVEIS) {
    corpo.append(el('p', 'di-mais', `e mais ${problemas.length - VISIVEIS}, que o Deck Builder mostra marcadas.`));
  }
  const botoes = el('div', 'di-botoes');
  const ajustar = el('button', 'di-btn prim', 'Ajustar no Deck Builder');
  const outro = el('button', 'di-btn sec', 'Duelar com outro deck');
  botoes.append(ajustar, outro);
  corpo.append(botoes);
  caixa.append(topo, corpo);
  camada.append(caixa);
  document.body.append(camada);

  const fechar = () => { camada.remove(); removeEventListener('keydown', tecla); };
  function tecla(e) { if (e.key === 'Escape') { fechar(); aoFechar?.(); } }
  addEventListener('keydown', tecla);
  xis.onclick = () => { fechar(); aoFechar?.(); };
  ajustar.onclick = () => aoAjustar?.();
  outro.onclick = () => { fechar(); aoOutroDeck?.(); };
  ajustar.focus({ preventScroll: true });
  return { fechar };
}

/**
 * "Duelar com outro deck": a grade do MEUS DECKS (`decks.html`) num popup — o
 * mesmo DOM do `render()` de lá, com o CSS de `css/caixas.css`. `decks` traz
 * o `resumoDoDeck` de cada um (+ `capa`, `arte`, `arteGrande`).
 */
export function abrirSeletorDeDecks({ decks, aoEscolher, aoFechar, aoRecusado }) {
  document.getElementById('di-seletor')?.remove();
  const fundo = el('div', 'fundo show di-seletor');
  fundo.id = 'di-seletor';
  fundo.setAttribute('role', 'dialog');
  fundo.setAttribute('aria-modal', 'true');
  const cartaz = el('div', 'cartaz');
  const grade = el('div', 'grade');
  decks.forEach((r, i) => {
    const b = el('button', 'caixa' + (r.ativo ? ' ativo' : ''));
    const capa = el('span', 'capa');
    if (r.capa) {
      capa.style.backgroundImage = `url('${r.arte(r.capa)}')`;
      capa.style.setProperty('--arte', `url('${r.arteGrande(r.capa)}')`);
    } else capa.classList.add('vazia');
    b.append(capa, el('span', 'nome', r.nome));
    if (r.ativo) {
      const a = el('span', 'arte-uso');
      const img = el('img');
      img.alt = '';
      if (r.capa) img.src = r.arteGrande(r.capa);
      a.append(img);
      b.append(el('span', 'uso', 'Em uso'), a);
    }
    b.append(el('span', 'marca' + (r.elegivel ? ' ok' : ''), r.elegivel ? '✓' : '!'),
      el('span', 'linha' + (r.elegivel ? '' : ' mal'), r.elegivel ? `${r.total} cartas` : r.curto));
    b.title = r.elegivel ? `${r.nome} — elegível` : `${r.nome} — ${r.motivo}`;
    b.onclick = () => (r.elegivel ? aoEscolher(i) : aoRecusado?.(r));
    grade.append(b);
  });
  const fecharBtn = el('button', 'fechar', 'fechar');
  cartaz.append(el('h2', null, 'Duelar com outro deck'), grade, fecharBtn);
  fundo.append(cartaz);
  document.body.append(fundo);
  const fechar = () => fundo.remove();
  fecharBtn.onclick = () => { fechar(); aoFechar?.(); };
  fundo.addEventListener('click', (e) => { if (e.target === fundo) { fechar(); aoFechar?.(); } });
  return { fechar };
}

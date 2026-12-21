/**
 * **Campanhas** (Área de Teste, 21/12/2026) — o editor que SUBSTITUI o campo
 * "campanha" do cadastro do NPC e o antigo "Ordenar Trilha" (pedido do dono:
 * *"crio os NPC e agora crio a campanha, e então dentro da campanha ponho os NPC já
 * criados, defino a ordem e o drop ao terminar a campanha"*).
 *
 * O editor é novo; o que o jogo LÊ não mudou (ver `campanhas.js`):
 *   • quem está em cada campanha — o `campaign` de cada NPC (`conteudo/npcs`);
 *   • a ordem — `conteudo/npc-trilha`, `{ campanha: [id, …] }`, POR ID (índice
 *     muda de sentido quando entra um NPC novo — a armadilha do deck ativo, 0030);
 *   • o drop de quem termina — `conteudo/campanhas`, `{ nome: { drop } }`, novo.
 *
 * Tudo se edita em memória, em todas as campanhas, e o [publicar] grava as três
 * chaves de uma vez — nessa ordem, parando na primeira que o banco recusar. A
 * ordenação é a `ordenarCampanha` de `trilhaordem.js`, a MESMA que a Trilha usa
 * para desenhar: duas cópias divergiriam, e o sintoma seria "ordenei e no jogo
 * está diferente".
 */
import {
  npcsDoJogo, hydrateCustomNpcs, loadNpcDecks, getNpcActiveDeck, definirCampanhas, npcsLidos,
} from './npcs.js';
import { ordenarCampanha } from './trilhaordem.js';
import { pullFileEx, aoGravar } from './projectstore.js';
import { publicarConteudo } from './gravarconteudo.js';
import {
  carregarCampanhas, publicarCampanhas, carregarDropsDeCampanha, nomesDeCampanha, resumoDoDrop,
} from './campanhas.js';
import { requireAdmin } from './auth.js';

const $ = (id) => document.getElementById(id);
const ART = (id) => `https://images.ygoprodeck.com/images/cards_small/${id}.jpg`;
const CHAVE_ORDEM = 'npc-trilha';

let toastT = null;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 3000);
}

// ------------------------------------------------------------------ estado
let npcs = [];             // os NPCs do jogo (sem os de evento)
const campDe = new Map();  // id → campanha (null = sem campanha), a cópia de trabalho
let ordem = {};            // npc-trilha: { campanha: [id, …] }
let doc = {};              // campanhas: { nome: { drop } }
let drops = {};            // drops-campanha (só leitura aqui)
let nomes = [];            // as campanhas, na ordem da tela
let iCampanha = 0;
let atual = [];            // os NPCs da campanha aberta, na ordem da tela
let arrastando = null;
let lidos = false;         // as quatro leituras alcançaram a fonte?
let sujo = false;

// NPC sem campanha está em STANDBY (21/12/2026, pedido do dono): guardado no banco
// até ele decidir onde pôr. Não é aba nem trilha — aparece só no "pôr um NPC",
// marcado. `ehSem()` hoje quer dizer "não há campanha nenhuma para abrir".
const nomeAtual = () => nomes[iCampanha] ?? null;
const ehSem = () => nomeAtual() == null;
const daCampanha = (nome) => (nome == null ? [] : npcs.filter((n) => campDe.get(n.id) === nome));

function marcarSujo() {
  sujo = true;
  $('estado').textContent = 'mudou — publique para valer no jogo';
  $('estado').style.color = 'var(--gold)';
}

/** As campanhas da tela: as que têm NPC e as que só existem no documento. Os NPCs
 *  em standby não formam aba (até 21/12/2026 formavam a "Sem campanha"). */
function refazerNomes() {
  const comCampanha = npcs.map((n) => ({ campaign: campDe.get(n.id) || null }));
  nomes = nomesDeCampanha(comCampanha, doc);
  iCampanha = Math.max(0, Math.min(iCampanha, nomes.length - 1));
}

// ------------------------------------------------------------------ desenho
function renderCadeia() {
  const c = $('cadeia');
  if (atual.length < 2) {
    c.textContent = atual.length ? 'um NPC só — vencer ele termina a campanha.' : '—';
    return;
  }
  c.replaceChildren();
  atual.slice(0, -1).forEach((n, i) => {
    const s = document.createElement('span');
    const a = document.createElement('b'); a.textContent = n.name;
    const seta = document.createElement('span'); seta.className = 'seta'; seta.textContent = '→';
    const b = document.createElement('b'); b.textContent = atual[i + 1].name;
    s.append('[', a, seta, b, '] ');
    c.append(s);
  });
}

function renderLista() {
  const alvo = $('lista');
  alvo.replaceChildren();
  if (!atual.length) {
    const v = document.createElement('div');
    v.className = 'vazio';
    v.textContent = ehSem()
      ? 'Nenhuma campanha ainda: crie uma em [nova campanha].'
      : 'Nenhum NPC nesta campanha ainda: ponha um logo abaixo.';
    alvo.append(v);
    renderCadeia();
    return;
  }
  atual.forEach((npc, i) => {
    const deck = getNpcActiveDeck(npc.id);
    const cover = deck?.coverId ?? deck?.signatureId ?? npc.signatureId;
    const el = document.createElement('div');
    el.className = 'item';
    el.draggable = true;
    el.innerHTML =
      `<span class="pos">${i + 1}</span>`
      + `<span class="art" style="${cover ? `background-image:url('${ART(cover)}')` : ''}"></span>`
      + '<span class="quem"><span class="nome"></span><span class="sub"></span></span>'
      + '<span class="mover">'
        + `<button data-sobe ${i === 0 ? 'disabled' : ''} title="subir">▲</button>`
        + `<button data-desce ${i === atual.length - 1 ? 'disabled' : ''} title="descer">▼</button>`
        + (ehSem() ? '' : '<button data-tirar title="tirar da campanha (fica em standby)">✕</button>')
      + '</span>';
    // O nome vem do cadastro (texto de outra pessoa): por textContent.
    el.querySelector('.nome').textContent = npc.name;
    el.querySelector('.sub').textContent = `${deck?.name ?? '(sem deck)'} · ${npc.theme ?? '—'}`;
    el.querySelector('[data-sobe]').onclick = () => trocar(i, i - 1);
    el.querySelector('[data-desce]').onclick = () => trocar(i, i + 1);
    const tirar = el.querySelector('[data-tirar]');
    if (tirar) tirar.onclick = () => tirarDaCampanha(npc);

    el.ondragstart = (e) => {
      arrastando = i; el.classList.add('arrastando');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(i));   // o Firefox só arrasta com dado
    };
    el.ondragend = () => { arrastando = null; renderLista(); };
    el.ondragover = (e) => { e.preventDefault(); el.classList.add('alvo'); };
    el.ondragleave = () => el.classList.remove('alvo');
    el.ondrop = (e) => {
      e.preventDefault();
      el.classList.remove('alvo');
      mover(arrastando ?? Number(e.dataTransfer.getData('text/plain')), i);
    };
    alvo.append(el);
  });
  renderCadeia();
}

/** O select de "pôr um NPC": todos os que não estão nesta, dizendo onde estão. Os
 *  em standby vêm primeiro: são os que esperam uma campanha. */
function renderPor() {
  const nome = nomeAtual();
  const fora = npcs.filter((n) => campDe.get(n.id) !== nome || nome == null)
    .sort((a, b) => Number(!!campDe.get(a.id)) - Number(!!campDe.get(b.id)));
  const opts = fora.map((n) => new Option(
    campDe.get(n.id) ? `${n.name} (em ${campDe.get(n.id)})` : `${n.name} (standby)`, n.id));
  $('por-npc').replaceChildren(...(opts.length ? opts : [new Option('— todos já estão aqui —', '')]));
  $('por').disabled = !opts.length || ehSem();
  $('por-npc').disabled = ehSem();
}

function renderDrop() {
  $('caixa-drop').hidden = ehSem();
  if (ehSem()) return;
  const escolhido = doc[nomeAtual()]?.drop ?? '';
  const opts = [new Option('— nenhum —', '')];
  for (const [id, d] of Object.entries(drops)) opts.push(new Option(d.nome, id));
  if (escolhido && !drops[escolhido]) opts.push(new Option(`${escolhido} — não existe mais`, escolhido));
  $('drop').replaceChildren(...opts);
  $('drop').value = escolhido;
  $('drop-resumo').textContent = escolhido
    ? (drops[escolhido] ? `dá: ${resumoDoDrop(drops[escolhido])}` : 'esse drop foi apagado: escolha outro')
    : 'quem termina esta campanha não ganha nada a mais';
}

function abrirCampanha() {
  const nome = nomeAtual();
  $('camp-nome').textContent = nome ?? 'nenhuma campanha';
  $('camp-conta').textContent = nomes.length > 1 ? `${iCampanha + 1}/${nomes.length}` : '';
  $('camp-ant').disabled = nomes.length < 2;
  $('camp-prox').disabled = nomes.length < 2;
  $('camp-renomear').disabled = ehSem();
  $('camp-apagar').disabled = ehSem();
  atual = ordenarCampanha(daCampanha(nome), ordem[nome]);
  renderLista();
  renderPor();
  renderDrop();
}

// ------------------------------------------------------------------ edição
/** Grava a ordem da tela na cópia de trabalho de `ordem`. */
const guardarOrdem = () => { ordem[nomeAtual()] = atual.map((n) => n.id); };

function trocar(a, b) {
  if (b < 0 || b >= atual.length) return;
  [atual[a], atual[b]] = [atual[b], atual[a]];
  guardarOrdem(); marcarSujo(); renderLista();
}

/** Tira de `de` e põe em `para` — arrastar é mover, não trocar de lugar. */
function mover(de, para) {
  if (de == null || de === para || de < 0 || de >= atual.length) return;
  const [x] = atual.splice(de, 1);
  atual.splice(para, 0, x);
  guardarOrdem(); marcarSujo(); renderLista();
}

function tirarDaCampanha(npc) {
  campDe.set(npc.id, null);
  atual = atual.filter((n) => n.id !== npc.id);
  guardarOrdem();
  marcarSujo();
  const nome = nomeAtual();
  // A campanha que ficou vazia continua existindo (ela está em `doc`).
  if (!doc[nome]) doc[nome] = { drop: null };
  refazerNomes();
  iCampanha = Math.max(0, nomes.indexOf(nome));
  abrirCampanha();
}

$('por').onclick = () => {
  const id = $('por-npc').value;
  const npc = npcs.find((n) => n.id === id);
  if (!npc || ehSem()) return;
  const nome = nomeAtual();
  const de = campDe.get(id);
  campDe.set(id, nome);
  // Entra no FIM da trilha desta campanha, e sai da ordem da outra.
  if (de && ordem[de]) ordem[de] = ordem[de].filter((x) => x !== id);
  atual = [...atual, npc];
  guardarOrdem();
  marcarSujo();
  refazerNomes();
  iCampanha = Math.max(0, nomes.indexOf(nome));
  abrirCampanha();
  toast(de ? `${npc.name} saiu de "${de}" e entrou aqui` : `${npc.name} entrou na campanha`);
};

$('drop').onchange = () => {
  const nome = nomeAtual();
  doc[nome] = { ...(doc[nome] ?? {}), drop: $('drop').value || null };
  marcarSujo();
  renderDrop();
};

function pedirNome(titulo, inicial = '') {
  const v = prompt(titulo, inicial);
  if (v == null) return null;
  const nome = v.trim().slice(0, 40);
  if (!nome) return null;
  if (nomes.includes(nome)) { toast('já existe uma campanha com esse nome'); return null; }
  return nome;
}

$('camp-nova').onclick = () => {
  const nome = pedirNome('Nome da campanha nova:');
  if (!nome) return;
  doc[nome] = { drop: null };
  refazerNomes();
  iCampanha = Math.max(0, nomes.indexOf(nome));
  marcarSujo();
  abrirCampanha();
};

$('camp-renomear').onclick = () => {
  if (ehSem()) return;
  const velho = nomeAtual();
  const nome = pedirNome('Novo nome da campanha:', velho);
  if (!nome) return;
  for (const n of npcs) if (campDe.get(n.id) === velho) campDe.set(n.id, nome);
  if (ordem[velho]) { ordem[nome] = ordem[velho]; delete ordem[velho]; }
  doc[nome] = doc[velho] ?? { drop: null };
  delete doc[velho];
  refazerNomes();
  iCampanha = Math.max(0, nomes.indexOf(nome));
  marcarSujo();
  abrirCampanha();
};

$('camp-apagar').onclick = () => {
  if (ehSem()) return;
  const nome = nomeAtual();
  const n = daCampanha(nome).length;
  if (!confirm(`Apagar a campanha "${nome}"?${n ? `\n\nOs ${n} NPC(s) dela ficam em standby (não são apagados).` : ''}`)) return;
  for (const x of npcs) if (campDe.get(x.id) === nome) campDe.set(x.id, null);
  delete ordem[nome];
  delete doc[nome];
  refazerNomes();
  marcarSujo();
  abrirCampanha();
};

function trocarCampanha(passo) {
  if (nomes.length < 2) return;
  iCampanha = (iCampanha + passo + nomes.length) % nomes.length;
  abrirCampanha();
}

// ------------------------------------------------------------------ publicar
/** A troca de campanha dos NPCs, esperando o banco responder. */
function gravarMembros(mudancas) {
  return new Promise((resolve) => {
    aoGravar('npcs', (r) => {
      aoGravar('npcs', null);
      resolve(r?.banco && !r.banco.ok ? { ok: false, erro: r.banco.erro } : { ok: true });
    });
    if (!definirCampanhas(mudancas)) { aoGravar('npcs', null); resolve({ ok: true }); }
  });
}

async function publicar() {
  if (!lidos || !npcsLidos()) {
    $('estado').textContent = 'não consegui ler o que está publicado: recarregue a página antes de publicar';
    $('estado').style.color = 'var(--red)';
    return;
  }
  const falhou = (onde, erro) => {
    $('estado').textContent = `NÃO publicado (${onde}): ${erro}`;
    $('estado').style.color = 'var(--red)';
    toast(`${onde} NÃO foi publicado: ${erro}`);
  };
  $('btn-publicar').disabled = true;
  $('estado').textContent = 'publicando…';
  $('estado').style.color = 'var(--dim)';
  try {
    // 1) quem está em cada campanha
    const mudancas = {};
    for (const n of npcs) {
      const novo = campDe.get(n.id) || null;
      if ((n.campaign || null) !== novo) mudancas[n.id] = novo;
    }
    let r = await gravarMembros(mudancas);
    if (!r.ok) return void falhou('quem está em cada campanha', r.erro);

    // 2) a ordem: cada campanha com a lista da tela, só com quem ainda está nela
    // Refeita só com as campanhas que existem: a chave "Sem campanha" das
    // publicações de antes de 21/12/2026 (quando ela era aba) não volta ao banco.
    ordem = Object.fromEntries(nomes.map((nome) =>
      [nome, ordenarCampanha(daCampanha(nome), ordem[nome]).map((n) => n.id)]));
    r = await publicarConteudo(CHAVE_ORDEM, ordem);
    if (!r.ok) return void falhou('a ordem', r.erro);

    // 3) as campanhas e o drop de cada uma
    const final = {};
    for (const nome of nomes) final[nome] = { drop: doc[nome]?.drop ?? null };
    r = await publicarCampanhas(final);
    if (!r.ok) return void falhou('as campanhas', r.erro);
    doc = final;

    sujo = false;
    $('estado').textContent = `publicado — ${nomes.length} campanha(s)`;
    $('estado').style.color = 'var(--green, #3fd68a)';
    toast('campanhas publicadas: já valem para todo mundo');
  } finally {
    $('btn-publicar').disabled = false;
  }
}

// ------------------------------------------------------------------ boot
// Ferramenta de ADMIN (Área de Teste): quem não é admin volta para a home.
// A trava de verdade é a RLS do servidor. Ver requireAdmin() em auth.js.
if (!(await requireAdmin())) throw new Error('Área de Teste: só admin');

$('btn-voltar').onclick = () => {
  if (sujo && !confirm('As campanhas mudaram e não foram publicadas. Sair mesmo assim?')) return;
  location.href = 'teste.html';
};
$('drop-editar').onclick = () => {
  if (sujo && !confirm('As campanhas mudaram e não foram publicadas. Ir para os drops mesmo assim?')) return;
  const id = $('drop').value;
  location.href = `dropcampanha.html?de=campanhas${id ? `&id=${encodeURIComponent(id)}` : ''}`;
};
$('camp-ant').onclick = () => trocarCampanha(-1);
$('camp-prox').onclick = () => trocarCampanha(1);
$('btn-publicar').onclick = publicar;
// Fechar a aba com mudança não publicada é perder o trabalho em silêncio.
window.addEventListener('beforeunload', (e) => { if (sujo) { e.preventDefault(); e.returnValue = ''; } });

await hydrateCustomNpcs();
await loadNpcDecks();
npcs = npcsDoJogo();
for (const n of npcs) campDe.set(n.id, n.campaign || null);

const [o, c, d] = await Promise.all([pullFileEx(CHAVE_ORDEM), carregarCampanhas(), carregarDropsDeCampanha()]);
ordem = o.data && typeof o.data === 'object' && !Array.isArray(o.data) ? { ...o.data } : {};
doc = c.campanhas;
drops = d.drops;
lidos = o.alcancou && c.alcancou && d.alcancou;
if (!lidos || !npcsLidos()) {
  $('estado').textContent = 'não consegui ler o que está publicado: recarregue antes de mexer';
  $('estado').style.color = 'var(--red)';
}

refazerNomes();
abrirCampanha();

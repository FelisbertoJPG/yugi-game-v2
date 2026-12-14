// A LOJA do celular na bancada das animações (`animacoes.html`): o pacote abrindo
// (aprovado em 14/12/2026). Roda dentro de um celular com o CSS e a marcação
// FATIADOS de `web/loja.html`, o `montarRevelacao` do jogo e as funções de
// `web/js/efeitostela.js` (`rasgarPacote`, `viradasComSom`, `marcarVersoRaro`).
// Os boosters e as cartas são de mentira; a tela, a grade, a virada e as regras
// do [fechar] são as do jogo (`showReveal` e `entrarComOPacote`, em loja.js).
/* global montarRevelacao, rasgarPacote, viradasComSom, marcarVersoRaro */
const $ = (id) => document.getElementById(id);
const ARTE = (id) => `https://images.ygoprodeck.com/images/cards/${id}.jpg`;
const SEM_MOLDURA = (id) => `https://images.ygoprodeck.com/images/cards_cropped/${id}.jpg`;
const som = (n) => parent.tocar(n);
const anima0 = Element.prototype.animate;
Element.prototype.animate = function (q, o) { const a = anima0.call(this, q, o); if (parent.ehLento()) a.playbackRate = 0.35; return a; };

const NOMES = {
  89631139: 'Blue-Eyes White Dragon', 46986414: 'Dark Magician', 74677422: 'Red-Eyes Black Dragon', 6368038: 'Gaia The Fierce Knight',
  91152256: 'Celtic Guardian', 15025844: 'Mystical Elf', 40640057: 'Kuriboh', 32274490: 'Skull Servant', 40374923: 'Mammoth Graveyard',
  28279543: 'Curse of Dragon', 76812113: 'Harpie Lady', 45231177: 'Flame Swordsman', 97590747: 'La Jinn the Mystical Genie of the Lamp',
  4206964: 'Trap Hole', 66788016: 'Fissure', 55144522: 'Pot of Greed', 5318639: 'Mystical Space Typhoon', 56120475: 'Sakuretsu Armor',
  53129443: 'Dark Hole', 83764718: 'Monster Reborn', 12580477: 'Raigeki', 70781052: 'Summoned Skull', 38033121: 'Dark Magician Girl',
};
const BOOSTERS = [
  { capa: 89631139, nome: 'Dragões Lendários' }, { capa: 46986414, nome: 'Magia Negra' },
  { capa: 6368038, nome: 'Cavaleiros' }, { capa: 74677422, nome: 'Olhos Vermelhos' },
];
const POR_RARIDADE = {
  N: [91152256, 15025844, 40640057, 32274490, 40374923, 28279543, 76812113, 45231177, 97590747, 4206964, 66788016],
  R: [55144522, 5318639, 56120475, 53129443],
  SR: [83764718, 12580477, 70781052],
  UR: [89631139, 38033121],
};
const umaDe = (r, i) => POR_RARIDADE[r][i % POR_RARIDADE[r].length];

/** O sorteio de mentira. Um pacote: quatro N e a carta do slot raro POR ÚLTIMO,
 *  como num pacote de verdade. Dez: o slot raro de cada pacote varia. */
function sorteio(pacotes, comUr) {
  const cartas = [];
  for (let p = 0; p < pacotes; p++) {
    const rara = pacotes === 1 ? (comUr ? 'UR' : 'R') : comUr && p === 6 ? 'UR' : p === 2 || p === 8 ? 'SR' : 'R';
    for (let k = 0; k < 4; k++) cartas.push({ id: umaDe('N', p * 4 + k), raridade: 'N', nova: (p + k) % 7 === 3 });
    cartas.push({ id: umaDe(rara, p), raridade: rara, nova: rara === 'UR' || rara === 'SR' });
  }
  return cartas;
}

let camada = null, geracao = 0, revAtual = null;

/** A tela de Booster Packs, com a caixa da revelação fechada. */
window.prepararLoja = () => {
  geracao++;
  revAtual = null;
  if (!camada) {
    camada = document.createElement('div');
    camada.style.cssText = 'position:fixed;inset:0;z-index:70;pointer-events:none;overflow:hidden';
    document.body.append(camada);
  }
  camada.replaceChildren();
  $('vista-porta').hidden = true;
  $('vista-boosters').hidden = false;
  $('titulo').textContent = 'Booster Packs';
  $('n-itens').textContent = `${BOOSTERS.length} boosters`;
  $('dp').textContent = '2.400 DP';
  $('grade-boosters').innerHTML = BOOSTERS.map((b, i) => `<button class="caixa" data-b="${i}"><span class="capa" style="background-image:url('${ARTE(b.capa)}');--arte:url('${SEM_MOLDURA(b.capa)}')"></span><span class="nome">${b.nome}</span><span class="preco">100 DP</span></button>`).join('');
  $('reveal-back').classList.remove('show');
  $('reveal-cards').replaceChildren();
  const box = document.querySelector('.reveal');
  box.getAnimations().forEach((a) => a.cancel());
  box.style.opacity = box.style.pointerEvents = '';
};

// O [fechar] só fecha com tudo virado — a mesma pergunta do jogo (`podeFecharRevelacao`).
$('reveal-close').onclick = () => { if (!revAtual || revAtual.todasAbertas()) window.prepararLoja(); };

/** Toca no primeiro booster e abre `pacotes` (1 ou 10); `veio` é 'ur' ou 'comum'. */
window.abrirNaLoja = async ({ pacotes = 1, veio = 'ur' }) => {
  window.prepararLoja();
  const vez = geracao, diz = parent.passoPacote, b = BOOSTERS[0];
  const caixa = document.querySelector('[data-b="0"]');
  await caixa.animate([{ transform: 'scale(1)' }, { transform: 'scale(.93)' }, { transform: 'scale(1)' }], 240).finished;
  if (vez !== geracao) return;
  const de = caixa.querySelector('.capa').getBoundingClientRect();
  const cartas = sorteio(pacotes, veio === 'ur');
  const raridades = cartas.map((c) => c.raridade);
  const novas = cartas.filter((c) => c.nova).length;

  // A caixa da revelação já montada, INVISÍVEL e sem clique: as vagas saem dela.
  $('reveal-title').textContent = `${b.nome} — pacote aberto!`;
  $('reveal-sub').innerHTML = `${cartas.length} cartas${pacotes > 1 ? ` em ${pacotes} pacotes` : ''}`
    + (novas ? ` <b style="color:#ff8a7a">(${novas} nova(s))</b>` : '') + ' foram para a sua Coleção · saldo: 2.300 DP — toque para virar:';
  const box = document.querySelector('.reveal');
  const mostrar = (el, sim) => { el.style.opacity = sim ? '' : '0'; el.style.pointerEvents = sim ? '' : 'none'; };
  mostrar(box, false);
  $('reveal-back').classList.add('show');
  const pular = $('reveal-pular'), ordem = $('reveal-ordem');
  const liberar = () => { pular.hidden = true; $('reveal-again').disabled = $('reveal-again10').disabled = $('reveal-close').disabled = false; };
  $('reveal-again').textContent = 'abrir outro (100 DP)';
  $('reveal-again10').textContent = 'abrir +10 (1000 DP)';
  $('reveal-again').disabled = $('reveal-again10').disabled = $('reveal-close').disabled = true;
  pular.hidden = true;
  const virada = viradasComSom(camada, { botoes: () => rev.botoes, raridades, aoTocar: som });
  const rev = montarRevelacao($('reveal-cards'), cartas, {
    nomeDe: (id) => NOMES[id] ?? String(id),
    arte: ARTE,
    colunas: 7,
    aoAbrir: (i) => virada.aoAbrir(i),
    aoTerminar: liberar,
  });
  revAtual = rev;
  const botoes = rev.botoes;
  botoes.forEach((bt, i) => { mostrar(bt, false); marcarVersoRaro(bt, raridades[i]); });
  pular.onclick = () => virada.emLote(() => rev.revelarTudo());
  ordem.textContent = 'organizar por raridade';
  ordem.onclick = () => { virada.emLote(() => rev.ordenar(!rev.agrupadoPorRaridade())); ordem.textContent = rev.agrupadoPorRaridade() ? 'ordem do pacote' : 'organizar por raridade'; };

  await rasgarPacote(camada, {
    de, arte: SEM_MOLDURA(b.capa), nome: b.nome, pacotes, raridades,
    vagas: botoes.map((bt) => bt.getBoundingClientRect()),
    recorte: $('reveal-cards').getBoundingClientRect(),
    aoTocar: som,
    aoPasso: (k) => { if (vez !== geracao) return; diz(k); if (k === 'voam') box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, fill: 'forwards' }); },
    aoPousar: (i) => { if (vez === geracao) mostrar(botoes[i], true); },
  });
  if (vez !== geracao) return;
  box.getAnimations().forEach((a) => a.cancel());
  mostrar(box, true);
  if (!rev.todasAbertas()) pular.hidden = false;
  diz('vira');
};

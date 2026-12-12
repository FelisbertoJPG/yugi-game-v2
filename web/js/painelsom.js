/**
 * A JANELA DE SOM, no duelo e na home: ligar e desligar os efeitos e a música, os volumes, e
 * trocar as músicas do jogo pelas de quem joga (`musicapropria.js`).
 */
import { preferencias, mudarPreferencias, tocar, musica } from './sons.js';
import { TEMAS, faixasGuardadas, guardarFaixa, tirarFaixa, temDoJogo } from './musicapropria.js';

const QUANDO = { main: 'em todas as telas, fora do duelo', normal: 'toca na maior parte do duelo', perdendo: 'quando o campo do adversário pode te vencer', ganhando: 'quando o teu campo pode vencer' };

let janela = null;
export function abrirPainelDoSom() {
  janela ??= montar();
  pintar();
  janela.showModal();
}

function montar() {
  const d = document.createElement('dialog');
  d.className = 'som';
  d.setAttribute('aria-label', 'Som');
  d.innerHTML = `<h2>Som</h2>
    <div class="som-linha"><button data-liga="sons"></button><label>volume <input type="range" data-vol="volSons" min="0" max="1" step=".01" aria-label="volume dos sons"></label></div>
    <div class="som-linha"><button data-liga="musica"></button><label>volume <input type="range" data-vol="volMusica" min="0" max="1" step=".01" aria-label="volume da música"></label></div>
    <h3>As tuas músicas</h3>
    <p>Para ouvir uma música sua, escolha o arquivo. Ele fica só neste aparelho.</p>
    <div class="som-faixas">${Object.entries(TEMAS).map(([t, n]) => `<div class="som-faixa"><div><b>${n}</b><small>${QUANDO[t]}</small><span data-nome="${t}"></span></div>
      <label class="som-arq">escolher<input type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav" data-tema="${t}"></label><button data-tira="${t}" aria-label="tirar a música ${n}">tirar</button></div>`).join('')}</div>
    <p class="som-aviso" role="status"></p>
    <button class="som-fechar">Fechar</button>`;
  const aviso = (t) => { d.querySelector('.som-aviso').textContent = t; };
  d.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (e.target === d || b?.classList.contains('som-fechar')) return d.close();
    if (b?.dataset.liga) { mudarPreferencias({ [b.dataset.liga]: !preferencias()[b.dataset.liga] }); pintar(); }
    if (b?.dataset.tira) { await tirarFaixa(b.dataset.tira).catch(() => {}); musica.para(0.4); musica.retoma(); aviso(''); pintar(); }
  });
  d.addEventListener('input', (e) => { const k = e.target.dataset.vol; if (k) mudarPreferencias({ [k]: Number(e.target.value) }); });
  d.addEventListener('change', async (e) => {
    const { vol, tema } = e.target.dataset;
    if (vol === 'volSons') tocar('invocacao-mesa');
    const arquivo = tema && e.target.files?.[0];
    if (!arquivo) return;
    aviso('Preparando a música…');
    try {
      await new Promise((r) => setTimeout(r, 30));   // deixa o aviso aparecer antes da conta
      await guardarFaixa(tema, arquivo);
      aviso(`Pronto: ${TEMAS[tema]} é "${arquivo.name}".`);
      musica.para(0.4); musica.retoma();
    } catch (erro) { aviso(erro?.message || 'Não consegui guardar esta música.'); }
    e.target.value = '';
    pintar();
  });
  document.body.append(d);
  return d;
}

async function pintar() {
  const p = preferencias();
  for (const [k, n] of [['sons', 'Sons'], ['musica', 'Música']]) {
    const b = janela.querySelector(`[data-liga="${k}"]`);
    b.textContent = `${n}: ${p[k] ? 'ligado' : 'desligado'}`.replace('Música: ligado', 'Música: ligada').replace('Música: desligado', 'Música: desligada')
      .replace('Sons: ligado', 'Sons: ligados').replace('Sons: desligado', 'Sons: desligados');
    b.setAttribute('aria-pressed', p[k]);
  }
  for (const k of ['volSons', 'volMusica']) janela.querySelector(`[data-vol="${k}"]`).value = p[k];
  const nomes = await faixasGuardadas();
  for (const t of Object.keys(TEMAS)) {
    janela.querySelector(`[data-tira="${t}"]`).disabled = !nomes[t];
    const generica = t !== 'main' && t !== 'normal' && (nomes.normal || await temDoJogo('normal'));
    janela.querySelector(`[data-nome="${t}"]`).textContent = nomes[t] ?? (await temDoJogo(t) ? 'a do jogo' : generica ? 'nenhuma, toca a genérica' : 'nenhuma');
  }
}

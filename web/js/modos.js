/**
 * **JOGAR** (`modos.html`, 19/12/2026) — os eventos e as trilhas de duelo numa tela só.
 *
 * A home tinha duas portas para "quero jogar", a faixa do evento e o [Duelar]. Viraram
 * um botão, e a escolha passou para cá. A faixa do evento está escrita no HTML: ela abre
 * na hora, mesmo com o banco lento. As trilhas são as campanhas que o ADMIN montou, as
 * mesmas e na mesma ordem da Trilha de Duelos (`trilhas`, em `trilhaordem.js`).
 *
 * A placa mostra só o PRÓXIMO adversário, que já está liberado. Quem vem depois dele é
 * surpresa aqui também, como o cadeado da Trilha.
 */
import { npcsDoJogo, hydrateCustomNpcs, loadNpcDecks, getNpcActiveDeck } from './npcs.js';
import { npcsVencidos } from './wallet.js';
import { pullFile } from './projectstore.js';
import { trilhas, resumoDaTrilha } from './trilhaordem.js';
import { registrarCartasDoBuilder } from './cartasdobuilder.js';
import { requireLogin } from './auth.js';

const $ = (id) => document.getElementById(id);
// A carta do Card Builder não está no ygoprodeck: a arte dela vem do banco.
const ID_MIN_DO_BUILDER = 950000000;
const customArt = new Map();
const ARTE = (id) => customArt.get(Number(id)) ?? `https://images.ygoprodeck.com/images/cards_cropped/${id}.jpg`;

function capaDe(npc) {
  const deck = npc && getNpcActiveDeck(npc.id);
  return deck?.coverId ?? deck?.signatureId ?? npc?.signatureId ?? null;
}

/** Uma placa. Nome de campanha e de adversário é texto do admin: só por `textContent`. */
function placa({ nome, lista }, vencidos) {
  const { feitos, total, proximo } = resumoDaTrilha(lista, vencidos);
  const a = document.createElement('a');
  a.className = 'placa';
  a.href = `trilha.html?campanha=${encodeURIComponent(nome)}`;
  a.innerHTML = '<span class="arte"></span><span class="txt"><span class="nome"></span><span class="conta"></span>'
    + '<span class="proximo"></span></span><span class="barra"></span>';
  a.querySelector('.nome').textContent = nome;
  a.querySelector('.conta').textContent = `${feitos} de ${total} vencidos`;
  a.querySelector('.proximo').textContent = proximo ? `Próximo: ${proximo.name}` : 'Trilha completa';
  const capa = capaDe(proximo ?? lista[lista.length - 1]);
  if (capa) a.querySelector('.arte').style.setProperty('--arte', `url("${ARTE(capa)}")`);
  a.querySelector('.barra').style.setProperty('--feito', `${Math.round((feitos / total) * 100)}%`);
  return a;
}

function recado(texto, comBotao) {
  const d = document.createElement('div');
  d.className = 'recado';
  d.textContent = texto;
  if (comBotao) {
    const b = document.createElement('button');
    b.textContent = 'tentar de novo';
    b.onclick = carregar;
    d.append(b);
  }
  $('trilhas').replaceChildren(d);
}

async function carregar() {
  recado('carregando as trilhas…');
  try {
    await hydrateCustomNpcs();
    const [, vencidos, ordem] = await Promise.all([loadNpcDecks(), npcsVencidos(), pullFile('npc-trilha')]);
    const todas = trilhas(npcsDoJogo(), ordem);
    if (!todas.length) return recado('Nenhuma trilha por enquanto.');
    if (npcsDoJogo().some((n) => Number(capaDe(n)) >= ID_MIN_DO_BUILDER)) {
      // sem a arte do Card Builder a placa fica sem figura, e continua abrindo
      await registrarCartasDoBuilder(null, { arte: customArt }).catch(() => {});
    }
    $('trilhas').replaceChildren(...todas.map((tr) => placa(tr, vencidos)));
  } catch (e) {
    console.error('[jogar] as trilhas não carregaram', e);
    recado('Não consegui carregar as trilhas. Confira a conexão.', true);
  }
}

$('btn-voltar').onclick = () => { location.href = 'index.html'; };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('btn-voltar').click(); });

if (!(await requireLogin())) throw new Error('redirecionando para login');
await carregar();

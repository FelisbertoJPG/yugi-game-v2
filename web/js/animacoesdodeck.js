/**
 * AS ANIMAÇÕES DESTE DECK, no Deck Builder: como ele invoca e como as cartas do
 * adversário são destruídas. Tocar num quadro mostra a animação; [usar] a põe no
 * deck. As que a conta não tem aparecem com o preço e o caminho da Loja.
 */
import { ANIMACOES, TITULO, itemDa, padrao } from './efeitosduelo.js';
import { montarPrevia } from './previaefeito.js';
import { meusItens } from './itens.js';
import { ligarSom } from './sons.js';

const QUE = { invocacao: 'quando você põe um monstro em campo', destruicao: 'quando uma carta do adversário é destruída' };

/**
 * Abre a janela. `deck` é alterado na hora, e `aoMudar` avisa a tela (que marca o
 * deck como não salvo). `livre` é o deck de NPC: nele vale qualquer uma.
 */
export async function abrirAnimacoesDoDeck(deck, { aoMudar = () => {}, livre = false } = {}) {
  ligarSom();
  const d = document.createElement('dialog');
  d.className = 'animacoes';
  d.setAttribute('aria-label', 'Animações deste deck');
  d.innerHTML = '<h2>Animações deste deck</h2><div class="an-corpo">carregando…</div><button class="an-fechar">Fechar</button>';
  d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('.an-fechar')) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();

  const itens = new Map((livre ? [] : await meusItens()).map((i) => [i.id, i]));
  const corpo = d.querySelector('.an-corpo');
  corpo.textContent = '';
  for (const [tipo, lista] of Object.entries(ANIMACOES)) {
    const s = document.createElement('section');
    s.innerHTML = `<h3>${TITULO[tipo]}</h3><p>${QUE[tipo]}</p><div class="an-grade"></div>`;
    const pintar = [];
    for (const a of lista) {
      const item = itens.get(itemDa(tipo, a.id)), minha = livre || a.id === padrao(tipo) || !!item?.tenho;
      const c = document.createElement('div');
      c.className = 'an-opcao';
      c.innerHTML = `<button class="an-ver" aria-label="ver ${a.nome}"></button><b>${a.nome}</b>`
        + (minha ? '<button class="an-usar"></button>' : `<a href="loja.html?secao=animacoes">${item ? `${item.preco} DP na Loja` : 'na Loja'}</a>`);
      const toca = montarPrevia(c.querySelector('.an-ver'), tipo, a.id);
      c.querySelector('.an-ver').onclick = () => toca();
      const usar = c.querySelector('.an-usar');
      pintar.push(() => {
        const emUso = (deck[tipo] ?? padrao(tipo)) === a.id;
        c.classList.toggle('em-uso', emUso);
        if (usar) { usar.textContent = emUso ? 'em uso' : 'usar'; usar.setAttribute('aria-pressed', emUso); }
      });
      if (usar) usar.onclick = () => {
        deck[tipo] = a.id === padrao(tipo) ? null : a.id;
        pintar.forEach((f) => f());
        aoMudar();
        toca();
      };
      s.querySelector('.an-grade').append(c);
    }
    pintar.forEach((f) => f());
    corpo.append(s);
  }
}

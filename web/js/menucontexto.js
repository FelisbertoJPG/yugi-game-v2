/**
 * O MENU DO CANTO da home no celular (16/12/2026) — a demo aprovada em
 * `tools/prototipo-pvp.html`. Pedido do dono: "precisa ter um menu de contexto
 * pra por exemplo, desligar a música e som, e no meu caso eu poder ir pro painel
 * de admin".
 *
 * Ele toma o lugar dos links soltos do pé da home (`.topline`: som e música, sair,
 * Área de Teste), que no celular ficavam espremidos no fim da rolagem. No PC a
 * `.topline` continua: a janela é larga e os links cabem.
 *
 *   - Música e Efeitos ligam e desligam NA HORA, pela mesma preferência da janela
 *     de som (`sons.js`). Volume e as músicas próprias continuam lá, em
 *     "Volume e músicas…".
 *   - "Painel de admin" só existe para admin. É só a porta: a fechadura é a RLS e
 *     o `requireAdmin()` de cada página da Área de Teste.
 */
import { preferencias, mudarPreferencias } from './sons.js';

/**
 * @param {object} op
 * @param {HTMLButtonElement} op.botao    o botão do canto que abre o menu
 * @param {() => void} op.abrirSom        a janela de som completa
 * @param {() => void} op.irAoAdmin
 * @param {() => void} op.sair
 * @returns {{ mostrarAdmin(sim: boolean): void }}
 */
export function montarMenuDoCanto({ botao, abrirSom, irAoAdmin, sair }) {
  const menu = document.createElement('div');
  menu.className = 'mc-menu';
  menu.id = 'menu-do-canto';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `
    <button role="menuitemcheckbox" data-pref="musica"><span>Música<small>a trilha das telas</small></span><i class="mc-chave"></i></button>
    <button role="menuitemcheckbox" data-pref="sons"><span>Efeitos sonoros<small>cartas, botões e duelo</small></span><i class="mc-chave"></i></button>
    <button role="menuitem" data-acao="som"><span>Volume e músicas…<small>o volume de cada um e as suas músicas</small></span></button>
    <hr>
    <button role="menuitem" data-acao="admin" hidden><span>Painel de admin</span></button>
    <button role="menuitem" data-acao="sair" class="mc-sair"><span>Sair da conta</span></button>`;
  document.body.append(menu);
  botao.setAttribute('aria-haspopup', 'menu');
  botao.setAttribute('aria-expanded', 'false');
  botao.setAttribute('aria-controls', menu.id);

  function pintar() {
    const p = preferencias();
    for (const b of menu.querySelectorAll('[data-pref]')) b.setAttribute('aria-checked', String(!!p[b.dataset.pref]));
  }
  function abrir() { pintar(); menu.hidden = false; botao.setAttribute('aria-expanded', 'true'); }
  function fechar() { menu.hidden = true; botao.setAttribute('aria-expanded', 'false'); }

  botao.addEventListener('click', (e) => { e.stopPropagation(); if (menu.hidden) abrir(); else fechar(); });
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.pref) { mudarPreferencias({ [b.dataset.pref]: !preferencias()[b.dataset.pref] }); pintar(); return; }
    fechar();
    if (b.dataset.acao === 'som') abrirSom();
    else if (b.dataset.acao === 'admin') irAoAdmin();
    else if (b.dataset.acao === 'sair') sair();
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target)) fechar(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { fechar(); botao.focus(); } });

  return { mostrarAdmin(sim) { menu.querySelector('[data-acao="admin"]').hidden = !sim; } };
}

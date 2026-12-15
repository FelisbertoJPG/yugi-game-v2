/**
 * **O ÍCONE DO ATALHO NO IPHONE.**
 *
 * O ícone da Tela de Início é guardado quando o atalho é CRIADO, e o iPhone nunca
 * o atualiza: página nenhuma consegue trocá-lo (no Android, o Chrome lê o
 * `manifest.json` de novo e troca sozinho, foi o que aconteceu em 15/12/2026).
 * Então, quando o ícone do jogo muda, quem abre pelo atalho de um iPhone recebe UMA
 * vez o aviso com o passo a passo: apagar o atalho e adicionar de novo, com o
 * endereço pronto para copiar.
 *
 * Trocou o ícone de novo (`tools/gerar-icone.mjs` + o `?v=N` dos endereços)? Suba
 * `ICONE_VERSAO` para o mesmo N, e o aviso volta a aparecer uma vez.
 *
 * Quem vê o aviso e quem já viu fica no `localStorage` deste aparelho: é só um
 * recado, não uma regra.
 */
import { aparelho } from './telacheia.js';

export const ICONE_VERSAO = 2;
const CHAVE = 'atalho:icone-visto';

/** iPhone ou iPad (o iPad novo se diz "Macintosh", mas tem toque). */
export const ehAparelhoApple = (nav = globalThis.navigator) =>
  /iPhone|iPad|iPod/.test(nav?.userAgent ?? '') || (nav?.platform === 'MacIntel' && (nav?.maxTouchPoints ?? 0) > 1);

/** Mostrar o aviso? Só na URL, aberto pelo atalho, num iPhone, e uma vez por versão do ícone. */
export function deveAvisar({ web, instalado, apple, visto }) {
  return !!(web && instalado && apple && !(Number(visto) >= ICONE_VERSAO));
}

let estiloPosto = false;
function porEstilo() {
  if (estiloPosto) return;
  estiloPosto = true;
  const s = document.createElement('style');
  s.textContent = `
.aviso-atalho { position: fixed; inset: 0; z-index: 200; display: grid; place-items: center; padding: 18px; background: #0c0d0fe0; }
.aviso-atalho .caixa { width: min(380px, 100%); padding: 20px 18px 16px; background: linear-gradient(#2a2e33, #1c1f22); color: #ece7db; border-top: 3px solid #e8472f;
  font: 500 15px/1.4 "Barlow", sans-serif; clip-path: polygon(11px 0, 100% 0, 100% calc(100% - 11px), calc(100% - 11px) 100%, 0 100%, 0 11px); }
.aviso-atalho .topo { display: flex; gap: 14px; align-items: center; }
.aviso-atalho .topo img { flex: none; width: 54px; height: 54px; }
.aviso-atalho h2 { margin: 0; font: 700 28px/1 "Saira Extra Condensed", "Arial Narrow", sans-serif; }
.aviso-atalho ol { margin: 14px 0 0; padding-left: 20px; color: #c9ccce; }
.aviso-atalho li + li { margin-top: 6px; }
.aviso-atalho b { color: #ece7db; }
.aviso-atalho .botoes { display: flex; gap: 8px; margin-top: 16px; }
.aviso-atalho button { flex: 1; min-height: 44px; padding: 8px 10px; border: 0; background: #3a3f45; color: #ece7db; font: 600 15px "Barlow", sans-serif; cursor: pointer;
  clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px); }
.aviso-atalho button.primario { background: #ece7db; color: #0c0d0f; }`;
  document.head.append(s);
}

/** Chame no boot da home: o atalho do iPhone abre o jogo por ela (`start_url`). */
export function avisarIconeNovo(w = globalThis) {
  let visto = null;
  try { visto = w.localStorage.getItem(CHAVE); } catch { return; }
  const a = aparelho(w);
  if (!deveAvisar({ web: a.web, instalado: a.instalado, apple: ehAparelhoApple(w.navigator), visto })) return;
  porEstilo();
  const endereco = new URL('index.html', w.location.href).href;
  const el = document.createElement('div');
  el.className = 'aviso-atalho';
  el.setAttribute('role', 'dialog');
  el.innerHTML = `<div class="caixa">
      <div class="topo"><img src="img/icone-192.png?v=${ICONE_VERSAO}" alt=""><h2>O ícone do jogo mudou</h2></div>
      <p style="margin:12px 0 0">Se o atalho na sua Tela de Início ainda mostra o ícone antigo, é o iPhone: ele não troca o ícone de um atalho sozinho. Para ver o novo:</p>
      <ol>
        <li>Segure o ícone do jogo na Tela de Início e toque em <b>Remover</b>.</li>
        <li>Abra o jogo no <b>Safari</b> (o endereço está no botão abaixo).</li>
        <li>Toque em <b>Compartilhar</b> (o quadrado com a seta) e em <b>Adicionar à Tela de Início</b>.</li>
      </ol>
      <div class="botoes"><button data-a="copiar">Copiar o endereço</button><button class="primario" data-a="ok">Entendi</button></div>
    </div>`;
  el.querySelector('[data-a=copiar]').onclick = async (e) => {
    const b = e.currentTarget;
    try { await w.navigator.clipboard.writeText(endereco); b.textContent = 'Copiado'; }
    catch { b.textContent = endereco; }
  };
  el.querySelector('[data-a=ok]').onclick = () => {
    try { w.localStorage.setItem(CHAVE, String(ICONE_VERSAO)); } catch { /* sem armazenamento: aparece de novo, e tudo bem */ }
    el.remove();
  };
  document.body.append(el);
}

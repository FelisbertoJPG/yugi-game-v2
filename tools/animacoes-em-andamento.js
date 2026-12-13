/**
 * AS ANIMAÇÕES EM ANDAMENTO — propostas que ainda NÃO estão no jogo (13/12/2026).
 *
 * Moram em `tools/`, e não em `web/js/`, de propósito: nada daqui viaja no
 * Release. A bancada (`node tools/bancada-animacoes.mjs` → `animacoes.html`)
 * mostra estas propostas na parte "Em andamento", em cima das aprovadas.
 *
 * Mesmo contrato de `web/js/efeitostela.js`: cada uma recebe a CAMADA onde
 * desenhar, retângulos em pixels dessa camada e `aoTocar`, e não sabe de duelo
 * nem de som. Por isso, aprovada, ela MUDA de casa sem ser reescrita: a função
 * vai para `efeitostela.js`, o CSS de `ESTILO` vai para `css/efeitos.css`, e a
 * cena dela na bancada continua de pé, agora na parte "Aprovado".
 *
 * O que falta para cada uma ir ao jogo está escrito na página, no quadro dela.
 * É lá que se decide, e duas listas divergiriam.
 */

const acaso = (a, b) => a + Math.random() * (b - a);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const anda =(el, quadros, o) => el.animate(quadros, { fill: 'both', easing: 'ease-out', ...(typeof o === 'number' ? { duration: o } : o) }).finished.catch(() => {});
const quieto = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const noLugar = (r) => `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;`;
// Nenhuma proposta em andamento agora. A última, as Espadas da Luz Reveladora,
// foi aprovada em 13/12/2026 e mora em `web/js/efeitostela.js` (`espadasDaLuz`).
// Proposta nova entra aqui com `export`, e o nome dela em `EM_ANDAMENTO`, no
// `tools/bancada-animacoes.mjs`.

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
 * vai para `efeitostela.js`, o CSS dela vai para `css/efeitos.css`, e a cena
 * dela na bancada continua de pé, agora na parte "Aprovado".
 *
 * O que falta para cada uma ir ao jogo está escrito na página, no quadro dela.
 * É lá que se decide, e duas listas divergiriam.
 */

// Nada em andamento agora. O pacote abrindo e o drop chegando foram aprovados em
// 14/12/2026 e moram em `web/js/efeitostela.js` (`rasgarPacote`, `chegarDrop`,
// `anunciarRaridade`, `marcarVersoRaro`, `viradasComSom`). As variantes que o
// dono NÃO escolheu ("estoura em luz" no pacote, "cai do alto" no drop) não
// foram para o jogo nem para o repositório. Proposta nova entra aqui, com o
// import do que precisar de lá.
export {};

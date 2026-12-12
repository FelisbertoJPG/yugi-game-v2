/**
 * A MÚSICA DAS TELAS (12/12/2026) — a `main`, em loop em tudo que não é duelo.
 *
 * O pedido: *"ela só para se for começar outra soundtrack, tipo entrar em batalha;
 * fora isso ela fica no loop nas telas"*. Só que o jogo é uma página por tela, e
 * trocar de página cala o som. Então cada tela, ao sair, guarda em que segundo a
 * música estava, e a próxima continua dali: há uma pausa curta, e não um recomeço.
 * O duelo não chama isto (a música é a da situação), e ao voltar dele a `main`
 * segue de onde parou.
 */
import { ligarSom, musica } from './sons.js';
import { faixaPronta } from './musicapropria.js';

export function ligarMusicaDasTelas() {
  musica.faixaDe = faixaPronta;
  ligarSom();
  addEventListener('pagehide', () => musica.guardaLugar());
  musica.toca('main');
}

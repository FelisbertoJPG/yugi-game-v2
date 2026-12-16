/**
 * Multiplayer — amigos, salas por convite e desafio de 1 clique.
 *
 * Camada fina por cima das funções do Supabase (migrations 0009–0012). Nada de
 * regra mora aqui: quem decide se você pode desafiar, se o deck é legal e quem
 * pode aceitar é o banco. Este arquivo só chama e traduz o erro para português.
 *
 * É deliberado: o cliente é a parte que o jogador controla. Toda checagem que
 * vive só aqui é uma checagem que não existe.
 */
import { req, sessao, contaAtual } from './supabase.js';
import { ehWeb } from './hospedagem.js';

/** Chama uma função do banco. Devolve `{ok, dados, erro}`. */
async function rpc(nome, args = {}) {
  const r = await req(`rpc/${nome}`, { method: 'POST', body: args });
  if (r.ok) return { ok: true, dados: r.dados, erro: null };

  // O PostgREST devolve a mensagem do `raise exception` em `message`. Ela foi
  // escrita para ser lida por gente ("voce so pode desafiar quem esta na sua
  // lista de amigos"), então repassar é melhor que inventar um texto genérico.
  return { ok: false, dados: null, erro: r.error || 'nao consegui falar com o servidor' };
}

export const logado = () => !!sessao();

// ------------------------------------------------------------------ perfil

/**
 * Seu nome, sua etiqueta (o `[22502]` que os outros usam para te achar), o
 * ícone escolhido e se você é admin.
 *
 * O `admin` vem junto porque a home precisa dele para decidir se mostra o botão
 * da Área de Teste, e pedi-lo numa segunda consulta seria a mesma linha da
 * mesma tabela, duas vezes, no mesmo boot.
 *
 * **Filtra pelo SEU id, e isso não é redundância.** A policy de `perfis` é
 * `id = auth.uid() OR eh_admin()`: para uma conta comum o `select` já devolve
 * uma linha só, mas para um ADMIN devolve a tabela inteira — e o `limit=1` que
 * havia aqui pegava a primeira linha que o Postgres entregasse, que é o perfil
 * de OUTRA PESSOA.
 *
 * O sintoma foi exatamente esse: o admin abria a home e via o nome e a etiqueta
 * de outro jogador no próprio cartão, com o DP e a lista de amigos certos ao
 * lado. Nada acusava — a consulta respondia 200 com um perfil legítimo. Pior no
 * Multiplayer, onde é essa etiqueta que ele copia e manda para alguém adicionar.
 */
export async function meuPerfil() {
  const conta = await contaAtual();
  if (!conta?.id) return null;
  const r = await req(`perfis?select=usuario,etiqueta,icone_id,admin&id=eq.${encodeURIComponent(conta.id)}`);
  return r.ok && r.dados?.[0] ? r.dados[0] : null;
}

// ------------------------------------------------------------------ amigos

/** Procura por etiqueta exata (só números) ou por começo do nome. */
export async function buscar(termo) {
  const t = String(termo ?? '').trim();
  if (t.length < 2) return { ok: true, dados: [], erro: null };
  return rpc('buscar_jogador', { p_termo: t });
}

export const pedirAmizade = (etiqueta) => rpc('pedir_amizade', { p_etiqueta: Number(etiqueta) });
export const responderAmizade = (de, aceita) => rpc('responder_amizade', { p_de: de, p_aceita: !!aceita });
export const removerAmigo = (id) => rpc('remover_amigo', { p_amigo: id });

/**
 * A lista da tela. Cada item traz `direcao`, que decide os botões:
 *   'amigo'    → desafiar / remover
 *   'recebido' → aceitar / recusar
 *   'enviado'  → aguardando
 */
export const amigos = () => rpc('meus_amigos');

// ------------------------------------------------------------------- decks

/** Só os nomes — é o que o seletor precisa. */
export async function meusDecks() {
  const r = await req('decks_jogador?select=nome&order=nome');
  return r.ok && Array.isArray(r.dados) ? r.dados.map((d) => d.nome) : [];
}

// ---------------------------------------------------------------- desafios

export const desafiar = (amigoId, deck) => rpc('desafiar_amigo', { p_amigo: amigoId, p_deck: deck });

/**
 * O painel DUELISTAS da home (migration 0076). Uma PÁGINA por vez: quem filtra,
 * busca, ordena e conta é o banco, e o navegador nunca recebe a lista inteira —
 * pedido do dono, para a home não carregar 2 mil jogadores.
 *
 * `filtro`: 'livre' | 'duelo' | 'todos' (quem está online) ou 'amigos'.
 * Devolve `{ itens, total, online, livres, em_duelo, amigos, amigos_no_jogo }`.
 */
export const duelistasOnline = ({ filtro = 'livre', busca = null, limite = 5, offset = 0 } = {}) =>
  rpc('duelistas_online', { p_filtro: filtro, p_busca: busca || null, p_limite: limite, p_offset: offset });

/** O [Desafiar] da ficha: qualquer um que esteja online e fora de duelo (0076). */
/**
 * Desafia um jogador. O MODO da partida sai de onde quem desafia está
 * (migration 0077): na URL é 'arena' (o motor é do servidor); no Game Local é
 * 'ponte' (o motor roda no .exe de quem desafiou). Quem aceita precisa estar no
 * mesmo lugar — o convite avisa (`modoDaPartida`).
 */
export const desafiarJogador = (alvoId, deck) =>
  rpc('desafiar_jogador', { p_alvo: alvoId, p_deck: deck, p_modo: ehWeb() ? 'arena' : 'ponte' });

/**
 * Como está UMA partida — é o que quem desafiou consulta enquanto espera:
 * `em_andamento` = aceitou, `abandonada` = recusou (ou o desafio foi trocado).
 * A policy de `partidas` deixa cada um ler as próprias.
 */
export async function estadoDaPartida(partida) {
  const r = await req(`partidas?select=estado&id=eq.${encodeURIComponent(partida)}`);
  return r.ok && r.dados?.[0] ? r.dados[0].estado : null;
}
/**
 * O modo de UMA partida ('arena' | 'ponte'), para o convite saber se dá para
 * aceitar daqui. A RLS de `partidas` deixa o convidado ler a linha. `null`
 * quando não deu para ler — o convite então deixa tentar, e quem recusa é a
 * tela do duelo, com a frase certa.
 */
export async function modoDaPartida(partida) {
  const r = await req(`partidas?select=modo&id=eq.${encodeURIComponent(partida)}`);
  return r.ok && r.dados?.[0] ? r.dados[0].modo : null;
}
export const meusDesafios = () => rpc('meus_desafios');
export const aceitarDesafio = (partida, deck) => rpc('aceitar_desafio', { p_partida: partida, p_deck: deck });
export const recusarDesafio = (partida) => rpc('recusar_desafio', { p_partida: partida });

// ------------------------------------------------------------ sala por link

export const criarSala = (deck) => rpc('criar_sala', { p_deck: deck });
export const entrarNaSala = (convite, deck) => rpc('entrar_na_sala', { p_convite: convite, p_deck: deck });
export const espiarSala = (convite) => rpc('espiar_sala', { p_convite: convite });

/** A partida que já está de pé (aguardando ou rolando), se houver. */
export async function minhaPartida() {
  await recolherParadas();
  const r = await req(
    'partidas?select=id,estado,modo,convite,jogador_a,jogador_b,convidado,criado_em' +
    '&estado=in.(aguardando,em_andamento)&order=criado_em.desc&limit=1');
  return r.ok && r.dados?.[0] ? r.dados[0] : null;
}

export const abandonar = (partida) => rpc('abandonar_partida', { p_partida: partida });

/**
 * Encerra a partida. Sem `vencedor` = eu desisti, e o outro ganha.
 * Funciona com o duelo EM ANDAMENTO — o `abandonar_partida` só cobre a sala que
 * ainda não formou.
 *
 * É também o que AVISA o outro lado: desde a 0056 o servidor escreve um lance
 * de 'fim' na caixa do adversário. Antes disso, quem desistia sumia sem deixar
 * recado e o outro ficava com o tabuleiro aberto para sempre.
 *
 * O `p_empate` só é MANDADO quando é empate, de propósito: um servidor que
 * ainda não tenha a 0056 não conhece esse argumento e recusaria a chamada — do
 * jeito que está, só o empate (que lá já era gravado errado) deixa de funcionar,
 * e a desistência continua saindo.
 */
export const encerrar = (partida, vencedor = null, empate = false) =>
  rpc('encerrar_partida', empate
    ? { p_partida: partida, p_vencedor: null, p_empate: true }
    : { p_partida: partida, p_vencedor: vencedor });

/**
 * **Fecha as partidas PARADAS** (migration 0078) — de qualquer conta, mas só as
 * que a regra do banco prova mortas: duelo sem sinal de vida (3 min na arena, 5
 * na ponte), convite vencido, sala por link de quem saiu do jogo. Nunca escolhe
 * vencedor.
 *
 * Substituiu o "estou preso" (`sair_de_tudo`), que encerrava TUDO, vivo ou
 * morto, num botão: a partida travada deixou de ser problema de quem joga. As
 * portas de entrada do banco já chamam isto sozinhas; a tela chama antes de LER
 * a própria partida, para não oferecer "voltar para o duelo" de um duelo morto.
 * Falhar (banco sem a 0078, sem rede) não impede nada: é só não varrer agora.
 */
export async function recolherParadas() {
  try { await rpc('recolher_partidas_paradas'); } catch { /* fica para a próxima */ }
}

// ------------------------------------------------------------------ avisos

/**
 * Fica de olho nos desafios que chegam.
 *
 * É PESQUISA REPETIDA, não tempo real. O Supabase tem Realtime e a tabela
 * `partidas` já está publicada nele, mas o Realtime fala o protocolo de canais
 * do Phoenix sobre WebSocket — e este front tem ZERO dependências de propósito,
 * então usá-lo significaria escrever um cliente de canal à mão.
 *
 * Para "seu amigo te chamou", cinco segundos de atraso não mudam nada, e uma
 * consulta que falha simplesmente não acha nada — não derruba a tela. Trocar por
 * Realtime depois é mexer só nesta função.
 *
 * @returns {() => void} chame para parar de vigiar.
 */
export function vigiarDesafios(aoReceber, intervaloMs = 5000) {
  let vivo = true;
  let ultimos = '';

  async function olhar() {
    if (!vivo || !logado()) return;
    const r = await meusDesafios();
    if (!vivo || !r.ok) return;

    const lista = r.dados ?? [];
    // Só avisa quando MUDA: sem isto a tela se redesenharia a cada 5s, perdendo
    // o texto que o jogador está digitando na busca.
    const carimbo = lista.map((d) => d.partida).join(',');
    if (carimbo !== ultimos) { ultimos = carimbo; aoReceber(lista); }
  }

  olhar();
  const t = setInterval(olhar, intervaloMs);
  return () => { vivo = false; clearInterval(t); };
}

/** `[22502] Fulano` — o formato que aparece na tela inteira. */
export const rotulo = (p) => (p ? `[${p.etiqueta}] ${p.usuario}` : '—');

/**
 * **Cards sugeridos** — o que levar para vencer cada deck de NPC.
 *
 * O pedido (19/12/2026): *"o Bakura de Destiny Board pode perder pro Remove
 * Trap que é uma carta Rara fácil de pegar e pode usar 3, então algo como
 * 'Cards Sugeridos - x3 Remove Trap' com uma breve descrição do porquê e que
 * cards similares podem ser bons"*.
 *
 * O que mora AQUI é só a curadoria: a carta, quantas, o porquê e as parecidas.
 * Raridade, limite de cópias, onde pegar e quantas a conta já tem saem dos
 * dados vivos (`montarSugestoes`), porque mudam sozinhos: escritos à mão, a
 * tela mandaria procurar num booster de onde a carta já saiu. Carta que o jogo
 * não entrega mais some da lista em vez de virar conselho impossível.
 *
 * Três regras para escrever uma sugestão nova:
 *   • o efeito se confere no Lua da carta, e não de memória;
 *   • nada de contar cópias do deck do NPC ("ele usa 3"): o dono edita os decks;
 *   • a chave é o `#name` do deck, sem acento nem maiúscula (`chaveDoDeck`).
 *     Deck sem entrada aqui simplesmente não mostra o bloco.
 *
 * **Desde 21/12/2026 o admin edita as dicas** no NPC Builder (botão [dicas],
 * `editorsugestoes.js`), e elas são gravadas no registro do NPC
 * (`conteudo/npcs`, campo `sugestoes`, na mesma forma de `SUGESTOES[npc]`).
 * O NPC que TEM o campo usa só ele, mesmo vazio (`{}` é "nenhuma dica", e vale);
 * o que não tem cai na curadoria abaixo, que virou o ponto de partida do editor.
 *
 * Sem import nenhum de propósito: é dado e função pura, testável em Node.
 */

const c = (id, porque) => ({ id, porque });
const sug = (copias, id, porque, parecidas = []) => ({ id, copias, porque, parecidas });

// As que se repetem, com a frase genérica de cada uma.
const JUTTE = c(60410769, 'Faz o mesmo uma vez por turno, sem gastar carta.');
const AD_CHANGER = c(96146814, 'Do cemitério, muda a posição de um monstro.');
const DUST_TORNADO = c(60082869, 'Destrói qualquer Magia ou Armadilha, até no turno dele.');
const STAMPING = c(81385346, 'Com um Dragão em campo, destrói e ainda tira 500 de vida.');
const HANNIBAL = c(5640330, 'Um monstro que, ao entrar, pode destruir uma Armadilha virada para cima.');
const LEAGUE = c(73872164, 'Descarte uma Magia e destrua um monstro virado para cima.');
const SNAKE_FANG = c(596051, 'Tira 500 da DEF de um monstro até o fim do turno.');

/** `{ npc: { 'nome do deck': [sugestão, …] } }` */
export const SUGESTOES = {
  wevil: {
    'Conheça meus Insetos': [
      sug(3, 63102017,
        'Com a Cocoon of Evolution, a Petit Moth fica com 2000 de DEF e 0 de ATK enquanto a Great Moth não nasce. Vire ela para Ataque e bata: o dano entra inteiro.',
        [c(42578427, 'Destrói a Petit Moth assim que ela entra em campo.'), AD_CHANGER]),
      sug(2, 19159413,
        'Os Insetos dele são fracos sem equipamento. Insect Armor with Laser Cannon dá 700 de ATK e Laser Cannon Armor dá 300: destrua a Magia e o monstro volta ao normal.',
        [DUST_TORNADO, STAMPING]),
    ],
    'Fúria dos Insetos': [
      sug(1, 23615409,
        'Os monstros deste deck são Insetos. Com a Insect Barrier em campo, nenhum deles pode atacar, nem a Perfectly Ultimate Great Moth.',
        [c(94716515, 'Destrói todos os Insetos em campo de uma vez.')]),
      sug(3, 63102017,
        'A Petit Moth com a Cocoon of Evolution tem 2000 de DEF e 0 de ATK. Vire para Ataque e derrube antes de a Great Moth nascer.',
        [c(42578427, 'Destrói a Petit Moth assim que ela entra em campo.'), AD_CHANGER]),
    ],
  },

  // 21/12/2026: os dois decks (o fácil libera o difícil) e só carta que dá para pegar
  // nesse ponto da trilha (Starter Deck, Power of Normal, drops). As mesmas estão
  // publicadas no registro do NPC; estas são o ponto de partida e a rede de segurança.
  rex_raptor: {
    'Conheça meus Dinossauros': [
      sug(3, 25880422,
        'Os dinossauros dele atacam bem e defendem mal: a Uraby tem 1500 de ATK e só 800 de DEF. Coloque em Defesa e quase qualquer monstro seu passa por cima.',
        [SNAKE_FANG]),
      sug(2, 19159413,
        'A Raise Body Heat dá 300 de ATK e de DEF a um dinossauro dele enquanto está equipada. Destrua a Magia e ele volta ao normal.',
        []),
    ],
    'Rugido Ancestral': [
      sug(3, 51482758,
        'Fossil Excavation, Birthright e Soul Resurrection trazem dinossauros de volta do cemitério e ficam em campo como Armadilhas viradas para cima. Destrua a Armadilha e o monstro que voltou é destruído junto.',
        []),
      sug(3, 25880422,
        'O Frostosaurus tem 2600 de ATK e só 1700 de DEF; a Uraby, 1500 e 800. Coloque em Defesa e um monstro seu passa por cima.',
        [SNAKE_FANG]),
      sug(2, 73872164,
        'Descarte uma Magia e destrua o Frostosaurus: as cópias com o mesmo nome que estiverem na mão dele vão para o cemitério junto.',
        []),
    ],
  },

  mako: {
    'Ataque dos Mares': [
      sug(3, 25880422,
        'A 7 Colored Fish tem 1800 de ATK e só 800 de DEF. A Great White, 1600 e 800. Em Defesa, as duas caem para quase qualquer monstro.',
        [JUTTE, AD_CHANGER]),
      sug(1, 26586849,
        'Torrential Reborn e Premature Burial trazem os peixes de volta do cemitério. Com a Royal Prison em campo, ninguém Invoca de lá, nem você.',
        [c(19159413, 'Destrua a Premature Burial e o monstro que voltou vai junto.'),
          c(51482758, 'Tira a Forgotten Temple, que protege o Legendary Fisherman.')]),
    ],
  },

  bonz: {
    'Deck 1': [
      sug(3, 25880422,
        'Dragon Zombie, Armored Zombie e Clown Zombie têm 0 de DEF. Coloque em Defesa e qualquer monstro seu passa por cima.',
        [JUTTE, AD_CHANGER]),
      sug(2, 51482758,
        'Ele revive com Call of the Haunted, Birthright e Soul Resurrection. Destrua a Armadilha e o monstro que voltou vai junto.',
        [c(26586849, 'Ninguém Invoca do cemitério, nem você.'),
          c(19159413, 'Tira a Zombie World e a Call of the Mummy.')]),
    ],
  },

  mai_valentine: {
    'Ataque das Harpias': [
      sug(3, 19159413,
        'A força das Harpias vem das Magias em campo: Cyber Shield dá 500 de ATK, Gust Fan dá 400 e a Mountain dá 200 para todas. Sem elas, a Harpie Lady volta para 1300.',
        [c(51482758, 'Tira a Mirror Wall, que corta o ATK dos seus atacantes pela metade.'), DUST_TORNADO]),
      sug(1, 1248895,
        'Mire na Harpie Lady quando ela entrar: todas as Harpie Lady da mão e do deck dela são destruídas, e os combos ficam sem peça.',
        []),
    ],
  },

  panik: {
    'Dark Illusions': [
      sug(3, 63102017,
        'Ele se esconde em Defesa. A Metal Guardian tem 2150 de DEF e só 1150 de ATK; a Castle of Dark Illusions, 1930 e 920. Vire para Ataque e bata.',
        [AD_CHANGER, c(71408082, 'Destrói direto o monstro em Defesa que ele atacar.')]),
      sug(2, 12298909,
        'Tremendous Fire tira 1000 da sua vida por vez. Com o Prime Material Dragon em campo, dano de efeito vira vida para você.',
        [c(38491199, 'Descarte da mão para negar uma carta que causaria dano.')]),
    ],
  },

  para_dox: {
    'Bem vindo ao Labirinto!': [
      sug(3, 63102017,
        'A Labyrinth Wall tem 3000 de DEF e 0 de ATK. Vire ela para Ataque e bata com o seu monstro mais forte: o dano entra inteiro.',
        [AD_CHANGER, c(71408082, 'Destrói direto o monstro em Defesa que ele atacar.')]),
      sug(2, 25880422,
        'A Jirai Gumo ataca com 2200, mas tem 100 de DEF. Em Defesa, qualquer monstro derruba.',
        [JUTTE, c(51482758, 'Destrua a Birthright e o monstro que ela trouxe vai junto.')]),
    ],
    'Guardião do Portão': [
      sug(3, 83887306,
        'O Gate Guardian tem 3750 de ATK, e você não precisa vencer dele no ataque: troque dois monstros fracos seus por ele.',
        [LEAGUE, c(68005187, 'Use o Gate Guardian dele como tributo para o seu monstro.'),
          c(4923662, 'Quando ele atacar, troque um monstro seu pelo atacante.')]),
      sug(2, 19159413,
        'A Mausoleum of the Emperor deixa ele Invocar monstro grande sem tributo, e a Premature Burial traz de volta o que caiu. Destrua as duas.',
        [c(24623598, 'Tira o Gate Guardian do cemitério antes de a Dark Element usar ele.'), DUST_TORNADO]),
    ],
  },

  pegasus: {
    'É o Mundo Toon!!!': [
      sug(3, 19159413,
        'Destrua a Toon World e os monstros Toon de efeito são destruídos junto. Leve mais de uma: a Toon Bookmark no cemitério pode salvar a Toon World.',
        [DUST_TORNADO, STAMPING]),
      sug(1, 50045299,
        'Ryu-Ran, Manga Ryu-Ran e Parrot Dragon são Dragões: todos vão para a Defesa e ficam presos nela. Só não use se o seu deck também for de Dragões.',
        [c(25880422, 'Coloca um atacante dele em Defesa.')]),
    ],
    'Restrição Do Milênio': [
      sug(2, 72630549,
        'Relinquished e Thousand-Eyes Restrict miram no seu monstro para engolir. O Chaos Command Magician nega efeito de monstro que mira nele, então não dá para engolir esse.',
        [c(27581098, 'Ninguém faz Invocação-Fusão: a Thousand-Eyes Restrict fica sem entrar por ela.')]),
      sug(3, 83887306,
        'Relinquished e Thousand-Eyes Restrict não morrem em batalha: quem morre é o monstro que eles engoliram. Esta armadilha destrói por efeito: troque dois monstros fracos seus por um deles.',
        [LEAGUE, c(68005187, 'Use o monstro dele como tributo para o seu.')]),
    ],
  },

  bakura: {
    'Fallen Angel': [
      sug(3, 51482758,
        'Crackdown rouba o seu monstro, Toll Hike cobra uma carta da sua mão por ataque e Robbin\' Goblin descarta o resto. Todas são Armadilhas que ficam em campo. Destruiu a Crackdown, seu monstro volta.',
        [c(19159413, 'Tira a Toll, que cobra 500 de vida por ataque.'), HANNIBAL, DUST_TORNADO]),
      sug(1, 26586849,
        'Os Darklords voltam do cemitério com Darklord Contact e Shuffle Reborn. Com a Royal Prison em campo, ninguém Invoca de lá, nem você.',
        [c(24623598, 'Tira um Darklord do cemitério antes de ele voltar.'),
          c(59197169, 'Fadas perdem 200 de ATK, e os Darklords são Fadas.')]),
    ],
    'Destiny Board': [
      sug(3, 51482758,
        'A Destiny Board é uma Armadilha que fica virada para cima, e precisa de quatro turnos seus para completar D\u00a0E\u00a0A\u00a0T\u00a0H. Destrua ela e todas as letras vão para o cemitério.',
        [c(19159413, 'As letras são Magias. Destrua uma e o tabuleiro inteiro cai.'), HANNIBAL, DUST_TORNADO]),
    ],
  },

  yusei: {
    'Junk Warriors': [
      sug(2, 1005587,
        'Quase todo Monstro Sincro dele passa de 2000 de ATK. Quando um deles entra, a Void Trap Hole nega o efeito e destrói.',
        [c(99311109, 'Pega o Monstro Sincro dele até o fim do turno.'),
          c(50951359, 'Quando ele faz Sincro, o Regulador usado vem para o seu lado.')]),
      sug(1, 1248895,
        'Mire no Junk Synchron quando ele entrar: os outros da mão e do deck dele são destruídos, e os Sincros ficam mais lentos.',
        []),
    ],
    'Majestic Road': [
      sug(2, 99311109,
        'O Stardust Dragon escapa de destruição, mas não de ser roubado. Pegue o Monstro Sincro dele até o fim do turno e ataque com ele.',
        [c(68005187, 'Use o Stardust Dragon dele como tributo para o seu monstro.'),
          c(50951359, 'Quando ele faz Sincro, o Regulador usado vem para o seu lado.')]),
    ],
  },
};

/** O nome do deck sem acento, maiúscula nem pontuação: "É o Mundo Toon!!!" → "e o mundo toon". */
export const chaveDoDeck = (nome) => String(nome ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** O teto de cada coisa que o editor deixa escrever (a faixa da Trilha é uma linha só). */
export const LIMITES = { dicas: 4, porque: 400, nota: 160, parecidas: 6 };

const idDeCarta = (x) => { const n = Number(x); return Number.isInteger(n) && n > 0 ? n : null; };
const textoLimpo = (t, max) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Põe em forma as dicas publicadas de UM NPC: `{ 'nome do deck': [dica, …] }`.
 * Dica sem carta some; cópias ficam entre 1 e 3; a parecida igual à própria
 * carta, ou repetida, também some. Deck sem dica nenhuma sai do documento.
 */
export function normalizarSugestoes(bruto) {
  const out = {};
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return out;
  for (const [deck, lista] of Object.entries(bruto)) {
    const nome = textoLimpo(deck, 60);
    if (!nome || !Array.isArray(lista)) continue;
    const dicas = [];
    for (const s of lista) {
      const id = idDeCarta(s?.id);
      if (!id || dicas.length >= LIMITES.dicas) continue;
      const vistas = new Set([id]);
      const parecidas = [];
      for (const p of Array.isArray(s.parecidas) ? s.parecidas : []) {
        const pid = idDeCarta(p?.id);
        if (!pid || vistas.has(pid) || parecidas.length >= LIMITES.parecidas) continue;
        vistas.add(pid);
        parecidas.push({ id: pid, porque: textoLimpo(p.porque, LIMITES.nota) });
      }
      dicas.push({
        id, copias: Math.min(3, Math.max(1, Math.round(Number(s.copias) || 1))),
        porque: textoLimpo(s.porque, LIMITES.porque), parecidas,
      });
    }
    if (dicas.length) out[nome] = dicas;
  }
  return out;
}

/** O NPC já tem dicas publicadas (mesmo que nenhuma)? */
export const temPublicadas = (publicadas) =>
  !!publicadas && typeof publicadas === 'object' && !Array.isArray(publicadas);

/** Todas as dicas de um NPC: as publicadas no registro dele, senão as do código. */
export function sugestoesDoNpc(npcId, publicadas) {
  return temPublicadas(publicadas)
    ? normalizarSugestoes(publicadas)
    : (SUGESTOES[String(npcId ?? '')] ?? {});
}

/** A curadoria crua de um deck (`[]` quando não há). `publicadas` é o `npc.sugestoes`. */
export function sugestoesDoDeck(npcId, deckNome, publicadas) {
  const dele = sugestoesDoNpc(npcId, publicadas);
  const chave = chaveDoDeck(deckNome);
  return Object.entries(dele).find(([nome]) => chaveDoDeck(nome) === chave)?.[1] ?? [];
}

const temNoPool = (pool, id) => Object.values(pool ?? {}).some((ids) => (ids ?? []).some((x) => Number(x) === id));

/**
 * Onde o jogador consegue a carta, do mais fácil para o mais difícil: o deck
 * inicial (de graça), a Loja (boosters e Decks Estruturais) e o drop de quem
 * ele JÁ destrancou. O adversário trancado aparece como "???" na trilha, e aqui
 * também não ganha nome.
 *
 * @param {number} id
 * @param {{boosters?: Array, estruturais?: Array, drops?: object, npcs?: Array<{id, name, aberto}>}} fontes
 */
export function ondePegar(id, { boosters = [], estruturais = [], drops = {}, npcs = [] } = {}) {
  id = Number(id);
  const doYdk = (e) => new RegExp(`(^|\\n)${id}\\r?(\\n|$)`).test(String(e.ydk ?? ''));
  const iniciais = estruturais.filter((e) => e.inicial && doYdk(e)).map((e) => e.nome);
  const naLoja = boosters.filter((b) => temNoPool(b.cards, id)).map((b) => `booster ${b.name}`);
  const prontos = estruturais.filter((e) => !e.inicial && e.na_loja && doYdk(e)).map((e) => e.nome);

  const larga = (npc) => {
    const cfg = drops[npc.id];
    return !!cfg && (temNoPool(cfg.pool, id) || Object.values(cfg.decks ?? {}).some((d) => temNoPool(d.pool, id)));
  };
  const quemLarga = npcs.filter(larga);
  const abertos = quemLarga.filter((n) => n.aberto).map((n) => `drop de ${n.name}`);
  const fechado = quemLarga.length > abertos.length && !abertos.length
    ? ['drop de um adversário ainda trancado'] : [];
  return [...iniciais, ...naLoja, ...prontos, ...abertos, ...fechado];
}

/**
 * A curadoria com os dados vivos por cima, pronta para desenhar.
 *
 * `raridades` é o Map do servidor (`carregarRaridades`): carta ausente dele não
 * existe no jogo e sai da lista. `null` é "não sei" (sem rede), e aí nada sai.
 * `limiteDe` é o teto da banlist: a sugestão nunca pede mais cópias do que o
 * deck aceita.
 */
export function montarSugestoes(npcId, deckNome, {
  raridades = null, limiteDe = () => 3, tenho = () => 0, fontes = {}, publicadas,
} = {}) {
  const existe = (id) => !raridades || raridades.has(id);
  const viva = (s) => ({
    id: s.id,
    porque: s.porque,
    raridade: raridades?.get(s.id) ?? null,
    onde: ondePegar(s.id, fontes),
    tenho: tenho(s.id),
  });
  return sugestoesDoDeck(npcId, deckNome, publicadas)
    .map((s) => ({ ...s, copias: Math.min(s.copias, limiteDe(s.id)) }))
    .filter((s) => s.copias > 0 && existe(s.id))
    .map((s) => ({
      ...viva(s),
      copias: s.copias,
      parecidas: s.parecidas.filter((p) => existe(p.id) && limiteDe(p.id) > 0).map(viva),
    }));
}

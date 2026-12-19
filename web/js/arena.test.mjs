/**
 * O DUELO NA ARENA — `node web/js/arena.test.mjs`
 *
 * Na URL (o GitHub Pages) o motor é a ARENA (`duel-server --arena`), e a tela
 * muda de natureza: ela não manda mais o duelo, manda o ID dele, e a arena monta
 * o resto LENDO DO BANCO. Ver `web/js/arena.js` e o SAIR-DO-EXE.md (F2).
 *
 * Tudo aqui erra CALADO, e cada metade de um jeito:
 *
 *   • o CORPO: a arena RECUSA com 400 qualquer chave a mais. Uma chave que a
 *     tela mandasse e o C# não aceitasse viraria TODA jogada voltando 400 — e as
 *     chaves aceitas são LIDAS do `WebServer.Arena.cs`, nunca copiadas;
 *   • o ADEUS: o `sendBeacon` não manda cabeçalho (o token tem de ir no corpo) e
 *     não pede licença ao CORS (o tipo tem de ser `text/plain`). Errar qualquer
 *     um dos dois e o beacon simplesmente não chega — o duelo fica aberto até a
 *     faxina, e ninguém vê;
 *   • o FIM: o prêmio chega dentro da última jogada, no formato do banco. Lido
 *     errado, a vitória aparece sem as cartas que já foram creditadas. Foi
 *     assim que o ÍCONE ganho nunca apareceu na tela, no `.exe` também;
 *   • o SONO: o plano grátis do Render dorme, e o primeiro duelo esperaria um
 *     minuto numa mesa vazia e muda.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { corpoDaArena, corpoDoAdeus, TIPO_DO_ADEUS, CHAVES_DA_JOGADA,
         motivoDaRecusa, acordarArena } from './arena.js';
import { lerDesfecho } from './desfecho.js';
import { CHAVES_PVP, fimNaLinguaDaSala, textoDoMotivo } from './arenapvp.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..', '..');
const ler = (...p) => readFileSync(join(RAIZ, ...p), 'utf8');

let pass = 0, fail = 0;
const t = async (nome, fn) => {
  try { await fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

const DUELO = '6f1c2a9e-1b2c-4d3e-8f90-123456789abc';

// ------------------------------------------------ as chaves, lidas do C#
const ARENA_CS = ler('duel-server', 'src', 'arena', 'WebServer.Arena.cs');

/** As chaves do `SoEstasChaves(corpo, …)` dentro do método `nome` do C#. */
function chavesDoCs(nome) {
  const i = ARENA_CS.indexOf(`static Resposta ${nome}(`);
  assert.ok(i >= 0, `não achei ${nome} no WebServer.Arena.cs`);
  const m = /SoEstasChaves\(corpo,\s*([^)]*)\)/.exec(ARENA_CS.slice(i));
  assert.ok(m, `${nome} não chama SoEstasChaves — a arena deixou de recusar chave a mais?`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

const NO_START = chavesDoCs('ArenaStart');
const NA_JOGADA = chavesDoCs('ArenaRespond');
const NO_ENCERRAR = chavesDoCs('ArenaEncerrar');

await t('as chaves foram LIDAS do C# (a leitura acha o que devia)', () => {
  assert.deepEqual(NO_START, ['duelo']);
  assert.ok(NA_JOGADA.includes('duelo') && NA_JOGADA.includes('action'), NA_JOGADA.join(','));
  assert.ok(NO_ENCERRAR.includes('token'), NO_ENCERRAR.join(','));
});

const dentro = (obj, chaves) => {
  for (const k of Object.keys(obj)) assert.ok(chaves.includes(k), `"${k}" a arena recusaria (aceita: ${chaves.join(', ')})`);
};

await t('/start leva SÓ o duelo, mesmo com o corpo inteiro do Game Local', () => {
  const doExe = { deck: [1, 2], extra: [3], npcDeck: [4], npcLevel: 'avancado', npcCerebro: 'sincro',
                  fieldSpell: 5, fieldSpellOwner: 'player', customCards: [{ id: 950000001 }] };
  const c = corpoDaArena('/start', doExe, DUELO);
  assert.deepEqual(c, { duelo: DUELO });
  dentro(c, NO_START);
});

await t('a jogada leva duelo + action/arg/args — e nada do multiplayer', () => {
  const c = corpoDaArena('/respond', { action: 'select', arg: 2, args: [1, 3], jogador: 1, sala: 'x' }, DUELO);
  assert.deepEqual(c, { duelo: DUELO, action: 'select', arg: 2, args: [1, 3] });
  dentro(c, NA_JOGADA);
});

// O conjunto inteiro, e não só "cabe": uma chave nova no C# (e na tela do
// `.exe`) que este módulo não conhecesse seria DESCARTADA calada na URL — a
// jogada chegaria sem ela, e o motor responderia outra coisa.
await t('as chaves da jogada são EXATAMENTE as do C#', () => {
  assert.deepEqual(new Set(['duelo', ...CHAVES_DA_JOGADA]), new Set(NA_JOGADA));
});

// `arg: -1` é "passar" na corrente e `arg: 0` é a primeira opção — os dois são
// falsos em JS. Um `if (corpo[k])` no filtro os jogaria fora, e a jogada iria
// sem resposta nenhuma.
await t('arg 0 e arg -1 viajam (são falsos em JS, não ausentes)', () => {
  assert.equal(corpoDaArena('/respond', { action: 'chain', arg: -1 }, DUELO).arg, -1);
  assert.equal(corpoDaArena('/respond', { action: 'idle', arg: 0 }, DUELO).arg, 0);
  // controle: ausente continua ausente
  assert.equal('args' in corpoDaArena('/respond', { action: 'idle', arg: 0 }, DUELO), false);
});

await t('sem duelo registrado não há corpo; /espiar não existe na arena', () => {
  assert.equal(corpoDaArena('/start', {}, null), null);
  assert.equal(corpoDaArena('/respond', { action: 'idle', arg: 0 }, ''), null);
  assert.equal(corpoDaArena('/espiar', {}, DUELO), null);
});

// ------------------------------------------------ o adeus (sendBeacon)
await t('o adeus leva o TOKEN no corpo (o beacon não manda cabeçalho)', () => {
  const c = corpoDoAdeus(DUELO, 'eyJ.x.y');
  assert.deepEqual(c, { duelo: DUELO, token: 'eyJ.x.y' });
  dentro(c, NO_ENCERRAR);
  assert.equal(corpoDoAdeus(DUELO, ''), null, 'sem token a arena recusaria — melhor não mandar');
  assert.equal(corpoDoAdeus(null, 'eyJ.x.y'), null);
});

// O tipo do beacon tem de ser um dos três "simples" do CORS; `application/json`
// para outra origem exige preflight, que um beacon não faz — e ele não sai.
await t('o adeus é text/plain, e a arena não confere Content-Type', () => {
  assert.match(TIPO_DO_ADEUS, /^text\/plain\b/);
  assert.doesNotMatch(ARENA_CS, /ContentType\b/,
    'a arena passou a olhar o Content-Type — o beacon text/plain seria recusado');
});

await t('a arena libera o cabeçalho Authorization no CORS', () => {
  assert.match(ARENA_CS, /Access-Control-Allow-Headers"\]\s*=\s*"[^"]*Authorization/);
});

// ------------------------------------------------ a recusa, escrita para quem joga
await t('a recusa da arena chega à tela com a frase dela', () => {
  assert.equal(motivoDaRecusa(503, { error: "a arena esta' cheia agora" }), "a arena esta' cheia agora");
  assert.equal(motivoDaRecusa(409, { error: 'este duelo ja foi encerrado' }), 'este duelo ja foi encerrado');
  assert.match(motivoDaRecusa(401, null), /sess[aã]o/);
  assert.match(motivoDaRecusa(500, null), /falhou/);
  // o 400 do `/start` sem motor devolve a SAÍDA do motor, não `{error}`
  assert.match(motivoDaRecusa(400, { events: [] }), /400/);
});

// ------------------------------------------------ acordar
/** Um relógio de mentira: `esperar` anda o tempo em vez de dormir. */
function relogio() {
  let ms = 0;
  return { agora: () => ms, esperar: async (d) => { ms += d; }, andar: (d) => { ms += d; } };
}

/** O que a arena de pé responde na raiz: o 404 dela (`Atender`, WebServer.Arena.cs). */
const DE_PE = { ok: false, status: 404 };

await t('servidor acordado: uma pergunta à raiz, sem aviso', async () => {
  const r = relogio(); const pedidos = []; let avisos = 0;
  const ok = await acordarArena('https://arena.exemplo', {
    ...r, aoDemorar: () => avisos++,
    fetch: async (url) => { pedidos.push(url); return DE_PE; },
  });
  assert.equal(ok, true);
  assert.deepEqual(pedidos, ['https://arena.exemplo/']);
  assert.equal(avisos, 0);
});

// O Opera esperava 2 minutos em todo duelo com a arena acordada (19/12/2026): a
// EasyPrivacy barra `||onrender.com/health`, e o pedido nem saía do navegador.
await t('com bloqueador de anúncios o duelo abre na hora', async () => {
  const r = relogio(); let avisos = 0;
  const bloqueador = async (url) => {
    if (/\/health\b/.test(url)) throw new TypeError('Failed to fetch');
    return DE_PE;
  };
  assert.equal(await acordarArena('https://arena.exemplo', { ...r, aoDemorar: () => avisos++, fetch: bloqueador }), true);
  assert.equal(r.agora(), 0, 'gastou tempo esperando uma arena acordada');
  assert.equal(avisos, 0);
});

await t('a arena responde 404 a um GET fora do /health (é a prova de que está de pé)', () => {
  assert.match(ARENA_CS, /if \(metodo != "POST"\) return Nao\(404,/);
});

await t('servidor dormindo: avisa UMA vez e espera ele acordar', async () => {
  const r = relogio(); let n = 0; let avisos = 0;
  const ok = await acordarArena('https://arena.exemplo', {
    ...r, aoDemorar: () => avisos++,
    fetch: async () => {
      n++;
      r.andar(10_000);                         // cada tentativa leva 10s
      if (n < 4) throw new Error('acordando');
      return DE_PE;
    },
  });
  assert.equal(ok, true);
  assert.equal(n, 4);
  assert.equal(avisos, 1, 'o aviso apareceu mais de uma vez (ou nenhuma)');
});

await t('o 502 do proxy enquanto sobe não conta como acordado', async () => {
  const r = relogio(); let n = 0;
  const ok = await acordarArena('https://arena.exemplo', {
    ...r, fetch: async () => (++n < 3 ? { ok: false, status: 502 } : DE_PE),
  });
  assert.equal(ok, true);
  assert.equal(n, 3);
});

await t('não acordando, desiste no prazo e devolve false (o /start dá o erro)', async () => {
  const r = relogio(); let n = 0; let avisos = 0;
  const ok = await acordarArena('https://arena.exemplo', {
    ...r, prazoMs: 30_000, intervaloMs: 3000, aoDemorar: () => avisos++,
    fetch: async () => { n++; throw new Error('fora'); },
  });
  assert.equal(ok, false);
  assert.equal(avisos, 1);
  assert.ok(n > 1 && n <= 12, `tentativas: ${n}`);
});

// ------------------------------------------------ o fim, no formato do banco
const SQL_0063 = ler('supabase', 'migrations', '0063_arena.sql');

await t('o formato lido é o que o banco e a arena escrevem', () => {
  // `arena_encerrar_duelo` devolve `premio` e `premio_recusado`…
  assert.match(SQL_0063, /'premio',\s*premio\)/);
  assert.match(SQL_0063, /'premio_recusado'/);
  // …e a arena, quando o banco não responde, `pendente` e `erro`
  assert.match(ARENA_CS, /\["pendente"\]\s*=\s*true/);
  assert.match(ARENA_CS, /\["erro"\]/);
});

await t('a vitória traz o prêmio inteiro — com o ÍCONE', () => {
  const r = lerDesfecho({
    ok: true, resultado: 'vitoria',
    premio: { premio: 150, cartas: [89631139, 46986414],
              drops: [{ id: 89631139, raridade: 'UR', nova: true }],
              icone: { id: 'mago', nome: 'Mago' }, carteira: { dp: 2150 } },
  });
  assert.equal(r.ok, true);
  assert.equal(r.resultado, 'vitoria');
  assert.equal(r.premio, 150);
  assert.deepEqual(r.cartas, [89631139, 46986414]);
  assert.equal(r.drops[0].raridade, 'UR');
  assert.deepEqual(r.icone, { id: 'mago', nome: 'Mago' });
  // controle: sem ícone no prêmio, nenhum ícone inventado
  assert.equal(lerDesfecho({ ok: true, resultado: 'vitoria', premio: { premio: 100 } }).icone, null);
});

await t('prêmio recusado: o resultado vale, o motivo chega', () => {
  const r = lerDesfecho({ ok: true, resultado: 'vitoria', premio_recusado: 'duelo curto demais' });
  assert.equal(r.ok, true);
  assert.equal(r.recusado, 'duelo curto demais');
  assert.equal(r.premio, null);
});

await t('banco fora: "pendente" e o motivo, sem prêmio inventado', () => {
  const r = lerDesfecho({ ok: false, resultado: 'vitoria', pendente: true, erro: 'enviado de novo em instantes' });
  assert.equal(r.ok, false);
  assert.equal(r.pendente, true);
  assert.match(r.error, /instantes/);
  // controle: a recusa do banco não é "pendente"
  assert.equal(lerDesfecho({ ok: false, resultado: 'vitoria', erro: 'outra conta' }).pendente, false);
});

await t('sem desfecho nenhum (a última jogada não o trouxe): ok false', () => {
  assert.equal(lerDesfecho(null).ok, false);
  assert.equal(lerDesfecho(undefined).ok, false);
});

// ------------------------------------------------ a tela usa tudo isso
const DUEL = ler('web', 'duel.html');
const WALLET = ler('web', 'js', 'wallet.js');

await t('duel.html: na arena o corpo sai do filtro e leva o token', () => {
  assert.match(DUEL, /body = corpoDaArena\(path, body, dueloId\)/);
  assert.match(DUEL, /headers\.Authorization = `Bearer \$\{token\}`/);
});

await t('duel.html: acorda a arena ANTES do /start', () => {
  const ini = DUEL.indexOf('async function start()');
  const fim = DUEL.indexOf('async function startMultiplayer()');
  const corpo = DUEL.slice(ini, fim);
  const acordar = corpo.indexOf('acordarArena(');
  assert.ok(acordar >= 0, 'start() não acorda a arena');
  assert.ok(acordar < corpo.indexOf("rpc('/start'"), 'acorda DEPOIS do /start — o aviso não serviria de nada');
  assert.match(DUEL, /id="acordando"[^>]*hidden/, 'o aviso precisa nascer escondido');
});

// Chamar `encerrar_duelo` da tela num duelo de arena seria o navegador dizendo
// "venci" num duelo que ele não roda — o banco recusa (0063). O prêmio sai do
// que a ARENA gravou.
await t('duel.html: na arena o prêmio vem da arena, não de encerrar_duelo', () => {
  const ini = DUEL.indexOf('async function concederRecompensa(');
  const corpo = DUEL.slice(ini, ini + 3000);
  assert.match(corpo, /NA_ARENA\s*\?\s*lerDesfecho\(desfechoDaArena\)\s*:\s*await encerrarDuelo\(/);
  assert.match(DUEL, /if \(NA_ARENA && j\?\.arena\) desfechoDaArena = j\.arena/);
});

await t('duel.html: o adeus da arena é beacon text/plain com o token', () => {
  const ini = DUEL.indexOf('function encerrarDueloNoServidor()');
  const corpo = DUEL.slice(ini, ini + 1500);
  assert.match(corpo, /corpoDoAdeus\(dueloId, sessao\(\)\?\.access_token\)/);
  assert.match(corpo, /type: TIPO_DO_ADEUS/);
});

// O multiplayer entrou na URL em 16/12/2026 (etapa 3 do PVP), mas pelo canal da
// ARENA: a partida 'ponte' (motor no .exe de quem desafiou) continua sem rodar
// aqui, e a 'arena' não roda no .exe (a arena só aceita as páginas publicadas).
await t('duel.html: raio-x fora da arena; o multiplayer só no canal do modo dele; o Treino também', () => {
  assert.match(DUEL, /if \(!partidaId && !NA_ARENA\)/, 'raio-x');
  assert.match(DUEL, /const daArena = sala\?\.modo === 'arena'/, 'modo da partida');
  assert.match(DUEL, /else if \(daArena !== NA_ARENA\) \{\s*multiplayerSemMotor = true/, 'modo trocado não joga');
  assert.match(DUEL, /ponte = abrirArenaPvp\(/, 'canal da arena');
  assert.match(DUEL, /if \(NA_ARENA && \(!advNpc \|\| modoTeste\)\)/, 'treino/teste');
});

// A arena lê o deck do BANCO pelo nome; `iniciar_duelo` sempre aceitou o
// `p_deck`, mas a tela nunca o mandou — e sem ele `arena_montar_duelo` recusa
// todo duelo ("o duelo nao diz qual deck seu").
await t('o registro do duelo manda o NOME do deck salvo (só na URL)', () => {
  assert.match(WALLET, /p_deck: String\(deckJogador\)/);
  assert.match(DUEL, /NA_ARENA \? nomeDeDeck\(deck\.path\) : null/);
  assert.match(SQL_0063, /o duelo nao diz qual deck seu/);
});

await t('encerrarDuelo (o .exe) lê pelo MESMO lerDesfecho', () => {
  assert.match(WALLET, /return lerDesfecho\(r\.dados \?\? \{\}\)/);
});

// ------------------------------------------------ o duelo entre jogadores (/pvp/*)
// A arena PVP recusa chave a mais com 400, como a do NPC. As chaves de cada rota
// vêm do `SoChaves(corpo, …)` de `WebServer.ArenaPvp.cs`; escritas à mão nos
// dois idiomas, divergiriam no primeiro campo novo — e toda jogada voltaria 400.
const PVP_CS = ler('duel-server', 'src', 'arena', 'WebServer.ArenaPvp.cs');
function chavesPvp(nome) {
  const i = PVP_CS.indexOf(`static Resposta ${nome}(`);
  assert.ok(i >= 0, `não achei ${nome} no WebServer.ArenaPvp.cs`);
  const m = /SoChaves\(corpo,\s*([^)]*)\)/.exec(PVP_CS.slice(i));
  assert.ok(m, `${nome} não chama SoChaves`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

await t('as chaves de cada rota /pvp/* são EXATAMENTE as do C#', () => {
  const rotas = { entrar: 'PvpEntrar', jogar: 'PvpJogar', aguardar: 'PvpAguardar', sair: 'PvpSair' };
  for (const [rota, metodo] of Object.entries(rotas)) {
    assert.deepEqual(new Set(CHAVES_PVP[rota]), new Set(chavesPvp(metodo)), rota);
  }
});

// O fim da arena fala em ASSENTO (0 = jogador_a); a tela fala em id de conta,
// como a ponte. Trocar os dois mostra o troféu para quem perdeu.
await t('o fim da arena vira o da sala: assento → id da conta, nulo = sem vencedor', () => {
  const sala = { jogador_a: 'A', jogador_b: 'B' };
  assert.deepEqual(fimNaLinguaDaSala({ vencedor: 0, motivo: 'fim' }, sala), { vencedor: 'A', motivo: 'fim' });
  assert.deepEqual(fimNaLinguaDaSala({ vencedor: 1, motivo: 'tempo' }, sala), { vencedor: 'B', motivo: 'tempo' });
  assert.deepEqual(fimNaLinguaDaSala({ vencedor: null, motivo: 'queda' }, sala), { vencedor: null, motivo: 'queda' });
  assert.equal(fimNaLinguaDaSala(null, sala), null);
});

await t('o porquê do fim: cada motivo da arena tem a frase dos dois lados', () => {
  assert.equal(textoDoMotivo('tempo', true), 'o tempo do adversário acabou');
  assert.match(textoDoMotivo('tempo', false), /2 minutos/);
  assert.equal(textoDoMotivo('desistencia', true), 'seu adversário desistiu');
  assert.match(textoDoMotivo('queda', true), /saiu/);
  assert.equal(textoDoMotivo('fim', true), null);    // o tabuleiro já contou
  // os motivos que o C# grava estão todos cobertos (nenhum cai no genérico)
  for (const m of ['tempo', 'queda', 'desistencia']) {
    assert.match(PVP_CS, new RegExp(`"${m}"`), m);
    assert.notEqual(textoDoMotivo(m, false), 'a partida foi encerrada', m);
  }
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

/**
 * NA URL NÃO HÁ DISCO, E ISSO NÃO É ERRO — `node web/js/semdisco.test.mjs`
 *
 * O `.exe` e o `npm run dev` têm um disco atrás da página: as rotas `/__store`,
 * `/__decks` e `/__boards` gravam os arquivos que o git versiona. A URL (o
 * GitHub Pages) não tem nada disso — e o front perguntava ao disco assim mesmo.
 * O Pages responde 404 a tudo, e cada módulo leu esse 404 do seu jeito, todos
 * calados (ver `temDisco`, em `hospedagem.js`):
 *
 *   • `pullFileEx` lia o 404 como "o servidor respondeu: o arquivo não existe"
 *     (`alcancou: true`). Com o Supabase fora do ar isso DESTRAVA a publicação:
 *     a banlist montada a partir do `localStorage` daquele navegador entrava na
 *     fila e subia por cima da publicada assim que o banco voltasse;
 *   • `storage.js` usava `canWrite()` — o DISCO — para decidir os decks do
 *     JOGADOR, que moram no banco: na URL eles nem carregavam nem salvavam;
 *   • a publicação recusada virava download de arquivo — no editor de
 *     tabuleiro, a cada salvamento automático;
 *   • todo POST para o disco levava o token do Supabase ao github.io.
 *
 * Os módulos rodam DE VERDADE aqui; o que é de mentira é a rede: um `fetch` que
 * responde como o Supabase para o Supabase e como o Pages (404) para o resto.
 * Cada caso da URL tem o par CONTROLE no `.exe` — a mesma resposta, o outro
 * endereço —, senão "não bateu no disco" não provaria que o teste enxerga uma
 * batida.
 */
import assert from 'node:assert/strict';

// ------------------------------------------------------- o ambiente de mentira

function armazem() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    chaves: () => [...m.keys()],
  };
}
globalThis.localStorage = armazem();
globalThis.sessionStorage = armazem();
// Uma sessão válida por uma hora (sem "manter login", ela mora no sessionStorage).
sessionStorage.setItem('ygo:sb-session', JSON.stringify({
  access_token: 'tok-de-teste', refresh_token: 'r', expires_at: Date.now() + 3600e3,
  user: { id: 'u1' }, usuario: 'teste',
}));

const WEB = { protocol: 'https:', hostname: 'felisbertojpg.github.io' };
const LOCAL = { protocol: 'http:', hostname: 'localhost' };
globalThis.location = WEB;

// Download de arquivo: conta quantas vezes uma página PEDIRIA um download.
let baixou = 0;
globalThis.document = {
  createElement: () => { baixou++; return { click() {}, remove() {} }; },
  body: { append() {} },
};

const resposta = (status, corpo = null) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => corpo });

let pedidos = [];
/** O Supabase de mentira: `(caminho, opts) => resposta`, trocado por caso. */
let banco = () => resposta(200, []);
/** O que NÃO é Supabase: por padrão, o GitHub Pages — 404 para tudo. */
let disco = () => resposta(404, {});

const { SUPABASE_URL } = await import('./supabase.js');
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  pedidos.push({ url: u, method: opts.method ?? 'GET', headers: opts.headers ?? {} });
  if (u.startsWith(SUPABASE_URL)) {
    const r = await banco(u.slice(`${SUPABASE_URL}/rest/v1/`.length), opts);
    if (r === 'SEM_REDE') throw new TypeError('fetch failed');
    return r;
  }
  return disco(u, opts);
};

/** Os pedidos que NÃO foram ao Supabase — na URL, tem de ser nenhum. */
const foraDoBanco = () => pedidos.filter((p) => !p.url.startsWith(SUPABASE_URL));
const urls = (lista) => lista.map((p) => `${p.method} ${p.url}`).join(', ') || '(nenhum)';

/** Espera uma condição que um código fire-and-forget vai tornar verdadeira. */
async function esperar(cond, oQue) {
  for (let i = 0; i < 500; i++) {
    if (cond()) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error(`não aconteceu: ${oQue}`);
}

let pass = 0, fail = 0;
const t = async (nome, fn) => {
  pedidos = []; baixou = 0; globalThis.location = WEB;
  banco = () => resposta(200, []); disco = () => resposta(404, {});
  try { await fn(); console.log(`  \x1b[32mOK  \x1b[0m ${nome}`); pass++; }
  catch (e) { console.log(`  \x1b[31mFALHA\x1b[0m ${nome}\n        ${e.message}`); fail++; }
};

// Cada import com `?caso=` é uma instância nova do módulo (o cache de
// `serverOk`, as filas em voo) — os casos do `.exe` não herdam os da URL.
let n = 0;
const novo = (arq) => import(`./${arq}?caso=${++n}`);

const ydk = (ids) => `#created by teste\n#main\n${ids.join('\n')}\n#extra\n!side\n`;

// ===================================================== projectstore (conteúdo)

await t('URL, banco fora: "não sei" continua "não sei" (o 404 do Pages não destrava nada)', async () => {
  const { pullFileEx } = await novo('projectstore.js');
  banco = () => 'SEM_REDE';
  const r = await pullFileEx('banlist');
  assert.equal(r.alcancou, false, 'o 404 do Pages passou por "arquivo não existe"');
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

await t('CONTROLE .exe: as MESMAS respostas, e o 404 do servidor local É "não existe"', async () => {
  globalThis.location = LOCAL;
  const { pullFileEx } = await novo('projectstore.js');
  banco = () => 'SEM_REDE';
  const r = await pullFileEx('banlist');
  // No `.exe` quem responde 404 em /__store é o NOSSO servidor: aí é verdade.
  // É exatamente esta leitura que, feita na URL, destravava a publicação.
  assert.equal(r.alcancou, true);
  assert.ok(pedidos.some((p) => p.url === '/__store/banlist.json'), 'nem perguntou ao disco');
});

await t('URL: o banco respondeu sem a chave = ainda não existe (criar é o certo)', async () => {
  const { pullFileEx } = await novo('projectstore.js');
  banco = () => resposta(200, []);
  assert.deepEqual(await pullFileEx('boosters'), { alcancou: true, data: null });
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

await t('URL: o banco respondeu COM a chave = ela, sem passar pelo disco', async () => {
  const { pullFileEx } = await novo('projectstore.js');
  banco = () => resposta(200, [{ dados: { pointBudget: 7 } }]);
  assert.deepEqual(await pullFileEx('banlist'), { alcancou: true, data: { pointBudget: 7 } });
  assert.equal(foraDoBanco().length, 0);
});

/** Publica uma chave e devolve o que o ouvinte recebeu. */
async function publicar(mod, nome, dados) {
  const r = new Promise((ok) => mod.aoGravar(nome, ok));
  mod.pushFile(nome, dados);
  return r;
}

await t('URL: publicar conclui pelo banco, `disco` é null, nada sai para o github.io', async () => {
  const mod = await novo('projectstore.js');
  banco = () => resposta(201);
  const r = await publicar(mod, 'npc-trilha', { a: 1 });
  assert.equal(r.banco.ok, true);
  assert.equal(r.disco, null, 'na URL não há disco: o resultado dele é null, não uma falha');
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

await t('CONTROLE .exe: publicar grava no disco, com o token (a varredura enxerga a batida)', async () => {
  globalThis.location = LOCAL;
  const mod = await novo('projectstore.js');
  banco = () => resposta(201);
  disco = () => resposta(200, { ok: true });
  const r = await publicar(mod, 'npc-trilha', { a: 1 });
  assert.equal(r.disco?.ok, true);
  const noDisco = pedidos.find((p) => p.url === '/__store/npc-trilha.json');
  assert.ok(noDisco, 'não gravou no disco');
  assert.match(noDisco.headers.authorization ?? '', /^Bearer /, 'o disco local recebe o token');
});

// ===================================================== projectdecks (NPC)

await t('URL: `canWrite` diz "sem disco" sem perguntar a ninguém', async () => {
  const { canWrite } = await novo('projectdecks.js');
  assert.equal(await canWrite(), false);
  assert.equal(pedidos.length, 0, `perguntou: ${urls(pedidos)}`);
});

const { Deck } = await import('./deck.js');
const deckDeTeste = () => new Deck({ name: 'Teste', main: [89631139, 46986414], extra: [] });

await t('URL: deck de NPC publicado = salvo, sem disco e sem download', async () => {
  const { saveProjectDeck } = await novo('projectdecks.js');
  banco = () => resposta(201);
  const r = await saveProjectDeck('npc/kaiba/teste.ydk', deckDeTeste(), { name: 'Teste' });
  assert.equal(r.ok, true);
  assert.equal(r.publicado, true);
  assert.equal(r.semDisco, true, 'a tela precisa saber que "salvo em decks/…" não vale aqui');
  assert.equal(baixou, 0, 'baixou arquivo');
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

await t('URL: deck de NPC RECUSADO volta como recusa, com motivo — nunca como download', async () => {
  const { saveProjectDeck } = await novo('projectdecks.js');
  banco = () => resposta(403, { message: 'new row violates row-level security policy' });
  const r = await saveProjectDeck('npc/kaiba/teste.ydk', deckDeTeste(), { name: 'Teste' });
  assert.equal(r.ok, false);
  assert.equal(r.publicado, false, 'sem `publicado: false` o Deck Builder diz "salvo"');
  assert.match(r.error, /admin/);
  assert.equal(baixou, 0, 'baixou arquivo na URL');
  assert.equal(foraDoBanco().length, 0);
});

await t('CONTROLE .exe: banco E disco recusando = download (o contador enxerga um)', async () => {
  globalThis.location = LOCAL;
  const { saveProjectDeck } = await novo('projectdecks.js');
  banco = () => resposta(403, { message: 'row-level security' });
  disco = () => resposta(500, { ok: false, error: 'disco cheio' });
  const r = await saveProjectDeck('npc/kaiba/teste.ydk', deckDeTeste(), { name: 'Teste' });
  assert.equal(r.downloaded, true);
  assert.equal(baixou, 1);
});

await t('URL: a lista junta os NPCs publicados e os seus decks, só do banco', async () => {
  const { listProjectDecks } = await novo('projectdecks.js');
  banco = (caminho) => resposta(200, caminho.startsWith('decks_npc')
    ? [{ npc: 'kaiba', nome: 'dragao', ydk: ydk([89631139]) }]
    : [{ nome: 'meu', ydk: ydk([46986414]) }]);
  const lista = await listProjectDecks();
  assert.deepEqual(lista.map((d) => d.path).sort(), ['npc/kaiba/dragao.ydk', 'player/meu.ydk']);
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

// ===================================================== storage (o SEU deck)

const storage = await import('./storage.js');
const decksDoJogador = [{ nome: 'Dragao Branco', ydk: ydk([89631139, 89631139]) }];

// Os casos do `.exe` com disco vêm PRIMEIRO de propósito: o `canWrite` antigo
// guardava a resposta em cache, e um caso da URL rodado antes deixava "sem
// disco" guardado — o caso do `.exe` passaria sem nem chegar ao portão.

/** O `.exe` com o DISCO no ar — o cenário em que o portão antigo deixava passar. */
const discoNoAr = () => {
  globalThis.location = LOCAL;
  disco = (u) => resposta(200, u.endsWith('/list') ? { decks: [] } : { ok: true });
};

for (const [onde, preparar] of [['.exe com disco', discoNoAr], ['URL', () => {}]]) {
  await t(`${onde}, banco fora: a cópia de trabalho fica INTACTA (não sei ≠ não tem)`, async () => {
    preparar();
    const antes = JSON.stringify([{ name: 'Guardado', main: [1], extra: [], path: 'player/Guardado.ydk' }]);
    localStorage.setItem('ygo:decks', antes);
    banco = () => 'SEM_REDE';
    const r = await storage.hydrateDecks();
    assert.equal(r.server, false);
    // No `.exe` o portão era o disco: no ar, a lista era regravada VAZIA.
    assert.equal(localStorage.getItem('ygo:decks'), antes, 'mexeu na cópia de trabalho sem ler a fonte');
  });
}

await t('o deck só deste navegador que o banco RECUSA fica no navegador (antes era apagado)', async () => {
  discoNoAr();   // o caminho em que o código antigo chegava à migração
  localStorage.setItem('ygo:decks', JSON.stringify([
    { name: 'Recusado', main: [1, 2, 3], extra: [], path: null },
    { name: 'Aceito', main: [4], extra: [], path: null },
  ]));
  banco = (caminho, opts) => {
    if (caminho === 'rpc/salvar_deck') {
      return JSON.parse(opts.body).p_nome === 'recusado'
        ? resposta(400, { message: 'cartas que voce nao possui: 1' })
        : resposta(200, { ok: true });
    }
    return resposta(200, []);
  };
  const r = await storage.hydrateDecks();
  const ficou = storage.listDecks();
  assert.equal(r.migrados, 1);
  assert.deepEqual(ficou.map((d) => d.name).sort(), ['Aceito', 'Recusado'],
    'o deck recusado sumiu do único lugar onde existia');
  assert.equal(ficou.find((d) => d.name === 'Recusado').path, null, 'o recusado não está no banco');
  assert.equal(ficou.find((d) => d.name === 'Aceito').path, 'player/aceito.ydk');
});


await t('URL: os seus decks CARREGAM do banco (era o defeito: o portão era o disco)', async () => {
  localStorage.removeItem('ygo:decks');
  banco = (caminho) => resposta(200, caminho.startsWith('decks_jogador') ? decksDoJogador : []);
  const r = await storage.hydrateDecks();
  assert.equal(r.server, true, 'desistiu por falta de disco');
  assert.deepEqual(storage.listDecks().map((d) => d.name), ['Dragao Branco']);
  assert.equal(storage.listDecks()[0].path, 'player/Dragao Branco.ydk');
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

await t('URL: salvar o seu deck chega ao `salvar_deck`', async () => {
  localStorage.setItem('ygo:decks', '[]');
  let salvou = null;
  banco = (caminho, opts) => {
    if (caminho === 'rpc/salvar_deck') { salvou = JSON.parse(opts.body); return resposta(200, { ok: true }); }
    return resposta(200, []);
  };
  storage.saveDeck(deckDeTeste(), null, (erro) => { throw new Error('recusou: ' + erro); });
  await esperar(() => storage.listDecks()[0]?.path, 'o deck ganhar o caminho do banco');
  assert.equal(salvou?.p_nome, 'teste', 'não chegou ao salvar_deck');
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

await t('URL: a recusa do banco ao salvar CHEGA a quem chamou', async () => {
  localStorage.setItem('ygo:decks', '[]');
  banco = (caminho) => (caminho === 'rpc/salvar_deck'
    ? resposta(400, { message: 'cartas que voce nao possui: 89631139' })
    : resposta(200, []));
  // Uma espera com prazo, e não uma promessa solta: se o recado nunca vier (o
  // defeito), a promessa ficaria pendurada e o Node sairia calado, sem FALHA.
  let erro = null;
  storage.saveDeck(deckDeTeste(), null, (e) => { erro = e; });
  await esperar(() => erro !== null, 'a recusa chegar a quem chamou');
  assert.match(erro, /não possui|nao possui/);
});

// ===================================================== projectboards (tabuleiros)

await t('URL: tabuleiro publicado = salvo; recusado = recusa, nunca download', async () => {
  const { saveProjectBoard, listProjectBoards } = await novo('projectboards.js');
  banco = () => resposta(201);
  const ok = await saveProjectBoard('modo.json', { name: 'Modo', zones: {} });
  assert.equal(ok.ok, true);
  assert.equal(ok.publicado, true);

  banco = () => resposta(403, { message: 'row-level security' });
  const nao = await saveProjectBoard('modo.json', { name: 'Modo', zones: {} });
  assert.equal(nao.ok, false);
  assert.match(nao.error, /admin/);
  assert.equal(baixou, 0, 'baixou arquivo — no editor isso é a cada salvamento automático');

  banco = () => resposta(200, [{ nome: 'modo.json', dados: { name: 'Modo', zones: {} } }]);
  assert.deepEqual((await listProjectBoards()).map((b) => b.deOnde), ['banco']);
  assert.equal(foraDoBanco().length, 0, `bateu fora do banco: ${urls(foraDoBanco())}`);
});

await t('CONTROLE .exe: o tabuleiro vai também ao disco', async () => {
  globalThis.location = LOCAL;
  const { saveProjectBoard } = await novo('projectboards.js');
  banco = () => resposta(201);
  disco = () => resposta(200, { ok: true, path: 'modo.json' });
  const r = await saveProjectBoard('modo.json', { name: 'Modo', zones: {} });
  assert.equal(r.ok, true);
  assert.ok(pedidos.some((p) => p.url === '/__boards/save'), 'não gravou no disco');
});

console.log(`\n  ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);

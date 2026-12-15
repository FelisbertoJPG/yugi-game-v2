// A LUTA da Mesa do Mestre contra monstros (MESA-ONLINE.md §2 e §5; decisão D1: a luta
// roda fora do navegador do jogador).
//
// As regras são o MESMO módulo do protótipo e dos testes (`web/js/mesa/luta.js`): o
// empacotador do Supabase só leva o que está dentro de `supabase/functions/`, então
// `node tools/mesa-classico.mjs` copia o módulo para `../_shared/mesa/` (gerado, no
// .gitignore, nunca editado) e grava ali o `REGRAS_VERSAO`, o hash das fontes, que vai
// em toda resposta e em cada luta.
//
// O que esta função NÃO decide: a economia e a morte. Ela aplica os comandos, guarda o
// estado e o lance por `mesa_luta_gravar`, e é o banco, na mesma transação, que paga as
// fichas e os 25 DP, cria o corpo ou desconta a fuga.
//
//   POST {seq, comandos, protocolo}   com o JWT do jogador
//   GET                               {regras_versao, protocolo} (o conferidor, mesa:check)
//
// Deploy (o dono, à mão): node tools/mesa-classico.mjs, e então
//   npx supabase functions deploy mesa-luta --project-ref <ref> --no-verify-jwt --use-api
// `--no-verify-jwt` porque o JWT é conferido AQUI (no Auth, que aceita as chaves ES256
// do projeto) e o GET do conferidor é público.
import { novaLuta, aplicar, podeDe, PROTOCOLO } from '../_shared/mesa/luta.js';
import { REGRAS_VERSAO } from '../_shared/mesa/versao.js';

const BASE = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const PUBLICA = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, apikey, x-client-info',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
};
const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'content-type': 'application/json' } });

// O dado: crypto.getRandomValues. O d6 com REJEIÇÃO (2^32 não divide por 6: sem ela,
// 1 a 4 sairiam um tiquinho mais). Cada d6 fica em `dados`, na ordem (mesa_lances).
function criarRng() {
  const dados: number[] = [];
  const buf = new Uint32Array(1);
  const u32 = () => { crypto.getRandomValues(buf); return buf[0]; };
  const LIMITE = Math.floor(2 ** 32 / 6) * 6;
  return {
    dados,
    d6: () => { let x = u32(); while (x >= LIMITE) x = u32(); const v = 1 + (x % 6); dados.push(v); return v; },
    // [0, 1) com 53 bits: o plano do inimigo
    sorte: () => ((u32() >>> 5) * 67108864 + (u32() >>> 6)) / 9007199254740992,
  };
}

async function rpc(nome: string, args: Record<string, unknown>) {
  const r = await fetch(`${BASE}/rest/v1/rpc/${nome}`, {
    method: 'POST',
    headers: { apikey: SERVICO, authorization: `Bearer ${SERVICO}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  const corpo = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${nome}: HTTP ${r.status} ${corpo?.message ?? ''}`);
  return corpo;
}

/** Quem chama: o Auth confere o JWT (assinatura e validade) e devolve o usuário. */
async function quem(req: Request): Promise<string | null> {
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return null;
  const r = await fetch(`${BASE}/auth/v1/user`, { headers: { apikey: PUBLICA, authorization: `Bearer ${jwt}` } });
  if (!r.ok) return null;
  return (await r.json().catch(() => null))?.id ?? null;
}

const sha256 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method === 'GET') return json({ regras_versao: REGRAS_VERSAO, protocolo: PROTOCOLO });
  if (req.method !== 'POST') return json({ ok: false, motivo: 'metodo' }, 405);
  const extra = { regras_versao: REGRAS_VERSAO, protocolo: PROTOCOLO };
  try {
    const uid = await quem(req);
    if (!uid) return json({ ok: false, motivo: 'nao_autenticado', ...extra }, 401);
    const pedido = await req.json().catch(() => null);
    // protocolo desigual: a tela diz "atualize a página" em vez de mandar um comando desconhecido
    if (!pedido || pedido.protocolo !== PROTOCOLO) return json({ ok: false, motivo: 'atualize_a_pagina', ...extra }, 426);
    const comandos = Array.isArray(pedido.comandos) ? pedido.comandos.map(String) : null;
    if (!comandos || !Number.isInteger(pedido.seq)) return json({ ok: false, motivo: 'pedido_invalido', ...extra }, 400);
    const hash = await sha256(`luta:${JSON.stringify(comandos)}`);

    const ler = await rpc('mesa_luta_ler', { p_usuario: uid });
    const c = ler?.campanha;
    if (!c) return json({ ok: false, motivo: 'sem_campanha', ...extra }, 409);
    // o reenvio do 4G: o mesmo seq e o mesmo pedido devolvem a resposta guardada, sem rolar (§10.2)
    if (pedido.seq === c.seq - 1 && c.ultima_hash === hash && c.ultima) return json({ ...c.ultima, protocolo: PROTOCOLO });
    if (pedido.seq !== c.seq) return json({ ok: false, motivo: 'fora_de_ordem', seq: c.seq, ...extra }, 409);
    const luta = ler.luta;
    if (!luta) return json({ ok: false, motivo: 'sem_luta', seq: c.seq, ...extra }, 409);

    // o estado guardado, ou a luta nova pelo retrato da largada (§10.8); as poções e a
    // stamina da fuga são as de AGORA, lidas do banco, nunca as do pedido
    const base = luta.estado ?? novaLuta({ heroi: luta.inicio.heroi, monstro: luta.inicio.monstro, cfg: luta.inicio.cfg });
    const estado = { ...base, pocoes: c.pocoes, fuga: !!c.fuga };
    // retomar uma luta já aberta: só a porta, sem gravar nada
    if (!comandos.length && luta.estado) return json({ ok: true, seq: c.seq, turnos: [], estado, pode: podeDe(estado), desfecho: estado.desfecho, ...extra });

    const rng = criarRng();
    const r = aplicar(estado, comandos, rng);
    if (!r.ok) return json({ ok: false, motivo: r.motivo, seq: c.seq, estado: r.estado, pode: r.pode, ...extra }, 422);
    const gravado = await rpc('mesa_luta_gravar', {
      p_usuario: uid, p_luta: luta.id, p_seq: c.seq, p_hash: hash, p_estado: r.estado,
      p_lance: { comandos, dados: rng.dados, turnos: r.turnos, pode: r.pode },
      p_consumo: r.consumo, p_desfecho: r.desfecho, p_regras: REGRAS_VERSAO,
    });
    return json({ ...gravado, protocolo: PROTOCOLO }, gravado?.ok === false ? 409 : 200);
  } catch (e) {
    console.error(e);
    return json({ ok: false, motivo: 'erro', erro: String((e as Error)?.message ?? e), ...extra }, 500);
  }
});

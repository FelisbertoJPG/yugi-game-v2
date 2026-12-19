/**
 * **Os eventos, ligados ou desligados** (19/12/2026).
 *
 * Quem manda é o banco: `conteudo/eventos` guarda `{ <id>: { ligado } }`, a leitura é
 * aberta, e só o admin muda, por `evento_ligar` (migration 0085). Aqui a tela só mostra
 * ou esconde a porta; quem recusa jogar um evento desligado é o servidor.
 *
 * Toda peça de um evento leva `data-evento="<id>"` no HTML (a faixa no [Jogar] da home,
 * a da tela Jogar, a porta da Loja). `data-secao-eventos` marca o bloco que some junto
 * quando não sobra evento nenhum dentro dele.
 *
 * Evento novo: uma linha em EVENTOS, a linha dele em `conteudo/eventos` e as peças com
 * `data-evento`.
 */
import { req } from './supabase.js';

export const EVENTOS = [
  { id: 'bosque', nome: 'Bosque Sombrio', resumo: 'A Mesa do Mestre, com os itens dela na Loja.', arte: 52584282 },
];

const CACHE = 'ygo:eventos';

/** Sem registro, o evento está ligado: era assim antes de existir a chave. */
export const ligado = (dados, id) => dados?.[id]?.ligado !== false;

function doCache() {
  try { return JSON.parse(localStorage.getItem(CACHE)) ?? {}; } catch { return {}; }
}
function guardar(dados) {
  try { localStorage.setItem(CACHE, JSON.stringify(dados)); } catch { /* sem cache, a faixa só demora mais */ }
}

/**
 * O estado publicado. Sem alcançar o banco, devolve o último conhecido e
 * `alcancou: false`; a cópia local só muda quando a leitura chegou lá.
 */
export async function lerEventos() {
  const r = await req('conteudo?select=dados&chave=eq.eventos');
  if (!r.ok || !Array.isArray(r.dados)) return { alcancou: false, dados: doCache() };
  const dados = r.dados[0]?.dados ?? {};
  guardar(dados);
  return { alcancou: true, dados };
}

/** Liga ou desliga, para todo mundo. O banco recusa quem não é admin. */
export async function ligarEvento(id, valor) {
  const r = await req('rpc/evento_ligar', { method: 'POST', body: { p_id: id, p_ligado: valor } });
  if (!r.ok) return { ok: false, error: r.error };
  guardar(r.dados);
  return { ok: true, dados: r.dados };
}

// `style.display`, e não `hidden`: as peças têm `display` na classe, que ganharia dele.
function pintar(dados) {
  for (const el of document.querySelectorAll('[data-evento]')) {
    el.style.display = ligado(dados, el.dataset.evento) ? '' : 'none';
  }
  for (const s of document.querySelectorAll('[data-secao-eventos]')) {
    const sobra = [...s.querySelectorAll('[data-evento]')].some((el) => ligado(dados, el.dataset.evento));
    s.style.display = sobra ? '' : 'none';
  }
}

/** Esconde as portas dos desligados: primeiro pelo último estado conhecido, depois pelo banco. */
export async function aplicarEventos() {
  pintar(doCache());
  pintar((await lerEventos()).dados);
}

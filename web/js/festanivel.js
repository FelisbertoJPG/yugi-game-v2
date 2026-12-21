/**
 * **O LEVEL UP fora do fim de duelo** (21/12/2026) — na home e na tela de
 * progressão, quando o XP chegou sem a pessoa estar olhando (a arena respondeu
 * depois, a aba fechou no meio). Lá a recompensa vem do SERVIDOR com nome e arte;
 * aqui só existe o que a configuração promete (`{tipo, id}`), e este módulo
 * busca o nome e a arte de cada item antes de abrir `mostrarLevelUp`.
 *
 * Tudo é importado na hora: a home abre muito mais vezes do que alguém sobe de
 * nível, e carregar catálogo de ícone e lista de estrutural a cada abertura seria
 * gastar rede com a festa que quase nunca acontece.
 */
import { mostrarLevelUp } from './levelup.js';

/** Os boosters da Loja que destrancam em cada nível (`Map`), ou vazio sem rede. */
export async function boostersQueDestrancam() {
  try {
    const { hydrateBoosters, listShopBoosters } = await import('./boosters.js');
    const { boostersPorNivel } = await import('./niveis.js');
    await hydrateBoosters();
    return boostersPorNivel(listShopBoosters());
  } catch { return new Map(); }
}

/**
 * `niveis`: os números cruzados; `cfg`: a configuração (`carregarNiveis`).
 * `arte(id)` desenha a carta do jeito da tela (com as do Card Builder).
 */
export async function festejarNiveis(niveis, cfg, { arte, nomeDe } = {}) {
  if (!niveis?.length) return;
  const lista = niveis.map((n) => ({ nivel: n, recompensa: cfg?.recompensas?.[n] ?? null }));
  const itens = lista.flatMap((x) => x.recompensa?.itens ?? []);
  const nomes = new Map(), imagens = new Map();
  try {
    const ic = itens.filter((i) => i.tipo === 'icone').map((i) => i.id);
    if (ic.length) {
      const { catalogo, artesDe, caminhoDoIcone } = await import('./icones.js');
      for (const i of await catalogo({ comArte: false })) nomes.set(`icone:${i.id}`, i.nome);
      const artes = await artesDe(ic);
      for (const id of ic) imagens.set(`icone:${id}`, caminhoDoIcone(artes.get(id)));
    }
    if (itens.some((i) => i.tipo === 'estrutural')) {
      const { listarEstruturais } = await import('./estruturais.js');
      for (const d of await listarEstruturais()) nomes.set(`estrutural:${d.id}`, d.nome ?? d.id);
    }
  } catch { /* sem rede: o item aparece pelo id, a festa acontece igual */ }
  const destrancam = await boostersQueDestrancam();
  await mostrarLevelUp({
    niveis: lista,
    // A arte é sempre a da tela que chama: montar a URL aqui deixaria de fora as
    // cartas do Card Builder (`cartascustom.test.mjs` cobra isso).
    arte: arte ?? (() => ''),
    nomeDe,
    nomeDoItem: (it) => nomes.get(`${it.tipo}:${it.id}`) ?? it.id,
    imagemDoItem: (it) => imagens.get(`${it.tipo}:${it.id}`) ?? null,
    boostersDe: (n) => destrancam.get(n) ?? [],
  });
}

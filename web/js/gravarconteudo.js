/**
 * **Publicar um documento de `conteudo` e ESPERAR o banco responder.**
 *
 * O `pushFile` é dispara-e-esquece: grava no disco (no `.exe` e no `npm run dev`)
 * e no banco, e o resultado chega depois, pelo `aoGravar`. As telas de admin que
 * dizem "publicado" precisam desse resultado — sem ele, a tela dizia "salvo"
 * enquanto o banco recusava (a RLS exige admin, e a chave tem de estar na trava
 * `conteudo_chave_check`). Era o que o `ordenar.js` fazia à mão; aqui é um lugar só.
 */
import { pushFile, aoGravar } from './projectstore.js';

/** @returns {Promise<{ok: boolean, erro?: string}>} */
export function publicarConteudo(chave, doc) {
  return new Promise((resolve) => {
    aoGravar(chave, (r) => {
      aoGravar(chave, null);
      resolve(r?.banco && !r.banco.ok ? { ok: false, erro: r.banco.erro } : { ok: true });
    });
    pushFile(chave, doc);
  });
}

/** O id de texto de uma coisa nova, único entre os que existem (`deck-do-wevil-2`). */
export function idLivre(nome, existentes) {
  const base = String(nome ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'item';
  const tem = (id) => Object.prototype.hasOwnProperty.call(existentes ?? {}, id);
  if (!tem(base)) return base;
  let n = 2;
  while (tem(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

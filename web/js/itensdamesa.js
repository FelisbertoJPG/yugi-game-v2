/**
 * Os itens da Mesa do Mestre fora da Mesa: o nome, o que fazem e o desenho. Quem usa é a
 * Loja (a venda por DP), a tela de Presentes do admin e o popup do presente na home.
 * O preço e a entrega são do servidor (migrations 0073 e 0086).
 */
export const ITENS_DA_MESA = {
  pocao: { nome: 'Poção de vida', faz: 'mais 8 de vida, no mapa ou na luta', svg: "<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><path d=\"M16 4h8v4l-1 1v5c5 2 9 6 9 12 0 7-5 11-12 11S8 33 8 26c0-6 4-10 9-12V9l-1-1z\" fill=\"#2a2e33\" stroke=\"#ece7db\" stroke-width=\"1.5\"/><path d=\"M10.2 25c.5-2.6 2.3-4.4 4.3-5h11c2 .6 3.8 2.4 4.3 5 .9 5.6-3.4 10-9.8 10s-10.7-4.4-9.8-10z\" fill=\"#c84a72\"/></svg>" },
  vigor: { nome: 'Poção de vigor', faz: 'a stamina cheia de uma vez', svg: "<svg viewBox=\"0 0 40 40\" aria-hidden=\"true\"><path d=\"M16 4h8v4l-1 1v5c5 2 9 6 9 12 0 7-5 11-12 11S8 33 8 26c0-6 4-10 9-12V9l-1-1z\" fill=\"#2a2e33\" stroke=\"#ece7db\" stroke-width=\"1.5\"/><path d=\"M10.2 25c.5-2.6 2.3-4.4 4.3-5h11c2 .6 3.8 2.4 4.3 5 .9 5.6-3.4 10-9.8 10s-10.7-4.4-9.8-10z\" fill=\"#6fbf8e\"/></svg>" },
  reviver: { nome: 'Reviver', faz: 'levanta na hora um jogador caído', svg: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="11" r="6" fill="none" stroke="#e8c46a" stroke-width="3.5"/><path d="M20 17v19M12 23h16" stroke="#e8c46a" stroke-width="3.5"/></svg>' },
};

/** O desenho como endereço de imagem, para um `<img>`. Id desconhecido: null. */
export function arteDoItemDaMesa(id) {
  const svg = ITENS_DA_MESA[id]?.svg;
  if (!svg) return null;
  return `data:image/svg+xml,${encodeURIComponent(svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '))}`;
}

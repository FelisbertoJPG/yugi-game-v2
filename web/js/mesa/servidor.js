// A MESA DO MESTRE falando com o servidor (MESA-ONLINE.md §5). A tela não decide
// nada que valha alguma coisa: cada ação é um pedido, e o que volta é o estado
// inteiro de novo (`estado`), que a tela redesenha.
//
// Toda função que muda algo leva o `seq` da campanha. Repetir o MESMO pedido com o
// MESMO seq devolve a mesma resposta sem fazer de novo (o 4G caiu no meio), e por
// isso a falha de rede é repetida uma vez aqui, com os mesmos argumentos. Um seq
// velho com outro pedido volta `{ok: false, motivo: 'fora_de_ordem', estado}`, e a
// tela só redesenha.
//
// A luta contra monstros vai para a Edge Function `mesa-luta` (D1: a luta roda fora
// do navegador). O chefe é um duelo de verdade: `chefeIniciar` devolve o duelo, e a
// tela o leva para `duel.html`.
import { req, tokenValido, SUPABASE_URL, SUPABASE_KEY } from '../supabase.js';
import { PROTOCOLO } from './luta.js';

const LUTA = `${SUPABASE_URL}/functions/v1/mesa-luta`;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function chamar(fn, args = {}) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const r = await req(`rpc/${fn}`, { method: 'POST', body: args });
    if (r.ok) return r.dados ?? { ok: false, motivo: 'vazio' };
    // sem rede: tenta mais uma vez o MESMO pedido (o seq garante que não repete o efeito)
    if (r.status === 0 && tentativa === 0) { await espera(900); continue; }
    return { ok: false, motivo: r.status === 0 ? 'sem_rede' : r.status === 401 ? 'nao_autenticado' : 'erro', erro: r.error };
  }
  return { ok: false, motivo: 'sem_rede' };
}

export const estado = () => chamar('mesa_estado');
export const comecar = () => chamar('mesa_comecar');
export const resortear = () => chamar('mesa_resortear');
export const andar = (seq, casa) => chamar('mesa_andar', { p_seq: seq, p_casa: casa });
export const trocarArea = (seq, area) => chamar('mesa_trocar_area', { p_seq: seq, p_area: area });
export const beber = (seq, item = 'pocao') => chamar('mesa_beber_pocao', { p_seq: seq, p_item: item });
export const trocar = (seq, item) => chamar('mesa_trocar', { p_seq: seq, p_item: item });
export const resgatar = (seq, corpo, modo) => chamar('mesa_resgatar', { p_seq: seq, p_corpo: corpo, p_modo: modo });
export const largarCorpo = (seq) => chamar('mesa_largar_corpo', { p_seq: seq });
export const chefeIniciar = (seq, deck) => chamar('mesa_chefe_iniciar', { p_seq: seq, p_deck: deck });
export const chefeRecuar = (seq) => chamar('mesa_chefe_recuar', { p_seq: seq });
export const chefeDados = (seq) => chamar('mesa_chefe_dados', { p_seq: seq });
export const desenhar = (seq) => chamar('mesa_desenhar', { p_seq: seq });
export const outros = (area) => chamar('mesa_outros', { p_area: area });

/**
 * Uma jogada da luta: `comandos` é `[]` (abrir ou retomar), `['atacar']`,
 * `['defender', 'pocao']`... Devolve `{ok, seq, turnos, estado, pode, desfecho,
 * premio?, caido?, mesa?}`; `mesa` é o estado da Mesa quando a luta acaba.
 */
export async function luta(seq, comandos) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    try {
      const token = await tokenValido();
      if (!token) return { ok: false, motivo: 'nao_autenticado' };
      const r = await fetch(LUTA, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ seq, comandos, protocolo: PROTOCOLO }),
      });
      return (await r.json().catch(() => null)) ?? { ok: false, motivo: 'erro' };
    } catch {
      if (tentativa === 0) { await espera(900); continue; }
      return { ok: false, motivo: 'sem_rede' };
    }
  }
  return { ok: false, motivo: 'sem_rede' };
}

/** O texto de cada recusa do servidor, para o Mestre dizer em vez de um código. */
export const MOTIVOS = {
  sem_rede: 'Sem conexão. Confira a internet e toque de novo.',
  nao_autenticado: 'A sua sessão acabou. Entre de novo na conta.',
  fora_de_ordem: 'A mesa estava um passo à frente. Já arrumei.',
  devagar: 'Calma: um passo de cada vez.',
  caido: 'Você está caído. Espere um resgate, ou que o dia passe.',
  encontro_pendente: 'Resolva o que está na sua frente primeiro.',
  longe: 'Só dá para andar para uma casa ao lado.',
  nao_vista: 'Essa casa ainda está na névoa.',
  bloqueio: 'Por ali não se passa.',
  selada: 'Raízes grossas fecham a saída. Falta a Chave de Raiz.',
  muitas_lutas: 'Lutas demais em pouco tempo. Respire um pouco.',
  sem_stamina: 'Sem vigor para isso. Ele volta com o tempo, ou com uma poção de vigor.',
  carregando: 'Largue o corpo antes de trocar de área.',
  area_fechada: 'Essa área ainda está fechada.',
  area_sem_mapa: 'Essa área ainda não abriu. Volte em breve.',
  evento_desligado: 'O Bosque Sombrio está fechado no momento. A sua campanha fica guardada e continua daqui quando ele reabrir.',
  campanha_nova_em_breve: 'Campanha nova: em breve.',
  ja_tem_campanha: 'Você já tem uma campanha em andamento.',
  ja_resorteou: 'O sorteio de novo já foi usado: este é o seu Game Master.',
  campanha_andando: 'A campanha já começou: o Game Master é este até o fim.',
  sem_campanha: 'Você ainda não começou a campanha.',
  atualize_a_pagina: 'O jogo foi atualizado. Recarregue a página.',
  // itens e troca
  sem_item: 'Você não tem esse item.',
  item_desconhecido: 'Esse item não existe na mesa.',
  vida_cheia: 'A sua vida já está cheia.',
  stamina_cheia: 'A sua stamina já está cheia.',
  sem_fichas: 'Fichas de menos para essa troca.',
  na_luta_e_pela_luta: 'Na luta, a poção se bebe pelo botão da luta.',
  // a luta
  sem_luta: 'Essa luta já acabou.',
  luta_fechada: 'Essa luta já acabou.',
  pedido_invalido: 'A mesa não entendeu esse pedido. Recarregue a página.',
  // o resgate (§6)
  conta_nova: 'Contas com menos de 7 dias ainda não podem resgatar.',
  mesmo_par: 'Você já resgatou esse jogador nesta semana.',
  limite_do_dia: 'Você já fez os resgates de hoje.',
  sem_reviver: 'Você não tem um Reviver.',
  ja_carrega: 'Você já está carregando alguém.',
  pegadas: 'Esse corpo já foi carregado vezes demais.',
  ja_levantou: 'Ele já levantou.',
  proprio_corpo: 'Esse corpo é o seu.',
  nada_nas_costas: 'Você não está carregando ninguém.',
  nas_costas: 'Largue o corpo antes.',
  // o chefe (§7)
  sem_chefe: 'Não tem chefe nenhum aqui.',
  deck_fora_do_evento: 'Esse deck não é um deck do evento que você tem.',
  deck_nao_montado: 'Esse deck do evento ainda não foi montado. Volte em breve.',
  chefe_nao_configurado: 'O chefe desta área ainda não chegou. Volte em breve.',
  chefe_dormindo: 'O chefe ainda dorme. Ele acorda em breve.',
  // a Moldura (0088)
  sem_moldura: 'Você não tem nenhuma Moldura.',
  nada_a_desenhar: 'A luta já passou. Só dá para desenhar logo depois de vencer.',
  tres_copias: 'Você já tem 3 cópias desta carta no deck.',
};
export const motivo = (r) => MOTIVOS[r?.motivo] ?? (r?.erro ? `Algo deu errado: ${r.erro}` : 'Algo deu errado. Tente de novo.');

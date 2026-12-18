using System.Collections.Generic;

namespace DuelServer
{
    /// <summary>
    /// **DECLARAR O NOME DE UMA CARTA**: o filtro da MSG_ANNOUNCE_CARD (142).
    ///
    /// A carta que pede "declare 1 nome de carta" (a Primite Howl, a Prohibition, a
    /// Mind Crush) passa ao motor um FILTRO em notação polonesa reversa: uma pilha
    /// de valores e OPCODE_* (`constant.lua:768`). A Primite Howl manda
    /// `{TYPE_NORMAL, OPCODE_ISTYPE}`, "o tipo da carta tem o bit de Normal".
    /// Quando a resposta chega, o motor avalia o filtro na carta declarada e, se
    /// ela não passar, responde RETRY.
    ///
    /// Avaliar AQUI, carta a carta do cards.cdb, é o que deixa a tela oferecer só
    /// o que o motor aceita, e a trava recusar o resto antes de ele recusar.
    /// O filtro não sobe para o navegador porque os OPCODE passam de 2^53
    /// (0x4000010200000000) e chegariam tortos a um `Number` do JS.
    ///
    /// Segue o `field::is_declarable` do ocgcore (edo9300), reconstruído sem o
    /// fonte C++ à mão (ele não está no repositório), com as regras do fim: carta
    /// com `alias` (arte alternativa, Harpie Lady 1) só com OPCODE_ALLOW_ALIASES,
    /// Token só com OPCODE_ALLOW_TOKENS, e os dois Neo-Spacian de exceção. O
    /// `--test-primite-howl` confere contra o motor o filtro da Primite Howl;
    /// os outros opcodes não foram medidos. Se a cópia divergir, o jogador NÃO
    /// trava: o RETRY devolve a mesma pergunta à tela (`Advance`).
    /// </summary>
    public static class DeclararCarta
    {
        public const ulong OPCODE_ADD = 0x4000000000000000,
                           OPCODE_SUB = 0x4000000100000000,
                           OPCODE_MUL = 0x4000000200000000,
                           OPCODE_DIV = 0x4000000300000000,
                           OPCODE_AND = 0x4000000400000000,
                           OPCODE_OR = 0x4000000500000000,
                           OPCODE_NEG = 0x4000000600000000,
                           OPCODE_NOT = 0x4000000700000000,
                           OPCODE_BAND = 0x4000000800000000,
                           OPCODE_BOR = 0x4000000900000000,
                           OPCODE_BNOT = 0x4000001000000000,
                           OPCODE_BXOR = 0x4000001100000000,
                           OPCODE_LSHIFT = 0x4000001200000000,
                           OPCODE_RSHIFT = 0x4000001300000000,
                           OPCODE_ALLOW_ALIASES = 0x4000001400000000,
                           OPCODE_ALLOW_TOKENS = 0x4000001500000000,
                           OPCODE_ISCODE = 0x4000010000000000,
                           OPCODE_ISSETCARD = 0x4000010100000000,
                           OPCODE_ISTYPE = 0x4000010200000000,
                           OPCODE_ISRACE = 0x4000010300000000,
                           OPCODE_ISATTRIBUTE = 0x4000010400000000,
                           OPCODE_GETCODE = 0x4000010500000000,
                           OPCODE_GETSETCARD = 0x4000010600000000,
                           OPCODE_GETTYPE = 0x4000010700000000,
                           OPCODE_GETRACE = 0x4000010800000000,
                           OPCODE_GETATTRIBUTE = 0x4000010900000000;

        const uint TYPE_MONSTER = 0x1, TYPE_TOKEN = 0x4000;
        const uint CARD_MARINE_DOLPHIN = 78734254, CARD_TWINKLE_MOSS = 13857930;

        /// <summary>O que o filtro pergunta de uma carta: as colunas do cards.cdb.</summary>
        public readonly record struct Dados(uint code, uint alias, uint type, ulong race,
                                            uint attribute, ushort[] setcodes);

        /// <summary>Esta carta passa no filtro? (o `is_declarable` do motor)</summary>
        public static bool Declaravel(Dados cd, IReadOnlyList<ulong> filtro)
        {
            bool alias = false, token = false;
            if (filtro != null && filtro.Count > 0)
            {
                var pilha = new Stack<ulong>();
                foreach (ulong op in filtro)
                {
                    switch (op)
                    {
                        case OPCODE_ADD: Dois(pilha, (a, b) => a + b); break;
                        case OPCODE_SUB: Dois(pilha, (a, b) => a - b); break;
                        case OPCODE_MUL: Dois(pilha, (a, b) => a * b); break;
                        case OPCODE_DIV: Dois(pilha, (a, b) => b == 0 ? 0 : a / b); break;
                        case OPCODE_AND: Dois(pilha, (a, b) => a != 0 && b != 0 ? 1UL : 0UL); break;
                        case OPCODE_OR: Dois(pilha, (a, b) => a != 0 || b != 0 ? 1UL : 0UL); break;
                        case OPCODE_BAND: Dois(pilha, (a, b) => a & b); break;
                        case OPCODE_BOR: Dois(pilha, (a, b) => a | b); break;
                        case OPCODE_BXOR: Dois(pilha, (a, b) => a ^ b); break;
                        case OPCODE_LSHIFT: Dois(pilha, (a, b) => a << (int)b); break;
                        case OPCODE_RSHIFT: Dois(pilha, (a, b) => a >> (int)b); break;
                        case OPCODE_NEG: Um(pilha, a => unchecked(0UL - a)); break;
                        case OPCODE_NOT: Um(pilha, a => a == 0 ? 1UL : 0UL); break;
                        case OPCODE_BNOT: Um(pilha, a => ~a); break;
                        case OPCODE_ALLOW_ALIASES: alias = true; break;
                        case OPCODE_ALLOW_TOKENS: token = true; break;
                        case OPCODE_ISCODE: Um(pilha, a => cd.code == (uint)a ? 1UL : 0UL); break;
                        case OPCODE_ISSETCARD:
                            Um(pilha, a => DatabaseManager.CasaArquetipo((long)(a & 0xffff), cd.setcodes ?? System.Array.Empty<ushort>()) ? 1UL : 0UL);
                            break;
                        case OPCODE_ISTYPE: Um(pilha, a => cd.type & a); break;
                        case OPCODE_ISRACE: Um(pilha, a => cd.race & a); break;
                        case OPCODE_ISATTRIBUTE: Um(pilha, a => cd.attribute & a); break;
                        case OPCODE_GETCODE: pilha.Push(cd.code); break;
                        case OPCODE_GETTYPE: pilha.Push(cd.type); break;
                        case OPCODE_GETRACE: pilha.Push(cd.race); break;
                        case OPCODE_GETATTRIBUTE: pilha.Push(cd.attribute); break;
                        default: pilha.Push(op); break;
                    }
                }
                if (pilha.Count != 1 || pilha.Peek() == 0) return false;
            }
            // Os dois Neo-Spacian com alias que são cartas DISTINTAS ("também é
            // tratada como Aqua Dolphin / Glow Moss"): o motor os deixa declarar.
            if (cd.code == CARD_MARINE_DOLPHIN || cd.code == CARD_TWINKLE_MOSS) return true;
            bool tokenMonstro = (cd.type & (TYPE_MONSTER | TYPE_TOKEN)) == (TYPE_MONSTER | TYPE_TOKEN);
            return (alias || cd.alias == 0) && (token || !tokenMonstro);
        }

        // Operando a menos: o motor ignora o opcode, e a cópia também.
        static void Dois(Stack<ulong> p, System.Func<ulong, ulong, ulong> f)
        {
            if (p.Count < 2) return;
            ulong b = p.Pop(), a = p.Pop();
            p.Push(unchecked(f(a, b)));
        }

        static void Um(Stack<ulong> p, System.Func<ulong, ulong> f)
        {
            if (p.Count < 1) return;
            p.Push(unchecked(f(p.Pop())));
        }
    }
}

using System;
using System.Collections.Generic;

namespace DuelServer
{
    /// <summary>
    /// **O filtro de uma carta, AVALIADO para um monstro** — a linha do `return`
    /// de uma função-filtro do Lua (`function s.filter(c,e,tp)`), com `and`,
    /// `or`, `not` e parênteses.
    ///
    /// Nasceu com o cérebro do Majestic (09/12/2026). O leitor que já existia,
    /// <see cref="DatabaseManager.ExigenciaDaReanimacao"/>, lê só uma corrente de
    /// `and` — e as cartas que trazem as peças do Majestic Star Dragon de volta
    /// estão justamente fora disso: a **Synchro Rumble** filtra por
    /// `(Tuner or (Nível 7/8 and Dragão and Sincro))`, a **Stardust Flash** e a
    /// **Stardust Illumination** por arquétipo (`IsSetCard`), e a tributação do
    /// **Stardust Wurm** por `IsLevel(1)` e `not c:IsCode(id)`. Sem ler essas
    /// formas, o cérebro não sabe que a Rumble traz o Majestic Dragon.
    ///
    /// Não substitui o leitor antigo de propósito: ele devolve FORMAS (para o
    /// Foolish Burial escolher entre alvos) e tem suítes inteiras apoiadas nele.
    /// Este responde uma pergunta só — *"este filtro aceita ESTE monstro?"* — e
    /// responde em TRÊS valores: sim, não, ou **não sei** (`null`). Termo que o
    /// avaliador não conhece vira "não sei", e quem pergunta trata isso como "não
    /// conte com esta carta" — o silêncio barato de sempre. A lógica é a de
    /// Kleene: `falso and ?` é falso, `verdadeiro or ?` é verdadeiro, e só o que
    /// realmente depende do desconhecido fica desconhecido.
    ///
    /// Os termos que dependem do MOMENTO (`IsCanBeSpecialSummoned`,
    /// `IsAbleToGrave`, `IsFaceup`, `IsLocation`…) contam como verdadeiros: a
    /// pergunta é sobre QUEM a carta alcança, e a hora quem confere é o motor,
    /// que só oferece a carta com a condição cumprida.
    /// </summary>
    internal static class FiltroLua
    {
        /// <summary>
        /// Avalia `expr` para o monstro `alvo`. `dono` é a carta dona do filtro
        /// (o `id` do script). `null` = não sei ler.
        /// </summary>
        public static bool? Avaliar(string expr, DatabaseManager db, uint dono, uint alvo)
        {
            if (string.IsNullOrWhiteSpace(expr)) return null;
            List<string> toks;
            try { toks = Tokens(expr); }
            catch { return null; }
            int i = 0;
            var r = Ou(toks, ref i, db, dono, alvo, out bool ok);
            return ok && i == toks.Count ? r : null;
        }

        // ---------------------------------------------------------- tokens

        static List<string> Tokens(string s)
        {
            var t = new List<string>();
            int i = 0;
            while (i < s.Length)
            {
                char ch = s[i];
                if (char.IsWhiteSpace(ch)) { i++; continue; }
                if (ch == '(' || ch == ')') { t.Add(ch.ToString()); i++; continue; }
                if (char.IsLetterOrDigit(ch) || ch == '_')
                {
                    int ini = i;
                    while (i < s.Length && (char.IsLetterOrDigit(s[i]) || s[i] == '_' || s[i] == '.' || s[i] == ':')) i++;
                    // Chamada: a palavra seguida de `(` leva os argumentos junto,
                    // com os parênteses balanceados — `c:IsType(TYPE_TUNER)` é UM
                    // termo, e o `(` de dentro não é agrupamento.
                    if (i < s.Length && s[i] == '(' && s.Substring(ini, i - ini).IndexOfAny(new[] { ':', '.' }) >= 0)
                    {
                        int prof = 0;
                        while (i < s.Length)
                        {
                            if (s[i] == '(') prof++;
                            else if (s[i] == ')') { prof--; if (prof == 0) { i++; break; } }
                            i++;
                        }
                        if (prof != 0) throw new FormatException("parenteses");
                    }
                    t.Add(s.Substring(ini, i - ini));
                    continue;
                }
                // `~=`, `==`, `<`, `>`, `#`…: comparação, que este leitor não
                // avalia. Vira um termo opaco — "não sei".
                int j = i;
                while (j < s.Length && !char.IsWhiteSpace(s[j]) && s[j] != '(' && s[j] != ')'
                       && !char.IsLetterOrDigit(s[j]) && s[j] != '_') j++;
                t.Add(s.Substring(i, Math.Max(1, j - i)));
                i = Math.Max(i + 1, j);
            }
            return t;
        }

        // ---------------------------------------------------------- gramática
        //   ou  := e ('or' e)*
        //   e   := nao ('and' nao)*
        //   nao := 'not' nao | '(' ou ')' | termo

        static bool? Ou(List<string> t, ref int i, DatabaseManager db, uint dono, uint alvo, out bool ok)
        {
            var r = E(t, ref i, db, dono, alvo, out ok);
            while (ok && i < t.Count && t[i] == "or")
            {
                i++;
                var b = E(t, ref i, db, dono, alvo, out ok);
                r = (r == true || b == true) ? true : (r == null || b == null) ? null : false;
            }
            return r;
        }

        static bool? E(List<string> t, ref int i, DatabaseManager db, uint dono, uint alvo, out bool ok)
        {
            var r = Nao(t, ref i, db, dono, alvo, out ok);
            while (ok && i < t.Count && t[i] == "and")
            {
                i++;
                var b = Nao(t, ref i, db, dono, alvo, out ok);
                r = (r == false || b == false) ? false : (r == null || b == null) ? null : true;
            }
            return r;
        }

        static bool? Nao(List<string> t, ref int i, DatabaseManager db, uint dono, uint alvo, out bool ok)
        {
            ok = true;
            if (i >= t.Count) { ok = false; return null; }
            if (t[i] == "not")
            {
                i++;
                var r = Nao(t, ref i, db, dono, alvo, out ok);
                return r == null ? null : !r;
            }
            if (t[i] == "(")
            {
                i++;
                var r = Ou(t, ref i, db, dono, alvo, out ok);
                if (!ok || i >= t.Count || t[i] != ")") { ok = false; return null; }
                i++;
                return r;
            }
            if (t[i] == ")" || t[i] == "and" || t[i] == "or") { ok = false; return null; }
            return Termo(t[i++], db, dono, alvo);
        }

        // ---------------------------------------------------------- termos

        static bool? Termo(string termo, DatabaseManager db, uint dono, uint alvo)
        {
            if (termo == "true") return true;
            if (termo == "false") return false;
            if (!termo.StartsWith("c:", StringComparison.Ordinal)) return null;   // `ss`, `Duel.X(...)`, comparação
            int p = termo.IndexOf('(');
            if (p < 0 || !termo.EndsWith(")")) return null;
            string fn = termo.Substring(2, p - 2);
            var args = Args(termo.Substring(p + 1, termo.Length - p - 2));
            var st = db.Stats(alvo);

            switch (fn)
            {
                // O MOMENTO, não a identidade — quem confere é o motor.
                case "IsCanBeSpecialSummoned":
                case "IsAbleToHand":
                case "IsAbleToGrave":
                case "IsAbleToGraveAsCost":
                case "IsAbleToDeck":
                case "IsAbleToExtra":
                case "IsAbleToRemove":
                case "IsControler":
                case "IsFaceup":
                case "IsLocation":
                case "IsCanBeSynchroMaterial":
                case "IsCanBeEffectTarget":
                    return true;

                case "IsMonster": return st.IsMonster;
                case "IsSpell": return st.IsSpell;
                case "IsTrap": return st.IsTrap;
                case "IsSpellTrap": return st.IsSpell || st.IsTrap;
                case "HasLevel":
                    return st.IsMonster && (st.Type & (TYPE_XYZ | TYPE_LINK)) == 0;

                case "IsType":      return Mascara(args, db, out long ty) ? (st.Type & ty) != 0 : null;
                case "IsRace":      return Mascara(args, db, out long ra) ? ((long)st.Race & ra) != 0 : null;
                case "IsAttribute": return Mascara(args, db, out long at) ? ((long)st.Attribute & at) != 0 : null;

                case "IsLevel":
                {
                    if (!st.IsMonster) return false;
                    foreach (var a in args)
                    {
                        long n = db.ValorLua(a);
                        if (n < 0) return null;
                        if (st.Level == n) return true;
                    }
                    return false;
                }
                case "IsLevelBelow":
                case "IsLevelAbove":
                {
                    if (args.Count < 1) return null;
                    long n = db.ValorLua(args[0]);
                    if (n < 0) return null;
                    if (!st.IsMonster) return false;
                    return fn == "IsLevelBelow" ? st.Level <= n : st.Level >= n;
                }

                case "IsCode":
                {
                    foreach (var a in args)
                    {
                        long n = a == "id" ? dono : db.ValorLua(a);
                        if (n <= 0) return null;
                        if (alvo == n) return true;
                    }
                    return false;
                }

                case "IsSetCard":
                {
                    if (args.Count < 1) return null;
                    long s = db.ValorLua(args[0]);
                    if (s <= 0) return null;
                    return DatabaseManager.CasaArquetipo(s, db.Arquetipos(alvo));
                }

                default: return null;   // termo que eu não sei ler
            }
        }

        const uint TYPE_XYZ = 0x800000, TYPE_LINK = 0x4000000;

        /// <summary>O PRIMEIRO argumento como máscara (`A|B` ou `A+B`). Os
        /// seguintes de `IsType(TYPE_TUNER,sc,sumtype,tp)` são de contexto.</summary>
        static bool Mascara(List<string> args, DatabaseManager db, out long m)
        {
            m = 0;
            if (args.Count < 1) return false;
            foreach (var parte in args[0].Split('|', '+'))
            {
                long n = db.ValorLua(parte);
                if (n <= 0) return false;
                m |= n;
            }
            return true;
        }

        static List<string> Args(string s)
        {
            var r = new List<string>();
            int prof = 0, ini = 0;
            for (int i = 0; i < s.Length; i++)
            {
                char ch = s[i];
                if (ch == '(' || ch == '{') prof++;
                else if (ch == ')' || ch == '}') prof--;
                else if (ch == ',' && prof == 0) { r.Add(s.Substring(ini, i - ini).Trim()); ini = i + 1; }
            }
            string ult = s.Substring(ini).Trim();
            if (ult.Length > 0 || r.Count > 0) r.Add(ult);
            return r;
        }
    }
}

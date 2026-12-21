#!/usr/bin/env python3
"""
Gerador do banco local de dados de Yu-Gi-Oh!.

Le o cards.cdb e os scripts .lua extraidos do ygopro (pasta StreamingAssets do
projeto Unity) e emite um dataset decodificado, pronto para ser consumido por
uma aplicacao web sem Unity, sem ocgcore.dll e sem SQLite.

As constantes NAO sao hardcoded: elas sao parseadas de constant.lua e de
archetype_setcode_constants.lua, que sao a fonte de verdade do proprio motor.

Uso:
    python tools/build.py [--source <pasta YGODemo>] [--out <pasta data>]

Requer apenas a stdlib do Python 3.
"""

import argparse
import json
import os
import re
import shutil
import sqlite3
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)

DEFAULT_SOURCE = os.path.normpath(os.path.join(
    PROJECT, "..", "duel_academy", "Assets", "StreamingAssets", "YGODemo"))
DEFAULT_OUT = os.path.join(PROJECT, "data")

# Valor sentinela do ygopro para ATK/DEF "?"
UNKNOWN_STAT = -2


# ---------------------------------------------------------------------------
# Parsing das constantes direto do Lua (fonte de verdade do motor)
# ---------------------------------------------------------------------------

CONST_RE = re.compile(
    r"^([A-Z][A-Z0-9_]*)\s*=\s*(0x[0-9a-fA-F]+|\d+)\s*(?:--.*)?$", re.M)


def parse_lua_constants(path):
    """Extrai `NOME = <numero>` de um arquivo .lua. Ignora expressoes (A|B)."""
    with open(path, encoding="utf-8", errors="replace") as fh:
        text = fh.read()
    out = {}
    for name, raw in CONST_RE.findall(text):
        out[name] = int(raw, 16) if raw.lower().startswith("0x") else int(raw)
    return out


def group_by_prefix(constants, prefix):
    """Retorna {valor: sufixo} para constantes com um dado prefixo.

    Descarta valores que nao sao potencia de dois (agregados como
    TYPE_EXTRA ou RACE_ALL) para que a decodificacao de flags fique limpa.
    """
    out = {}
    for name, value in constants.items():
        if not name.startswith(prefix + "_"):
            continue
        if value <= 0 or (value & (value - 1)) != 0:
            continue  # nao e' bit unico
        out[value] = name[len(prefix) + 1:]
    return out


# ---------------------------------------------------------------------------
# Rotulos legiveis
# ---------------------------------------------------------------------------

RACE_LABELS = {
    "WARRIOR": "Warrior", "SPELLCASTER": "Spellcaster", "FAIRY": "Fairy",
    "FIEND": "Fiend", "ZOMBIE": "Zombie", "MACHINE": "Machine", "AQUA": "Aqua",
    "PYRO": "Pyro", "ROCK": "Rock", "WINGEDBEAST": "Winged Beast",
    "PLANT": "Plant", "INSECT": "Insect", "THUNDER": "Thunder",
    "DRAGON": "Dragon", "BEAST": "Beast", "BEASTWARRIOR": "Beast-Warrior",
    "DINOSAUR": "Dinosaur", "FISH": "Fish", "SEASERPENT": "Sea Serpent",
    "REPTILE": "Reptile", "PSYCHIC": "Psychic", "DIVINE": "Divine-Beast",
    "CREATORGOD": "Creator God", "WYRM": "Wyrm", "CYBERSE": "Cyberse",
    "ILLUSION": "Illusion", "CYBORG": "Cyborg",
    "MAGICALKNIGHT": "Magical Knight", "HIGHDRAGON": "High Dragon",
    "OMEGAPSYCHIC": "Omega Psychic", "CELESTIALWARRIOR": "Celestial Warrior",
    "GALAXY": "Galaxy", "YOKAI": "Yokai",
}

ATTRIBUTE_LABELS = {
    "EARTH": "EARTH", "WATER": "WATER", "FIRE": "FIRE", "WIND": "WIND",
    "LIGHT": "LIGHT", "DARK": "DARK", "DIVINE": "DIVINE",
}

# Ordem canonica em que os subtipos de monstro aparecem no card text
MONSTER_TYPE_ORDER = [
    "RITUAL", "FUSION", "SYNCHRO", "XYZ", "LINK", "PENDULUM", "MAXIMUM",
    "TOON", "SPIRIT", "UNION", "GEMINI", "FLIP", "TUNER", "NORMAL", "EFFECT",
]
MONSTER_TYPE_LABELS = {
    "RITUAL": "Ritual", "FUSION": "Fusion", "SYNCHRO": "Synchro", "XYZ": "Xyz",
    "LINK": "Link", "PENDULUM": "Pendulum", "MAXIMUM": "Maximum",
    "TOON": "Toon", "SPIRIT": "Spirit", "UNION": "Union", "GEMINI": "Gemini",
    "FLIP": "Flip", "TUNER": "Tuner", "NORMAL": "Normal", "EFFECT": "Effect",
}

SPELL_SUBTYPE_LABELS = [
    ("QUICKPLAY", "Quick-Play"), ("CONTINUOUS", "Continuous"),
    ("EQUIP", "Equip"), ("FIELD", "Field"), ("RITUAL", "Ritual"),
]
TRAP_SUBTYPE_LABELS = [("COUNTER", "Counter"), ("CONTINUOUS", "Continuous")]

# Ordem visual dos link markers (grid 3x3, de cima para baixo)
LINK_MARKER_ORDER = [
    "TOP_LEFT", "TOP", "TOP_RIGHT", "LEFT", "RIGHT",
    "BOTTOM_LEFT", "BOTTOM", "BOTTOM_RIGHT",
]
LINK_MARKER_LABELS = {
    "TOP_LEFT": "↖", "TOP": "↑", "TOP_RIGHT": "↗", "LEFT": "←",
    "RIGHT": "→", "BOTTOM_LEFT": "↙", "BOTTOM": "↓", "BOTTOM_RIGHT": "↘",
}


def archetype_label(const_name):
    """SET_BLUE_EYES -> 'Blue-Eyes' nao e' recuperavel; usa Title Case simples."""
    return const_name.replace("_", " ").title()


def decode_flags(value, table):
    """Retorna a lista de nomes de flags ativas em `value`."""
    return [name for bit, name in sorted(table.items()) if value & bit]


# ---------------------------------------------------------------------------
# Decodificacao de uma carta
# ---------------------------------------------------------------------------

def build_type_label(type_flags, TYPE):
    if "MONSTER" in type_flags:
        parts = [MONSTER_TYPE_LABELS[t] for t in MONSTER_TYPE_ORDER
                 if t in type_flags]
        if not parts:
            parts = ["Normal"]
        return "/".join(parts) + " Monster"
    if "SPELL" in type_flags:
        for flag, label in SPELL_SUBTYPE_LABELS:
            if flag in type_flags:
                return f"{label} Spell"
        return "Normal Spell"
    if "TRAP" in type_flags:
        for flag, label in TRAP_SUBTYPE_LABELS:
            if flag in type_flags:
                return f"{label} Trap"
        return "Normal Trap"
    return "Unknown"


def decode_card(row, tables, archetypes, script_index):
    (cid, ot, alias, setcode, ctype, atk, cdef, level, race, attribute,
     category, name, *strs) = row

    TYPE = tables["TYPE"]
    type_flags = decode_flags(ctype, TYPE)
    is_monster = "MONSTER" in type_flags
    is_link = "LINK" in type_flags
    is_pendulum = "PENDULUM" in type_flags
    is_xyz = "XYZ" in type_flags

    desc = strs[0]
    extra_strings = [s for s in strs[1:] if s]

    # --- nivel / rank / rating + escalas de pendulo ---------------------
    lvl = level & 0xFF
    if is_link:
        level_label = "Link"
    elif is_xyz:
        level_label = "Rank"
    else:
        level_label = "Level"

    scales = None
    if is_pendulum:
        # Convencao do ygopro: lscale nos bits 24-31, rscale nos bits 16-23.
        # Neste dataset as duas escalas sao sempre iguais, entao a ordem nao
        # e' observavel aqui — mantida a convencao do motor.
        scales = {"left": (level >> 24) & 0xFF, "right": (level >> 16) & 0xFF}

    # --- link markers: ficam no campo `def` de monstros Link -------------
    link_markers = None
    real_def = cdef
    if is_link:
        flags = decode_flags(cdef, tables["LINK_MARKER"])
        link_markers = [m for m in LINK_MARKER_ORDER if m in flags]
        real_def = None  # monstro Link nao tem DEF

    # --- arquetipos (setcode empacota ate 4 codigos de 16 bits) ----------
    card_archetypes = []
    for i in range(4):
        part = (setcode >> (16 * i)) & 0xFFFF
        if part:
            card_archetypes.append({
                "code": part,
                "hex": f"0x{part:x}",
                "name": archetypes.get(part),
            })

    legal = []
    if ot & 0x1:
        legal.append("OCG")
    if ot & 0x2:
        legal.append("TCG")

    if is_monster:
        card_type = "Monster"
    elif "SPELL" in type_flags:
        card_type = "Spell"
    elif "TRAP" in type_flags:
        card_type = "Trap"
    else:
        card_type = "Unknown"

    script_path = script_index.get(cid)

    card = {
        "id": cid,
        "name": name,
        "desc": desc,
        "cardType": card_type,
        "typeLabel": build_type_label(type_flags, TYPE),
        "types": type_flags,
        "typeRaw": ctype,
        "legal": legal,
        "otRaw": ot,
        "alias": alias,
        # Preenchido no 2o passo (`marcar_artes_alternativas`): decidir aqui e'
        # impossivel, porque depende do NOME da carta base, que pode ainda nem
        # ter sido decodificada.
        "isAlternateArt": False,
        "archetypes": card_archetypes,
        "categories": decode_flags(category, tables["CATEGORY"]),
        "categoryRaw": category,
        "hasScript": script_path is not None,
        "script": script_path,
    }

    if is_monster:
        card.update({
            "atk": atk,
            "atkLabel": "?" if atk == UNKNOWN_STAT else str(atk),
            "def": real_def,
            "defLabel": (None if real_def is None else
                         ("?" if real_def == UNKNOWN_STAT else str(real_def))),
            "level": lvl,
            "levelLabel": level_label,
            "attribute": (decode_flags(attribute, tables["ATTRIBUTE"]) or [None])[0],
            "race": next((RACE_LABELS.get(r, r.title())
                          for r in decode_flags(race, tables["RACE"])), None),
            "raceRaw": race,
            "attributeRaw": attribute,
            "scales": scales,
            "linkMarkers": link_markers,
            "linkArrows": ([LINK_MARKER_LABELS[m] for m in link_markers]
                           if link_markers else None),
        })

    if extra_strings:
        card["strings"] = extra_strings

    return card


# ---------------------------------------------------------------------------
# Copia dos scripts Lua
# ---------------------------------------------------------------------------

def copy_scripts(source, out_dir):
    """Copia os .lua oficiais + utilitarios da raiz. Retorna (index, stats)."""
    src_script = os.path.join(source, "script")
    dst_root = os.path.join(out_dir, "scripts")

    if os.path.isdir(dst_root):
        shutil.rmtree(dst_root)
    os.makedirs(os.path.join(dst_root, "official"), exist_ok=True)
    os.makedirs(os.path.join(dst_root, "core"), exist_ok=True)

    index = {}
    n_official = 0
    src_official = os.path.join(src_script, "official")
    if os.path.isdir(src_official):
        for fname in os.listdir(src_official):
            if not fname.endswith(".lua"):
                continue
            shutil.copy2(os.path.join(src_official, fname),
                         os.path.join(dst_root, "official", fname))
            n_official += 1
            m = re.fullmatch(r"c(\d+)\.lua", fname)
            if m:
                index[int(m.group(1))] = f"scripts/official/{fname}"

    core_files = []
    for fname in sorted(os.listdir(src_script)):
        full = os.path.join(src_script, fname)
        if os.path.isfile(full) and fname.endswith(".lua"):
            shutil.copy2(full, os.path.join(dst_root, "core", fname))
            core_files.append(fname)

    # COPYING.txt: licenca dos scripts, vem junto
    copying = os.path.join(src_script, "COPYING.txt")
    if os.path.isfile(copying):
        shutil.copy2(copying, os.path.join(dst_root, "COPYING.txt"))

    return index, {"official": n_official, "core": len(core_files),
                   "coreFiles": core_files}


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def human(n):
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024:
            return f"{n:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} TB"


def write_json(path, payload, compact=False):
    with open(path, "w", encoding="utf-8") as fh:
        if compact:
            json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        else:
            json.dump(payload, fh, ensure_ascii=False, indent=1)
    return os.path.getsize(path)


def marcar_artes_alternativas(cards):
    """Decide, para cada `alias != 0`, se e' ARTE ALTERNATIVA ou CARTA DISTINTA.

    `alias` no cards.cdb quer dizer "o NOME desta carta e' tratado como o da
    carta X". Isso cobre dois casos bem diferentes, e tratar os dois como um so'
    escondia carta de verdade:

      * MESMO NOME  -> e' so' outra arte da mesma carta (as tres impressoes de
        "Harpie's Feather Duster"). A UI deve esconder, senao a listagem
        duplica.

      * NOME DIFERENTE -> e' uma CARTA DISTINTA, com efeito e status proprios,
        que apenas conta como o outro nome nas regras. "Harpie Lady 1/2/3" e
        "Cyber Harpie Lady" sao tratadas como "Harpie Lady"; "A Legendary
        Ocean" e' tratada como "Umi"; "Fusion Substitute", como
        "Polymerization". Esconder essas era um bug: elas sumiam do Deck
        Builder e do editor de listas, e nao havia como coloca-las em lista
        nenhuma.

    Eram 15 cartas sumindo em silencio contra 283 artes alternativas legitimas.
    """
    por_id = {c["id"]: c for c in cards}
    alt = distintas = 0
    for c in cards:
        base = por_id.get(c["alias"]) if c["alias"] else None
        # Base ausente do banco: nao da' para comparar nome nenhum. Fica visivel
        # — some' uma carta por engano e' pior que listar uma a mais.
        c["isAlternateArt"] = bool(base) and base["name"] == c["name"]
        if c["alias"]:
            if c["isAlternateArt"]:
                alt += 1
            else:
                distintas += 1
    return alt, distintas


# ---------------------------------------------------------------------------
# O "Efeito do card" lido do TEXTO, somado ao da coluna `category`
# ---------------------------------------------------------------------------
#
# A coluna `category` do cards.cdb e' marcada a mao, e falta muito: 2.993 das
# 13.728 cartas vem com 0 (a Mirror Force e' uma), e o bit de "Monstro normal e
# afins" estava em 30 cartas, contra ~300 que citam "Normal Monster" no texto.
# O dono procurou suporte de monstro Normal e nao achou a Heart of the Underdog
# nem a Two-Man Cell Battle (20/12/2026). Por isso o indice leva no `c` a
# coluna OU o que o texto diz, com o MESMO significado de bit do `EFEITOS` de
# web/js/filtrocartas.js. Soma e nunca tira: a carta que o banco marcou continua
# marcada. A regra e' de PALAVRA, entao erra para o lado de mostrar a mais
# ("banish" de custo conta como Banir) — esconder carta foi o que doeu.
# `cards.json` continua com a `categoryRaw` crua.

# (bit, regex, onde procurar): "tudo" = materiais + efeito; "efeito" = sem a
# linha de materiais do Deck Adicional (o "1 Tuner + 1+ non-Tuner monsters" de
# todo Sincro faria de todo Sincro um "Sincro e afins").
BITS_PELO_TEXTO = [
    # Destruir monstros / magias e armadilhas ("destroy this card" nao conta)
    (0x1, r"\b[Dd]estroy (?!this card)[^.;,]{0,80}?\bmonsters?\b"
          r"|\b[Dd]estroy (?!this card)[^.;,]{0,40}?(?<!this )\bcards?\b", "efeito"),
    (0x2, r"\b[Dd]estroy (?!this card)[^.;,]{0,80}?\b(?:Spells?|Traps?|Spell/Trap)\b"
          r"|\b[Dd]estroy (?!this card)[^.;,]{0,40}?(?<!this )\bcards?\b", "efeito"),
    # Destruicao do deck (mandar do Deck para o GY)
    (0x4, r"\b[Ss]ends?\b[^.;]{0,80}?\bfrom (?:your|their|either player's|"
          r"your opponent's|the) (?:Main )?Deck to the (?:GY|Graveyard)"
          r"|\b[Ss]ends? the top \w+ cards?", "efeito"),
    (0x8, r"\b[Dd]iscards?\b", "efeito"),
    (0x20, r"\b[Aa]dd\b[^.;]{0,120}?\bto (?:your|their|its owner's|the owner's|"
           r"the) hand\b|\b[Rr]eturns?\b[^.;]{0,80}?\bto (?:the|your|their|its "
           r"owner's|the owner's|their owners'?) hands?\b", "efeito"),
    (0x40, r"\b(?:[Ss]huffle|[Rr]eturn)s?\b[^.;]{0,80}?\binto (?:the|your|"
           r"their|its owner's|the owner's|their owners'?) (?:Main )?Decks?\b"
           r"|\b(?:on|to) the (?:top|bottom) of (?:the|your|their|its owner's|"
           r"the owner's) Decks?\b|\b[Rr]eturns?\b[^.;]{0,60}?\bto the Extra Deck",
     "efeito"),
    (0x80, r"\b[Bb]anish\b", "efeito"),
    (0x100, r"\b[Dd]raws? (?:\d+|a|one|two|three|cards?|until)\b", "efeito"),
    (0x200, r"\b[Aa]dd\b[^.;]{0,120}?\bfrom (?:your|their) Deck\b"
            r"|\bfrom (?:your|their) Deck to (?:your|their) hand", "efeito"),
    (0x400, r"\b(?:gains?|loses?) (?:\d+ )?(?:ATK|DEF)\b|\bgains? ATK/DEF"
            r"|\b(?:ATK|DEF)\b[^.;]{0,20}?\b(?:becomes|is halved|is doubled|"
            r"are halved|are doubled)\b|\b(?:[Ii]ncrease|[Dd]ecrease|[Rr]educe|"
            r"[Cc]hange)s?\b[^.;]{0,40}?\b(?:ATK|DEF)\b", "efeito"),
    # "Level 4" e' requisito ("Change all Level 4 monsters to Defense"), nao
    # mudanca de nivel: o numero logo depois descarta.
    (0x800, r"\b(?:[Ii]ncrease|[Dd]ecrease|[Rr]educe|[Cc]hange)s?\b[^.;]{0,50}?"
            r"\b(?:Levels?|Ranks?)\b(?! \d)(?! or )"
            r"|\b(?:Level|Rank)\b(?! \d)[^.;]{0,30}?\b(?:becomes|"
            r"is increased|is reduced|is decreased)\b", "efeito"),
    (0x1000, r"\b[Cc]hange\b[^.;]{0,60}?\b(?:battle )?positions?\b"
             r"|\b[Cc]hange\b[^.;]{0,40}?\bto (?:face-down |face-up )?"
             r"(?:Defense|Attack) Position", "efeito"),
    (0x2000, r"\bpiercing\b", "efeito"),
    (0x4000, r"(?<![Cc]annot )(?<![Cc]an't )\battacks? (?:your opponent )?directly\b",
     "efeito"),
    (0x8000, r"\b(?:second|third) attack|\battack (?:twice|all monsters|"
             r"each monster)|\bup to (?:\d|two|three) attacks|\bmake (?:up to )?"
             r"(?:\d|two|three) attacks", "efeito"),
    (0x10000, r"\b[Nn]egate (?:the|its|their|that|this card's) activation", "efeito"),
    (0x20000, r"\b[Nn]egate (?:the |its |their |that |those |this card's |"
              r"that card's |all )?effects?\b|\beffects? (?:is|are) negated\b",
     "efeito"),
    (0x40000, r"\binflicts? (?:\d+ |that much |the same amount of )?damage\b",
     "efeito"),
    (0x80000, r"\bgains? (?:\d+ |that much )?LP\b|\bgains? LP\b", "efeito"),
    # Invocacao-Especial: "cannot/can only Special Summon" e' trava, nao efeito
    # ("Special Summoned"/"Special Summons" nao casam: o \b para no "Summon").
    (0x100000, r"(?<![Cc]annot )(?<![Cc]an only )\bSpecial Summon\b", "efeito"),
    (0x200000, r"\bNormal (?:Pendulum )?Monsters?\b|\bnon-Effect Monsters?\b",
     "tudo"),
    (0x400000, r"\bTokens?\b", "efeito"),
    (0x800000, r"\bFusion\b|\bPolymerization\b", "efeito"),
    (0x1000000, r"\bRitual\b", "efeito"),
    (0x2000000, r"\bSynchro\b|\b(?:non-)?Tuners?\b", "efeito"),
    (0x4000000, r"\bXyz\b|\bOverlay\b", "efeito"),
    (0x8000000, r"\bLink\b|\b(?:co-)?linked\b|\bpoints? to\b", "efeito"),
    (0x10000000, r"\b[Cc]ounters?\b(?! Traps?\b)", "efeito"),
    (0x20000000, r"\b(?:[Tt]oss|[Ff]lip)(?:es|s)? (?:a |\d+ )?coins?\b"
                 r"|\bcoin toss|\b[Rr]olls? (?:a |\d+ )?(?:six-sided )?(?:die|dice)\b"
                 r"|\bheads or tails\b", "efeito"),
    (0x40000000, r"\b(?:[Tt]ake|[Gg]ain|[Ss]witch)(?:es|s)? control\b", "efeito"),
]
BITS_PELO_TEXTO = [(b, re.compile(rx), onde) for b, rx, onde in BITS_PELO_TEXTO]

# O que nao e' efeito: condicao de invocacao ("Must be Fusion Summoned",
# "Cannot be Special Summoned") e o "tratado como Normal" de todo Gemini.
CONDICAO_RE = re.compile(
    r"(?:Must (?:first )?be|Cannot be|Can only be) [^.]*?Summoned[^.]*\.")
GEMINI_NORMAL_RE = re.compile(r"[^.]*treated as a Normal Monster[^.]*\.")
EXTRA_PALAVRAS = {"Fusion", "Synchro", "Xyz", "Link"}


def partes_do_texto(c):
    """(materiais, efeito) do texto da carta, sem o que nao e' efeito."""
    palavras = set(re.split(r"[\s/]+", c.get("typeLabel") or ""))
    if "Token" in palavras:
        return "", ""
    desc = (c.get("desc") or "").replace("\r\n", "\n")
    desc = re.split(r"\n\s*\* The above text", desc)[0]
    if "Normal" in palavras and "Monster" in palavras:
        # Monstro Normal: o texto e' ambientacao (Magia/Armadilha Normal tem
        # efeito). No Pendulo Normal sobra o efeito de Pendulo, que vem antes
        # do "[ Flavor Text ]".
        if "Pendulum" not in palavras:
            return "", ""
        desc = desc.split("[ Flavor Text ]")[0]
    materiais = ""
    if palavras & EXTRA_PALAVRAS:
        # A linha de materiais e' a primeira do texto do MONSTRO (no Pendulo
        # ela vem depois do "[ Monster Effect ]").
        cabeca, marca, corpo = desc.rpartition("[ Monster Effect ]")
        alvo = corpo if marca else desc
        primeira, _, resto = alvo.lstrip("\n").partition("\n")
        materiais = primeira
        desc = (cabeca + marca + "\n" + resto) if marca else resto
    desc = CONDICAO_RE.sub(" ", desc)
    if "Gemini" in palavras:
        desc = GEMINI_NORMAL_RE.sub(" ", desc)
    return materiais, desc


# DE ONDE PARA O CAMPO — pedido do dono (20/12/2026): "do cemiterio para o
# campo" (as cartas que revivem), "do banimento para o campo" e "do deck para
# o campo". Nao existem na
# coluna `category` (os 32 bits dela ja tem dono), entao vao num campo proprio
# do indice, `m`, que so' aparece quando a carta tem algum (sao ~1.000 cartas:
# um "m":0 nas outras 13 mil seria peso a toa). E' Invocacao-Especial de
# MONSTRO: "Set 1 Trap from your GY" nao conta — quem procura isso quer a carta
# que revive. O significado de cada bit esta em `EFEITOS` de filtrocartas.js.
_DONO = (r"(?:(?:your|their|the|either|either player's|your opponent's|"
         r"each player's|both players'|its owner's|their owners'?) )?")
_ANTES = (r"(?:(?:hand|Deck|Extra Deck|face-up Extra Deck|field|banishment)"
          r"(?:,? or|,? and|,)? (?:your |their |the )?)*")
_REVIVE = r"\bSpecial Summon (?:it|them|that|those|this card|1 of them)\b"
_SEM_TRAVA = r"(?<![Cc]annot )(?<![Cc]an only )"
# O trecho entre o "Special Summon" e o lugar de origem nao pode atravessar
# outra acao ("Special Summon this card from your hand, then banish 1 card from
# your GY") nem uma conta ("Link Rating equal to the number of monsters
# banished" — a Tri-Brigade Kitt so' CONTA as banidas).
_SO_A_INVOCACAO = (r"(?:(?!if you do|then|also|[Bb]anish|[Ss]end|[Ss]huffle|"
                   r"[Rr]eturn|[Aa]dd|[Dd]iscard|equal|total|Rating|number of|"
                   r"same)"
                   r"[^.;]){0,120}?")
MOV_CEMITERIO, MOV_BANIMENTO, MOV_DECK = 0x1, 0x2, 0x4
MOVIMENTOS_PELO_TEXTO = [
    (MOV_CEMITERIO,
     # "Special Summon 1 monster from your hand or GY"
     _SEM_TRAVA + r"\bSpecial Summon\b" + _SO_A_INVOCACAO + r"\bfrom " + _DONO
     + _ANTES + r"(?:GY|Graveyard)s?\b"
     # "Target 1 monster in either GY; Special Summon it" (Monster Reborn)
     + r"|\b(?:in|from) " + _DONO + r"(?:GYs?|Graveyards?)\b[^.]{0,80}?;[^.]{0,40}?"
     + _REVIVE
     # "If this card is in your GY: You can Special Summon this card"
     + r"|\bthis card is in (?:your|the) (?:GY|Graveyard)\b[^.]{0,120}?"
     + r"\bSpecial Summon (?:this card|it)\b"
     + r"|\bthis card is (?:sent|destroyed and sent) (?:from [^.]{0,30}?)?to "
     + r"the (?:GY|Graveyard)\b[^.]{0,80}?\bSpecial Summon (?:this card|it)\b"),
    (MOV_BANIMENTO,
     # "Special Summon 1 of your banished monsters" ("... but it is banished
     # when it leaves the field" e' o contrario, e nao conta)
     _SEM_TRAVA + r"\bSpecial Summon\b" + _SO_A_INVOCACAO
     + r"(?:\b(?:your|their|the|this|that|those|of) (?:own )?(?:banished|removed "
     + r"from play)\b|\bfrom (?:your |their |the )?banishment\b|\b(?:monsters?|"
     + r"cards?) (?:that (?:is|was|were) )?banished by\b)"
     # "Target 1 of your banished monsters; Special Summon it" — sem ":" no
     # meio: "If this card is banished: target 1 monster in your GY; Special
     # Summon it" (Tenchi Kaimei) revive do CEMITERIO
     + r"|\b(?:banished|removed from play)\b[^.:]{0,80}?;[^.]{0,40}?" + _REVIVE
     + r"|\bthis card is banished\b[^.]{0,120}?\bSpecial Summon (?:this card|it)\b"
     + r"|\b[Rr]eturn\b[^.]{0,60}?\bbanished\b[^.]{0,60}?\bto the field\b"),
    (MOV_DECK,
     # "Special Summon 1 Level 4 monster from your Deck", "from your hand or
     # Deck", "from your hand, Deck, or GY". O Deck Adicional NAO conta: e' o
     # Deck PRINCIPAL ("from your Extra Deck" e' outra coisa).
     _SEM_TRAVA + r"\bSpecial Summon\b" + _SO_A_INVOCACAO + r"\bfrom " + _DONO
     + _ANTES + r"(?:Main )?(?<!Extra )(?<!face-up Extra )Decks?\b"),
]
MOVIMENTOS_PELO_TEXTO = [(b, re.compile(rx)) for b, rx in MOVIMENTOS_PELO_TEXTO]


# "GEMEO E AFINS" — pedido do dono (21/12/2026): no padrao do "Fusao e afins",
# o monstro da habilidade E o suporte dela (Supervise, Unleash Your Power!,
# Gemini Spark…). O "Gemeo" da aba Monstros so' acha o proprio monstro. Vao no
# mesmo `m` (a `category` nao tem bit livre), com os mesmos parentes: Toon,
# Uniao e Espirito (o Regulador ja' esta' no "Sincro e afins"). A regra e' a
# palavra no tipo, ou "<habilidade> monster" no texto (materiais inclusos: o
# "1 Gemini monster + …" e' suporte); "Spirit" sozinho pegaria a Spirit
# Message e o Spirit Reaper. O Toon conta tambem o arquetipo: a Toon World nao
# escreve "Toon" no proprio texto.
AFIM_GEMEO, AFIM_TOON, AFIM_UNIAO, AFIM_ESPIRITO = 0x8, 0x10, 0x20, 0x40
AFINS_PELO_TEXTO = [
    (AFIM_GEMEO, "Gemini", re.compile(r"\bGemini monsters?\b", re.I)),
    (AFIM_TOON, "Toon", re.compile(r"\bToons?\b", re.I)),
    (AFIM_UNIAO, "Union", re.compile(r"\bUnion monsters?\b", re.I)),
    (AFIM_ESPIRITO, "Spirit", re.compile(r"\bSpirit monsters?\b", re.I)),
]


def afins_pelo_texto(c):
    palavras = set(re.split(r"[\s/]+", c.get("typeLabel") or ""))
    arquetipos = {a.get("name") for a in c.get("archetypes") or []}
    materiais, efeito = partes_do_texto(c)
    tudo = materiais + "\n" + efeito
    bits = 0
    for bit, palavra, rx in AFINS_PELO_TEXTO:
        if palavra in palavras or rx.search(tudo) or (bit == AFIM_TOON and "Toon" in arquetipos):
            bits |= bit
    return bits


def movimentos_pelo_texto(c):
    _, efeito = partes_do_texto(c)
    bits = 0
    if efeito:
        for bit, rx in MOVIMENTOS_PELO_TEXTO:
            if rx.search(efeito):
                bits |= bit
    return bits


def bits_pelo_texto(c):
    materiais, efeito = partes_do_texto(c)
    if not (materiais or efeito):
        return 0
    tudo = materiais + "\n" + efeito
    bits = 0
    for bit, rx, onde in BITS_PELO_TEXTO:
        if rx.search(tudo if onde == "tudo" else efeito):
            bits |= bit
    return bits


def montar_indice(cards):
    """Indice enxuto: o suficiente para listar, buscar e filtrar no browser."""
    indice = []
    for c, e in zip(cards, _entradas(cards)):
        m = movimentos_pelo_texto(c) | afins_pelo_texto(c)
        if m:
            e["m"] = m      # de onde para o campo + "<habilidade> e afins"
        indice.append(e)
    return indice


def _entradas(cards):
    return [{
        "id": c["id"],
        "name": c["name"],
        "t": c["cardType"][0],           # M / S / T
        "tl": c["typeLabel"],
        "atk": c.get("atk"),
        "def": c.get("def"),
        "lv": c.get("level"),
        "at": c.get("attribute"),
        "r": c.get("race"),
        "a": [a["name"] or a["hex"] for a in c["archetypes"]],
        # arte alternativa: mesmo nome, id diferente, sem script proprio.
        # A UI normalmente deve esconder essas para nao duplicar a listagem.
        "alt": 1 if c["isAlternateArt"] else 0,
        # A coluna `category` OU o que o texto diz (ver BITS_PELO_TEXTO): o
        # filtro "Efeito do card" das telas de montar (web/js/filtrocartas.js)
        # le os bits dela. Os nomes que `decode_flags` da a coluna (as
        # CATEGORY_* do Lua) estao trocados; quem sabe o que cada bit quer
        # dizer e' o `EFEITOS` daquele modulo, conferido carta a carta.
        "c": ((c["categoryRaw"] or 0) | bits_pelo_texto(c)) & 0xFFFFFFFF,
    } for c in cards]


def so_indice(out_dir):
    """Refaz so' o cards.index.json a partir do cards.json ja gerado (sem
    precisar da pasta do Unity nem recopiar 12 mil .lua)."""
    with open(os.path.join(out_dir, "cards.json"), encoding="utf-8") as fh:
        cards = json.load(fh)
    size = write_json(os.path.join(out_dir, "cards.index.json"),
                      montar_indice(cards), compact=True)
    print(f"cards.index.json refeito: {len(cards)} cartas, {human(size)}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", default=DEFAULT_SOURCE,
                    help="pasta YGODemo (contem cards.cdb e script/)")
    ap.add_argument("--out", default=DEFAULT_OUT, help="pasta de saida")
    ap.add_argument("--skip-scripts", action="store_true",
                    help="nao copia os arquivos .lua")
    ap.add_argument("--so-indice", action="store_true",
                    help="refaz so' o cards.index.json a partir do cards.json")
    args = ap.parse_args()

    source = os.path.abspath(args.source)
    out_dir = os.path.abspath(args.out)
    if args.so_indice:
        return so_indice(out_dir)
    cdb = os.path.join(source, "cards.cdb")

    if not os.path.isfile(cdb):
        sys.exit(f"ERRO: cards.cdb nao encontrado em {source}")

    os.makedirs(out_dir, exist_ok=True)
    print(f"origem : {source}")
    print(f"destino: {out_dir}\n")

    # --- 1. constantes -------------------------------------------------
    script_dir = os.path.join(source, "script")
    constants = parse_lua_constants(os.path.join(script_dir, "constant.lua"))
    tables = {p: group_by_prefix(constants, p) for p in
              ("TYPE", "RACE", "ATTRIBUTE", "CATEGORY", "LINK_MARKER",
               "LOCATION", "POS", "PHASE", "REASON")}
    print(f"[1/6] constant.lua        -> {len(constants)} constantes, "
          f"{sum(len(v) for v in tables.values())} flags em "
          f"{len(tables)} grupos")

    # --- 2. arquetipos --------------------------------------------------
    arch_path = os.path.join(script_dir, "archetype_setcode_constants.lua")
    archetypes = {}
    if os.path.isfile(arch_path):
        for name, value in parse_lua_constants(arch_path).items():
            if name.startswith("SET_"):
                archetypes[value] = archetype_label(name[4:])
    print(f"[2/6] arquetipos          -> {len(archetypes)} setcodes nomeados")

    # --- 3. scripts lua -------------------------------------------------
    if args.skip_scripts:
        # Nao recopia os .lua, mas reaproveita o indice ja gerado antes para
        # nao perder a associacao carta -> script.
        prev = os.path.join(out_dir, "scripts.index.json")
        script_index = {}
        if os.path.isfile(prev):
            with open(prev, encoding="utf-8") as fh:
                script_index = {int(k): v for k, v in json.load(fh).items()}
        script_stats = {"official": 0, "core": 0, "coreFiles": [],
                        "reusedIndex": len(script_index)}
        print(f"[3/6] scripts lua         -> pulado, indice reaproveitado "
              f"({len(script_index)} entradas)")
    else:
        script_index, script_stats = copy_scripts(source, out_dir)
        print(f"[3/6] scripts lua         -> {script_stats['official']} oficiais "
              f"+ {script_stats['core']} utilitarios copiados")

    # --- 4. cartas ------------------------------------------------------
    db = sqlite3.connect(cdb)
    cur = db.cursor()
    rows = cur.execute("""
        SELECT d.id, d.ot, d.alias, d.setcode, d.type, d.atk, d.def, d.level,
               d.race, d.attribute, d.category,
               t.name, t.desc,
               t.str1,  t.str2,  t.str3,  t.str4,  t.str5,  t.str6,
               t.str7,  t.str8,  t.str9,  t.str10, t.str11, t.str12,
               t.str13, t.str14, t.str15, t.str16
        FROM datas d JOIN texts t ON t.id = d.id
        ORDER BY d.id
    """).fetchall()

    cards = [decode_card(r, tables, archetypes, script_index) for r in rows]
    db.close()
    alt, distintas = marcar_artes_alternativas(cards)
    print(f"[4/6] cards.cdb           -> {len(cards)} cartas decodificadas")
    print(f"      alias: {alt} arte(s) alternativa(s), "
          f"{distintas} carta(s) distinta(s) com nome tratado como outro")

    # --- 5. arquivos de saida -------------------------------------------
    shutil.copy2(cdb, os.path.join(out_dir, "cards.cdb"))

    size_full = write_json(os.path.join(out_dir, "cards.json"), cards)

    size_index = write_json(os.path.join(out_dir, "cards.index.json"),
                            montar_indice(cards), compact=True)

    size_const = write_json(os.path.join(out_dir, "constants.json"), {
        "raw": constants,
        "flags": {k: {str(bit): nm for bit, nm in v.items()}
                  for k, v in tables.items()},
    })
    write_json(os.path.join(out_dir, "archetypes.json"),
               {str(k): v for k, v in sorted(archetypes.items())})
    write_json(os.path.join(out_dir, "scripts.index.json"),
               {str(k): v for k, v in sorted(script_index.items())},
               compact=True)

    # --- 6. metadados ---------------------------------------------------
    by_type = {}
    for c in cards:
        by_type[c["cardType"]] = by_type.get(c["cardType"], 0) + 1

    meta = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "source": {
            "path": source,
            "note": "cards.cdb e scripts .lua extraidos do ygopro/ocgcore "
                    "(edo9300), via projeto Unity duel_academy",
        },
        "counts": {
            "cards": len(cards),
            "byCardType": by_type,
            "withScript": sum(1 for c in cards if c["hasScript"]),
            "alternateArt": sum(1 for c in cards if c["isAlternateArt"]),
            "archetypesNamed": len(archetypes),
            "scripts": script_stats,
        },
        "language": "en",
        "files": {
            "cards.json": "dataset completo decodificado",
            "cards.index.json": "indice enxuto para busca no browser",
            "constants.json": "constantes do motor (parseadas de constant.lua)",
            "archetypes.json": "setcode -> nome do arquetipo",
            "scripts.index.json": "id da carta -> caminho do script lua",
            "cards.cdb": "SQLite original, intocado",
        },
    }
    write_json(os.path.join(out_dir, "meta.json"), meta)

    print(f"[5/6] arquivos escritos")
    print(f"[6/6] pronto\n")
    print(f"  cards.json        {human(size_full)}")
    print(f"  cards.index.json  {human(size_index)}")
    print(f"  constants.json    {human(size_const)}")
    print(f"  cards.cdb         {human(os.path.getsize(cdb))}")
    print(f"\n  cartas: {len(cards)}  ({by_type})")
    print(f"  com script lua: {meta['counts']['withScript']}")


if __name__ == "__main__":
    main()

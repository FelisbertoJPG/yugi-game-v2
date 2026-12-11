#!/usr/bin/env bash
# =============================================================================
# A `libocgcore.so` da ARENA, compilada da fonte — a UNICA receita.
#
# Quem chama: o `duel-server/Dockerfile` (no build da imagem) e quem quiser
# conferir a receita fora do Docker (o WSL, por exemplo). Uma receita so': duas
# copias se desencontrariam na primeira mudanca, e o sintoma seria a imagem
# compilar diferente do que foi testado.
#
#   bash tools/arena/compilar-ocgcore.sh <pasta-de-saida> [pasta-de-trabalho]
#
# As duas versoes ficam FIXAS aqui, e nao sao detalhe:
#
#   * o ygopro-core no MESMO commit da `ocgcore.dll` do Game Local
#     (duel-server/native/, versao 11.0). O protocolo binario foi decifrado
#     empiricamente (DUEL-TRAINING-HANDOFF.md): um tamanho de mensagem que mude
#     entre revisoes desalinha o parse SEM ERRO NENHUM, e o sintoma aparece
#     turnos depois. Trocar este commit e' trocar o motor — so' com as suites
#     rodando do outro lado;
#   * o Lua 5.4.7, compilado como C++ (abaixo).
# =============================================================================
set -euo pipefail

OCGCORE_REPO="https://github.com/edo9300/ygopro-core"
OCGCORE_COMMIT="a7992f4563a4cf992369f0e5b7efb8dd4a0b1c4a"
LUA_VERSAO="5.4.7"
LUA_SHA256="9fbf5e28ef86c69858f6d3d34eccc32e911c1a28b4120ff3e84aaa70cfbf1e30"

SAIDA="${1:?uso: compilar-ocgcore.sh <pasta-de-saida> [pasta-de-trabalho]}"
TRABALHO="${2:-$(mktemp -d)}"
mkdir -p "$SAIDA" "$TRABALHO"
SAIDA="$(cd "$SAIDA" && pwd)"
cd "$TRABALHO"

# --- 1. Lua, COMO C++ --------------------------------------------------------
# O ygopro-core inclui os headers do Lua sem `extern "C"`, entao espera os
# simbolos com o mangling de C++. Compilado com gcc, o .so linka e morre no
# primeiro duelo com `luaopen_math` pendente.
if [ ! -f "lua-$LUA_VERSAO/src/liblua.a" ]; then
  curl -fsSL "https://www.lua.org/ftp/lua-$LUA_VERSAO.tar.gz" -o "lua-$LUA_VERSAO.tar.gz"
  echo "$LUA_SHA256  lua-$LUA_VERSAO.tar.gz" | sha256sum -c -
  tar xzf "lua-$LUA_VERSAO.tar.gz"
  (
    cd "lua-$LUA_VERSAO/src"
    for f in $(ls *.c | grep -vE '^(lua|luac)\.c$'); do
      g++ -x c++ -std=c++17 -O2 -fPIC -DLUA_USE_LINUX -c "$f" -o "${f%.c}.o"
    done
    ar rcs liblua.a *.o
  )
fi

# --- 2. ygopro-core, no commit fixo ------------------------------------------
# Busca SO' aquele commit (o GitHub serve commit por hash), sem o historico.
if [ ! -d ygopro-core/.git ]; then
  git init -q ygopro-core
  git -C ygopro-core remote add origin "$OCGCORE_REPO"
fi
git -C ygopro-core fetch -q --depth 1 origin "$OCGCORE_COMMIT"
git -C ygopro-core checkout -q --force FETCH_HEAD
test "$(git -C ygopro-core rev-parse HEAD)" = "$OCGCORE_COMMIT"

# O `meson.build` deste checkout lista um `group.cpp` que NAO existe nesta
# revisao, entao `meson` puro falha: compila-se os .cpp que existem.
g++ -std=c++17 -O2 -fPIC -shared -DOCGCORE_EXPORT_FUNCTIONS -fvisibility=hidden \
  -I "lua-$LUA_VERSAO/src" ygopro-core/*.cpp "lua-$LUA_VERSAO/src/liblua.a" \
  -o "$SAIDA/libocgcore.so"

echo "libocgcore.so: $SAIDA/libocgcore.so (ygopro-core ${OCGCORE_COMMIT:0:7}, Lua $LUA_VERSAO)"

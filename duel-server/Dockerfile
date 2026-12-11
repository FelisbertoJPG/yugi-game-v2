# syntax=docker/dockerfile:1
# =============================================================================
# A ARENA — o motor de duelo num servidor Linux (SAIR-DO-EXE.md, F1/F2).
#
#   docker build -f duel-server/Dockerfile -t classicduels-arena .
#   docker run -p 8770:8770 -e SUPABASE_SERVICE_KEY=... classicduels-arena
#
# O contexto e' a RAIZ do repositorio, porque os dados do motor (o cards.cdb e
# os ~21 mil .lua) moram em duel_academy/. O `.dockerignore` da raiz deixa de
# fora o resto — inclusive o `token.txt` e o `payload.zip`, que NUNCA podem
# entrar numa imagem.
#
# Tres estagios, e a ordem importa:
#   1. as nativas (Lua como C++ + ygopro-core no commit fixo), pela MESMA
#      receita que se roda fora do Docker: tools/arena/compilar-ocgcore.sh;
#   2. o motor e a casca (`dotnet publish -r linux-x64`), e as SUITES rodando
#      AQUI DENTRO, contra a .so que acabou de sair. Um tamanho de mensagem do
#      ocgcore que divergisse do da .dll desalinharia o parse sem erro nenhum
#      (DUEL-TRAINING-HANDOFF.md) — por isso a imagem nao existe se elas falham;
#   3. a imagem final: so' o runtime, a libsqlite3, o app e os dados.
#
# A chave de servico do Supabase NAO esta' aqui e nunca estara': ela entra pelo
# painel do host (este repositorio e' publico).
# =============================================================================

# ---------------------------------------------------------------- 1 e 2: build
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build

RUN apt-get update \
 && apt-get install -y --no-install-recommends g++ git curl ca-certificates libsqlite3-0 \
 && rm -rf /var/lib/apt/lists/*

# A imagem nao tem locales; sem o modo invariante o `dotnet` quebra na
# codificacao do console (foi o que aconteceu no primeiro build em Linux).
ENV DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1 \
    DOTNET_CLI_TELEMETRY_OPTOUT=1 \
    DOTNET_NOLOGO=1

# 1. As nativas. Num estagio de camada propria: mudar C# nao recompila o ocgcore.
COPY tools/arena/compilar-ocgcore.sh /ocg/compilar-ocgcore.sh
RUN bash /ocg/compilar-ocgcore.sh /ocg/out /ocg/trabalho

# 2. O motor e a casca. O icone entra porque o .csproj o referencia
#    (ApplicationIcon), mesmo num build que nao e' Windows.
WORKDIR /src
COPY assets/icone.ico assets/icone.ico
COPY duel-server/ duel-server/
RUN mkdir -p duel-server/native \
 && cp /ocg/out/libocgcore.so duel-server/native/libocgcore.so \
 && dotnet publish duel-server/duel-server.csproj -c Release -r linux-x64 --self-contained false -o /app \
 && test -f /app/libocgcore.so && test -f /app/DuelServer.Engine.dll

# Os dados do motor. Os `.meta` do Unity ficam de fora pelo .dockerignore.
COPY duel_academy/Assets/StreamingAssets/YGODemo/cards.cdb /dados/YGODemo/cards.cdb
COPY duel_academy/Assets/StreamingAssets/YGODemo/script/ /dados/YGODemo/script/

ENV YGODEMO_PATH=/dados \
    CLASSICDUELS_ENGINE_DIR=/app

# As suites, AQUI. A lista e' a que provou o motor em Linux (OQ-FALTOU.md §2)
# mais as da arena: a arena inteira, as salas e o Card Builder (cujas cartas a
# arena le' do banco). Qualquer uma vermelha e a imagem nao sai.
RUN cd /app && for suite in \
      --test-arena --test-salas --test-card-builder \
      --test-npc --test-summons --test-battle --test-fusion \
      --test-synchro --test-xyz --test-chain ; do \
      ./duel-server "$suite" > "/tmp/suite$suite.log" 2>&1 \
        || { tail -n 60 "/tmp/suite$suite.log"; echo "SUITE $suite FALHOU"; exit 1; }; \
      grep -E '=== *[0-9]+ passaram' "/tmp/suite$suite.log" | tail -n 1 | sed "s/^/$suite: /"; \
    done \
 && rm -rf /app/logs

# ---------------------------------------------------------------- 3: a arena
FROM mcr.microsoft.com/dotnet/runtime:8.0 AS arena

RUN apt-get update \
 && apt-get install -y --no-install-recommends libsqlite3-0 \
 && rm -rf /var/lib/apt/lists/*

ENV DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1 \
    YGODEMO_PATH=/dados \
    CLASSICDUELS_ENGINE_DIR=/app \
    PORT=8770

COPY --from=build /app /app
COPY --from=build /dados /dados

# Usuario sem privilegio (o `app` que as imagens .NET 8 ja' trazem). A arena
# nao escreve nada em disco: log so' na saida padrao, estado so' no Supabase.
USER app
WORKDIR /app
EXPOSE 8770
CMD ["./duel-server", "--arena"]

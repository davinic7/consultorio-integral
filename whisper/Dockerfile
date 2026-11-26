# Servicio de transcripción propio del dictado: whisper.cpp server con el modelo
# adentro de la imagen. Va en la red privada (servicio privado de Render): no se
# publica a internet y no tiene usuarios; solo lo llama la API.
# Guía: docs/dictado-whisper.md. Decisión: docs/decisiones.md §19 y §24.
#
#   docker build -t centro-whisper whisper/
#   docker build -t centro-whisper --build-arg MODELO=small --build-arg MODELO_SHA1=55356645c2b361a969dfd0ef2c5a50d530afd8d5 whisper/
#   docker run --rm -p 8080:8080 centro-whisper
#
# Las sumas SHA1 son las de la tabla de modelos de whisper.cpp (models/README.md).

ARG WHISPER_VERSION=v1.9.1

FROM debian:12-slim AS build
ARG WHISPER_VERSION
# large-v3-turbo cuantizado (547 MiB). Alternativa más liviana: small (466 MiB,
# SHA1 55356645c2b361a969dfd0ef2c5a50d530afd8d5).
ARG MODELO=large-v3-turbo-q5_0
ARG MODELO_SHA1=e050f7970618a659205450ad97eb95a18d69c9ee
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential cmake git ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*
RUN git clone --depth 1 --branch "${WHISPER_VERSION}" https://github.com/ggml-org/whisper.cpp /src
# Sin GGML_NATIVE: la imagen se compila en una máquina y corre en otra. AVX2 y FMA
# los tienen todos los servidores x86 actuales; sin ellos sería varias veces más lento.
RUN cmake -S /src -B /build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF \
      -DWHISPER_BUILD_TESTS=OFF -DGGML_NATIVE=OFF \
      -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON \
 && cmake --build /build -j"$(nproc)" --target whisper-server
RUN curl -fsSL -o /modelo.bin \
      "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${MODELO}.bin" \
 && echo "${MODELO_SHA1}  /modelo.bin" | sha1sum -c -

FROM debian:12-slim
COPY --from=build /build/bin/whisper-server /usr/local/bin/whisper-server
COPY --from=build /modelo.bin /modelos/modelo.bin
USER nobody
# Render define PORT; en una PC queda en 8080. WHISPER_HILOS: núcleos del plan.
ENV PORT=8080 WHISPER_HILOS=2
EXPOSE 8080
# -l es: castellano siempre. -nlp: no detecta el idioma en cada pedido (es caro y
# ya se sabe). Sin --convert: el audio se lee en memoria y no se escribe en disco
# (la API ya manda WAV de 16 kHz). Sin -pr: el texto no va a los registros.
CMD ["sh", "-c", "exec whisper-server --host 0.0.0.0 --port \"$PORT\" -m /modelos/modelo.bin -l es -nlp -t \"$WHISPER_HILOS\""]

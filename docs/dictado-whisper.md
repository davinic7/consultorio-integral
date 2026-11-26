# Dictado: el servicio de transcripción propio

El dictado manda el audio a **nuestro** servicio de transcripción: whisper.cpp con el modelo adentro, en la red privada. El audio no va a ninguna otra empresa ([decisiones.md](decisiones.md) §19 y §24). Esta guía explica cómo probarlo en una PC, cómo medirlo y cómo publicarlo en Render.

Hasta que se publique, el dictado en producción está **apagado** (sin `DICTADO_MOTOR`, la API no lo ofrece).

## Qué hay en el repositorio

| Archivo | Qué es |
| --- | --- |
| `whisper/Dockerfile` | Compila `whisper-server` de whisper.cpp (versión fija, `v1.9.1`) y baja el modelo de Hugging Face, verificando su suma SHA1. El modelo queda adentro de la imagen. |
| `backend/scripts/medir-whisper.ts` | Manda una grabación de prueba al servicio como lo hace la API (tramos de hasta 28 s, uno por vez) y muestra cuánto tarda cada tramo y el texto. |
| `render.yaml` | El servicio privado `centro-integral-whisper` y las variables de la API, **comentados**: activarlos suma un costo mensual. |

Cómo arranca el servicio: castellano fijo (`-l es`), sin detectar el idioma en cada pedido (`-nlp`, es caro), sin `--convert` (el audio se lee en memoria y no se escribe en disco) y sin `-pr` (el texto no va a los registros). No tiene usuarios ni contraseña: **nunca** se publica a internet, solo lo llama la API por la red privada.

## Probarlo en una PC

Con Docker:

```bash
docker build -t centro-whisper whisper/
docker run --rm -p 8080:8080 -e WHISPER_HILOS=4 centro-whisper
```

En `backend/.env`:

```
DICTADO_MOTOR=whisper
WHISPER_URL=http://127.0.0.1:8080
```

## Medir

1. Grabar una prueba **inventada** (por ejemplo, leer en voz alta una evolución de ejemplo durante 2 o 3 minutos, con términos de la disciplina), nunca la de un paciente: el script muestra el texto.
2. Pasarla al formato que usa la API: `ffmpeg -i prueba.m4a -ar 16000 -ac 1 -c:a pcm_s16le prueba.wav`
3. Medir: `cd backend && npx tsx scripts/medir-whisper.ts prueba.wav http://127.0.0.1:8080`

Muestra, por tramo, los segundos de proceso por segundo de audio. Con **1** o menos, un dictado de 2 minutos está listo en unos 2 minutos. La memoria se ve con `docker stats` (en Render, en Metrics del servicio).

Para comparar modelos, construir la imagen con el otro:

```bash
docker build -t centro-whisper-small --build-arg MODELO=small --build-arg MODELO_SHA1=55356645c2b361a969dfd0ef2c5a50d530afd8d5 whisper/
```

| Modelo | Archivo | SHA1 |
| --- | --- | --- |
| `large-v3-turbo-q5_0` (el de la imagen) | 547 MiB | `e050f7970618a659205450ad97eb95a18d69c9ee` |
| `small` | 466 MiB | `55356645c2b361a969dfd0ef2c5a50d530afd8d5` |
| `large-v3-turbo` (sin cuantizar) | 1,5 GiB | `4af2b29d7ec73d781377bfd1758ca957a807e941` |

Qué mirar: si entiende los términos técnicos (con `small` suele errar más), el tiempo por segundo de audio y la memoria máxima. Anotar los resultados y la elección en [decisiones.md](decisiones.md) §24.

## Publicarlo en Render

1. Elegir modelo y plan con la medición. El servicio necesita, como mínimo, la memoria del modelo más unos cientos de MB; el plan Starter (512 MB) no alcanza para ninguno de los dos.
2. En `render.yaml`, descomentar el servicio `centro-integral-whisper` y las dos variables de la API (`DICTADO_MOTOR` y `WHISPER_URL`). Poner en `plan` el elegido y en `WHISPER_HILOS` los núcleos de ese plan.
3. Confirmar en la documentación de Render que el plan de la API puede usar la red privada (hoy la API está en el plan gratis).
4. Hacer push a `main`: Render crea el servicio (la primera vez compila whisper.cpp y baja el modelo: unos minutos) y vuelve a publicar la API. `WHISPER_URL` toma la dirección interna del servicio (`centro-integral-whisper:PUERTO`, la API agrega `http://`).
5. Probar un dictado corto desde el celular.

El servicio solo se vuelve a construir si cambia algo en `whisper/` (`buildFilter`).

## Si algo falla

Los códigos aparecen en la pantalla del dictado y en el registro de la API (nunca el texto):

- **TR-00**: el dictado está apagado (`DICTADO_MOTOR` sin definir o `apagado`).
- **TR-01**: la API no llega al servicio (está caído, despertando o `WHISPER_URL` está mal).
- **TR-02**: el servicio respondió con error o no pudo procesar el audio.
- **TR-03**: respondió algo que no se entiende (por ejemplo, otra versión de whisper.cpp).

Cambiar la versión de whisper.cpp (`WHISPER_VERSION` en el Dockerfile) puede cambiar el formato de la respuesta: probar con `medir-whisper.ts` antes de publicar.

# Servicio de transcripción (Whisper)

El dictado del expediente se transcribe en un servicio propio: [whisper.cpp](https://github.com/ggml-org/whisper.cpp) con un modelo abierto. El audio no va a terceros ([decisiones.md](../docs/decisiones.md) §19 y §20).

- `Dockerfile`: compila whisper.cpp (versión fija) y baja los modelos, verificando cada uno con su suma (`modelos.sha1`).
- `arrancar.sh`: elige el modelo y los hilos, arranca el servidor y publica cuánta memoria usa (`/memoria.json`, solo números).
- `medicion/`: lo necesario para elegir el modelo y el plan de Render.

El servidor recibe el audio en memoria, no lo guarda en disco y no escribe lo transcripto en el registro.

## Variables

| Variable | Para qué | Por defecto |
| --- | --- | --- |
| `PORT` | Puerto. Render lo define solo. | `8080` |
| `WHISPER_MODELO` | Modelo con el que arranca: `small` o `large-v3-turbo`. | `small` |
| `WHISPER_HILOS` | Hilos de cálculo. | Los núcleos asignados, hasta 8 |
| `WHISPER_RUTA_SECRETA` | Solo para la medición: prefijo al azar sin el cual el servicio no atiende. | Sin prefijo |

## Medición: qué modelo y qué plan

Se comparan `small` y `large-v3-turbo` con una grabación de prueba: tiempo, memoria y cuánto se equivocan con el vocabulario clínico. Con eso se elige el modelo y el plan de Render. **Se eligió `small` con 1 CPU y 2 GB** (medición del 10/12/2026 en `docs/decisiones.md` §19); esto queda para volver a medir, por ejemplo al cambiar la versión de whisper.cpp.

**Siempre con el texto de prueba inventado, nunca con el audio de una sesión real:** el informe muestra el texto, y en Render el servicio de prueba tiene dirección pública.

### 1. Grabar el audio

1. Abrir `medicion/grabar.html` con doble clic (Chrome o Edge) y dejar a la vista `medicion/texto-para-leer.txt`.
2. Grabar leyendo el texto completo, al ritmo normal de dictado. Son unos dos minutos.
3. Descargar `mi-voz.wav` y guardarlo **fuera del repositorio**.

La página usa el mismo micrófono del navegador y la misma conversión que la app. Para medir con el micrófono del celular, hay que grabar desde ahí (abriendo el archivo en el navegador del teléfono).

### 2a. Medir en GitHub Codespaces (sin tarjeta, como se hizo)

1. En GitHub: **Code → Codespaces → New with options**, con la rama que tenga esta carpeta y una máquina de 2 núcleos.
2. Subir `mi-voz.wav` a la raíz (clic derecho en el explorador → **Cargar…**). No se commitea: al terminar se borra el Codespace entero.
3. En la terminal, construir la imagen con los dos modelos y arrancarla limitada a las CPU y la memoria del plan que se quiere probar:

```bash
docker build --build-arg MODELOS="small large-v3-turbo" -t whisper-prueba whisper
docker run -d --name whisper -p 8080:8080 --cpus=1 --memory=2g whisper-prueba
cd backend && npm ci
npm run medir-whisper -- --url http://localhost:8080 --audio ../mi-voz.wav --salida ../medicion.md
```

El servicio queda dentro del Codespace, sin dirección pública ni prefijo. Para otro plan: `docker rm -f whisper` y arrancarlo de nuevo con otros `--cpus` y `--memory`. Los procesadores no son los de Render: los tiempos son una estimación.

### 2b. Crear el servicio de prueba en Render

Lo crea el responsable del proyecto desde su cuenta; no está en `render.yaml` a propósito. La imagen trae solo `small`: para comparar, agregar la variable `MODELOS` con `small large-v3-turbo` (Render la pasa al construir).

1. **New → Web Service**, con este repositorio y la rama que tenga esta carpeta.
2. **Language:** Docker. **Root Directory:** `whisper`.
3. **Instance type:** uno con memoria de sobra para el modelo grande (por ejemplo, 4 GB). La medición dice después cuánto hace falta de verdad.
4. **Environment:** `WHISPER_RUTA_SECRETA` con una barra y unos 30 caracteres al azar. Para generarlos: `node -e "console.log('/' + require('crypto').randomBytes(24).toString('base64url'))"`.
5. **Health Check Path:** `/memoria.json`.

La primera construcción tarda varios minutos (compila y baja los modelos: unos 500 MB `small` y 1,6 GB `large-v3-turbo`).

### 3. Medir

En Render, desde `backend`, con la dirección del servicio más el prefijo secreto:

```bash
npm run medir-whisper -- --url https://NOMBRE.onrender.com/PREFIJO --audio RUTA/mi-voz.wav --salida RUTA/medicion.md
```

Carga cada modelo, transcribe la grabación igual que la API (partes de hasta 28 s, con el contexto de lo anterior) y muestra por modelo:

- cuánto tarda en cargar y en transcribir, y cuánto tardaría un dictado de 10 minutos;
- la parte más lenta (la API corta a los 180 s por parte);
- la memoria máxima del servidor;
- el porcentaje de palabras con error respecto del texto leído y los términos de `medicion/terminos.txt` que no reconoció;
- el texto completo de cada modelo, para compararlos a ojo.

Si un modelo no entra en la memoria del plan, el servicio se cae y el informe lo dice. Para probar otro plan, se cambia el tipo de instancia en Render y se mide de nuevo.

### 4. Al terminar

**Borrar el Codespace o el servicio de prueba de Render** (se cobra o se gastan horas mientras está encendido) y anotar el resultado en `docs/decisiones.md`.

## Producción

- Servicio **privado** de Render (sin dirección pública), en la misma región que la API (Virginia), de 1 CPU y 2 GB, con **Root Directory** `whisper`, sin `WHISPER_RUTA_SECRETA` y con **Auto-Deploy** apagado o limitado a esta carpeta. La imagen ya trae solo `small`.
- En la API: `DICTADO_MOTOR=whisper` y `WHISPER_URL` con la dirección interna del servicio.

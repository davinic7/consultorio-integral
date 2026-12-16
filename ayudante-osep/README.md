# Ayudante de carga OSEP

Extensión para Chrome o Edge **en la computadora** que completa los campos del sistema de OSEP
con las sesiones que se pasan desde Centro Integral. **No envía nada**: el profesional entra a
OSEP con su usuario, revisa lo que quedó escrito y aprieta él el botón de OSEP. Por qué así:
[docs/decisiones.md](../docs/decisiones.md) §34.

No anda en el celular: Chrome para Android no acepta extensiones.

## Cómo se instala (una vez por computadora)

1. Bajar esta carpeta (`ayudante-osep`) a la computadora.
2. Abrir `chrome://extensions` (en Edge, `edge://extensions`).
3. Prender **Modo de desarrollador** (arriba a la derecha).
4. Tocar **Cargar descomprimida** y elegir la carpeta `ayudante-osep`.
5. Fijar el ícono del ayudante en la barra (el del rompecabezas → el pin).
6. Recargar la pestaña de Centro Integral.

## Cómo se usa

1. En Centro Integral: **Obras sociales → OSEP → Carga**. Con el ayudante instalado aparecen
   **Pasar al ayudante** en cada paciente y **Pasar N al ayudante** arriba (solo las sesiones sin
   cargar y sin nada que bloquee).
2. Abrir OSEP en otra pestaña y entrar con el usuario del profesional (el ayudante no ve ni guarda
   la clave).
3. Tocar el ícono del ayudante. La primera vez pregunta si ese sitio es OSEP: solo completa en el
   sitio confirmado.
4. **La primera vez en cada pantalla:** hacer clic en el campo de OSEP (por ejemplo, el del
   afiliado), abrir el ayudante y tocar **Poner** al lado del dato. El ayudante recuerda ese campo.
5. **Las siguientes:** elegir la sesión y tocar **Completar todo**.
6. Revisar en OSEP y enviar con su botón. Después tocar **Ya la cargué en OSEP** y marcarla como
   **Cargada** en Centro Integral.

## Qué guarda y dónde

- **Las sesiones** (nombre, afiliado, DNI, fecha, token y autorización): en la memoria del
  navegador (`chrome.storage.session`). Se borran al cerrar el navegador y, si no, a las 12 horas.
  También se pueden borrar con **Vaciar la lista**.
- **Qué campo de OSEP va con cada dato** y **qué sitio es OSEP**: en el navegador
  (`chrome.storage.local`), sin datos de pacientes.
- No usa la red: no manda nada a ningún servidor, ni al de Centro Integral.

## Permisos que pide

- `storage`: guardar la lista y los campos aprendidos.
- `activeTab` y `scripting`: escribir en la pestaña de OSEP **solo cuando se toca el ícono**. No
  tiene permiso para leer otras páginas.
- Corre sola únicamente en `https://centro-integral.onrender.com` (y `http://localhost:4200` para
  desarrollo), para recibir lo que se pasa con el botón. Si el sistema cambia de dirección, hay que
  sumarla en `manifest.json` y en `ORIGENES_SISTEMA` de `comun.js`.

## Qué no hace (a propósito)

- No aprieta botones ni envía formularios.
- No escribe en campos de contraseña ni entra a OSEP por su cuenta.
- No marca la sesión como cargada en Centro Integral: eso lo hace la persona, cuando OSEP la aceptó.

## Pruebas

```sh
cd frontend && npm ci   # usa jsdom del frontend
cd ../ayudante-osep && node --test pruebas/
```

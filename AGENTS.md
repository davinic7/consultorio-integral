# AGENTS.md — reglas del proyecto Centro Integral

Para personas y asistentes de IA que trabajen en este repositorio. Son obligatorias.

## Datos y privacidad

1. **Todo se filtra por centro.** Cada dato de un centro lleva `centro_id`, y toda consulta pasa por
   `PrismaService.paraCentro(centroId)` (ver `backend/src/prisma/centro.ts`), que agrega el filtro
   solo. El cliente directo de Prisma es solo para tablas globales (usuarios, planes, centros, sesiones).
   Las relaciones entre tablas de un centro usan claves compuestas `(centro_id, id)`, así un dato no
   puede apuntar a otro centro. Cada módulo nuevo suma su caso al test `aislamiento-centros.e2e-spec.ts`.
2. **Nada de datos de pacientes en los logs.** Ni nombres, DNI, teléfonos, diagnósticos, notas ni
   montos asociados a una persona. Los logs llevan solo ids, códigos de error y conteos. Lo mismo
   para los mensajes de error que devuelve la API y los textos de las excepciones.
3. **Las notas clínicas van cifradas** (AES-256-GCM, `CifradoService`), y también la clave privada de
   ARCA y el detalle del CUD (diagnóstico de la junta). Nunca se guardan en claro ni se devuelven a
   quien no corresponde: el detalle del CUD solo llega a los roles de `ROLES_VEN_DETALLE_CUD`
   (`backend/src/pacientes/cud.ts`).
4. **Secretos solo en `.env`** (y en las variables del servicio en producción). Nunca en el código, en
   los tests, en `render.yaml` ni en la documentación. `.env` no se sube a git; `.env.example` lleva
   solo nombres y valores de ejemplo.
5. **Sin servicios externos que envíen datos sin autorización.** No se agregan analíticas,
   telemetría, rastreo de errores en la nube, CDN de terceros ni APIs que reciban datos del centro sin
   una decisión explícita del responsable del proyecto, anotada en `docs/decisiones.md`. Hoy los únicos
   externos son ARCA (facturación, solo con el certificado del emisor), WhatsApp por enlace (lo abre
   el usuario) y, con el motor de dictado `navegador`, el reconocimiento de voz del navegador (Google o
   Apple reciben la voz, `docs/decisiones.md` §19) y los avisos al celular, que pasan cifrados por el servicio de avisos del navegador de cada usuario (Google, Apple, Mozilla o Microsoft no pueden leerlos, `docs/decisiones.md` §31). Las tipografías, el lector de fotos (Tesseract.js) y la IA del celular de Talita Note (WebLLM y su modelo) se sirven desde el propio servidor (`docs/decisiones.md` §18, §28 y §33). La telemetría de las herramientas está apagada (`CHECKPOINT_DISABLE`,
   `NG_CLI_ANALYTICS`, `analytics: false` en `angular.json`, `@scarf/scarf` sin scripts de instalación).

## Cambios en el código

- **Migraciones:** nunca se edita una migración ya aplicada; se crea una nueva. Toda migración conserva
  los datos existentes (se migran, no se borran).
- **Permisos en el backend:** rol (`@Roles`) y módulo del plan (`@RequiereModulo`). El frontend oculta
  lo que no corresponde, pero la API es la que bloquea.
- **Tests antes de commitear:** `npm test` y `npm run test:e2e` en `backend`, `npx ng test --watch=false`
  y `npx ng build` en `frontend`. Si algo falla, no se commitea.
- **Idioma:** código, mensajes, comentarios y documentación en español rioplatense.
- **Estado del proyecto:** `docs/estado.md` (lo hecho y lo pendiente), `docs/decisiones.md` (por qué),
  `docs/prototipo.md` (qué debe hacer el sistema).

## Render y `render.yaml`

`render.yaml` es el Blueprint de Render: todo cambio en ese archivo que entra a `main` Render
lo aplica solo, sin preguntar.

- **El plan de la base y del servicio se cambia en `render.yaml`**, no solo en el panel de
  Render. Si se cambia a pago solo desde el panel y el archivo sigue diciendo `free`, la próxima
  sincronización del Blueprint lo puede volver atrás o chocar.
- **Revisar `render.yaml` en cada PR.** Un cambio ahí puede crear servicios pagos o subir el
  costo apenas llega a `main`. Si un PR lo toca, decirlo en la descripción del PR y qué cambia
  en plata.

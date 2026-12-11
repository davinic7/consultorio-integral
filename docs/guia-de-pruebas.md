# Guía de pruebas — Centro Integral

Versión 1.0: los 10 pasos del prototipo, con el rediseño Órbita Cian. Login y roles por centro, ABM de salas, profesionales y pacientes, agenda con avisos, asistencia, planilla mensual, notas de sesión cifradas, obras sociales con sus reglas, cobros, conciliación y liquidación, planes con módulos, facturación electrónica con ARCA y presentación a obras sociales.

**Probar sin instalar nada:** la versión publicada está en https://centro-integral.onrender.com (mismos usuarios demo; la contraseña es la de `DEMO_PASSWORD` que se cargó en Render). Si nadie la usó en los últimos 15 minutos, la primera visita tarda cerca de un minuto en abrir.

---

## 1. Levantar el sistema

Requisitos: Node 26 o superior (trae `Temporal`, que usa la agenda) y PostgreSQL 17 corriendo (servicio de Windows `postgresql-x64-17`).

**Desde el Code tab de Claude:** los servidores ya están en `.claude/launch.json` (`backend` y `frontend`).

**Desde una terminal**, uno en cada ventana:

```bash
cd backend && npm run start:dev
```

```bash
cd frontend && npm start
```

| Qué | URL |
| --- | --- |
| App web | http://localhost:4200 |
| API | http://localhost:3000/api/v1 |
| Documentación de la API (Swagger) | http://localhost:3000/api/docs |
| Contrato OpenAPI (JSON) | http://localhost:3000/api/openapi.json |
| Salud de la API y la base | http://localhost:3000/api/v1/health |

**Base vacía o recién clonada:**

```bash
cd backend && npm install && npm run db:migrate && npm run db:seed && npm run db:demo
```

---

## 2. Usuarios demo

Todos usan la misma contraseña: el valor de `DEMO_PASSWORD` en `backend/.env` (ese archivo no está en git).

| Usuario | Centro Demo | Centro Demo Norte |
| --- | --- | --- |
| `superadmin@demo.local` | — (superadmin de la plataforma) | — |
| `admin@demo.local` | Administración | — |
| `recepcion@demo.local` | Recepción | — |
| `profesional@demo.local` | Profesional | Recepción |

`independiente@demo.local` es una profesional que trabaja sola: admin de **Consultorio Inés** (plan Individual Full), con su propia ficha de profesional, como al crear un centro con "El administrador también atiende". Es la cuenta más rápida para probar el dictado, porque su plan ya trae el módulo.

Lo que carga `npm run db:demo` (también en cada arranque con `CARGAR_DEMO=true`):

- **Centro Demo:** las fichas de "Profesional, Pablo" (vinculada a `profesional@demo.local`) y "Fonseca, Lucía" (sin cuenta), las salas "Consultorio 1" y "Consultorio 2", y cinco pacientes asignados a Pablo (dos compartidos con Lucía, dos con OSEP y orden).
- **Consultorio Inés:** tres pacientes, OSEP con su orden y tres lugares cargados como salas ("Consultorio centro", "Clínica norte", "Escuela San José"). Los planes Individual todavía no traen el módulo de salas: se ven si el superadmin se lo suma al plan.
- **En los dos:** un turno por semana para cada paciente, desde hace dos semanas hasta la próxima. Los pasados quedan presentes, con la sesión para cobrar y una evolución de ejemplo (si `DATOS_CLAVE_MAESTRA` está definida); los de hoy en adelante, pendientes.
- Solo se cargan junto con un paciente nuevo: si el paciente ya existe (mismo DNI en el centro) no se le agrega nada, y un turno que se superpone con otro cargado desde la app se saltea.

Para volver a crear los usuarios demo (no borra nada): `cd backend && npm run db:demo`.

---

## 3. Mapa del código

### Backend (`backend/`)

| Qué querés ver | Archivo |
| --- | --- |
| Modelo de datos completo (tablas, relaciones, `centro_id`) | [prisma/schema.prisma](../backend/prisma/schema.prisma) |
| SQL real de la base, con los CHECK | [prisma/migrations/](../backend/prisma/migrations) |
| **Aislamiento entre centros** (equivale a `q()` + `pf()` de la referencia PHP) | [src/prisma/centro.ts](../backend/src/prisma/centro.ts) |
| Arranque de la app: prefijo `/api/v1`, CORS, Swagger y validación | [src/setup-app.ts](../backend/src/setup-app.ts) |
| Variables de entorno validadas | [src/config/env.ts](../backend/src/config/env.ts) |
| Login, refresh rotativo, cambio de centro | [src/auth/auth.service.ts](../backend/src/auth/auth.service.ts) |
| Guard global: token, `@Roles`, `@SoloSuperadmin` | [src/auth/auth.guard.ts](../backend/src/auth/auth.guard.ts) |
| Hash de contraseñas (scrypt) | [src/auth/password.ts](../backend/src/auth/password.ts) |
| Usuarios del centro (admin) | [src/usuarios/](../backend/src/usuarios) |
| Alta de centros (superadmin) | [src/centros/centros.service.ts](../backend/src/centros/centros.service.ts) |
| **Planes y módulos**: `@RequiereModulo`, caché, endpoints del superadmin | [src/planes/planes.ts](../backend/src/planes/planes.ts) |
| **Cliente ARCA** (WSAA, WSFEv1, firma CMS, QR) | [src/facturacion/arca.ts](../backend/src/facturacion/arca.ts) |
| Facturación: datos fiscales, emisión, PDF | [src/facturacion/facturacion.ts](../backend/src/facturacion/facturacion.ts) y [pdf.ts](../backend/src/facturacion/pdf.ts) |
| Presentación a obras sociales (fecha a declarar, tokens) | [src/cobros/presentacion.ts](../backend/src/cobros/presentacion.ts) y [presentacion-reglas.ts](../backend/src/cobros/presentacion-reglas.ts) |
| Obras sociales: carga asistida (OSEP), pedidos, planilla | [src/obras-sociales/obras-sociales.ts](../backend/src/obras-sociales/obras-sociales.ts) y [reglas-carga.ts](../backend/src/obras-sociales/reglas-carga.ts) |
| Fotos de órdenes y capturas de token (cifradas en la base) | [src/obras-sociales/fotos.ts](../backend/src/obras-sociales/fotos.ts); lectura en el navegador: [lectura.ts](../frontend/src/app/paginas/obras-sociales/lectura.ts) y [ocr.ts](../frontend/src/app/paginas/obras-sociales/ocr.ts) |
| Salas | [src/salas/salas.ts](../backend/src/salas/salas.ts) |
| Profesionales (porcentaje visible según rol) | [src/profesionales/profesionales.ts](../backend/src/profesionales/profesionales.ts) |
| Pacientes: búsqueda, alcance por rol, asignación | [src/pacientes/pacientes.ts](../backend/src/pacientes/pacientes.ts) |
| Marcar asistencia, registro de cambios, mes cerrado | [src/turnos/turnos.service.ts](../backend/src/turnos/turnos.service.ts) (`marcarAsistencia`) |
| Obras sociales con sus reglas | [src/financiadores/financiadores.ts](../backend/src/financiadores/financiadores.ts) |
| **Cobros**: prestación por turno presente, pagos, conciliación | [src/cobros/prestaciones.service.ts](../backend/src/cobros/prestaciones.service.ts) y [src/cobros/cobros.service.ts](../backend/src/cobros/cobros.service.ts) |
| Reglas de cobro (estado, avisos, cálculo de la liquidación) | [src/cobros/reglas.ts](../backend/src/cobros/reglas.ts) |
| Liquidación por profesional (generar, pagar, reabrir) | [src/cobros/liquidaciones.ts](../backend/src/cobros/liquidaciones.ts) |
| Órdenes de autorización y precios con historial | [src/cobros/ordenes.ts](../backend/src/cobros/ordenes.ts) y [src/cobros/precios.ts](../backend/src/cobros/precios.ts) |
| Historial y planilla mensual | [src/asistencia/asistencia.ts](../backend/src/asistencia/asistencia.ts) |
| Notas de sesión y quién las ve | [src/notas/notas.ts](../backend/src/notas/notas.ts) |
| **Cifrado de notas** (AES-256-GCM, clave por centro) | [src/notas/cifrado.ts](../backend/src/notas/cifrado.ts) |
| Búsqueda sin tildes | [src/common/texto.ts](../backend/src/common/texto.ts) |
| Errores de base → HTTP (409, 404) | [src/common/prisma-errores.filter.ts](../backend/src/common/prisma-errores.filter.ts) |
| Planes y módulos (seed) | [prisma/seed.ts](../backend/prisma/seed.ts) |
| Datos demo | [prisma/demo.ts](../backend/prisma/demo.ts) |

### Frontend (`frontend/src/app/`)

| Qué querés ver | Archivo |
| --- | --- |
| Rutas y guards por rol | [app.routes.ts](../frontend/src/app/app.routes.ts) |
| Sesión: login, refresh, cambio de centro | [core/auth/auth.service.ts](../frontend/src/app/core/auth/auth.service.ts) |
| Renovación automática del token ante un 401 | [core/auth/auth.interceptor.ts](../frontend/src/app/core/auth/auth.interceptor.ts) |
| Llamadas a la API | [core/api/api.ts](../frontend/src/app/core/api/api.ts) |
| Menú lateral, barra superior y barra inferior del celular | [paginas/shell/](../frontend/src/app/paginas/shell) |
| Sistema de diseño Órbita Cian (colores, clases `oc-*`, tema) | [styles/_orbita.scss](../frontend/src/styles/_orbita.scss) y [docs/diseno/orbita-cian.md](diseno/orbita-cian.md) |
| Tema claro y oscuro | [core/tema.service.ts](../frontend/src/app/core/tema.service.ts) |
| Pantallas | [paginas/](../frontend/src/app/paginas) (login, elegir-centro, inicio (panel), agenda, asistencia, cobros, facturacion, presentacion, pacientes, paciente-ficha, planilla, profesionales, salas, financiadores, avisos, plataforma) |
| Estilos (modo claro y oscuro) | [styles.scss](../frontend/src/styles.scss) |

### Decisiones y alcance

- [docs/decisiones.md](decisiones.md): por qué cada elección técnica.
- [docs/prototipo.md](prototipo.md): alcance y orden de desarrollo.

---

## 4. Pruebas en vivo (app web)

Marcá cada caso a medida que lo probás. "Esperado" es lo que tiene que pasar.

### 4.1 Login y sesión

- [ ] **Contraseña incorrecta:** entrar con `admin@demo.local` y una clave cualquiera → "Email o contraseña incorrectos".
- [ ] **Email inexistente:** entrar con `nadie@demo.local` → el mismo mensaje (no revela si la cuenta existe).
- [ ] **Un solo centro:** entrar con `admin@demo.local` → va directo al inicio de Centro Demo · Administración.
- [ ] **Varios centros:** entrar con `profesional@demo.local` → pantalla "Elegí un centro" con los dos centros y el rol en cada uno.
- [ ] **Recargar la página (F5):** la sesión sigue abierta, en el mismo centro.
- [ ] **Cambiar de centro:** con `profesional@demo.local`, enlace "Cambiar de centro" → elegir el otro → la barra muestra el centro y el rol nuevos.
- [ ] **Salir:** botón Salir → vuelve al login; al entrar a http://localhost:4200/ manda al login.
- [ ] **Superadmin:** entrar con `superadmin@demo.local` → "Entraste como superadministrador" y en el menú solo Panel y "Centros y planes".
- [ ] **Mostrar contraseña:** el ícono del ojo muestra y oculta lo escrito.
- [ ] **Recordarme:** sin tildar "Recordarme en este equipo", entrar, cerrar la pestaña y abrir la app de nuevo → pide ingresar. Tildado → la sesión sigue.
- [ ] **Celular:** el formulario aparece completo sin bajar; el sello DaviNic queda debajo.

### 4.1 bis Diseño, tema y menú

- [ ] **Tema:** el botón de sol/luna (arriba a la derecha y en el login) cambia entre claro y oscuro; al recargar se mantiene. Sin elegir, sigue el tema del dispositivo.
- [ ] **Menú lateral:** logo de Centro Integral, centro y rol, y las secciones Panel, Agenda, Asistencia, Pacientes, Profesionales y Salas; la activa se ve resaltada. Abajo, la versión y el sello DaviNic (al pasar el mouse crece; al tocarlo abre WhatsApp).
- [ ] **Buscador:** escribir `gomez` y Enter (o Ctrl K para ir al buscador) → abre Pacientes con la búsqueda hecha.
- [ ] **Avisos:** la campana (solo admin y recepción) muestra el número sin leer y abre Avisos.
- [ ] **Cuenta:** el círculo con las iniciales abre nombre, email, centro y rol, "Cambiar de centro" (si tiene más de uno) y "Salir".
- [ ] **Panel (inicio):** turnos de hoy, anillo de asistencias, turnos de los próximos 7 días, pacientes, "Salas en tiempo real" (cada turno con el color de la disciplina), el próximo turno y la asistencia por profesional.

### 4.2 Qué puede hacer cada rol

| Acción | Admin | Recepción | Profesional |
| --- | --- | --- | --- |
| Ver salas | ✔ | ✔ | ✔ |
| Crear, editar y dar de baja salas | ✔ | — | — |
| Ver profesionales | ✔ | ✔ | ✔ |
| Ver acuerdo de alquiler | ✔ (todos) | — | solo el suyo |
| Regla de faltazo | ✔ (todos) | — | la suya |
| Anular un faltazo | ✔ | ✔ | los suyos |
| Crear y editar profesionales | ✔ | — | — |
| Ver pacientes | todos | todos | solo los asignados |
| Crear y editar pacientes | ✔ | ✔ | — (ficha en solo lectura) |
| Ver cobros (sesiones, resumen, para revisar) | todos | todos | solo los suyos |
| Cobrar, cargar órdenes, tokens, marcar presentadas | ✔ | ✔ | — |
| Cargar el valor de la sesión | ✔ | — (lo ve) | — |
| Ver liquidaciones | todas | — | solo la suya |
| Generar, marcar pagada o reabrir una liquidación | ✔ | — | — |

- [ ] Entrar con cada rol y verificar la tabla: los botones de editar aparecen solo donde corresponde.
- [ ] **Acceso por URL:** con `profesional@demo.local`, abrir http://localhost:4200/pacientes/nuevo → redirige al inicio.

### 4.3 Salas (admin)

- [ ] Crear "Sala 2" con descripción → aparece en la lista.
- [ ] Crear otra "Sala 2" → "Ya existe un registro con ese nombre".
- [ ] Editar la descripción → se actualiza.
- [ ] "Dar de baja" → desaparece; tildar "Ver dadas de baja" → aparece marcada "De baja"; "Reactivar" → vuelve.
- [ ] **Horario semanal** (abajo, en la misma pantalla): elegir profesional, día, desde, hasta y sala → "Agregar al horario" lo suma en su día. Una franja que se pisa con otra del mismo día avisa con cuál choca. "Quitar" la saca.

### 4.3 bis Lugares (profesional que trabaja solo)

- [ ] Entrar con `independiente@demo.local` → el menú dice **Lugares**, con Consultorio centro, Clínica norte y Escuela San José, cada uno con su dirección, y el horario semanal de lunes a viernes.
- [ ] Agregar un lugar con dirección → "Lugar agregado." y aparece en la lista.
- [ ] Agenda → "Nuevo turno" un lunes a las 10:00 → el campo **Lugar** ya dice Consultorio centro y abajo "Según el horario: Consultorio centro, 08:00 a 13:00.". Cambiar la hora a 15:00 del miércoles → pasa a Clínica norte. Elegir otro lugar a mano y cambiar la hora → queda el elegido.

### 4.4 Profesionales (admin)

- [ ] Crear un profesional con porcentaje 150 → el formulario no lo acepta (0 a 100).
- [ ] Crear "Laura Fernández", Fonoaudiología, 55 %, con "Sin cuenta por ahora" → aparece en la lista con su porcentaje.
- [ ] **Alta en un paso:** "Nuevo profesional" → nombre, apellido, disciplina y matrícula; "Crearle su cuenta" viene marcado → email nuevo y contraseña de 10 caracteres → "Profesional agregado. Entra con …". En Usuarios aparece con rol Profesional, y al entrar con ese email ve sus pacientes.
- [ ] Mismo alta con el email de alguien que ya tiene cuenta en otro centro y la contraseña vacía → se agrega; entra con su contraseña de siempre.
- [ ] Con el email de `recepcion@demo.local` → "Esa persona ya está en el centro con otro rol". Con un email nuevo y sin contraseña → pide la contraseña.
- [ ] "Con una cuenta que ya está en el centro" solo aparece si hay cuentas de profesional sin ficha, y lista solo esas.
- [ ] Editar y vincular la cuenta: en "Cuenta para iniciar sesión" solo aparecen usuarios con rol profesional.
- [ ] En Usuarios, al elegir el rol Profesional aparece el aviso de cargarlo desde Profesionales.
- [ ] Entrar como `recepcion@demo.local` → ve los profesionales **sin** porcentaje.

### 4.5 Pacientes (admin o recepción)

- [ ] "Nuevo paciente": nombre, apellido, DNI con puntos (`40.222.333`), fecha de nacimiento, tutor → al crear abre la ficha y el DNI queda sin puntos.
- [ ] DNI repetido (otra persona con `30111222`) → "Ya existe un registro con ese dni".
- [ ] Tildar "Tiene CUD" → aparecen "Emitido el" y "Vence el". Un vencimiento anterior a la emisión → "El vencimiento no puede ser anterior a la emisión".
- [ ] Destildar "Tiene CUD" y guardar → pregunta antes de borrar la emisión, el vencimiento y el detalle; al aceptar, se borran.
- [ ] Asignar y quitar profesionales en la ficha → "Cambios guardados" y la lista muestra los apellidos.
- [ ] **Búsqueda:** probar `gomez` (sin tilde), `GÓMEZ`, `30.111`, `juana gom`, parte del teléfono → encuentra a Juana; `xyz` → "No hay pacientes que coincidan".
- [ ] "Dar de baja" en la ficha → desaparece de la lista; "Ver dados de baja" la muestra.

### 4.6 Profesional y sus pacientes

- [ ] Entrar con `profesional@demo.local` en **Centro Demo** → Pacientes muestra solo a Juana (la tiene asignada) y el aviso "Ves los pacientes que tenés asignados".
- [ ] Abrir la ficha → todos los campos deshabilitados, sin Guardar ni Dar de baja. La única excepción es **Detalle del CUD** (Resumen), que el profesional asignado puede escribir y guardar.
- [ ] Como admin, quitarle a Juana el profesional → al volver como profesional, la lista queda vacía.

### 4.7 Aislamiento entre centros

- [ ] Entrar con `profesional@demo.local` en **Centro Demo Norte** (rol Recepción) → Pacientes, Salas y Profesionales están vacíos: no ve nada de Centro Demo.
- [ ] Crear ahí un paciente con DNI `30111222` (el mismo de Juana) → se permite: el DNI es único **por centro**.
- [ ] Copiar la URL de la ficha de Juana (Centro Demo) y abrirla estando en Centro Demo Norte → "Paciente no encontrado".

### 4.8 Agenda (admin o recepción)

- [ ] **Vistas:** Agenda → Día, Semana y Salas; las flechas, "Hoy" y el selector de fecha cambian el período.
- [ ] **Alta rápida:** tocar un hueco del calendario → se abre el panel con la fecha y la hora de ese hueco. Elegir paciente, profesional y sala → "Agendar".
- [ ] **Superposición de sala:** otro turno en la misma sala que se pise con el anterior → "La sala … está ocupada de … a …".
- [ ] **Superposición de profesional:** el mismo profesional en otra sala a la misma hora → "… ya tiene un turno de … a …".
- [ ] **Contiguos:** un turno que empieza justo cuando termina otro → se permite.
- [ ] **Mover y cancelar:** tocar un turno → "Mover o editar" (cambiar hora o sala) → se mueve; "Cancelar turno" con motivo → desaparece y libera el horario.
- [ ] **Semanales:** "Repetir todas las semanas" con fecha hasta → informa cuántos se agendaron y qué fechas chocan.
- [ ] **Terminar semanales:** en un turno semanal, "Terminar los semanales desde esta fecha" → se cancelan los siguientes.
- [ ] **Filtros:** por profesional y por sala, en las vistas Día y Semana.

### 4.9 El profesional en la agenda y los avisos

- [ ] Entrar con `profesional@demo.local` (Centro Demo) → la agenda muestra solo sus turnos. En "Nuevo turno" no elige profesional y solo aparecen sus pacientes asignados.
- [ ] Agendar, mover y cancelar un turno propio → el panel aclara que administración y recepción reciben el aviso.
- [ ] Vista **Salas** como profesional → los turnos de otros aparecen como "Ocupada", sin nombre de paciente.
- [ ] Entrar con `admin@demo.local` → en la barra, "Avisos" con el contador → la pantalla Avisos muestra cada cambio ("Pablo Pérez agendó un turno con …"). "Marcar leído" o "Marcar todos como leídos" baja el contador.
- [ ] Entrar con `recepcion@demo.local` → tiene sus propios avisos sin leer: cada persona marca los suyos.
- [ ] Los cambios que hacen admin o recepción **no** generan avisos.

### 4.10 Asistencia (admin o recepción)

- [ ] En la agenda, tocar un turno de hoy que ya empezó → sección **Asistencia** → "Presente". El turno muestra "· Presente" y una marca verde a la izquierda; los ausentes se ven rayados y con borde punteado. El color de fondo de cada turno es el de la disciplina del profesional.
- [ ] Un turno futuro → "Presente" y "Ausente sin aviso" están desactivados; "Ausente con aviso" sí se puede marcar.
- [ ] Con la asistencia marcada, "Mover o editar" y "Cancelar" desaparecen → "Volver a pendiente" los habilita de nuevo.
- [ ] "Ver ficha del paciente" → encabezado con edad, disciplina, obra social y estado; indicadores de asistencia (una barrita por sesión), próximo turno y sesiones del mes. Pestaña **Sesiones**: la lista de turnos con su estado.
- [ ] En la pestaña Sesiones, elegir el mes → **Ver planilla** → fechas precargadas, obra social, n.º de afiliado y columna para firmar. "Imprimir" deja solo la planilla (sin menú). "Mes anterior" y "Mes siguiente" cambian el mes.

### 4.10 bis Registro de asistencia (pantalla Asistencia)

- [ ] Menú **Asistencia** → los turnos del día, con "Llegó", "Ausente" y "Justificada".
- [ ] Tocar "Llegó" → la fila se marca y suben "Llegaron" y el porcentaje del anillo. Tocar "Llegó" otra vez → vuelve a "Por llegar".
- [ ] En un turno que todavía no empezó, "Llegó" y "Ausente" están desactivados; "Justificada" (avisó que no viene) sí se puede marcar.
- [ ] Las pestañas Todos, Por llegar, Llegaron y Ausentes filtran la lista y muestran cuántos hay.
- [ ] Las flechas cambian de día; "Hoy" vuelve al día actual.
- [ ] Como profesional, solo aparecen sus turnos.

### 4.10 bis bis Mi jornada (cobertura, nota y pendientes)

- [ ] Como profesional, el menú dice **Mi jornada** y el título también; para admin y recepción sigue siendo "Asistencia".
- [ ] **Cobertura:** cada renglón muestra la cobertura. Como recepción, en un turno todavía sin marcar dice "(del paciente)"; cambiarla pide confirmar y cambia la ficha del paciente. Marcado "Llegó", la cobertura es la de la sesión: cambiarla actualiza el valor en Cobros.
- [ ] Una sesión con un pago, con factura o con la liquidación del mes cerrada → la cobertura se ve sin selector (el motivo aparece al pasar el mouse).
- [ ] Como profesional, la cobertura se ve sin selector.
- [ ] **Nota:** como profesional, "Escribir nota" → texto, "Compartir…" opcional → "Guardar nota" → el botón pasa a "Ver nota" y la nota aparece en el Expediente del paciente, vinculada a la sesión. "Ver nota" la abre para editarla.
- [ ] Como recepción o admin, el renglón dice "Con nota" o "Sin nota", sin el texto.
- [ ] **Pendientes:** con turnos de días anteriores sin marcar → "Hay N sesiones sin cargar de días anteriores"; al tocarlo, la lista por día, y tocar un día lleva a ese día. Como profesional, también cuentan sus sesiones presentes sin nota.
- [ ] **No atiende particulares:** como admin, Usuarios → "Cómo trabaja el centro" → destildar "Atiende pacientes particulares" → en Mi jornada, un paciente sin obra social aparece como "Falta la cobertura" (o "Falta cargar la cobertura" en el selector). Recepción no puede cambiar la opción.

### 4.10 ter Obras sociales (admin)

- [ ] Menú **Obras sociales** (admin y recepción) → **Reglas y valores** → aparecen OSEP y Prepaga Salud (datos demo) con sus reglas como etiquetas. El CUD no está: es un dato de la ficha. En "Tipo" solo hay obra social, prepaga y particular.
- [ ] Como admin, "Nueva obra social": nombre, tipo, código de prestación, sesiones por semana, validez de la orden, "necesita orden" o "necesita token" → "Agregar". Un nombre repetido → "Ya existe un registro con ese nombre".
- [ ] "Editar" carga los datos en el formulario; "Dar de baja" la oculta (tildar "Ver dadas de baja" para verla).
- [ ] Como recepción, se ve la lista pero no el formulario.
- [ ] En la ficha de un paciente → "Editar datos" → **Obra social** → elegir OSEP y guardar → el encabezado muestra OSEP. "Particular (sin obra social)" la quita.
- [ ] Con OSEP (hasta 3 por semana), agendar 4 turnos al paciente en la misma semana → la ficha avisa qué semana se pasa.

### 4.10 ter bis CUD (certificado de discapacidad)

- [ ] **Los cinco avisos de la ficha:** con CUD que vence en 30 días o menos → "conviene pedir la renovación"; vencido → aviso rojo; sin vencimiento → "falta cargar el vencimiento"; con turnos agendados después del vencimiento → cuántos y el primero; sin obra social → "sus sesiones se registran como particular".
- [ ] **Lista de pacientes:** etiqueta "CUD vencido" (roja), "CUD por vencer" o "CUD sin vencimiento" (ámbar); vigente, "CUD".
- [ ] **Agenda:** agendar a un paciente con CUD en una fecha posterior al vencimiento → aviso ámbar en el panel; se puede agendar igual. Con "Repetir todas las semanas" hasta después del vencimiento → avisa que los semanales posteriores quedan afuera.
- [ ] **Detalle, como admin:** en Resumen, "Detalle del CUD" → escribir y "Guardar detalle" → "Detalle guardado".
- [ ] **Detalle, como profesional asignado:** lo ve y lo puede editar. Un profesional no asignado no ve al paciente.
- [ ] **Detalle, como recepción:** ve "Tiene CUD", la emisión y el vencimiento, y el texto "lo ven solo administración y los profesionales asignados"; no ve el detalle.
- [ ] **Campana:** al arrancar la API (y una vez por día), admin y recepción reciben "El CUD de … vence el …" cuando entra en los 30 días, y "… venció el …" cuando vence. No se repite; si se cambia el vencimiento, vuelve a avisar. "Ver ficha" abre al paciente.

### 4.10 quater Cobros y liquidación (admin o recepción)

Los datos demo traen el valor de la sesión (particular $ 12.000, OSEP $ 9.500, Prepaga Salud $ 11.000). Para probar hacen falta turnos ya pasados marcados como presentes: agendar algunos en días anteriores del mes y marcarlos "Llegó" en Asistencia.

- [ ] **Obras sociales** → sección "Valor de la sesión": se ve el valor vigente de cada cobertura. Como admin, cargar un aumento con fecha de hoy → "Valor guardado" y, si había sesiones sin cobrar desde esa fecha, cuántas se actualizaron. Recepción la ve sin el formulario.
- [ ] Marcar presente un turno → menú **Cobros y liquidación** → aparece la sesión con el valor de su cobertura, "Por cobrar". Volverla a "Por llegar" en Asistencia → desaparece de Cobros.
- [ ] **Cobrar** en la fila → pasa a "Cobrada" con el medio elegido en "Cobrar con". Con un pago registrado, cambiar la asistencia de ese turno → error "La sesión tiene pagos registrados".
- [ ] **Detalle**: registrar un pago parcial (monto menor) → "Pago parcial" y "debe $ …". Un monto mayor al saldo → error. "Rechazado" en un pago → la sesión queda "Rechazada". "Borrar" lo quita.
- [ ] Paciente con **OSEP** (pide orden): su sesión muestra "Falta la orden". En la ficha → pestaña **Pagos** → "Agregar orden" (número, emisión, sesiones) → la sesión toma la orden sola; el indicador "Orden de OSEP" muestra las sesiones libres y el vencimiento (emisión + 30 días).
- [ ] Paciente con **Prepaga Salud** (pide token): "Falta el token" → en el detalle cargar el token → el aviso se va.
- [ ] Elegir varias sesiones con las casillas → "Marcar presentadas" (pide el **período**, por defecto el mes actual) y "Cobrar el saldo" en lote. Cada presentada dice "Presentada en <mes>". En el detalle de una sesión de obra social, la casilla "Presentada" usa el período de al lado, que también se puede corregir.
- [ ] **Para revisar** muestra cuántas sesiones tienen cada problema; tocar uno filtra la tabla.
- [ ] Ficha → **Saldo**: suma lo que falta cobrar del paciente.
- [ ] **Panel**: "Cobrado este mes" y lo que falta cobrar.
- [ ] **Liquidación** (admin): una tarjeta por profesional con sesiones, facturado, cada renglón del alquiler según su acuerdo y el saldo ("El centro le paga" o "Le debe al centro"). Con turnos del mes sin marcar, "Generar liquidación" está desactivado y lo explica.
- [ ] En un mes ya terminado y todo marcado, "Generar liquidación" → "Generada". Cambiar la asistencia de un turno de ese mes → error "La liquidación de ese mes ya está cerrada". "Reabrir" lo vuelve a permitir; "Marcar pagada" la deja cerrada para siempre.
- [ ] Como profesional vinculado a una ficha: ve solo sus sesiones y su liquidación, sin botones para cobrar ni liquidar. Recepción no ve la pestaña Liquidación.

### 4.10 quater bis Conciliación (admin, recepción o profesional; Centro Intermedio y Full, Individual Full)

Hacen falta sesiones presentes del mes, algunas presentadas o cobradas (ver 4.10 quater).

- [ ] **Cobros** → pestaña **Conciliación** → tarjetas de asistidas, facturadas, cobradas y "cobrado en el mes" (por fecha de pago; si hay pagos de sesiones de otros meses lo aclara).
- [ ] La tabla tiene una fila por profesional y cobertura: "Sin facturar" en ámbar y "Sin cobrar" en rojo cuando hay diferencias; la fila Total al pie.
- [ ] Filtrar por profesional y por cobertura (también "Particular") → la tabla y las tarjetas cambian.
- [ ] Marcar una sesión presentada con período del mes siguiente → en la fila aparece "1 en otro período" y abajo, "Facturadas en otro período".
- [ ] En "Sin facturar", elegir sesiones → elegir el período → "Marcar facturadas" → desaparecen de la lista y suben las facturadas.
- [ ] Como profesional: ve solo sus filas, sin el filtro de profesional ni las casillas para marcar.
- [ ] Con un plan sin el módulo (Individual Básico o Intermedio, Centro Básico) no aparece la pestaña.

### 4.10 quinquies Planes y módulos (superadmin)

- [ ] Entrar con `superadmin@demo.local` → **Centros y planes**: se ven Centro Demo (Integral) y Centro Demo Norte (Básico), y los tres planes con sus módulos.
- [ ] Cambiar el plan de Centro Demo a **Básico** → entrar con `admin@demo.local` (o renovar la sesión): desaparecen Cobros, Obras sociales, Presentación y Facturación del menú, la pestaña Pagos y el saldo de la ficha, y "Cobrado este mes" del panel. Abrir http://localhost:4200/cobros a mano → vuelve al inicio. Volver a Integral.
- [ ] En un plan, destildar un módulo y "Guardar" → la API lo bloquea enseguida (403 "El plan del centro no incluye …"); el menú se actualiza al renovar la sesión.
- [ ] "Nuevo centro" con nombre, identificador, plan y su administrador (con contraseña si la cuenta no existe) → aparece en la lista y esa cuenta ya puede entrar. "Dar de baja" lo desactiva.

### 4.10 sexies Facturación electrónica (admin o recepción)

Arranca en **modo simulado**: no se conecta con ARCA y las facturas no tienen validez fiscal.

- [ ] Con sesiones particulares cobradas en el mes (ver 4.10 quater), menú **Facturación** → mes de esas sesiones → "Para facturar" muestra cada paciente con sus sesiones agrupadas por precio y el total. Los que tienen sesiones sin cobrar aparecen en "Revisar antes de facturar".
- [ ] Elegir pacientes → "Emitir facturas elegidas" → confirmar → pestaña **Emitidas** con número, CAE y vencimiento. "PDF" abre la factura con la letra C, el QR y "SIN VALIDEZ FISCAL".
- [ ] "Compartir": en el celular abre compartir con el PDF; en la computadora lo descarga y abre el chat de WhatsApp del paciente. Queda marcada como enviada.
- [ ] Una sesión ya facturada no se puede cambiar de asistencia ni de monto (error).
- [ ] **Datos fiscales** (admin): CUIT, razón social, domicilio, inicio de actividades, punto de venta y modo. "Generar pedido de certificado" descarga `pedido-arca.csr`. Cargar un certificado que no es de esa clave → error.
- [ ] **Con certificado real de ARCA (homologación):** subir el pedido en ARCA ("Administración de certificados digitales"), autorizar "Facturación electrónica" en el "Administrador de relaciones", cargar el `.crt`, crear un punto de venta "RECE para aplicativo y web services", pasar a "Homologación" y "Probar conexión" → muestra el estado de los servidores y el último número del punto de venta.

### 4.10 septies Presentación a obras sociales (admin o recepción)

- [ ] Menú **Obras sociales** → **Presentación del mes** → arranca en OSEP (o la primera que pide orden o token) → resumen con sesiones, con orden, con token y presentadas.
- [ ] Con una orden de OSEP emitida después de algunas sesiones del mes: "Completar fechas sugeridas" → las sesiones anteriores a la orden se declaran desde la emisión, una por día y hasta 3 por semana; cada una dice por qué se movió.
- [ ] Cambiar a mano una fecha a declarar → queda guardada.
- [ ] Prepaga Salud (pide token): "Cargar tokens" → pegar `AB12CD 30111222` (token y DNI) → "Revisar" muestra a qué paciente y sesión va → "Guardar". Un token repetido aparece como "Repetido".
- [ ] "Marcar presentadas" en un paciente → sus sesiones con fecha quedan presentadas en el **período de presentación** elegido arriba (por defecto, el mes actual; también en Cobros).

### 4.10 octies Obras sociales y carga asistida de OSEP (admin o recepción)

- [ ] Menú **Obras sociales** → una tarjeta por obra social con "sin cargar" y "cargadas" del mes; OSEP dice **Carga asistida** y abre primero.
- [ ] En los últimos 5 días del mes, o del 1 al 3 del mes siguiente mirando el mes anterior, aparece arriba el aviso de cuántas faltan y hasta cuándo se aceptan (en rojo en los días de gracia).
- [ ] **Carga asistida:** cada paciente con su profesional; los botones de autorización (en dos partes si está configurado), afiliado y fecha copian el dato ("Copiado"). Escribir un token en minúscula → se guarda en mayúscula.
- [ ] Una sesión sin token dice "Falta el token"; tres en la misma semana dicen "lo habitual es 2"; dos el mismo día, "Otra sesión el mismo día".
- [ ] **Cargada** → la sesión pasa a cargada (con "Ocultar las ya cargadas" desaparece) y en Presentación del mes figura presentada. "Deshacer" la vuelve a pendiente.
- [ ] **La rechazaron** → motivo opcional → queda rechazada y deja de contar para los máximos.
- [ ] Héctor Romero (76 años) dice "Sin token, firma"; **Planilla de firmas (PDF)** abre una hoja por paciente con un renglón por sesión para firmar.
- [ ] **Pedidos de orden:** un paciente con turnos y sin orden dice "Pedir orden" → "Marcar pedida" → pasa a "Pedida, sin número". Cargar número y fecha → **Llegó** → "Con orden", y sus sesiones del mes la toman.
- [ ] **Por profesional:** órdenes, sesiones, cargadas, sin cargar, con faltantes y rechazadas de cada uno.
- [ ] **Reglas y valores** → editar OSEP → los campos nuevos (habituales por semana, máximo por mes, sesiones por orden, edad sin token, días para cargar, dónde partir la autorización, carga asistida y pasos) se guardan y se ven como etiquetas.
- [ ] **Desde el celular, Pedidos de orden → Fotos de órdenes** → "Elegir fotos" → elegir varias de la galería → cada una muestra la foto y lo que leyó (paciente, número, fecha, sesiones). Corregir lo que haga falta → **Guardar** → la orden del paciente queda con número y aparece "Ver orden". La primera vez tarda más (baja el lector).
- [ ] **Carga asistida → Capturas de token** → "Elegir capturas" → elegir varias capturas de la credencial → cada una muestra "Captura del dd/mm/aaaa a las hh:mm", lo leído (nombre, afiliado, DNI, nacimiento) y a qué paciente y sesión va ("Lista"). "Ya estaba cargado" o "Elegí o da de alta al paciente" cuando corresponde, y se puede elegir a mano. **Guardar** → la sesión queda con el token y "Ver captura".
- [ ] Dos capturas del mismo paciente: la de fecha más vieja va a la sesión más vieja.
- [ ] Una captura de un paciente sin sesión sin token dice "Se guarda con el paciente" → **Guardar** → "Guardado con …, para su próxima sesión". Al volver a la pantalla aparece "Guardado antes, esperando una sesión" con "Sin sesión todavía"; cuando el paciente tiene una sesión sin token dice "Lista" y **Guardar** la pasa a esa sesión. "Borrar este token" lo quita.
- [ ] Una captura con el afiliado de un paciente y otro apellido dice "¿Es este paciente? Confirmalo" y no se guarda hasta tocar "Sí, es …" o elegir otro.
- [ ] Una captura de alguien que no está en el sistema ofrece "Dar de alta a Apellido, Nombre" → queda creado en esa obra social con DNI, afiliado y nacimiento.
- [ ] Un paciente sin afiliado o sin nacimiento en la ficha dice "Al guardar se completa su ficha: …" → después de guardar, la ficha los tiene.
- [ ] "Ver orden" o "Ver captura" → se abre la imagen; "Cerrar" o Escape la cierra. Subir otra foto para la misma orden reemplaza la anterior.
- [ ] Con `profesional@demo.local` no se ven estas opciones.

### 4.10 nonies Cruce de pagos de obras sociales (admin o recepción)

Hacen falta sesiones de OSEP presentes y algunas marcadas como cargadas, y un valor de sesión para OSEP en "Reglas y valores".

- [ ] **Reglas y valores** → editar OSEP → "Quién les paga las sesiones" = Colegio de Psicólogos, descuento 10, días 60 → se guarda.
- [ ] **Obras sociales → OSEP → Cruce de pagos**: arriba dice "Paga Colegio de Psicólogos, descuenta el 10%, suele pagar 60 días después de terminado el mes". Cada mes con sesiones tiene una tabla por profesional con atendidas, presentadas, rechazadas, sin presentar, esperado, neto esperado, pagado, diferencia y estado, y el total del mes.
- [ ] Un mes con presentadas y sin pago dice "Esperando el pago" y "Se espera para el …"; pasada esa fecha, "Pago atrasado". Un mes sin nada presentado dice "Sin presentar".
- [ ] Sin valor de sesión cargado, aparece el aviso de sesiones presentadas sin valor.
- [ ] **Registrar pago** → elegir un profesional, monto igual a su esperado, descuentos → **Guardar pago** → "Quedaron cobradas N sesiones"; su fila dice "Pagado" y en Cobros esas sesiones figuran cobradas.
- [ ] Con un monto menor a lo que falta cobrar y "Dar por cobradas" tildado, avisa que no alcanza y no guarda nada. Destildado, se guarda y la fila dice "Pagaron de menos".
- [ ] Un pago "Al centro, por todos" suma al total del mes; las filas sin pago propio dicen "En el pago del mes".
- [ ] **Borrar** → "¿Borrar este pago?" → **Sí, borrar** → el pago desaparece y las sesiones vuelven a estar por cobrar.
- [ ] Con `profesional@demo.local` no se ve.

### 4.11 Expediente y dictado (profesional)

- [ ] Entrar con `profesional@demo.local` → Pacientes → abrir uno → pestaña **Expediente** → "Escribir" → escribir y "Guardar evolución" → aparece arriba en la línea de tiempo como "Privada" y "Escrita".
- [ ] Escribir otra y elegir "Compartida" → la ve el equipo del paciente. "Editar" cambia el texto; cambiar solo quién la ve no cuenta como edición.
- [ ] Dejar un texto a medio escribir y cerrar → "El borrador quedó guardado"; al volver aparece "Seguir el borrador".
- [ ] Con admin o recepción, la ficha del paciente **no** muestra el expediente.
- [ ] En la base (sección 6), `SELECT texto FROM notas_sesion;` y `SELECT texto FROM borradores_nota;` muestran solo texto cifrado (`v1:…`).
- [ ] Para probar el compartir entre profesionales hace falta un segundo profesional con cuenta, asignado al mismo paciente.

**Dictado.** Hace falta el módulo Dictado en el plan del centro: hoy solo lo trae Individual Full. Lo más rápido es entrar con `independiente@demo.local` y abrir cualquiera de sus pacientes. Para Centro Demo, como superadmin, en Centros y planes, editar Centro Full y tildar Dictado (y sacarlo al terminar, si se quiere dejar como estaba). Sin `DICTADO_MOTOR` en el `.env`, el backend usa el motor simulado.

- [ ] "Dictar" → la primera vez explica y pide el micrófono → tocar el micrófono → franja "GRABANDO", el tiempo y la píldora en la barra superior. Pausar → "EN PAUSA"; Reanudar; Terminar → "Pasando tu voz a texto" → el borrador muestra "Texto de prueba del dictado: N segundos de audio." y el aviso de revisar los términos clínicos.
- [ ] "Dictar otro tramo" suma el texto al final, después de una línea en blanco.
- [ ] Grabando, ir a otra pantalla: la píldora sigue con el tiempo y al tocarla vuelve al expediente del paciente.
- [ ] Descartar mientras graba → pregunta, y lo que ya estaba en el borrador no se toca.
- [ ] Con el micrófono bloqueado en el navegador → "El micrófono está bloqueado" con los pasos para habilitarlo.
- [ ] Sin señal: F12 → Red → "Sin conexión" → grabar y Terminar → "No hay señal", "EN ESPERA · 1" y la píldora "1 SIN ENVIAR". En F12 → Aplicación → IndexedDB → `ci-dictado` queda solo el paquete cifrado con ids, fecha y duración (sin nombre ni texto). Volver a conectar → se transcribe sola y llega al borrador.
- [ ] Cerrar sesión con grabaciones sin enviar → avisa antes, y se borran del dispositivo.
- [ ] En el log del backend aparecen solo el id del dictado, la duración y las partes, nunca texto.

**Dictado del navegador** (lo que usa Render, [decisiones.md](decisiones.md) §19). Poner `DICTADO_MOTOR=navegador` en `backend/.env` y reiniciar el backend. Probar en Chrome o Safari (en el celular, con la app publicada: el micrófono pide https).

- [ ] Abajo del panel del expediente dice "Si dictás, el navegador manda la voz a Google o Apple para pasarla a texto."
- [ ] "Dictar" → pide el micrófono → se abre el texto con "Escuchando… lo que digas se suma al final." Hablar: lo que se va entendiendo aparece en gris y, al terminar cada frase, se suma al final del texto, con mayúscula después de punto o de un renglón nuevo.
- [ ] "Dejar de dictar" corta la escucha; "Dictar · se suma al final" sigue donde quedó. Escribir a mano en el medio también funciona.
- [ ] El borrador se guarda solo, igual que al escribir, y la evolución guardada queda como "Dictada".
- [ ] Con el micrófono bloqueado → avisa que está bloqueado. En Firefox (no reconoce voz) no aparece "Dictar".
- [ ] En F12 → Red, al dictar no se sube audio a la API.
- [ ] **Esquema:** "Dictar" y decir "esquema" → la franja dice "decí en qué parte va". Decir "motivo, consulta por la lectura" → va debajo de Motivo. "Plan de acción, sumar ejercicios" → debajo de Plan. "Motivo, también la escritura" → se suma al final de Motivo. "Fin del esquema, algo más" → vuelve a sumarse al final.
- [ ] **Palabras destacadas:** dictar o escribir "sin riesgo" → abajo aparece "Palabras destacadas: riesgo"; tocarla selecciona la palabra. Guardar y "Leer completa" → "riesgo" se ve resaltada.
- [ ] Como admin, en Usuarios → "Cómo trabaja el centro", cambiar las palabras (separadas por comas) → "Opción guardada"; al volver a la evolución se resaltan las nuevas.
- [ ] Ventana angosta (o celular) y un paciente sin evoluciones → aparecen "Dictar la primera" y "Dictar" en la barra de abajo.

### 4.12 Celular

- [ ] En el navegador, abrir las herramientas de desarrollo (F12) → modo dispositivo (Ctrl+Shift+M) → iPhone o similar. El menú lateral pasa a una barra inferior (Panel, Agenda, Asistencia, Pacientes y "Más") y no hay scroll horizontal.
- [ ] "Más" abre Profesionales, Salas, "Salir" y el sello DaviNic.
- [ ] En la agenda aparece el botón flotante "+" para un turno nuevo.
- [ ] En Asistencia, los botones ocupan todo el ancho y se tocan fácil.

---

## 5. Pruebas de la API (Swagger)

Abrir http://localhost:3000/api/docs.

1. `POST /api/v1/auth/login` → **Try it out** → cuerpo `{"email": "admin@demo.local", "password": "<DEMO_PASSWORD>"}` → **Execute**.
2. Copiar `accessToken` de la respuesta → botón **Authorize** arriba a la derecha → pegarlo → **Authorize**.
3. Ya se pueden probar las demás rutas con ese usuario.

Casos:

- [ ] `GET /api/v1/pacientes?q=gomez` → devuelve `items`, `total`, `pagina`, `porPagina`.
- [ ] `POST /api/v1/salas` con `{"nombre": ""}` → 400 con el detalle de validación.
- [ ] Sin Authorize, cualquier ruta salvo `health` y `auth/login` → 401.
- [ ] **Superadmin** (también desde la pantalla "Centros y planes"): login con `superadmin@demo.local`, Authorize, y `POST /api/v1/centros`:
  ```json
  {
    "nombre": "Centro Prueba",
    "slug": "centro-prueba",
    "plan": "profesional",
    "admin": { "email": "admin-prueba@demo.local", "nombre": "Admin Prueba", "password": "una-clave-de-prueba" }
  }
  ```
  → 201. Después, entrar a la app con `admin-prueba@demo.local` → Centro Prueba vacío.
- [ ] Con un token de admin, `GET /api/v1/centros` → 403 (solo superadmin).
- [ ] **Rotación del refresh token:** hacer login, copiar `refreshToken`, llamar dos veces `POST /api/v1/auth/refresh` con el **mismo** token → la primera responde 200 con un token nuevo; la segunda responde 401 y además invalida el token nuevo (detección de robo).
- [ ] **Cookie de sesión en la web:** entrar a la app y, en las herramientas del navegador (Aplicación → Cookies), ver `ci_refresh` marcada HttpOnly; en `localStorage`, `ci.refreshToken` vale solo `cookie`. Recargar la página → la sesión sigue. Salir → la cookie desaparece. Sin tildar "Recordarme", al cerrar el navegador hay que volver a entrar.
- [ ] **Usuarios del centro (admin):** `POST /api/v1/usuarios` con `{"email": "nuevo@demo.local", "nombre": "Nuevo", "rol": "recepcion", "password": "una-clave-de-prueba"}` → 201; esa cuenta ya puede entrar.

---

## 6. Ver la base de datos

```bash
cd backend && npm run db:studio
```

Abre Prisma Studio en el navegador con todas las tablas. Para ver el aislamiento: en `pacientes`, `salas`, etc., cada fila tiene su `centro_id`.

Con `psql` (en `C:\Program Files\PostgreSQL\17\bin\`), la conexión es la `DATABASE_URL` de `backend/.env`:

```sql
SELECT c.nombre AS centro, p.apellido, p.nombre, p.dni, p.busqueda
FROM pacientes p JOIN centros c ON c.id = p.centro_id
ORDER BY c.nombre, p.apellido;
```

Para probar que la base rechaza datos cruzados (falla con `viola la llave foránea «turnos_centro_id_paciente_id_fkey»`):

```sql
-- Un turno en Centro Demo Norte con una paciente de Centro Demo: la base lo rechaza.
INSERT INTO turnos (id, centro_id, paciente_id, profesional_id, inicio, fin)
SELECT gen_random_uuid(), n.id, p.id, pr.id, now(), now() + interval '45 minutes'
FROM centros n, pacientes p, profesionales pr
WHERE n.slug = 'demo-norte' AND p.apellido = 'Gómez' AND pr.apellido = 'Pérez';
```

---

## 7. Tests automáticos

```bash
cd backend && npm test
```

```bash
cd backend && npm run test:e2e
```

```bash
cd frontend && npx ng test --watch=false
```

| Suite | Cantidad | Qué cubre |
| --- | --- | --- |
| Backend unitarios | 79 | variables de entorno, contraseñas, filtro por centro, búsqueda sin tildes, fechas y zonas horarias, cifrado de notas, reglas de cobro y liquidación, acuerdos de alquiler, regla de faltazo, cliente ARCA (firma CMS, ticket, Factura C, QR), fechas a declarar y tokens, dictado (paquete cifrado, WAV y cortes, cola de trabajos y límites, motores) |
| Backend e2e | 186 | auth y roles, sesión web en cookie, límites de planes, acuerdos de alquiler, faltazos, ABM, agenda (superposición, pedidos simultáneos, semanales), avisos, asistencia (permisos, mes cerrado, registro de cambios), historial, planilla, notas cifradas y quién las ve, expediente (origen, fecha de edición, sesiones, borradores cifrados, su vencimiento y el turno borrado), dictado (claves y su renovación, transcripción al borrador, grabaciones rechazadas, permisos y módulos), obras sociales y sus reglas, cobros (precios, órdenes, pagos, conciliación) y liquidación, planes y módulos, facturación (simulada y contra un ARCA de prueba), presentación a obras sociales, aislamiento entre centros, contra PostgreSQL real |
| Frontend | 147 | pantallas de salas, profesionales (acuerdos y faltazos según el plan), pacientes (búsqueda y páginas), agenda (arrastrar y soltar, recordatorios por WhatsApp) (salas según el plan y pregunta del faltazo), planilla y expediente (línea de tiempo por mes, filtros, guía de estructura, borrador y guardado), dictado (WAV, cifrado, estados del panel, píldora, cola sin señal, subida con avance); sesión, "Recordarme", renovación de token, login, tema claro/oscuro, fechas, ubicación de turnos en el calendario, cuándo se puede marcar asistencia, colores por disciplina, enlaces de WhatsApp y edad, formato de pesos y meses |

Los e2e usan la base `centro_integral_test` (`TEST_DATABASE_URL`), que se vacía en cada corrida: nunca tocan los datos de desarrollo.

Lint: `npm run lint` en cada carpeta. En esta PC, Windows (Control de aplicaciones) bloquea el ejecutable de las reglas con tipos del lint del backend; mientras tanto: `npx oxlint --ignore-pattern "src/generated/**" src/ test/`.

---

### Planes, acuerdos y faltazos (12/11)

- [ ] **Planes** (superadmin, Centros y planes): cada plan muestra módulos y límites. En un centro con plan Individual, "Nuevo profesional" por segunda vez avisa "permite hasta 1 profesional activo", y en lugar de Salas el menú y la agenda dicen Lugares (ver 4.3 bis).
- [ ] **Acuerdo de alquiler** (admin, Profesionales → Acuerdo): cargar "cuota fija 20.000 + 10 %" desde este mes. En Cobros → Liquidación aparecen los dos renglones y el saldo. Con la liquidación cerrada, cargar un acuerdo desde ese mes responde que ya está cerrada.
- [ ] **Faltazos** (profesional, Profesionales → Faltazos): activar la regla. Marcar "ausente sin aviso" a un particular → en Cobros aparece un cobro de faltazo. Marcar "ausente con aviso" pregunta si avisó a tiempo. Abrir el faltazo y anularlo con motivo → deja de sumar en la liquidación. A un paciente de obra social nunca se le genera.
- [ ] **Facturar faltazos**: con un faltazo cobrado, Facturación muestra "+ 1 faltazo sin incluir"; tildando "Incluir los faltazos cobrados" se suma con su propio ítem.
- [ ] **Arrastrar un turno** (agenda, con mouse): arrastrar un turno pendiente a otro día u hora → pregunta "¿Mover el turno de … al …?" y lo mueve con la misma duración. En la vista por sala, soltarlo en otra columna cambia la sala. Un turno ya marcado no se puede arrastrar.
- [ ] **Recordatorios por WhatsApp**: en un turno, "Recordar por WhatsApp" abre WhatsApp con el mensaje listo (día, hora, profesional y centro; sin datos clínicos). "Recordar los turnos de mañana" lista los pendientes con un botón por paciente; sin teléfono (ni del responsable) dice "Sin teléfono". No se envía nada solo.

## 8. Limitaciones conocidas (todavía no hechas)

- ARCA: probado contra un servidor simulado en los tests; falta una prueba en homologación con un certificado real. Factura el centro con su CUIT (no cada profesional).
- Obras sociales: los tokens y las órdenes se cargan a mano o pegados como texto (todavía sin leerlos de fotos), y la carga en el sistema de OSEP la hace una persona copiando cada dato.
- Liquidación: no hay todavía un comprobante para imprimir o mandarle al profesional.
- Recuperar la contraseña desde el login: no existe todavía; la cambia quien administra el centro.
- Pantalla para administrar usuarios del centro: hoy solo por API.
- Cambio de rol o baja de un usuario: se aplica en como mucho 15 minutos (vida del access token).
- En la web el refresh token va en una cookie httpOnly; las pruebas con curl o Swagger usan el token en el cuerpo (sin el encabezado `X-Sesion`).

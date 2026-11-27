# Estado del desarrollo

Actualizado: 11 de noviembre de 2026 (versión 1.0). Orden de pasos según [prototipo.md](prototipo.md).

## Hecho

| Paso | Qué | Commit |
| --- | --- | --- |
| 1 | Estructura: `backend/` (NestJS 12 + Prisma 7.10.1), `frontend/` (Angular 22), PostgreSQL 17 local | `3d12dae` |
| 2 | Modelo de datos multi-centro: `centro_id` y claves foráneas compuestas en todas las tablas, `paraCentro()` | `b663287` |
| 3 | Usuarios, login con tokens rotativos y roles por centro; login en Angular | `d04baf2` |
| 4 | ABM de salas, profesionales y pacientes; búsqueda sin tildes; menú por rol | `032f01e` |
| 5 | Agenda: superposición controlada por PostgreSQL, turnos semanales, vistas día, semana y salas; el profesional gestiona los suyos y se avisa a admin y recepción | `ac8c46d` |
| 6 | Asistencia en un clic desde la agenda (corregible hasta cerrar el mes, con registro de cambios), historial, planilla mensual para imprimir, notas de sesión cifradas y compartibles; sesión de la base en UTC | (este commit) |

Cómo probar todo: [guia-de-pruebas.md](guia-de-pruebas.md).

## Paso 7 — Financiadores (hecho)

Obras sociales, prepagas y CUD por centro con sus reglas (código de prestación, orden por sesión, token por sesión, máximo semanal y validez de la orden); pantalla "Obras sociales"; selector en la ficha; avisos de CUD por vencer y de semanas con más sesiones de las que cubre la obra social. Datos demo: OSEP, Prepaga Salud y CUD.

## Paso 8 — Conciliación y liquidación (hecho)

- **Backend** (`src/cobros/`): cada turno presente crea su prestación con la cobertura del paciente, el valor vigente ese día y, si la obra social la pide, una orden con lugar. Precios con historial (por cobertura y especiales por paciente), órdenes con vencimiento y cupo, token por sesión, pagos (uno a uno o en lote, con rechazos), resumen del mes, conciliación y liquidación por porcentaje que cierra el mes.
- **Frontend**: pantalla **Cobros y liquidación** (`/cobros`) del rediseño, pestaña Pagos e indicadores de saldo y orden en la ficha, valor de la sesión en Obras sociales y cobros del mes en el panel.
- Migración `cobros_y_liquidacion`; precios en los datos demo; 5 tests unitarios y 18 e2e nuevos.

## Paso 9 — Planes y módulos (hecho)

- `@RequiereModulo` en los controllers: el plan del centro tiene que incluir el módulo (403 si no). El frontend oculta del menú, las rutas, la ficha y el panel lo que el plan no incluye (la sesión trae el plan y sus módulos).
- Pantalla **Centros y planes** (`/plataforma`) para el superadmin: alta de centros con su primer administrador, cambio de plan, baja, y precio y módulos de cada plan.
- 5 tests e2e nuevos.

## Paso 10 — ARCA y obras sociales (hecho)

- **Facturación electrónica** (`src/facturacion/`, pantalla `/facturacion`): Factura C con ARCA portada de `Arca.php` (WSAA con firma CMS + WSFEv1), en modo simulado, homologación o producción. Datos fiscales y certificado del centro (la clave privada se genera en el sistema y se guarda cifrada). Una factura por paciente particular con las sesiones cobradas del mes; PDF con el formato de ARCA y su QR; compartir por WhatsApp.
- **Presentación a obras sociales** (`/presentacion`): lo de OSEP de la referencia, para cualquier obra social: fecha a declarar sugerida por las reglas (desde la orden, una por día, máximo semanal, antes del vencimiento), tokens pegados como texto emparejados por afiliado o DNI, y marca de presentada.
- 12 tests unitarios y 7 e2e nuevos. Se probó contra un ARCA simulado en los tests; **falta probar en homologación con un certificado real**.

## Prototipo completo

Los 10 pasos de [prototipo.md](prototipo.md) están hechos (versión 1.0).

## Después de la 1.0 (12 de noviembre de 2026)

- **Usuarios del centro** (`/usuarios`, solo administración): alta con rol y contraseña inicial (vacía si el email ya tiene cuenta en otro centro), cambio de rol, baja y reactivación. El admin no puede cambiarse el rol ni darse de baja a sí mismo.
- **Profesional que trabaja solo**: un admin puede tener ficha de profesional ("también atiende"): agenda propia, liquidación y notas de sesión. La sesión trae `atiende`. El superadmin crea el consultorio unipersonal en un paso ("el administrador también atiende").
- **Comprobante de liquidación** (`/cobros/liquidacion/:profesionalId?mes=`): sesiones del mes, totales, retención y firmas; imprimir o PDF y resumen por WhatsApp.
- **ARCA por profesional**: el centro elige si factura él o cada profesional con su CUIT y su certificado (`config_fiscal` por emisor, migración `emisor_por_profesional`). El profesional carga sus datos y emite lo suyo. Guía: [arca-paso-a-paso.md](arca-paso-a-paso.md).
- **Reportes** (`/reportes`, módulo reportes): asistencia, facturado y cobrado por mes, profesional y cobertura; pacientes atendidos y nuevos.
- **Sesión de la web en cookie httpOnly**: el refresh token ya no queda al alcance del JavaScript de la página (ver [decisiones.md](decisiones.md)). La app móvil sigue recibiéndolo en el cuerpo. Quien tenía sesión abierta pasa a la cookie sin tener que volver a entrar.
- **Arranque en Render**: si falla el superadmin o los datos demo, solo avisa en el log y la API arranca igual.

## Decisiones de producto del 12/11 (por etapas)

- **Etapa 0, reglas y telemetría**: [AGENTS.md](../AGENTS.md) en la raíz con las reglas del proyecto; sin `@nestjs/mau` ni telemetría de Prisma o Angular CLI.
- **Etapa 1, planes**: Individual y Centro (Básico, Intermedio, Full), cada uno módulos + límites de profesionales, salas y personas. Módulos nuevos: notas, salas, dictado y ARCA por profesional. El seed solo crea los planes que faltan (después los maneja el superadmin) y pasó los centros de los planes 1.0 a los nuevos.
- **Etapa 2, acuerdos de alquiler**: reemplazan al porcentaje fijo. Suma de componentes (fijo, porcentaje, por sesión, por hora de sala, N sesiones) con vigencia por mes, y quién cobra. La liquidación muestra el alquiler y el saldo, y guarda su cálculo al cerrar. Pantalla en Profesionales → Acuerdo.
- **Etapa 3, faltazos**: regla de cada profesional (Profesionales → Faltazos), cobro pendiente solo a particulares, anulable con motivo, en la liquidación y, si se elige, en la factura.

## 19 de noviembre de 2026

- **El CUD es un dato del paciente** ([decisiones.md](decisiones.md) §21): ya no es un tipo de obra social. La ficha guarda qué discapacidad acredita, cifrada; la ven administración y los profesionales del paciente, no recepción. Migración `cud_dato_del_paciente` (las obras sociales CUD pasan a obra social, sin borrar nada). Datos demo: Incluir Salud en lugar de CUD.
- **Avisos de agenda al profesional** (§22): si otra persona le cambia la agenda, se entera él, con qué cambió.

## 26 de noviembre de 2026

- **Horario visible de la agenda por centro**: administración lo cambia desde la agenda (botón «Horario 07–22»), entre 00:00 y 24:00 y de al menos 2 horas. Lo ve todo el centro; los turnos fuera de horario siguen existiendo pero no se dibujan. Viene en la sesión (`centro.agenda`) y se cambia con `PATCH /centro/agenda` (solo admin). Migración `horario_agenda`: los centros quedan en 07 a 22, como antes.
- **Arrastrar turnos con el dedo**: en pantallas táctiles se mantiene apretado el turno medio segundo (vibra, si el teléfono puede) y se lo suelta en otro día u hora; muestra «Soltar a las HH:MM» mientras se mueve. Si el dedo se mueve antes, es un desplazamiento normal. Con mouse sigue igual. No desplaza la agenda sola al llegar al borde.
- **Órdenes y tokens desde fotos** ([decisiones.md](decisiones.md) §23): en Pagos de la ficha, «Leer desde una foto» completa número, emisión, sesiones y vencimiento de la orden; en Presentación → Cargar tokens, «Leer desde capturas» saca el token y el afiliado o DNI de cada captura de la credencial. La lectura es en el navegador y la foto no se sube.
- **Dictado, paso 4** ([decisiones.md](decisiones.md) §24): imagen de whisper.cpp con el modelo (`whisper/`), servicio privado en `render.yaml` comentado (es pago), script `backend/scripts/medir-whisper.ts` y guía [dictado-whisper.md](dictado-whisper.md). La API ahora arma las palabras dudosas con los tokens de whisper.cpp y acepta `WHISPER_URL` como `host:puerto`. Falta medir y elegir modelo y plan.
- **Planilla de la orden**: desde cada orden, «Planilla» abre la hoja para firmar (sesiones con fecha declarada y código), para imprimir o guardar en PDF.

## 27 de noviembre de 2026

- **Registro público de centros** ([decisiones.md](decisiones.md) §25): `/registro` con los planes activos, 14 días de prueba y entrada inmediata. El superadmin extiende «Pago hasta» en Centros y planes; vencido, el centro queda en solo lectura con un aviso arriba. Cerrado hasta poner `REGISTRO_PUBLICO=true` (en `render.yaml` quedó en `false`). Migración `registro_y_pago`.
- **Dictado, lo que faltaba del lienzo**: «Achicar» con tarjeta para volver, «Borrador en camino» con el avance en la línea de tiempo, atajos de teclado (Espacio, Enter, Esc), disposición del teléfono girado y reintentar o descartar grabaciones con error.

## Pendientes chicos anotados

- **Base de Render: vence alrededor del 9/12/2026** (más 14 días de gracia). Respaldar y pasar a plan pago o a una base nueva: [respaldo-base.md](respaldo-base.md), con `scripts/respaldar-base.sh` y `scripts/restaurar-base.sh`.

- ARCA: probar en homologación con un certificado real (seguir [arca-paso-a-paso.md](arca-paso-a-paso.md)) antes de pasar a producción.
- **Expediente con dictado** (etapa 4): transcripción en el propio servidor ([decisiones.md](decisiones.md) §19 y §20). Diseño en [diseno/expediente-dictado.md](diseno/expediente-dictado.md). Hecho el paso 2: la pestaña Expediente (línea de tiempo por mes, búsqueda y filtros, leer y editar, privada o compartida, sesión vinculada, guía de estructura) con borradores en el servidor que vencen a los 30 días (migración `expediente`). Hecho el paso 3: grabación en el navegador (WAV de 16 kHz cifrado con la clave pública de cada persona), cola sin señal en el teléfono, API del dictado con motor simulado, el texto directo al borrador y la píldora de la barra superior (migración `claves_dictado`). Paso 4: el servicio propio está listo para publicar (`whisper/Dockerfile`, guía en [dictado-whisper.md](dictado-whisper.md)); falta medir `small` contra `large-v3-turbo` y elegir el plan de Render, que es pago ([decisiones.md](decisiones.md) §24). Los detalles del lienzo que habían quedado (achicar, borrador en camino, atajos, teléfono girado y grabaciones con error) se hicieron el 27/11: [diseno/expediente-dictado.md](diseno/expediente-dictado.md), «Cómo quedó hecho».
- **Dictado y planes:** hoy solo Individual Full trae el módulo `dictado` (Centro Full no). Definir si los planes de centro lo incluyen.
- Precios de los planes: hoy en 0, falta la política comercial.
- Lint del backend: Windows (Control de aplicaciones) bloquea `tsgolint.exe`, el ejecutable de las reglas con tipos. Se corre `oxlint` sin `--type-aware` hasta resolverlo.
- Avisos: hoy se consultan cada minuto; más adelante, notificaciones push en la app móvil.
- Cobros: un faltazo sin aviso de un particular no genera cobro (en la referencia PHP sí se cobraba); decidir si se agrega como regla por centro.

## Desarrollo sin PostgreSQL instalado

En una PC sin PostgreSQL se puede usar el Postgres liviano de Prisma. Tiene **una sola base por servidor**, así que desarrollo y tests van en servidores distintos:

```bash
cd backend
npx prisma dev --name centro --detach        # desarrollo
npx prisma dev --name centro-test --detach   # tests e2e
```

Cada uno imprime su URL `postgres://…`: la primera va en `DATABASE_URL` y la segunda en `TEST_DATABASE_URL` del `.env`. No admite consultas en paralelo: si dos pedidos llegan juntos, alguno puede responder 500. Pasa solo con este servidor; con PostgreSQL de verdad, no.

## Rediseño Órbita Cian

Guía: [diseno/orbita-cian.md](diseno/orbita-cian.md). Migración hecha (pasos del "Orden sugerido"):

- 1 a 3: fuentes, tema claro/oscuro, shell (menú lateral, barra superior, barra inferior en celular) y login.
- 4 a 7: panel principal, agenda, ficha del paciente y registro de asistencia (`/asistencia`, nuevo).
- 8: Cobros y liquidación (`/cobros`), con los indicadores de cobros del panel y de saldo y orden en la ficha. Los gráficos van debajo de la tabla salvo en pantallas de 1600 px o más.
- 9: profesionales, salas, avisos, pacientes, planilla y elegir centro con las clases `oc-*`; `styles.scss` ya no tiene los estilos viejos.

La migración del rediseño está completa.

## Publicado

Desde el 9 de noviembre de 2026 en **https://centro-integral.onrender.com** (Render, plan gratis, Blueprint de [render.yaml](../render.yaml); guía en [publicar.md](publicar.md)). Con datos demo y el superadmin del dueño. Se vuelve a publicar solo con cada push a `main`.

- El servicio se duerme tras 15 minutos sin uso; el primer arranque tardó unos 13 minutos en levantar el contenedor.
- La base gratis vence a los 30 días de creada (alrededor del 9 de diciembre de 2026).

## Cómo retomar

1. Levantar PostgreSQL (servicio `postgresql-x64-17`), el backend y el frontend: ver [guia-de-pruebas.md](guia-de-pruebas.md), sección 1.
2. Antes de empezar, correr los tests para confirmar que todo sigue en verde (sección 7 de la guía).
3. Decisiones técnicas tomadas hasta acá: [decisiones.md](decisiones.md).

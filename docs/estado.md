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

Obras sociales y prepagas por centro con sus reglas (código de prestación, orden por sesión, token por sesión, máximo semanal y validez de la orden); pantalla "Obras sociales"; selector en la ficha; avisos de CUD por vencer y de semanas con más sesiones de las que cubre la obra social. Datos demo: OSEP y Prepaga Salud. (El CUD era un tipo de cobertura hasta el 17/11/2026; ahora es un dato del paciente, ver abajo).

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
- **Datos demo completos (11/12/2026)**: fichas de profesional, salas, pacientes asignados, agenda de cuatro semanas, sesiones para cobrar, órdenes de OSEP y evoluciones de ejemplo, más `independiente@demo.local` (profesional que trabaja sola, Individual Full, con dictado). Para probar todo sin cargar nada a mano; detalle en la guía de pruebas.
- **Alta de profesional en un paso (11/12/2026, rama `alta-profesional-un-paso`)**: "Nuevo profesional" crea la ficha y su cuenta juntas (email y contraseña inicial), sin pasar antes por Usuarios. También se puede usar una cuenta del centro sin ficha o cargarlo sin cuenta. Ver [decisiones.md](decisiones.md) §10.

- **Dictado con esquema y palabras destacadas (11/12/2026, rama `dictado-esquema`)**: decir «esquema» y después «motivo», «desarrollo de la sesión», «observaciones» o «plan de acción» ordena lo dictado en la guía, sin IA. Cada centro carga sus palabras para resaltar. Arregla el botón «Dictar» que faltaba en el celular y sin evoluciones. Ver [decisiones.md](decisiones.md) §19.

## Decisiones de producto del 12/11 (por etapas)

- **Etapa 0, reglas y telemetría**: [AGENTS.md](../AGENTS.md) en la raíz con las reglas del proyecto; sin `@nestjs/mau` ni telemetría de Prisma o Angular CLI.
- **Etapa 1, planes**: Individual y Centro (Básico, Intermedio, Full), cada uno módulos + límites de profesionales, salas y personas. Módulos nuevos: notas, salas, dictado y ARCA por profesional. El seed solo crea los planes que faltan (después los maneja el superadmin) y pasó los centros de los planes 1.0 a los nuevos.
- **Etapa 2, acuerdos de alquiler**: reemplazan al porcentaje fijo. Suma de componentes (fijo, porcentaje, por sesión, por hora de sala, N sesiones) con vigencia por mes, y quién cobra. La liquidación muestra el alquiler y el saldo, y guarda su cálculo al cerrar. Pantalla en Profesionales → Acuerdo.
- **Etapa 3, faltazos**: regla de cada profesional (Profesionales → Faltazos), cobro pendiente solo a particulares, anulable con motivo, en la liquidación y, si se elige, en la factura.

## CUD como certificado del paciente (17/11/2026, rama `cud-detalle`)

- El CUD dejó de ser un tipo de cobertura: es un dato del paciente con emisión, vencimiento y detalle (diagnóstico de la junta) cifrado. El detalle lo ven y cargan admin y los profesionales asignados; recepción ve solo si tiene CUD y las fechas. Migración `cud_certificado` (con `vuelta-atras.sql`). Por qué: [decisiones.md](decisiones.md) §21.
- Cinco avisos: por vencer, vencido, sin vencimiento, turnos después del vencimiento y sin obra social. Se ven en la ficha, en la lista de pacientes, al agendar y en la campana (tarea diaria).
- Tests: 11 unitarios (`cud.spec.ts`) y 10 e2e (`cud.e2e-spec.ts`), más el caso en `aislamiento-centros.e2e-spec.ts`; 5 de frontend (ficha, lista y agenda).
- **Arreglado de paso:** dar de alta una persona (`POST /usuarios`) leía el plan del centro por fuera de su transacción. Con una base de una sola conexión (`prisma dev`) esa lectura esperaba a que la transacción venciera (5 s) y la API respondía 500; por eso fallaban 3 tests e2e también en `main` (desde la etapa 1). En Render no se notaba porque el Postgres real tiene varias conexiones. Ahora el plan se lee antes de abrir la transacción (`LimitesPlan.limitesDe`), con test unitario (`limites.spec.ts`).

## Etapa 1 del centro interdisciplinario: Mi jornada (17/11/2026, rama `etapa-1-mi-jornada`)

- El registro de asistencia del día (para el profesional, "Mi jornada") suma a cada renglón la cobertura, corregible ahí por admin y recepción, y la nota de la sesión, que el profesional escribe en el mismo renglón; los demás ven solo si tiene. Avisa de las sesiones sin cargar de los últimos 30 días. API `GET /jornada`, `GET /notas/turno/:turnoId` y `GET|PATCH /centro/opciones`.
- Opción del centro "atiende particulares" (migración `atiende_particulares`, con `vuelta-atras.sql`). Por qué: [decisiones.md](decisiones.md) §22.
- Tests: 5 unitarios (`jornada/reglas.spec.ts`), 9 e2e (`jornada.e2e-spec.ts`, con la corrección de cobertura que recalcula el monto y el bloqueo con la liquidación cerrada) y el caso en `aislamiento-centros.e2e-spec.ts`; 7 de frontend.
- Sale de la rama `cud-detalle` (en `main` desde la unión del 11/12/2026).

## Etapa 2 del centro interdisciplinario: Conciliación (19/11/2026, rama `etapa-2-conciliacion`)

- Pestaña **Conciliación** en Cobros: asistidas, facturadas y cobradas del mes por profesional y cobertura, con filtros, las diferencias resaltadas, el detalle de lo sin facturar (se marca facturado desde ahí) y lo facturado en otro período. API `GET /conciliacion` con el módulo nuevo `conciliacion` (Centro Intermedio y Full, Individual Full).
- Período de facturación por sesión: se pide al marcar facturadas (Cobros, detalle de la sesión, Presentación y la conciliación); ARCA lo completa con el mes de la factura. Migraciones `periodo_facturacion` y `modulo_conciliacion` (con `vuelta-atras.sql`; las facturadas que ya había toman el mes de la sesión). Por qué: [decisiones.md](decisiones.md) §23.
- Tests: 5 unitarios (`conciliacion/reglas.spec.ts`), 8 e2e (`conciliacion.e2e-spec.ts`: totales y diferencias, filtros, alcance del profesional, período obligatorio y borrado al desmarcar, la liquidación no cambia, 403 sin el módulo), el período de ARCA en `facturacion.e2e-spec.ts`, el período obligatorio en `cobros.e2e-spec.ts` y el caso en `aislamiento-centros.e2e-spec.ts`; 5 de frontend.
- Pendiente con el centro: si lo cobrado cuenta en el mes en que llega el pago (se decide en la etapa 3). Sale de `etapa-1-mi-jornada` (en `main` desde la unión del 11/12/2026).

## Carga de datos más intuitiva (20/11/2026)

- **Formato mientras se escribe** (`frontend/src/app/core/formulario/`): directiva `appFormato` para CUIT (20-12345678-6, con dígito verificador), DNI (30.111.222), teléfono (383 412-3456, 11 4123-4567, +54 9 …) y montos (12.500,50). Funciona con `formControlName` y `ngModel`; al formulario llega el valor limpio (dígitos o número), así que la API no cambia. El cursor queda en su lugar, borrar sobre un punto o guion borra el dígito, y en montos el punto del teclado numérico es la coma. Aplicada en la ficha del paciente, Facturación (CUIT), Obras sociales (valor de la sesión), detalle del cobro (pago y monto), acuerdos, faltazos y planes.
- **Resultado al lado del botón** (`<app-resultado>`): «guardado» en verde (se va solo a los 4 s) o el error en rojo, junto al botón que lo disparó, en la ficha, Facturación (datos fiscales, pedido, certificado, probar), Obras sociales, Profesionales, Salas, Usuarios, órdenes del paciente, detalle del cobro, acuerdos, faltazos, Plataforma, la barra de elegidas en Cobros, la conciliación y Presentación. Los errores de acciones sobre listas siguen arriba de la página.
- Tests: 8 de frontend (`formato.spec.ts`). Probado en el navegador con la base local.

## ARCA por delegación (26/11/2026)

- Un emisor puede elegir en **Facturación → Datos fiscales → Conexión con ARCA** facturar «delegando en el sistema» en vez de usar su propio certificado: en ARCA delega «Facturación electrónica» en el CUIT de la plataforma, y la pantalla le muestra ese CUIT y el nombre del certificado. Los que ya usaban certificado propio siguen igual.
- **Plataforma → Facturación ARCA por delegación** (superadmin): CUIT y alias del sistema, pedido de certificado con la clave generada y cifrada en el servidor, certificado y prueba, por ambiente; y la lista de delegaciones de los centros para aprobar o quitar cada CUIT. Sin aprobación no se factura (ver por qué en [decisiones.md](decisiones.md) §24). API `/plataforma/arca`.
- Migración `arca_delegacion` (con `vuelta-atras.sql`): `config_fiscal.conexion` y `delegacion_cuit`, y la tabla global `proveedor_arca`. Guía: [arca-paso-a-paso.md](arca-paso-a-paso.md), «Facturar por delegación».
- Tests: 7 e2e (`arca-delegacion.e2e-spec.ts`: solo superadmin, clave cifrada y certificado que corresponde, aprobación, factura con el CUIT del centro y el ticket compartido, cambio de CUIT, otro centro con un CUIT ajeno, sin certificado de producción), 1 unitario del cifrado de la plataforma y 1 de frontend.
- Falta: probarlo de punta a punta en homologación con un certificado real del sistema, y consultar con un contador antes de usarlo en producción.

## Unión de la etapa 2 con main (11/12/2026)

- La rama `etapa-2-conciliacion` (con Mi jornada, el CUD como certificado, la conciliación, ARCA por delegación y el dictado) se unió con lo que había en `main` desde el 13/11: los **avisos de agenda al profesional** ([decisiones.md](decisiones.md) §25).
- El CUD estaba hecho dos veces. Queda el de la etapa 2; la migración de `main` (`cud_dato_del_paciente`) se conserva y la de la etapa 2 se ajustó para ir después (§21). Una base de prueba que ya tenía aplicada la etapa 2 hay que recrearla.

## Lugares y horario semanal (11/12/2026, rama `lugares-y-horarios`)

- Para quien trabaja solo, las salas se muestran como **Lugares**, con dirección, y cada profesional tiene un **horario semanal** (día, de qué hora a qué hora y en qué lugar). Al dar un turno, la agenda sugiere el lugar según ese horario. API `GET|POST|PATCH|DELETE /horarios`. Por qué: [decisiones.md](decisiones.md) §26.
- Migración `lugares_y_horarios` (con `vuelta-atras.sql`): dirección en salas, tabla `horarios_atencion`, y los planes Individual pasan a incluir salas sin tope (una sola vez; después los maneja el superadmin).
- Datos demo: los tres lugares de Consultorio Inés con dirección, su horario de lunes a viernes y sus turnos en el lugar que corresponde.
- Tests: 4 e2e nuevos (`abm.e2e-spec.ts`) y el caso del seed en `planes-limites.e2e-spec.ts`; 9 de frontend (horario, salas y agenda).

## Recorrido por rol antes de la demostración (11/12/2026, rama `recorrido-por-rol`)

- Se pidió cada pantalla de la API con los usuarios demo (superadmin, admin, recepción, profesional en sus dos centros e independiente): ninguna respondió con error del servidor.
- Arreglos chicos: el panel de inicio dice "Lugares en tiempo real" para quien trabaja solo y no muestra la sección si el plan no tiene salas; en un plan Individual con la ficha ya cargada, Profesionales no ofrece "Nuevo profesional" (explica que hace falta un plan Centro); en la agenda, si hay un solo profesional, el turno nuevo ya lo trae elegido (y con eso el lugar sugerido).
- Tests: 3 nuevos de frontend.

## Guion de demostración (11/12/2026)

- [guion-demo.md](guion-demo.md): qué mostrar en unos 10 minutos con cada usuario demo, y lo que todavía no está listo (ARCA en homologación, OSEP, dictado con IA).

## Obras sociales con OSEP adentro (11/12/2026, rama `obras-sociales-osep`)

- El menú **Obras sociales** abre una pantalla nueva con cada obra social del mes: cuánto falta cargar y el aviso de plazo a fin de mes. Desde ahí se llega a la presentación del mes y a "Reglas y valores" (la pantalla de antes). Por qué: [decisiones.md](decisiones.md) §27.
- Para las que tienen **carga asistida** (OSEP): pestaña de carga con cada dato a un clic de copiar (autorización en partes, afiliado, fecha, token), lo que falta en cada sesión y los botones Cargada o "La rechazaron"; **pedidos de orden** del mes (marcar pedida, cargar el número cuando llega); **resumen por profesional**; y la **planilla de firmas en PDF** para quienes no usan token por edad.
- API `GET /obras-sociales`, `GET /obras-sociales/:id/carga|pedidos|resumen|planilla` y `PATCH /obras-sociales/sesiones/:prestacionId`. Una orden ya puede crearse sin número (pedida) y con profesional.
- Migración `obras_sociales_carga` (con `vuelta-atras.sql`): reglas nuevas del financiador, estado de carga de cada sesión, orden pedida. Deja OSEP configurada y marca como cargadas las sesiones de OSEP que ya estaban presentadas.
- Datos demo: reglas de OSEP, tokens en algunas sesiones pasadas y Héctor Romero (76 años, sin token) para ver la planilla.
- Tests: 11 unitarios de reglas, 7 e2e (`obras-sociales.e2e-spec.ts`) y 8 de frontend.

## Fotos de órdenes y capturas de token (11/12/2026, rama `fotos-osep`)

- En **Obras sociales → OSEP**, desde el celular o la compu: **Fotos de órdenes** (en Pedidos de orden) y **Capturas de token** (en la carga) eligen varias imágenes de la galería a la vez. El navegador lee cada una y propone los datos; la persona revisa, corrige y guarda. Por qué así: [decisiones.md](decisiones.md) §28.
- Orden: completa el pedido del paciente si estaba pedida, solo suma la foto si ya tenía ese número, o crea la orden. Token: va a la sesión pendiente más vieja del paciente sin token, o a la que se elija.
- "Ver orden" y "Ver captura" abren la imagen guardada junto a su orden o su sesión.
- API `PUT /obras-sociales/ordenes/:id/foto`, `PUT /obras-sociales/sesiones/:id/captura`, `GET` y `DELETE /obras-sociales/fotos/:id`.
- Migración `fotos_carga` (con `vuelta-atras.sql`): fotos cifradas en la base, una por orden y una por sesión. Ocupan espacio de la base de 1 GB (ver §28).
- La lectura se probó con una orden y una captura armadas (con ruido y giro): saca bien número, DNI, fechas, sesiones y token. Falta probarla con fotos reales de OSEP desde un celular.
- Tests: 1 e2e nuevo (subir, reemplazar, cifrado, tipos y tamaños, permisos, otro centro), tests de lectura de órdenes y tokens y del visor.

## Cruce de pagos de obras sociales (11/12/2026, rama `cruce-obras-sociales`)

- En **Obras sociales**, pestaña **Cruce de pagos**: por mes y profesional, sesiones atendidas, presentadas, rechazadas y sin presentar, lo esperado según los valores cargados, lo pagado, la diferencia y si el pago está esperando, atrasado o completo. Por qué y cómo llega el pago de OSEP por el Colegio de Psicólogos: [decisiones.md](decisiones.md) §29.
- **Registrar pago** de un mes (a un profesional o al centro por todos), con la opción de dar por cobradas sus sesiones presentadas; borrarlo deshace esos cobros.
- "Reglas y valores" suma tres datos por obra social: quién paga, el descuento (%) y los días que suele tardar.
- API `GET /obras-sociales/:id/cruce`, `POST /obras-sociales/:id/pagos` y `DELETE /obras-sociales/pagos/:id`.
- Migración `cruce_pagos` (con `vuelta-atras.sql`): tabla `pagos_financiador`, el enlace de cada cobro a su pago y los tres datos del financiador.
- Tests: unitarios de las reglas del cruce, 8 e2e (`cruce.e2e-spec.ts`) y de frontend (pantalla y formulario).

## Credencial de OSEP y tokens en tanda (11/12/2026, rama `credencial-osep`)

- **Capturas de token** lee toda la credencial (token, afiliado, DNI, nombre, nacimiento y hora del celular) y busca al paciente en todo el centro. Si el nombre no coincide pide confirmar; si no está, ofrece darlo de alta; si a la ficha le falta el afiliado o el nacimiento, los completa al guardar. Por qué así: [decisiones.md](decisiones.md) §30.
- Cada captura muestra cuándo se sacó y se ordenan de la más vieja a la más nueva: el token más viejo va a la sesión registrada más vieja. Las viejas no se bloquean.
- Si el paciente no tiene sesión sin token, el token queda **guardado con el paciente** y aparece de nuevo cuando tenga una; ahí va a la sesión con **Guardar**. También se puede borrar.
- Capturas de token se ve aunque el mes no tenga sesiones, para guardar tokens antes.
- API `POST /obras-sociales/identificar`, `GET` y `POST /obras-sociales/:id/tokens-guardados`, `PUT /obras-sociales/tokens-guardados/:id/captura`, `POST /obras-sociales/tokens-guardados/:id/usar` y `DELETE /obras-sociales/tokens-guardados/:id`. `PATCH` de la sesión acepta `tokenCapturadoEn`.
- Migración `tokens_guardados` (con `vuelta-atras.sql`): tabla nueva, la captura puede ser de un token guardado y la sesión guarda cuándo se sacó su token.
- La lectura se probó con una captura real de la credencial: saca bien todos los datos. Falta probar la tanda con varias capturas desde un celular.
- Tests: 1 e2e nuevo (identificar, guardar, repetidos, pasar a una sesión, permisos, otro centro), tests de lectura de la credencial y de la hora, y 6 de la pantalla.

## App en el celular y avisos (11/12/2026, rama `pwa-avisos-celular`)

- El panel se instala en el celular como app (PWA): manifiesto, íconos y service worker propio. En Android con el botón **Instalar la app**; en iPhone desde Safari, Compartir → Agregar a inicio. Sin conexión muestra una página simple; no guarda datos de pacientes en el teléfono. Por qué así: [decisiones.md](decisiones.md) §31.
- **Avisos al celular** (Web Push, sin dependencias nuevas): antes de cada consulta, resumen de los pacientes del día y los avisos de la campana. Cada persona los elige en **App y avisos en el celular** (menú de la cuenta, o "Más" en el celular): cuáles, cuántos minutos antes, a qué hora el resumen y si muestra el nombre del paciente (por defecto no). Puede mandarse un aviso de prueba y quitar equipos.
- Al cerrar sesión, ese equipo deja de recibir avisos.
- **Límite:** con el plan gratis de Render el servicio se duerme y los avisos programados salen solo mientras está despierto. Para que lleguen siempre a horario hace falta el plan Starter (US$ 7 por mes); no se cambió `render.yaml`.
- API `GET /notificaciones`, `POST /notificaciones/suscripciones`, `POST /notificaciones/suscripciones/baja`, `DELETE /notificaciones/suscripciones/:id`, `GET` y `PUT /notificaciones/preferencias`, `POST /notificaciones/prueba`.
- Migración `avisos_celular` (con `vuelta-atras.sql`): suscripciones, preferencias y avisos enviados; los avisos de la campana que ya existían quedan marcados como revisados para no mandarlos de golpe.
- Tests: 6 de cifrado y firma (con el vector del RFC 8291), 5 de textos, 12 e2e (suscribir, preferencias, consultas, resumen, campana, nombres, equipos, permisos) y 1 de aislamiento entre centros; en la web, 5 de la app y 1 de la pantalla. Falta probarlo en un Android y un iPhone reales después de publicarlo.

## Talita Note: lugares con convenio y estilo cálido (12/12/2026, rama `talita-note-lugares`)

- Primer paso de **Talita Note** (plan Individual), según la propuesta con la psicopedagoga. Por qué así: [decisiones.md](decisiones.md) §32.
- **Lugares** presenciales o virtuales (con enlace de videollamada). Cada **paciente** se asigna a un lugar; la lista se filtra por lugar y la ficha lo muestra.
- **Pagos a lugares** (en «Más» y desde Lugares): el convenio de cada lugar (porcentaje, fijo, por sesión o el valor de N sesiones; semanal, quincenal o mensual) y lo que toca pasar en el período en curso y el anterior, con **Marcar pagado**.
- **Más simple:** menú de cinco entradas (Hoy, Agenda, Pacientes, Lugares, Recordatorios) y lo demás en **Más**; el inicio es **Hoy**, con cuatro accesos y los turnos del día.
- **Estilo cálido** sobre Órbita: durazno y terracota, Nunito, "Talita Note · agenda profesional" en el menú y el ingreso, y la app del celular con su nombre e ícono. Los centros se ven igual que antes.
- Migración `lugares_convenios` (con `vuelta-atras.sql`). `render.yaml` sin cambios.
- Tests: 5 de períodos, 4 e2e de lugares y convenios, 1 de aislamiento; en la web, 4 de Pagos a lugares, 3 de la marca, 3 del menú y 1 de lugar virtual.
- **Lo que sigue de Talita Note** (propuesta, en este orden): Mi día en el celular; nota rápida desde el aviso de fin de turno; ventana de facturación por obra social (del día X al Y, con avisos editables); recordatorios editables; servidor pago en `render.yaml` antes de cargar datos reales (decisión del responsable). Segunda etapa: informes, materiales e inteligencia artificial.

## Talita Note: IA en el celular para ordenar la evolución (12/12/2026, rama `talita-ia-local`)

- **Ordenar en partes** en la evolución (plan Individual): la IA del celular (Qwen 2.5 de 1,5B con WebLLM y WebGPU, sin internet) pone cada oración en Motivo, Desarrollo de la sesión, Observaciones o Plan. No escribe ni cambia palabras, solo las ubica; se puede deshacer. Por qué así: [decisiones.md](decisiones.md) §33.
- El modelo (unos 890 MB) se baja una sola vez y solo si la persona toca **Bajar**; se sirve desde `/ia/` del propio servidor. Si el celular no puede, ordena por palabras clave.
- `render.yaml` sin cambios; cada celular que lo baja gasta unos 0,9 GB del tráfico de Render (§33).
- Tests: 13 del orden y la respuesta, 4 de la IA (manifiesto, configuración, qué celulares pueden) y 4 de la pantalla. **Falta probarlo en un Android real.**

## Ayudante de carga OSEP (16/12/2026, rama `ayudante-osep`)

- Extensión de Chrome o Edge para la computadora ([ayudante-osep](../ayudante-osep/README.md)): completa los campos de OSEP con las sesiones que se pasan desde **Obras sociales → Carga** y no envía nada; el profesional revisa y aprieta el botón de OSEP. Por qué así: [decisiones.md](decisiones.md) §34.
- En Carga, con el ayudante instalado: **Pasar al ayudante** por paciente y **Pasar N al ayudante** arriba (solo sesiones sin cargar y sin bloqueos).
- Aprende cada pantalla de OSEP la primera vez (**Poner** en el campo marcado) y después **Completar todo**. No toca contraseñas ni botones.
- `render.yaml` sin cambios. Tests: 11 de la extensión (`node --test`), 7 del puente y 2 de la pantalla. **Falta probarlo con las pantallas reales de OSEP.**

## Pendientes chicos anotados

- **Base de Render: vence alrededor del 9/12/2026** (más 14 días de gracia). Respaldar y pasar a plan pago o a una base nueva: [respaldo-base.md](respaldo-base.md), con `scripts/respaldar-base.sh` y `scripts/restaurar-base.sh`.

- ARCA: probar en homologación con un certificado real (seguir [arca-paso-a-paso.md](arca-paso-a-paso.md)) antes de pasar a producción.
- **Expediente con dictado** (etapa 4): transcripción en el propio servidor ([decisiones.md](decisiones.md) §19 y §20). Diseño en [diseno/expediente-dictado.md](diseno/expediente-dictado.md). Hecho el paso 2: la pestaña Expediente (línea de tiempo por mes, búsqueda y filtros, leer y editar, privada o compartida, sesión vinculada, guía de estructura) con borradores en el servidor que vencen a los 30 días (migración `expediente`). Hecho el paso 3: grabación en el navegador (WAV de 16 kHz cifrado con la clave pública de cada persona), cola sin señal en el teléfono, API del dictado con motor simulado, el texto directo al borrador y la píldora de la barra superior (migración `claves_dictado`). Hechos los detalles del lienzo (26/11): Achicar con la tarjeta «Borrador en camino» en la línea de tiempo, atajos Espacio, Enter y Esc, teléfono girado, y reintentar o descartar las grabaciones que fallaron 3 veces. Paso 4: el servicio (`whisper/Dockerfile`, ya construido y probado), el script (`npm run medir-whisper` en `backend`) y la guía en [whisper/README.md](../whisper/README.md). Medido el 10/12 en Codespaces: se eligió **`small` con 1 CPU y 2 GB** ([decisiones.md](decisiones.md) §19). El corte entre partes ya no parte palabras. **Cambio del 11/12/2026:** por ahora se dicta con el reconocimiento de voz del navegador (`DICTADO_MOTOR=navegador`, en `render.yaml`, sin costo): lo que se reconoce se suma al texto de la evolución. El responsable del proyecto aceptó que la voz vaya a Google o Apple ([decisiones.md](decisiones.md) §19). Whisper queda listo: para usarlo, crear el servicio privado en Render y poner `DICTADO_MOTOR=whisper` y `WHISPER_URL` en la API.
- **Dictado y planes:** hoy solo Individual Full trae el módulo `dictado` (Centro Full no). Definir si los planes de centro lo incluyen.
- Precios de los planes: hoy en 0, falta la política comercial.
- Alta de centros por cuenta propia (registro público con plan y cobro del servicio): hoy solo el superadmin crea centros.
- Obras sociales: leer órdenes y tokens desde fotos (la referencia usaba OCR en el navegador) y planilla de la orden en PDF.
- Lint del backend: Windows (Control de aplicaciones) bloquea `tsgolint.exe`, el ejecutable de las reglas con tipos. Se corre `oxlint` sin `--type-aware` hasta resolverlo.
- Agenda: horario visible configurable por centro (hoy 07:00 a 22:00). Arrastrar turnos anda con mouse; en pantallas táctiles se siguen moviendo desde el panel.
- Avisos: hoy se consultan cada minuto en la app abierta; con la app en el celular también llegan como avisos (§31).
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
- La base gratis vence a los 30 días de creada. La primera venció el 9 de diciembre de 2026 (eran datos de prueba) y se recreó el 11 de diciembre con el mismo nombre desde el Blueprint, así que la nueva vence alrededor del 10 de enero de 2027. Para que no venza hay que pasarla a un plan pago en `render.yaml` (ver AGENTS.md).

## Cómo retomar

1. Levantar PostgreSQL (servicio `postgresql-x64-17`), el backend y el frontend: ver [guia-de-pruebas.md](guia-de-pruebas.md), sección 1.
2. Antes de empezar, correr los tests para confirmar que todo sigue en verde (sección 7 de la guía).
3. Decisiones técnicas tomadas hasta acá: [decisiones.md](decisiones.md).

# Decisiones de arquitectura

Registro de decisiones técnicas del Centro Integral. Cada una dice qué se eligió y por qué.

## 1. Backend: NestJS (no Express)

NestJS da módulos, guards, interceptores e inyección de dependencias. Encaja con lo que pide el producto:

- **Multi-tenant:** el filtro obligatorio por `centro_id` se resuelve en un solo lugar (guard + contexto de request), no repetido en cada ruta.
- **Roles por centro** (admin, recepción, profesional) con guards y decoradores.
- **Módulos por plan:** cada funcionalidad es un módulo de Nest y un guard bloquea los que el plan del centro no incluye.
- **OpenAPI automático** con `@nestjs/swagger`, base para clientes tipados (web y móvil).

Express hubiera exigido armar todo eso a mano.

## 2. ORM: Prisma 7 (no TypeORM)

- Schema declarativo único (`backend/prisma/schema.prisma`) y migraciones SQL versionadas.
- Tipos generados estrictos: un error de columna es un error de compilación.
- Extensiones del cliente para inyectar `centro_id` en todas las consultas (equivalente a `q()` + `pf()` de la referencia PHP).
- Conexión con el driver `pg` (`@prisma/adapter-pg`).

Versión fijada en 7.10.1 (estable); la etiqueta `latest` de npm apuntaba a una 8.0 release candidate.

## 3. Base de datos: PostgreSQL

Además de lo relacional, ofrece Row Level Security, que más adelante puede sumar una segunda barrera de aislamiento entre centros a nivel de base.

## 4. API pensada para varios clientes (web hoy, Android/iOS mañana)

- Toda la lógica de negocio vive en el backend; el frontend solo presenta.
- Rutas versionadas: `/api/v1/...`. Las apps instaladas tardan en actualizarse, así que no se rompe una versión publicada.
- Contrato OpenAPI en `/api/openapi.json` (UI en `/api/docs`).
- Autenticación con tokens (access de vida corta + refresh) en lugar de solo cookies de sesión, porque en el celular las cookies funcionan mal.
- CORS configurable por `CORS_ORIGINS`.

## 5. Frontend: Angular, preparado para Capacitor

Para Android e iOS el plan es empaquetar la misma app Angular con Capacitor (acceso a cámara, notificaciones y biometría). Si alguna pantalla necesita rendimiento nativo, la API ya sirve para un cliente nativo aparte.

## 6. Validación y herramientas

- Variables de entorno validadas con Zod al arrancar (`backend/src/config/env.ts`): sin `DATABASE_URL` válida la API no levanta.
- Backend: Vitest y oxlint (el linter que trae NestJS 12, compatible con las reglas de ESLint).
- Frontend: Vitest y angular-eslint.
- Node.js ≥ 24 (desarrollo en Node 26).

## 7. Aislamiento entre centros en dos capas

Equivale a `q()` + `pf()` de la referencia PHP, pero con una barrera en la base además de la de la app.

1. **Base de datos:** toda tabla de un centro lleva `centro_id` y declara `UNIQUE (centro_id, id)`. Las relaciones entre ellas son claves foráneas compuestas: `turnos (centro_id, paciente_id) → pacientes (centro_id, id)`. PostgreSQL rechaza cualquier fila que mezcle datos de dos centros, sin importar cómo se haya escrito la consulta.
2. **App:** `PrismaService.paraCentro(centroId)` (`backend/src/prisma/centro.ts`) devuelve un cliente que agrega `centro_id` a cada lectura, update y delete, lo completa en cada alta y rechaza pedir, escribir o mover datos de otro centro.

Un test unitario verifica que la lista de modelos filtrados coincida con los modelos del schema que tienen `centroId`. Los tests de integración (`test/aislamiento-centros.e2e-spec.ts`) lo prueban contra PostgreSQL real con dos centros.

Limitaciones conocidas:
- Las consultas SQL crudas (`$queryRaw`) no pasan por el filtro y deben filtrar a mano.
- Más adelante se puede sumar Row Level Security de PostgreSQL como tercera barrera.

## 8. Ajustes al modelo de tablas del prototipo

- **IDs UUID v7** en lugar de enteros: no son enumerables desde la API, se pueden generar en el cliente (útil para la app móvil sin conexión) y siguen ordenados por fecha.
- **`miembros` (centro, usuario, rol)** en lugar de `usuarios.rol`: un mismo usuario puede trabajar en más de un centro con distinto rol. `usuarios.es_superadmin` marca al superadministrador de la plataforma.
- **`profesionales.usuario_id` opcional** y con nombre propio: se puede cargar un profesional antes de darle acceso.
- **`recurrencias`** lleva paciente, profesional y sala, porque sin ellos no se pueden generar los turnos.
- **`periodo` como fecha** (primer día del mes, controlado con un CHECK) en lugar de texto `YYYY-MM`.
- **Reglas en CHECK de la base:** fin posterior a inicio, porcentajes entre 0 y 100, montos no negativos, día de semana entre 1 y 7, email en minúsculas, y vencimiento de CUD solo si el paciente tiene CUD.
- **Precios de los planes en 0** hasta definir la política comercial (`backend/prisma/seed.ts`).

## 9. Autenticación y roles

- **Contraseñas:** scrypt de Node (sin dependencias nativas, que complican Windows y el despliegue). Los parámetros viajan en el hash (`scrypt$N$r$p$salt$hash`), así se pueden endurecer sin invalidar los existentes. Al login se verifica siempre un hash, exista o no el email, para no revelar cuentas por el tiempo de respuesta.
- **Tokens:**
  - **Access token:** JWT HS256 de 15 minutos con usuario, sesión, centro, rol y si es superadmin.
  - **Refresh token:** valor al azar de 30 días, del que en la tabla `sesiones` se guarda solo su SHA-256. Rota en cada uso; si llega uno ya rotado, se asume robo y se cierran todas las sesiones del usuario.
- **Varios centros:** si el usuario tiene un solo centro entra directo; si tiene varios elige después (`POST /auth/centro`). El rol se toma de `miembros` en cada renovación: un cambio de rol o una baja se aplica como mucho a los 15 minutos.
- **Guards:** toda ruta exige token salvo `@Publico()`. `@Roles(...)` exige centro elegido y rol, y `@SoloSuperadmin()` restringe al superadmin, que no ve datos de centros salvo que sea miembro.
- **Límites:** 10 intentos de login por minuto por IP y 300 pedidos por minuto en general (`@nestjs/throttler`).
- **No se usó `@nestjs/authentication` ni `@nestjs/authorization`:** están en versión 0.1, demasiado inmaduras para la base de seguridad. Se usa `@nestjs/jwt` (estable) con guards propios.
- **Frontend:**
  - El access token vive en memoria.
  - **Web:** el refresh token va en una cookie httpOnly (`ci_refresh`, `SameSite=Strict`, `Secure` en producción, solo para `/api/v1/auth`), así un XSS no puede leerlo. La web lo pide con el encabezado `X-Sesion: cookie` y la respuesta viene sin `refreshToken`. La cookie solo se acepta si el pedido trae ese encabezado (defensa contra CSRF). Con "Recordarme" dura 30 días; si no, hasta cerrar el navegador. En `localStorage`/`sessionStorage` queda solo una marca de que hay sesión. Un token guardado por la versión anterior se manda una vez y pasa a cookie.
  - **App móvil:** no manda el encabezado; recibe el token en el cuerpo y lo guarda en el almacenamiento seguro del sistema.
  - Un interceptor renueva la sesión ante un 401 y reintenta; si varios pedidos fallan a la vez, comparten una sola renovación.

## 10. ABM de pacientes, profesionales y salas

- **Permisos:**

  | Recurso | Ver | Crear y editar |
  | --- | --- | --- |
  | Salas | todos los roles | admin |
  | Profesionales | todos los roles | admin |
  | Pacientes | admin y recepción ven todos; un profesional, solo los que tiene asignados | admin y recepción |

- **Porcentaje de liquidación:** lo ven solo el admin y el propio profesional.
- **Bajas lógicas:** `activa` o `activo = false`. Nada se borra, porque los turnos, las prestaciones y las liquidaciones guardan referencias.
- **Vínculo profesional ↔ usuario:** un profesional se puede vincular con una cuenta del centro que tenga rol profesional. Es lo que le permite ver sus pacientes.
- **Alta en un paso (11/12/2026, pedido del usuario: "sencillo, rápido, intuitivo"):** al cargar un profesional nuevo, por defecto se le crea la cuenta en el mismo formulario. `POST /profesionales` acepta `cuenta: { email, password? }` (excluyente con `usuarioId`) y, en una sola transacción: crea el usuario (la contraseña es obligatoria solo si el email es nuevo; si ya tiene cuenta en otro centro se reutiliza sin tocar su nombre ni su contraseña), lo suma al centro con rol profesional (cuenta para el límite de usuarios del plan) y crea la ficha vinculada (límite de profesionales). Si la persona ya está en el centro con otro rol, dada de baja o con ficha, responde 409 y no crea nada. Las otras opciones del formulario: una cuenta del centro que todavía no tiene ficha, o ninguna.
- **Búsqueda de pacientes:** busca por nombre, apellido, DNI (con o sin puntos) o teléfono, sin importar tildes ni mayúsculas.
  - La columna `pacientes.busqueda` guarda ese texto normalizado y la mantiene la app (`src/common/texto.ts`).
  - Un índice GIN trigram (`pg_trgm`) hace rápidas las búsquedas "contiene".
  - Se eligió así porque `unaccent` de PostgreSQL no se puede usar en índices sin funciones envoltorio y no se integra con Prisma.
- **Errores de base:** un filtro global traduce los errores de Prisma a HTTP: único repetido → 409 con el campo, no encontrado → 404, referencia inválida → 409.
- **Financiadores:** el paciente ya tiene `financiadorId`, pero las obras sociales se gestionan en el paso 7.

## 11. Agenda

- **Superposición en la base:** dos restricciones `EXCLUDE USING gist` (con `btree_gist`) sobre `(centro_id, sala_id, tstzrange(inicio, fin))` y `(centro_id, profesional_id, …)`.
  - Los turnos cancelados no cuentan.
  - Los rangos son `[inicio, fin)`: un turno que termina 10:00 no choca con otro que empieza 10:00.
  - Antes de guardar, la app busca los choques para dar un mensaje claro ("La sala Sala 1 está ocupada de 10:00 a 10:45"). La base frena los pedidos simultáneos que pasen ese control (probado en los tests e2e).
- **Zona horaria:** la base guarda instantes en UTC. La API recibe y devuelve fecha (`AAAA-MM-DD`) y hora (`HH:MM`) en la zona del centro (`centros.zona_horaria`), así ningún cliente (web o móvil) tiene que convertir. Las conversiones usan `Temporal`, que viene con Node 26 y respeta los cambios de horario.
- **Turnos semanales:**
  - `POST /recurrencias` crea los turnos libres y devuelve las fechas que chocan, en vez de rechazar todo. Sin fecha de fin, genera 26 semanas.
  - `POST /recurrencias/:id/finalizar` cancela los pendientes desde una fecha.
- **Permisos:**
  - Admin y recepción gestionan todos los turnos.
  - El profesional ve y gestiona solo los suyos, y solo con pacientes que tiene asignados. No puede pasar un turno a otro profesional.
  - Para elegir sala, cualquier rol ve la ocupación sin datos de pacientes (`GET /turnos/ocupacion`).
- **Avisos:**
  - Cada alta, cambio o cancelación hecha por un profesional crea un aviso para cada admin y recepcionista activo del centro (tabla `avisos`, uno por destinatario, con su propio estado de lectura).
  - Los cambios de admin y recepción no avisan.
  - El frontend consulta el contador cada minuto. Más adelante: notificaciones push en la app móvil.
- **Estados:** solo se pueden mover y cancelar turnos pendientes (si ya tiene asistencia, primero se vuelve a pendiente).
- **Zona horaria de la conexión:** el adaptador de Prisma para PostgreSQL manda y lee las fechas `timestamptz` como hora "de pared". Si la base corre en otra zona (una instalación local en Argentina, por ejemplo), cada fecha quedaba corrida tres horas: la app no lo notaba porque el corrimiento iba y volvía, pero sí cualquier consulta directa y los `now()` de la base. Toda conexión abre la sesión en UTC ([src/prisma/adaptador.ts](../backend/src/prisma/adaptador.ts)). Render corre en UTC, así que producción no estaba afectada.

## 12. Asistencia y notas de sesión (paso 6)

- **Quién marca la asistencia:** admin y recepción, cualquier turno; el profesional, solo los suyos (decisión del usuario). `POST /turnos/:id/asistencia` con `presente`, `ausente_con_aviso`, `ausente_sin_aviso` o `pendiente` (para corregir). La cancelación sigue por `/cancelar`.
- **Cuándo:** "presente" y "ausente sin aviso", desde que empieza el turno; "ausente con aviso" también antes, porque el aviso llega antes de la sesión.
- **Correcciones:** se puede cambiar hasta que se cierre el mes, es decir, mientras la liquidación de ese profesional para ese mes no esté `cerrada` o `pagada` (paso 8). Después responde 409.
- **Registro:** cada cambio (incluida la cancelación) queda en `cambios_asistencia`: estado anterior, nuevo, quién y cuándo (`GET /turnos/:id/asistencia/cambios`).
- **Historial y planilla:** `GET /pacientes/:id/asistencia` (resumen y turnos) y `GET /pacientes/:id/planilla?mes=AAAA-MM` (fechas del mes sin los cancelados, con financiador y n.º de afiliado). El profesional ve solo sus turnos. La planilla se imprime desde el navegador, con columnas para firmar.
- **Pacientes compartidos:** un paciente puede tener varios profesionales (`paciente_profesional`, desde el paso 4). Lo que se comparte entre ellos son las notas.
- **Notas de sesión:**
  - Son del profesional que las escribe. Privadas por defecto; si las comparte, las leen los demás profesionales que atienden al paciente.
  - Admin y recepción no acceden a notas clínicas (403). Un profesional que no atiende al paciente recibe 404.
  - Solo el autor edita la suya. No se borran.
- **Cifrado** ([src/notas/cifrado.ts](../backend/src/notas/cifrado.ts), portado de `crypto.php`):
  - AES-256-GCM. Cada centro tiene su clave de datos (32 bytes al azar), creada con la primera nota y guardada en `centros.clave_datos`, cifrada con la clave maestra `DATOS_CLAVE_MAESTRA`, que vive fuera de la base.
  - Con un volcado de la base no alcanza para leer las notas.
  - Cada texto se cifra atado a su centro, paciente y autor: copiado a otra fila, no se descifra.
  - **Si se pierde o se cambia `DATOS_CLAVE_MAESTRA`, las notas guardadas quedan ilegibles.** Hay que guardarla aparte (en Render la genera el Blueprint).
  - Diferencia con la referencia PHP: allá la clave era por profesional; acá es por centro, porque las notas se comparten entre profesionales del mismo centro.

## 13. Obras sociales y financiadores (paso 7)

- **Una tabla genérica** (`financiadores`) en lugar de casos fijos como OSEP: cada centro carga las suyas, de tipo obra social, prepaga o particular. Un paciente sin financiador se atiende como particular. *Hasta el 17/11/2026 había también un tipo "CUD"; se sacó porque el CUD no paga sesiones (ver §21).*
- **Reglas en columnas** (como pide el prototipo): código de prestación, si cada sesión necesita orden, si necesita token, cuántas sesiones por semana cubre y cuántos días vale una orden. Se usan en el paso 8 (órdenes, tokens y facturación); por ahora la ficha avisa cuando una semana tiene más sesiones de las cubiertas.
- **No bloquea la agenda:** pasarse del máximo semanal es un aviso, no un error, porque el centro puede atender igual (como particular o con otra orden).
- **Baja lógica:** una obra social dada de baja no se puede asignar a pacientes nuevos, pero los que ya la tienen la siguen mostrando.
- **CUD:** es un dato del paciente, no una cobertura. Detalle en §21.

## 14. Cobros y liquidación (paso 8)

- **Prestación = sesión que se cobra.** Se crea en la misma transacción que marca "presente" y se borra si la asistencia se corrige. No se puede sacar de presente una sesión con pagos o marcada como presentada (409): primero se deshace eso en Cobros. Las prestaciones guardan paciente, profesional, fecha y mes copiados del turno, para filtrar y liquidar sin pasar por turnos.
- **Solo "presente" genera cobro.** En la referencia PHP un faltazo sin aviso de un particular también se cobraba; acá queda pendiente de decidir (puede ser una regla por centro).
- **Cobertura:** la del paciente al marcar presente. Sin obra social es particular (`financiador_id` null, sin fila "Particular" en la tabla). Se puede cambiar en la sesión mientras no tenga pagos.
- **Valor de la sesión con historial** (como `precios.php`): tabla `precios` por cobertura, con precio especial opcional por paciente. Gana el especial del paciente para esa cobertura; si no, el general. Un precio nuevo no pisa el anterior: rige desde su fecha. Al cargarlo o borrarlo se recalculan las sesiones desde esa fecha que no tengan pagos ni estén presentadas, con monto automático y de meses sin liquidar. El monto se puede poner a mano en una sesión (y volver al automático). Sin precio, la sesión vale 0 y aparece en "Para revisar".
- **Órdenes:** tabla `ordenes` (número, emisión, vencimiento, sesiones). El vencimiento sale de los días de validez de la obra social (el día de emisión cuenta) y se puede corregir. Una sesión presente toma la orden vigente más vieja con lugar; una orden nueva se asigna a las sesiones que la esperaban. Una orden con sesiones no se borra ni baja su cupo por debajo de lo usado.
- **Token:** un dato de cada sesión (en mayúsculas). Leerlo de la credencial con la cámara, como en la referencia, queda para más adelante.
- **Pagos:** monto, fecha, medio y estado. "Cobrado" suma; "pendiente" (cheque o transferencia sin acreditar) reserva saldo pero no cuenta como cobrado; "rechazado" no suma (débito de la obra social). No se puede pagar más que el saldo. Cobrar en lote paga el saldo de cada sesión elegida.
- **Estado de cobro** (calculado, no guardado): cobrada, pago parcial, rechazada o por cobrar.
- **Conciliación:** por profesional, turnos presentes contra sesiones registradas, presentadas y cobradas, y la lista de lo que no cierra: presente sin registrar (datos de antes del módulo; "Registrarlas" las crea), sin precio, falta orden u orden fuera de fecha, falta token, sin presentar a la obra social, presentada sin cobrar, rechazada o impaga.
- **Liquidación:** base = lo facturado del mes (las sesiones presentes valorizadas), no lo cobrado, porque las obras sociales pagan meses después y el profesional no debería esperar ese pago. Lo del profesional = base × su porcentaje, redondeado al centavo; el resto es la retención del centro. *Esto contradice el comentario original del schema ("de lo cobrado"); si se prefiere liquidar sobre lo cobrado, es un cambio chico en `LiquidacionesService.calcular`.*
- **Ciclo:** "Generar" crea las sesiones que falten, guarda los totales y deja la liquidación **cerrada**: desde ahí no cambian la asistencia ni los montos de ese mes para ese profesional (los pagos y los tokens sí). No se genera con turnos del mes sin marcar. Cerrada → "Marcar pagada" (definitivo) o "Reabrir" (vuelve a borrador y se recalcula en vivo). Un cambio de porcentaje posterior no toca lo ya cerrado.
- **Permisos:** admin y recepción ven y gestionan cobros y órdenes; el valor de la sesión lo carga el admin (recepción lo ve). Liquidaciones: el admin todas; el profesional solo la suya; recepción no. El profesional ve sus sesiones sin acciones.
- **Montos:** `Decimal` de Prisma para sumar (sin errores de punto flotante); la API devuelve números.

## 15. Planes y módulos (paso 9)

- **Dónde se controla:** `@RequiereModulo(Modulo.x)` en cada controller (o ruta). El AuthGuard, después del rol, consulta los módulos del plan del centro y responde 403 "El plan del centro no incluye …". Una caché de 30 segundos evita ir a la base en cada pedido; se limpia al cambiar un plan o el plan de un centro.
- **Qué controla cada módulo:** agenda (turnos y semanales), asistencia (historial y planilla), pacientes (pacientes y notas), cobros (sesiones, pagos, resumen, precios), liquidación, obras sociales (órdenes, presentación y el alta o edición de obras sociales; la lista se sigue leyendo porque la usa la ficha) y facturación electrónica. Marcar asistencia sigue creando la sesión para cobrar aunque el plan no tenga cobros: si el centro cambia de plan, los datos ya están.
- **Frontend:** la sesión trae `centro.plan` y `centro.modulos`; menú, rutas, ficha y panel ocultan lo que no corresponde. La API controla igual.
- **Superadmin:** `/planes` (listar, crear, precio y módulos) y `PATCH /centros/:id` (plan, nombre, baja), con su pantalla.

## 16. Facturación electrónica con ARCA (paso 10)

- **Emisor: el centro o cada profesional.** `config_fiscal` tiene una fila del centro (`profesional_id` null, única por índice parcial) y una por profesional que factura con su CUIT. El centro elige con `factura_cada_profesional`: si está activo, cada profesional carga sus datos y su certificado y emite las facturas de las sesiones que atendió (admin puede hacerlo por él; recepción emite pero no cambia datos fiscales). Cada factura guarda su emisor (`config_fiscal_id`), y la numeración es por emisor. Guía para el profesional: [arca-paso-a-paso.md](arca-paso-a-paso.md).
- **Qué se factura:** Factura C (monotributo) a consumidor final, una por paciente particular y por mes, con las sesiones ya cobradas y sin factura. Sin DNI sale "sin identificar" (tipo 99). Las sesiones de obras sociales no se facturan acá: se presentan.
- **Cliente ARCA en TypeScript** ([src/facturacion/arca.ts](../backend/src/facturacion/arca.ts)), portado de `Arca.php`: WSAA firma el pedido de ticket en CMS con el contenido incluido (`node-forge`; verificado con `openssl cms -verify`) y el ticket (12 h) se guarda y reutiliza; WSFEv1 pide el último número y solicita el CAE. Las conexiones bajan el nivel de TLS (`SECLEVEL=1`) solo para ARCA, como la referencia. El transporte se puede reemplazar: así se prueba sin red.
- **Modos:** simulado (no llama a ARCA; numeración propia y CAE ficticio), homologación y producción. Fuera de producción el PDF dice "SIN VALIDEZ FISCAL".
- **Certificado:** el sistema genera la clave privada y el pedido (CSR); la clave se guarda **cifrada con la clave de datos del centro** (como las notas) y nunca sale. Al cargar el certificado se controla que corresponda a esa clave.
- **Después de emitir:** las sesiones quedan atadas a la factura y marcadas como presentadas; no cambian monto, cobertura ni asistencia. Una factura rechazada queda registrada con el motivo y sus sesiones vuelven a "para facturar". Si ARCA no responde, la emisión corta ahí.
- **PDF** con el formato habitual y el QR de la RG 4291 (`pdfkit` y `qrcode`).

## 17. Presentación a obras sociales (paso 10)

- **Generalizado:** lo que la referencia hacía para OSEP sirve para cualquier obra social, con sus reglas de la tabla `financiadores`.
- **Fecha a declarar** (`prestaciones.fecha_declarada`): sugerida con las reglas de `sugerir_fechas_osep` (no antes de la emisión de la orden, una por día, de lunes a sábado, hasta el máximo semanal y antes del vencimiento, dentro del mes). Se completa con un botón y se puede corregir a mano.
- **Órdenes:** una orden nueva cubre también las sesiones de su mes anteriores a la emisión (en OSEP la orden se compra después y esas sesiones se declaran con fecha posterior). El aviso "orden fuera de fecha" mira la fecha declarada si la hay.
- **Tokens:** se pegan como texto (token y n.º de afiliado o DNI por línea) y se emparejan como `emparejar_tokens`: por afiliado, si no por DNI; un token repetido se descarta. Primero se revisa y después se guarda. Leerlos de las capturas con OCR queda para más adelante.
- **Presentada:** la misma marca `facturada` de la sesión, que ya usaban Cobros y la conciliación.


## 18. Tipografías desde el propio servidor

- Sora y JetBrains Mono (guía Órbita Cian) se sirven desde el propio servidor desde el 13/11/2026: los archivos están en `frontend/public/fuentes/` y se declaran en `frontend/src/styles/_fuentes.scss`. Abrir la app ya no le avisa nada a Google, y la app móvil las va a llevar dentro del paquete para funcionar sin conexión.
- Son las fuentes variables (un archivo trae todos los pesos), en latín y latín extendido, tomadas de los paquetes `@fontsource-variable/sora` y `@fontsource-variable/jetbrains-mono` 5.3.0. No son dependencias del proyecto: se copiaron los cuatro `.woff2`, con su licencia (SIL Open Font License 1.1) al lado.
- Antes: el 12/11/2026 se habían cargado desde Google Fonts como excepción a la regla de no usar servicios externos (AGENTS.md), porque todavía no había clientes. Esa excepción ya no existe.

## 19. Dictado: transcripción en el propio servidor

- Los profesionales dictan sobre todo desde el celular, entre sesión y sesión. Por eso la transcripción corre en **nuestro servidor** con un modelo abierto (Whisper): la calidad es la misma en cualquier teléfono y el audio no va a terceros.
- El celular solo graba y sube el audio; el servidor lo transcribe en memoria y lo descarta. Solo queda el texto, que el profesional revisa y guarda como nota cifrada. Sin señal, la grabación espera en el dispositivo.
- **Cambio (11/12/2026): por ahora se dicta con el reconocimiento de voz del navegador.** Decisión del responsable del proyecto: acepta que la voz salga del sistema (Chrome la manda a Google y Safari a Apple para pasarla a texto) y pide que se pueda cambiar más adelante. Así no hace falta pagar el servicio de Whisper mientras tanto.
  - Se elige en el servidor con `DICTADO_MOTOR`: `navegador` (el que va en `render.yaml`), `whisper` (el servicio propio de abajo, sin cambios) o `apagado`. Volver a Whisper es cambiar esa variable y poner `WHISPER_URL`, sin tocar código. `GET /dictados/estado` le dice a la app cuál está activo.
  - Con `navegador`, la API no recibe audio: el navegador escucha en castellano de Argentina (`es-AR`) y cada frase reconocida se suma al final del texto, que se guarda con el mismo borrador cifrado del servidor que al escribir (§20). En el teléfono no queda audio ni texto: el reconocimiento no guarda nada en el dispositivo y lo dictado vive en memoria hasta llegar al borrador.
  - La pantalla lo avisa: «Si dictás, el navegador manda la voz a Google o Apple para pasarla a texto». Si el navegador no reconoce voz (Firefox, por ejemplo), no se ofrece dictar.
  - No hay cola sin señal: el reconocimiento del navegador necesita conexión. Sin señal, se escribe.
  - Lo de abajo (Whisper en un servicio propio) queda como estaba, listo para cuando se quiera que el audio no salga.
  - El botón «Dictar» se ofrece con la misma regla en todo el expediente (panel, primera evolución y barra del celular): con `navegador`, alcanza con que el navegador reconozca voz, aunque el servidor diga `disponible: false`. Antes la barra del celular y «Dictar la primera» lo escondían (arreglado el 11/12/2026).
- **Dictado con esquema, sin IA (11/12/2026, pedido del usuario).** Todo por palabras clave, en la app (`core/dictado/esquema.ts`):
  - Al decir «esquema», empieza. Desde ahí, «motivo» (o «motivo de consulta»), «desarrollo de la sesión», «observación» u «observaciones» y «plan», «plan de acción» o «plan de trabajo» mandan lo que sigue a esa parte de la guía de estructura, debajo de su título; si el título no está, se agrega. Lo que no es palabra clave queda en la parte en la que se está, aunque llegue en otra frase. «Fin del esquema» vuelve a sumar todo al final.
  - Se compara sin tildes ni mayúsculas ni signos. «Desarrollo» solo no cuenta (se usa mucho en psicopedagogía: «desarrollo madurativo»); «plan» solo sí, por pedido. Escribir a mano sigue igual.
  - Por ahora es para el dictado del navegador. Con Whisper el texto llega entero al final; se le puede aplicar la misma función si se vuelve a ese motor.
  - La versión con inteligencia artificial (que ordene un dictado libre) queda para más adelante.
- **Palabras destacadas por centro (11/12/2026).** Columna `centros.palabras_destacadas` (lista de texto, con una lista inicial: riesgo, urgente, derivación, medicación, ansiedad, angustia, avance, retroceso). La edita el admin en Usuarios → «Cómo trabaja el centro» (`PATCH /centro/opciones`, sin repetidas, hasta 60). Se resaltan al leer una evolución y, al escribir o dictar, aparecen debajo del texto como «Palabras destacadas» para ir a revisarlas. Solo palabras o frases enteras, sin importar tildes ni mayúsculas. El texto guardado no cambia.
- Más adelante, en la app móvil nativa, se puede sumar el reconocimiento del propio teléfono **sin conexión** (solo si el equipo garantiza que es en el dispositivo).
- **Modelo y plan: `small` en un servicio privado de Render de 1 CPU y 2 GB (USD 25 por mes).** Decisión del responsable del proyecto (10/12/2026), con la medición de `whisper/README.md` (3 min de dictado leído, con vocabulario clínico):

  | | small, 1 CPU y 2 GB | small, 2 CPU y 4 GB | large-v3-turbo, 2 CPU y 4 GB |
  | --- | --- | --- | --- |
  | 10 min de dictado tardan | 9,2 min | 8,2 min | 42 min |
  | Parte más lenta (la API corta a los 180 s) | 25 s | 23 s | 113 s |
  | Memoria del servidor | 694 MB | 694 MB | 1922 MB |
  | Palabras con error | 16,6 % | 16,6 % | 13,8 % |
  | Términos clínicos sin reconocer | 9 de 31 | 9 de 31 | 7 de 31 |

  - `large-v3-turbo` se equivoca algo menos, pero es 5 veces más lento: haría falta un plan mucho más caro, y el borrador igual se revisa antes de guardar.
  - Con `small`, pasar de 1 a 2 CPU gana un minuto cada 10 de dictado: no justifica el triple de precio.
  - Se midió en GitHub Codespaces (sin tarjeta), con el contenedor limitado a esas CPU y esa memoria, no en Render. Los procesadores no son los mismos: se confirma con los tiempos que registra la API (`listo en … ms`). Si un dictado de 10 min pasa de unos 15 min, se mide de nuevo con 2 CPU.
  - Los porcentajes de error se midieron antes de arreglar el corte entre partes, que partía palabras («artic ulatorias»): con el arreglo deberían bajar algo.
- El servicio es whisper.cpp en una versión fija (`whisper/Dockerfile`). Los pesos del modelo se bajan de Hugging Face al construir la imagen y se verifican con su suma; en ese paso no se manda ningún dato, y en marcha el servicio no se conecta a nada.
- La dirección del servicio puede llevar un prefijo (`WHISPER_URL=http://…/prefijo`). Se usa solo en la medición, donde el servicio de prueba tiene dirección pública: sin el prefijo secreto no atiende. En producción va en la red privada.

## 20. Expediente: nada clínico legible en el dispositivo

Decisión del responsable del proyecto (12/11/2026): el teléfono puede quedar en manos de otra persona, así que eso pesa más que la comodidad. En el dispositivo no queda audio ni texto clínico que se pueda leer.

- **Borradores en el servidor.** Lo que se está escribiendo, y lo que vuelve del dictado para revisar, se guarda en `borradores_nota`: uno por profesional y paciente, cifrado con la clave de datos del centro (con un contexto distinto al de las notas, así un texto no se puede pasar de una tabla a la otra) y visible solo para su autor. Se borra al guardar la evolución, al descartarlo o si nadie lo toca en **30 días**: al leerlo, al arrancar la API y una vez por día. Sin señal, lo que se escribe queda en memoria hasta que vuelve la conexión.
- **Un borrador no impide borrar su turno.** La relación usa `ON DELETE SET NULL ("turno_id")` (PostgreSQL 15 o más): el borrador queda sin turno y sigue siendo del paciente. Hoy la app nunca borra turnos, los cancela; solo pasaría al borrar un centro entero. Prisma avisa por usar `SetNull` con `centroId` obligatorio: es esperado, porque la base pone en null solo `turno_id`.
- **Cola sin señal del dictado: clave pública del usuario** (hecho en el paso 3, el 13/11/2026).
  - Cada usuario de cada centro tiene un par de claves generado al azar y con versión. La privada se guarda en la base cifrada con la clave de datos del centro, que a su vez protege la clave maestra, igual que la clave privada de ARCA. Nunca sale del servidor.
  - El teléfono recibe solo la clave pública y con ella cifra cada grabación: ni el teléfono ni quien lo tenga puede abrirla. Al volver la señal, la grabación se sube cifrada y el servidor la abre en memoria para transcribirla. Apenas se transcribe bien, se borra del dispositivo.
  - El par de un usuario se puede renovar (por ejemplo, si pierde el teléfono) sin tocar a los demás. Los pares anteriores se conservan para abrir lo que quedó pendiente; lo nuevo se cifra con el vigente.
  - Solo el cifrado estándar del navegador (WebCrypto): ECDH o RSA-OAEP para la clave y AES-GCM para el audio, sin librerías externas.
  - Costos: la grabación se guarda ya convertida a WAV (unos 1,9 MB por minuto), porque el teléfono no puede volver a abrirla; y con la app cerrada, la lista de pendientes no muestra el nombre del paciente (en el dispositivo quedan solo su id, la fecha y la duración).
- **Cómo quedó el dictado (paso 3).**
  - **Claves:** ECDH P-256 (no RSA-OAEP): claves cortas y un secreto nuevo por grabación. Tabla `claves_dictado`: una vigente por usuario y centro (índice único parcial), las anteriores se guardan. El par se crea la primera vez que se pide (`GET /dictados/clave`) y se renueva con `POST /dictados/clave/renovar`. La privada se cifra con el contexto `clave-dictado:{usuario}:{versión}`.
  - **Paquete:** `CIDA` | formato (1 byte) | versión de la clave (4 bytes) | pública de un solo uso (65 bytes) | iv (12 bytes) | audio cifrado con su etiqueta. Clave AES-256-GCM derivada con HKDF-SHA256 (sal: la pública de un solo uso). Los datos adicionales atan el paquete al centro, la persona y el paciente: subido para otro paciente, no se abre.
  - **En el servidor:** abre el paquete en memoria, lee el WAV, lo parte en tramos de hasta 28 s, cortando en la pausa (300 ms) más silenciosa de los 6 s anteriores para no partir una palabra en el cierre de una consonante, transcribe y suma el texto al final del borrador del paciente, que marca como dictado. Los búferes del audio se pisan con ceros al terminar. La consulta del trabajo (`GET /dictados/:id`) devuelve estado, avance, palabras dudosas y código de error, nunca el texto: el navegador vuelve a leer el borrador.
  - **Límites:** 10 minutos por tramo (más 5 s de margen), unos 19 MB por subida (si se pasa, responde 413 sin cortar la conexión); 6 dictados por minuto y 3 a la vez por persona; 20 en la cola del servidor; 10 subidas por minuto por IP (`DICTADO_SUBIDAS_POR_MIN`). Un trabajo terminado se borra a los 15 minutos.
  - **Quién:** profesional, o admin que atiende, con ficha de profesional activa y asignado al paciente; plan con los módulos `notas` y `dictado` (`@RequiereModulo` acepta varios).
  - **Motores:** `DICTADO_MOTOR` = `navegador` (desde el 11/12/2026, ver §19: el servidor no transcribe), `simulado` (texto de prueba, en producción no arranca), `whisper` (`WHISPER_URL`) o `apagado` (por defecto en producción). Códigos: TR-00 apagado, TR-01 el servicio no responde, TR-02 respondió con error o no pudo procesar el audio, TR-03 respuesta inválida, TR-05 no se pudo guardar en el borrador, TR-08 el servidor se reinició y perdió la cola (la grabación sigue en el teléfono y se reintenta), TR-09 otro error.
  - **Cola en el teléfono:** IndexedDB (`ci-dictado`), con el paquete cifrado, ids, fecha, duración, intentos y el id del trabajo una vez subida. Se manda sola al entrar, al volver la señal, al volver a la app y cada 30 s después de un corte (la señal puede volver sin que el navegador avise). Los cortes no cuentan como intentos; después de 3 fallas del servidor deja de reintentar sola. Al cerrar sesión se borran las grabaciones pendientes de esa persona, avisando antes.
  - **Sin texto repetido:** si la señal se corta después de subir, mientras se transcribe, al volver se consulta ese trabajo en vez de subir la grabación otra vez. Solo si el servidor ya no lo tiene (se reinició, o pasaron más de 15 minutos desde que terminó) se vuelve a subir, y en ese caso el tramo puede quedar dos veces en el borrador: se ve al revisarlo. Se prefiere eso a perder lo dictado.
  - **Avance de la subida:** la app usa fetch, que no informa cuánto se subió. La grabación va por XMLHttpRequest (`BackendConAvance`, en `core/api/`), con los mismos interceptores; el resto de los pedidos sigue por fetch.
  - **La cola de trabajos del servidor es en memoria:** si la API se reinicia, lo que estaba en curso se pierde, pero la grabación sigue cifrada en el teléfono.

## 21. CUD: certificado del paciente, no cobertura

Decisión del responsable del proyecto (17/11/2026). El CUD (Certificado Único de Discapacidad) lo emite la junta evaluadora, que diagnostica y confirma la discapacidad en cada caso. Es un **dato del paciente**: las sesiones las paga su obra social o prepaga, y el CUD no figura como cobertura.

- **Unión con `main` (11/12/2026).** En `main` se había hecho antes una versión más simple (19/11/2026): sacar el tipo `cud` (migración `20261116120000_cud_dato_del_paciente`, que ya corría en producción) y guardar "qué discapacidad acredita" en `cud_discapacidad`. Al unir las ramas quedó esta versión. La migración de `main` se conserva tal cual y `20261117120000_cud_certificado` se ajustó para aplicarse después: no vuelve a tocar el tipo de financiador y pasa `cud_discapacidad` a `cud_detalle`. Esos detalles se leen con el contexto viejo (`cud_discapacidad|<pacienteId>`) hasta que se vuelven a guardar.
- **Fuera de las coberturas.** Se sacó el tipo `cud` de `tipo_financiador` (migración `20261117120000_cud_certificado`). Lo que estaba cargado como cobertura CUD no se borró, porque tiene sesiones, pagos y precios: pasó a obra social dada de baja, y sus pacientes quedaron con "Tiene CUD". Los datos de ese momento eran de prueba; la vuelta atrás (`vuelta-atras.sql`, en la carpeta de la migración) no vuelve a marcar qué filas eran CUD.
- **Datos del certificado** en `pacientes`: tiene CUD, emisión, vencimiento y detalle. Sin CUD no queda ninguno (CHECK `pacientes_cud_datos`); la emisión no puede ser posterior al vencimiento (`pacientes_cud_fechas`).
- **Detalle cifrado.** El diagnóstico y lo que certifica la junta se guardan cifrados con la clave de datos del centro, en el contexto `cud:<pacienteId>`: copiado a otro paciente, no se descifra. Nunca va a los logs, al listado, a los reportes, a la planilla ni a los avisos.
- **Quién lo ve.** Admin y los profesionales asignados al paciente leen y cargan el detalle (`PUT /pacientes/:id/cud-detalle`). Recepción ve solo si tiene CUD, la emisión y el vencimiento: la API no le manda el campo. La lista está en una sola constante, `ROLES_VEN_DETALLE_CUD` (`backend/src/pacientes/cud.ts`); para abrírselo a recepción alcanza con sumar el rol ahí. Si algún día depende de cada centro, pasa a ser una opción de configuración.
- **Los cinco avisos** (`avisosCud`, mismo archivo):
  1. vence en 30 días o menos;
  2. vencido;
  3. tiene CUD sin vencimiento cargado;
  4. turnos pendientes después del vencimiento;
  5. tiene CUD sin obra social ni prepaga (las sesiones se registran como particular).
- **Dónde se ven.** La ficha muestra los cinco (los calcula el servidor). La lista de pacientes marca vencido, por vencer y sin vencimiento. La agenda avisa al agendar o mover un turno, o al repetirlo semanalmente, si cae después del vencimiento; avisa, no bloquea. La campana de admin y recepción recibe un aviso cuando el CUD entra en los 30 días y otro el día que vence, desde una tarea diaria (`AvisosCudService`). Hay uno de cada tipo por vencimiento (`pacientes.cud_avisado`), y se vuelve a empezar si cambia el vencimiento. Los avisos llevan apellido y nombre, como los de agenda, nunca el detalle.

## 22. Mi jornada (etapa 1 del pedido del centro interdisciplinario)

Decisión del responsable del proyecto (17/11/2026). El registro de asistencia del día suma a cada renglón la cobertura y la nota de la sesión, y avisa de las sesiones sin cargar de días anteriores. Es la misma pantalla (`/asistencia`); para el profesional se llama "Mi jornada". La arma `GET /jornada?fecha=` (módulo asistencia, que tienen todos los planes).

- **Cobertura del renglón.** Si la sesión ya está registrada para cobrar (se registra al marcar "presente"), se muestra y se corrige la de la sesión (`PATCH /prestaciones/:id`), con las reglas de siempre: no se puede si tiene factura electrónica, si la liquidación de ese mes está cerrada o si tiene pagos, y el monto se recalcula con el valor de la nueva cobertura. Si todavía no está registrada, se muestra la del paciente y corregirla cambia su ficha, previa confirmación.
- **Planes sin `cobros`** (Centro Básico): la sesión igual queda registrada al marcar presente, pero sin el módulo no se puede corregir. En esos planes Mi jornada muestra y corrige siempre la cobertura del paciente.
- **Quién corrige.** Admin y recepción. El profesional ve la cobertura, pero no la cambia.
- **La nota.** La escribe y la edita el profesional en su renglón (o el admin que atiende, en sus sesiones), con la opción de compartirla; es la misma nota cifrada del expediente, vinculada al turno. Admin y recepción ven solo "con nota" o "sin nota", nunca el texto. El texto no viaja en la jornada: se pide al abrir el editor (`GET /notas/turno/:turnoId`, solo el autor).
- **Sesiones sin cargar.** De los últimos 30 días, sin contar hoy: turnos sin asistencia marcada (todos los del centro para admin y recepción, los propios para el profesional) y, para quien escribe notas, sus sesiones presentes sin nota. Se listan hasta 100 de cada tipo; el total se informa igual.
- **"No atiende particulares"** es una opción del centro (`centros.atiende_particulares`, por defecto sí), no algo fijo de un centro. La cambia el admin en Usuarios → "Cómo trabaja el centro" (`PATCH /centro/opciones`). Si está apagada, un paciente sin cobertura aparece en Mi jornada como dato que falta cargar, en lugar de "Particular". Hoy no cambia nada más: el cobro, la facturación y ARCA siguen igual.

## 23. Conciliación (etapa 2 del pedido del centro interdisciplinario)

Decisión del responsable del proyecto (19/11/2026). Pantalla nueva **Cobros → Conciliación** que compara, por profesional y por cobertura, las sesiones asistidas del mes con las facturadas y las cobradas, resalta las diferencias (ámbar: falta facturar; rojo: falta cobrar) y lista lo sin facturar. La arma `GET /conciliacion?mes=&profesionalId=&financiadorId=` (`financiadorId=particular` para las sin cobertura). Admin y recepción ven todo; el profesional, lo suyo.

- **Módulo propio, `conciliacion`.** El alcance pedido (Centro Intermedio y Full, e Individual Full) no coincide con ningún módulo anterior: `cobros` lo tienen también Individual Básico e Intermedio, y `obras_sociales` no lo tiene Centro Intermedio. La migración `modulo_conciliacion` se lo suma a esos tres planes en las bases que ya existen; después el superadmin lo puede prender o apagar por plan.
- **Convive con "Para revisar".** La conciliación anterior de Cobros (por profesional, con los avisos de cada sesión) queda como estaba, porque la usan todos los planes con `cobros`.
- **Período de facturación por sesión** (`prestaciones.periodo_facturacion`, primer día del mes). Se pide al marcar facturadas a mano: en Cobros (en lote y en el detalle de la sesión), en Presentación a obras sociales y desde la conciliación; por defecto, el mes actual. Con factura electrónica de ARCA se completa solo con el mes en que se emite. Desmarcar la borra; la base exige que haya período si y solo si está facturada. Las que ya estaban facturadas al migrar tomaron el mes de la sesión. Corregir el período de una sesión con factura electrónica no se puede: lo pone la factura.
- **Qué se compara.** Siempre las mismas sesiones: de las asistidas del mes, cuántas se facturaron (en el período que sea) y cuántas se cobraron. Así "sin facturar" y "sin cobrar" son diferencias reales. Las facturadas en un período distinto al de la sesión se cuentan y se listan aparte. Las presentes que no se registraron para cobrar cuentan como asistidas sin monto. Los faltazos se informan aparte: se cobran, pero no son sesiones.
- **Lo cobrado por fecha de pago** se muestra solo como dato informativo ("cobrado en el mes", con lo que corresponde a sesiones de otros meses). Si lo cobrado entra en el mes en que llega el pago es una pregunta pendiente para el centro; la opción configurable va en la etapa 3, donde cambia la base de la liquidación.
- **La liquidación no cambia.** El período de facturación no entra en su cálculo (hay test que lo comprueba).

## 24. ARCA por delegación en el CUIT de la plataforma

Decisión del responsable del proyecto (26/11/2026). Además del certificado propio de cada emisor (que sigue igual), un centro o profesional puede **delegar** en ARCA el servicio «Facturación electrónica» en el CUIT de la plataforma, y el sistema factura en su nombre con un solo certificado. En ARCA es un paso, sin archivos; las facturas salen con el CUIT, el punto de venta y la razón social del emisor, y no suman a la facturación del titular de la plataforma (lo que cuenta para su monotributo es lo que cobra por el sistema). Quedó pendiente confirmarlo con un contador antes de producción.

- **El certificado se carga desde Plataforma**, no en variables del servidor: la clave privada se genera en el servidor (el superadmin solo descarga el pedido y sube el certificado), así no queda copiada en una PC ni en el panel de Render. Se guarda cifrada con una clave derivada de `DATOS_CLAVE_MAESTRA`, distinta de las claves de los centros. Hay uno por ambiente (homologación y producción), en la tabla global `proveedor_arca`.
- **Un ticket de WSAA para todos.** ARCA da un ticket por certificado: se guarda en `proveedor_arca` y lo comparten todos los emisores; si dos piden uno nuevo a la vez, el segundo espera al primero (WSAA rechaza el segundo pedido).
- **Cada CUIT lo aprueba el superadmin.** Sin esto, un centro podría escribir en sus datos el CUIT de otro contribuyente que también delegó en la plataforma y facturar en su nombre (con certificado propio eso es imposible). La aprobación guarda el CUIT aprobado en `config_fiscal.delegacion_cuit`: si el emisor cambia el CUIT, deja de coincidir y vuelve a quedar pendiente (aunque después vuelva al anterior). La lista de pendientes se arma centro por centro con `paraCentro`, porque los datos fiscales son de cada centro.
- **Riesgo aceptado:** con el certificado de la plataforma y las delegaciones aprobadas se puede facturar por todos esos emisores. Por eso importan la clave maestra del servidor y la contraseña del superadmin. Cada emisor puede quitar la delegación desde ARCA cuando quiera.
- **Externos:** no agrega ninguno; sigue siendo ARCA, ahora también con el certificado de la plataforma.

## 25. Avisos de agenda también al profesional

Decisión del responsable del proyecto (19/11/2026, en `main`; se unió con la etapa 2 el 11/12/2026).

- Antes solo se avisaba a administración y recepción cuando un profesional cambiaba su propia agenda. Desde el 19/11/2026, si **otra persona** le crea, mueve, cancela o pasa un turno a un profesional, el aviso le llega a él, con el nombre de quien hizo el cambio y qué cambió (de qué horario, duración o sala a cuál).
- Si el turno pasa a otro profesional, se enteran los dos. Si solo cambian las observaciones, no se avisa. Nadie recibe aviso por un cambio que hizo él mismo (por ejemplo, un admin que también atiende), y un profesional sin cuenta no recibe nada.

## 26. Lugares y horario semanal para quien trabaja solo

Pedido del responsable del proyecto (11/12/2026, rama `lugares-y-horarios`).

- **Las salas son los lugares.** Un profesional que trabaja solo atiende en varios lugares (su consultorio, una clínica, una escuela). En vez de un modelo nuevo, los carga como salas con **dirección**; en los planes Individual la pantalla, el menú y la agenda dicen "Lugares" y "Lugar" en lugar de "Salas" y "Sala". Así los turnos, la vista por sala y la ocupación funcionan igual que en un centro.
- **Los planes Individual traen el módulo salas, sin tope.** La migración `lugares_y_horarios` se lo suma una sola vez a los planes cuyo código empieza con `individual-` y les saca el tope de salas si era 0; el seed hace lo mismo con los planes que crea. Después el superadmin los sigue ajustando desde Centros y planes.
- **Horario semanal** (`horarios_atencion`): por profesional, día (1 = lunes … 7 = domingo), desde, hasta y lugar. Las horas se guardan como texto `HH:MM` en la hora del centro, así se comparan sin conversiones. Una franja no puede pisarse con otra del mismo profesional ese día (409, con la franja que choca). Lo arman admin y recepción; todos lo ven, y el profesional ve el suyo.
- **No reserva nada.** La agenda solo lo usa para sugerir: al dar un turno nuevo pone el lugar de la franja que corresponde a ese día y hora, y muestra "Según el horario: …". Si la persona eligió otro lugar a mano, no se lo cambia al tocar la hora. Un turno fuera del horario se puede dar igual.
- **Externos:** ninguno.

## 27. Obras sociales, con OSEP como la primera con carga asistida

Pedido del responsable del proyecto (11/12/2026, rama `obras-sociales-osep`): una sección general de **Obras sociales** con OSEP adentro, pensada para sumar otras después.

- **Reglas por obra social, no código por obra social.** Lo de OSEP son datos del financiador: sesiones por semana habituales y máximas, máximo por mes, sesiones por orden, edad desde la que no usa token, días del mes siguiente para cargar, dónde se parte el número de autorización, si se carga sesión por sesión en su sistema (**carga asistida**) y los pasos para hacerlo. Otra obra social que trabaje igual se configura en "Reglas y valores", sin tocar código. La migración deja OSEP configurada con lo que sabemos hoy (2 habituales, 3 máximas, 8 por orden, sin token desde los 70, 3 días de gracia); lo que falta confirmar con RENACER se cambia ahí mismo.
- **Se reusa lo que había:** las órdenes y su asignación automática a las sesiones, el token de cada sesión y la presentación del mes. Lo nuevo es el estado de carga de cada sesión (pendiente, cargada o rechazada, con motivo).
- **Cargada = presentada.** Con carga asistida, marcar una sesión como cargada la cuenta como presentada en el período del mes (y completa la fecha a declarar si estaba vacía); marcarla presentada desde la presentación del mes la deja cargada. Así no hay dos tildes que puedan no coincidir.
- **Orden pedida.** Una orden puede guardarse sin número: queda "pedida" y las sesiones la toman igual, con el aviso de que falta el número. Cuando llega, se carga el número y la fecha, y todo queda listo para cargar.
- **Avisos que bloquean y avisos que solo advierten.** Bloquean: sin orden, orden sin número, sesión antes de la orden o después de su vencimiento, más sesiones que las de la orden, dos el mismo día, pasar el máximo semanal o mensual y la falta de token. Solo advierten: pasar lo habitual de la semana y el paciente sin token por edad (firma la planilla). Las rechazadas no cuentan para los máximos.
- **Plazo de carga:** las sesiones de un mes se cargan dentro del mes, y la obra social acepta hasta el día de gracia del mes siguiente. Se avisa en los últimos 5 días del mes y fuerte en los días de gracia.
- **No se automatiza el portal de OSEP.** La pantalla deja cada dato a un clic de copiar. (Las fotos de órdenes y las capturas de token se suman en §28.)
- **Externos:** ninguno nuevo.

## 28. Fotos de órdenes y capturas de token, leídas en el celular

Pedido del responsable del proyecto (11/12/2026, rama `fotos-osep`): cargar las órdenes de OSEP y los tokens desde fotos de la galería del celular, sin necesitar una computadora.

- **Se leen en el aparato de quien carga, no en un servicio externo.** El texto lo saca Tesseract.js en el navegador; la imagen no sale del celular hasta que se guarda, y solo va a nuestro servidor. El lector, su motor y los idiomas (español y, para los tokens, inglés) los sirve el propio sistema desde `/ocr/7.0.0/` (los copia `angular.json` desde `node_modules`), igual que las tipografías (§18): no se usa la CDN que Tesseract.js trae por defecto. La primera vez el navegador baja unos MB y después los guarda.
- **Lo que se lee es una propuesta.** De la orden: paciente (por DNI o afiliado de los pedidos del mes), número de autorización, fecha de emisión y sesiones. Del token: el código y el DNI o afiliado, y con eso la sesión pendiente más vieja de ese paciente que todavía no tiene token. Todo se puede corregir antes de guardar, y nada se guarda sin tocar el botón. Es la lógica del sistema anterior (`parsearOrden`, `emparejarTokens`), pasada a funciones con tests.
- **Las fotos se guardan en la base, cifradas por centro.** El disco del servicio web en Render Free se borra en cada deploy, así que no sirve para archivos. Cada foto va en `fotos_carga` como bytes cifrados con AES-256-GCM y la clave del centro (la misma que las evoluciones), atada al centro y a la foto. Una foto por orden y una captura por sesión: subir otra reemplaza la anterior. Si se borra la orden o la sesión, se borra su foto.
- **Tamaño y límite de espacio.** El celular achica la foto antes de subirla (lado mayor 1600 px, JPEG): una orden queda en unos 150 a 400 KB. El servidor acepta hasta 2 MB por foto y solo JPEG, PNG o WebP (por el contenido, no por el nombre). La base gratuita de Render tiene 1 GB: alcanza para unas 2.000 a 3.000 fotos junto con el resto de los datos. Para más hay que pasar a una base paga o mover las fotos a un almacenamiento de archivos (por ejemplo, uno compatible con S3); el cambio queda en un solo servicio (`FotosCargaService`).
- **Quién:** suben, ven y borran admin y recepción, con el módulo de obras sociales. El profesional no.
- **Externos:** ninguno.

## 29. Cruce de pagos de obras sociales

Pedido del responsable del proyecto (11/12/2026, rama `cruce-obras-sociales`), por lo que contó Anita: la obra social le vende la orden al afiliado, el centro atiende, carga los tokens en OSEP y unos tres meses después el Colegio de Psicólogos le paga a cada profesional lo de sus sesiones. Hace falta cruzar cuántas sesiones se atendieron y presentaron por cada obra social, cuánto se esperaba cobrar y cuánto llegó.

**Cómo llega el pago (fuentes públicas, a confirmar con RENACER y con Anita):**

- El convenio entre OSEP y el Colegio de Psicólogos de Catamarca (vigente desde el 1/1/2022, se renueva solo cada año; publicado en psicologoscatamarca.com.ar/pdf/Convenio_OSEP.pdf) dice que el Colegio factura a OSEP por cada profesional, con los valores de su Anexo II (honorario más un coseguro que paga el afiliado), y OSEP le paga al Colegio una vez por mes.
- El Colegio presenta la facturación de las sesiones de un mes en el mes siguiente. Lo que no tiene observaciones se paga dentro de los 60 días de presentado. Lo observado vuelve, el Colegio tiene 30 días para refacturarlo y después queda como débito definitivo.
- Cada sesión se valida con el token del afiliado (o la firma en la autorización si es presencial) y tiene que consumirse y facturarse en el mismo período. No se puede cobrar plus. Topes: 8 sesiones individuales por mes y 50 por año.
- Según el presidente del Colegio (Inforama, 7/2/2024), OSEP manda una preliquidación en los primeros 3 días del mes siguiente, el Colegio factura y el pago llega en 30 días como máximo; en la práctica los profesionales cobran a unos 90 días, y los pagos por token se atrasaron. En 2016 (El Esquiú) ya se hablaba de demoras de 64 a 75 días y de una comisión de auditoría conjunta.
- **No se pudo confirmar:** cuánto descuenta el Colegio a cada profesional (gastos administrativos, cuota), qué retenciones impositivas hay, si el coseguro llega al profesional o se cobra aparte, y cómo le paga el Colegio a cada uno (transferencia, liquidación con detalle por sesión). Están en las preguntas para RENACER.

**Qué hace el sistema:**

- **Pestaña "Cruce de pagos"** en Obras sociales (y abajo de la explicación en las que no tienen carga asistida): los últimos 12 meses con sesiones, el más nuevo arriba. Por mes y por profesional: atendidas, presentadas (cargadas en OSEP), rechazadas, sin presentar, lo esperado, lo pagado, la diferencia y el estado (sin presentar, esperando el pago, atrasado, pagado, pagaron de menos o de más), con el total del mes.
- **Lo esperado no inventa valores:** es la suma del valor de cada sesión presentada y no rechazada, el que ya toma de "Reglas y valores" (precio por obra social con su historial). Si una sesión presentada no tiene valor cargado, cuenta $0 y se avisa.
- **Quién paga, el descuento y la espera son datos de la obra social**, en "Reglas y valores": quién les paga las sesiones (por ejemplo, el Colegio de Psicólogos), el porcentaje que descuenta (para mostrar el neto esperado) y los días que suele tardar desde el fin del mes (para marcar atrasado). Vacíos, no se calcula neto ni atraso. Ninguno viene cargado: los pone el centro cuando sepa los suyos.
- **Pagos que se registran a mano:** mes de las sesiones, a quién le pagaron (un profesional, o el centro por todos), fecha, monto antes de descuentos, descuentos, sesiones que dice el pago, comprobante y observaciones. Se comparan contra lo esperado antes de descuentos, con $1 de tolerancia por redondeo.
- **"Dar por cobradas las sesiones"** (tildado por defecto): crea un cobro por el saldo de cada sesión presentada y no rechazada de ese mes (y de ese profesional), así Cobros, la conciliación y la liquidación las ven cobradas. Si lo pagado no alcanza para todas, no se guarda nada y se pide marcar primero las rechazadas o guardarlo sin darlas por cobradas. Borrar el pago borra esos cobros.
- **Quién:** admin y recepción, con el módulo de obras sociales. El profesional no lo ve todavía (ver preguntas abiertas).
- **Externos:** ninguno.


## 30. Credencial de OSEP: lectura completa, tokens en tanda y tokens guardados con el paciente

Pedido del responsable del proyecto (11/12/2026, rama `credencial-osep`), con una captura de la pantalla "Credenciales" de la app de OSEP como modelo: que el profesional suba todas las capturas de tokens que tenga en la galería y el sistema reconozca solo de qué paciente es cada una, las vincule y las guarde para cuando las cargue en OSEP. Tiene que ser intuitivo.

- **Qué se lee de la captura:** token, n.º de afiliado, DNI, nombre (APELLIDO, NOMBRES), fecha de nacimiento, la hora del celular (la de la barra de arriba, encima de "Credenciales") y lo que le quedaba al token ("Se renovará en MM:SS"). Se sigue leyendo en el aparato, sin servicios externos (§28). La captura modelo no se guarda en el repositorio: los tests usan datos inventados.
- **Cuándo se sacó cada captura.** El día sale del nombre del archivo cuando el celular o WhatsApp lo ponen (`Screenshot_20261125-205012`, `IMG-20261125-WA0081`) y si no, de la fecha del archivo, que se avisa como "según el archivo". La hora: la del nombre, si no la de la barra del celular, y si no la del archivo cuando es del mismo día. Se guarda con el token (`token_capturado_en`) y sirve para ordenar: el token más viejo va a la sesión más vieja. Una captura vieja no se bloquea ni se marca como error, porque en la práctica los tokens se juntan y se cargan a fin de mes.
- **Fechas reales, nunca inventadas.** Cada token va a una sesión registrada del paciente, con la fecha real de esa sesión. El sistema no propone fechas, no reparte tokens en días distintos y no crea sesiones. Si el paciente no tiene sesión libre, el token queda guardado con él (tabla `tokens_guardados`, con su captura) y vuelve a aparecer en Capturas de token del mes que tenga una sesión sin token; ahí se pasa a esa sesión con un botón.
- **Cómo se reconoce al paciente.** Por n.º de afiliado (solo dígitos) y, si no, por DNI, entre todos los pacientes del centro (`POST /obras-sociales/identificar`), no solo los del mes. Si el afiliado o el DNI coinciden pero el apellido leído no es el de la ficha, no se asigna solo: se pide confirmar ("¿Es este paciente?") o elegir otro. Si no está, se ofrece darlo de alta con los datos leídos, en esa obra social. Si la ficha no tiene afiliado, nacimiento, DNI u obra social, al guardar se completan esos campos vacíos; nunca se pisa lo que ya está cargado.
- **Un token no se repite** para el mismo paciente, ni entre sus sesiones ni entre sus tokens guardados.
- **OSEP no ofrece API ni carga masiva** para prestadores, ni un convenio de acceso para sistemas de terceros que se haya podido encontrar: la carga sigue siendo en su sistema, y la pantalla deja cada dato a un clic de copiar (§27). Se evaluó un robot que cargue en el sitio de OSEP: necesitaría guardar la contraseña de OSEP de cada profesional, podría ir contra sus condiciones y bloquear la cuenta, se rompe cuando cambian la página y necesita un navegador en el servidor (costo en Render). No se hace por ahora. Una opción más segura a futuro sería una ayuda en el navegador del propio profesional que complete cada formulario y le deje a él confirmar.
- **ARCA:** la facturación por delegación en el CUIT de la plataforma ya está hecha (§24); el efecto en el monotributo del titular queda para confirmar con un contador.
- **Quién:** admin y recepción, con el módulo de obras sociales. El profesional no.
- **Externos:** ninguno.


## 31. App en el celular (PWA) y avisos al celular

Pedido del responsable del proyecto (11/12/2026, rama `pwa-avisos-celular`): que el panel se pueda instalar en el celular como una app, con acceso a las notificaciones, y que lleguen avisos de la próxima consulta o de los pacientes del día, editables.

- **App instalable (PWA), no una app de tienda.** `manifest.webmanifest`, íconos y un service worker propio (`public/sw.js`, escrito a mano, sin librerías). En Android, Chrome y Edge se instala con el botón "Instalar la app"; en iPhone, desde Safari con Compartir → Agregar a inicio. El service worker no guarda datos de la API ni de pacientes en el teléfono: solo una página de "sin conexión" y el ícono (§20).
- **Avisos con Web Push, el estándar de los navegadores.** El servidor arma y cifra cada aviso él mismo (VAPID, RFC 8292, y cifrado `aes128gcm`, RFC 8291), con `node:crypto` y sin dependencias nuevas. Las claves VAPID salen de `DATOS_CLAVE_MAESTRA` (HKDF), así que no hay variables nuevas obligatorias ni cambios en `render.yaml`. Si cambia la clave maestra, cada equipo se vuelve a suscribir solo al entrar.
- **Externos:** el servicio de avisos del navegador del propio usuario (Google FCM para Chrome y Android, Apple para Safari e iPhone, Mozilla para Firefox, Microsoft para Edge). Reciben el aviso **cifrado de punta a punta**: no pueden leerlo. Solo se envía a esas direcciones (lista cerrada en `web-push.ts`); cualquier otra se rechaza. Autorizado por el responsable del proyecto con este pedido.
- **Qué dice un aviso.** Por defecto, **sin el nombre del paciente**: "Consulta a las 10:30 · En 15 minutos · Consultorio 2". Cada persona puede elegir mostrar el nombre abreviado ("Ana G."), con la advertencia de que se lee con el celular bloqueado. Los avisos de la campana (cambios de agenda, CUD) dicen solo el tipo y "Abrí Avisos para ver el detalle". En los registros quedan solo cantidades y códigos HTTP, nunca el contenido ni la dirección completa.
- **Qué avisos hay, y quién los edita.** Cada persona, en cada centro, en "App y avisos en el celular": antes de cada consulta (5 a 240 minutos antes, por defecto 15), resumen de los pacientes del día (a la hora que elija, hora del centro, por defecto 07:30), los avisos de la campana (admin y recepción) y mostrar el nombre. Los de consultas son para quien tiene ficha de profesional activa. Un aviso no se repite (tabla `avisos_push_enviados`, que se limpia a los 3 días); si el turno se mueve, avisa de nuevo para el horario nuevo.
- **Equipos.** Cada persona puede tener hasta 10 equipos con avisos y quitar uno desde la misma pantalla (por ejemplo, un celular perdido). Un equipo recibe los avisos de una sola cuenta: al cerrar sesión se da de baja, y si entra otra cuenta en ese navegador se apagan los de la anterior.
- **Cuándo se mandan.** Un repaso cada minuto dentro del mismo servicio (como los avisos de CUD), sin servicio ni cron aparte. **Límite del plan gratis de Render:** el servicio se duerme tras 15 minutos sin uso, y mientras duerme no se manda nada; al despertar manda lo que todavía sirve (la consulta que no empezó, el resumen del día con lo que falta). Para que los avisos lleguen siempre a horario, el servicio tiene que estar despierto: plan Starter (US$ 7 por mes) en `render.yaml`, decisión del responsable del proyecto. `AVISOS_CELULAR=false` los apaga.
- **iPhone:** los avisos funcionan solo con la app agregada a la pantalla de inicio y con iOS 16.4 o más nuevo. En todos los equipos, el permiso se pide solo cuando la persona toca "Activar avisos".
- **API:** `GET /notificaciones`, `POST /notificaciones/suscripciones`, `POST /notificaciones/suscripciones/baja`, `DELETE /notificaciones/suscripciones/:id`, `GET` y `PUT /notificaciones/preferencias`, `POST /notificaciones/prueba`. Admin, recepción y profesional.

## 32. Talita Note: lugares con convenio y estilo cálido para el plan Individual

Pedido del responsable del proyecto (12/12/2026, rama `talita-note-lugares`): primer paso de **Talita Note**, la versión del sistema para el profesional que trabaja solo (plan Individual), según la propuesta armada con una psicopedagoga que atiende en varios lugares.

- **Cada profesional define sus lugares.** Se reusan las salas (§ lugares y horario semanal): en el plan Individual se llaman Lugares y ahora tienen **tipo** (presencial o virtual) y, si es virtual, **enlace** de la videollamada (solo `http` o `https`, para que nunca abra otra cosa).
- **Paciente asignado a un lugar** (`pacientes.lugar_id`, opcional). La lista de Pacientes se puede ver entera o filtrada por lugar ("Sin lugar" incluido), y la ficha muestra y cambia el lugar. El lugar tiene que ser del mismo centro y estar activo.
- **Convenio con cada lugar** (`convenios_lugar`), con fecha desde la que rige, así un cambio no reescribe lo anterior. Se suman las formas que se carguen: **porcentaje** de lo cobrado, **monto fijo**, **monto por sesión** y **el valor de N sesiones** (con el precio particular vigente). Cada uno se paga **semanal** (lunes a domingo), **quincenal** (1 al 15 y 16 a fin de mes) o **mensual**. El cálculo reusa el del alquiler de salas (`cobros/alquiler.ts`).
- **Qué se cuenta.** Lo cobrado en un lugar son los pagos cobrados con fecha en el período, de sesiones cuyo turno fue en ese lugar; las sesiones son las no anuladas. Se muestran el período en curso y el anterior, con lo que toca pasar.
- **Marca de pagado** (`pagos_lugar`): uno por lugar y período, con el monto; se puede desmarcar. No mueve plata: es una anotación.
- **Permisos:** solo administración (en el plan Individual, el propio profesional) y con el módulo de salas. Las dos tablas nuevas están en `MODELOS_DE_CENTRO` y tienen caso en el test de aislamiento.
- **Estilo de Talita Note.** Sobre la misma Órbita (no es otro diseño): paleta cálida (durazno `#F4A261` y terracota `#E76F51` sobre marrón muy oscuro `#140D0A` en el tema oscuro; acento `#E07A3F` sobre crema `#FBF5EF` en el claro), tipografía redondeada **Nunito**, el nombre "Talita Note" con "agenda profesional" más chico debajo, y su propio manifiesto e íconos de la app. Se prende con `<html data-marca="talita">` cuando el centro elegido tiene plan Individual (`core/marca/marca.service.ts`) y se recuerda en el equipo para que el ingreso ya se vea así. **Los centros no cambian:** los colores fijos del cian que estaban repartidos en las hojas de estilo pasaron a una variable (`--oc-acento-vivo`) que en Órbita Cian vale lo mismo que antes. Contrastes revisados (texto suave 5,8:1 en claro y 8,5:1 en oscuro).
- **Más simple para quien trabaja solo** (pedido del 12/12: "la interfaz es complicada, hay muchas cosas por distintos lados"). En el plan Individual el menú tiene cinco entradas con nombres simples: **Hoy, Agenda, Pacientes, Lugares y Recordatorios** (`paginas/shell/menu.ts`). Lo demás (Cobros, Pagos a lugares, Asistencia, Obras sociales, Facturas, Reportes, Mis datos profesionales, Cuentas de acceso) queda guardado en **Más**, y solo si el plan lo trae. El inicio pasa a ser **Hoy**: cuatro accesos grandes y la lista de turnos del día, sin los indicadores ni la línea de tiempo pensados para un centro con varias salas. Se sacan de la barra superior el reloj "en vivo" y el atajo Ctrl K. Los centros siguen con el menú de siempre.
- **Nunito se sirve desde el propio servidor** (`public/fuentes`, con su licencia OFL), como Sora y JetBrains Mono (§18): sin servicios externos. El navegador la baja solo si se usa.
- **Sin cambios en `render.yaml` ni en costos.** El servidor pago para usar Talita Note con datos reales queda como decisión del responsable del proyecto.
- **API:** `GET /lugares/cuentas`, `GET /lugares/:salaId/convenios`, `PUT` y `DELETE /lugares/:salaId/convenios/:desde`, `POST /lugares/:salaId/pagos`, `DELETE /lugares/pagos/:id`; `POST`/`PATCH /salas` aceptan `tipo` y `enlace`; `GET /pacientes?lugarId=` (o `sin`) y `lugarId` en el alta y la edición del paciente.

## 33. Talita Note: IA en el celular para ordenar la evolución

Pedido del responsable del proyecto (12/12/2026, rama `talita-ia-local`): sumar a Talita Note una de las IA que corren sin internet, chica, para cosas simples, en un celular que puede tener poca memoria. Eligió **Qwen 2.5 de 1,5B** ("sumarlo directamente, y si no funciona lo cambiamos después").

- **Qué hace.** En la evolución, el botón **Ordenar en partes** pone cada oración en su parte de la guía (Motivo, Desarrollo de la sesión, Observaciones, Plan). Es la versión con IA que §19 dejaba para más adelante: sirve para un dictado libre, sin decir las palabras clave. Por ahora solo en el plan Individual.
- **La IA no escribe.** Recibe las oraciones numeradas y contesta solo a qué parte va cada una (JSON con una parte por oración, forzado con un esquema). El texto se arma en la app con las mismas oraciones, en el orden en que se dijeron: no puede inventar, cambiar ni perder palabras, y igual se controla que el resultado tenga exactamente las mismas palabras. Lo que ya estaba debajo de un título (escrito o dictado con «esquema») queda donde estaba. Siempre se puede **Deshacer**, y se revisa antes de guardar. Textos largos van de a 25 oraciones.
- **Corre en el celular, sin internet.** WebLLM 0.2.89 (Apache 2.0) con WebGPU, en un worker. Modelo `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` (Qwen2.5-1.5B-Instruct es Apache 2.0, se puede usar comercialmente; la cuantización de MLC es del mismo modelo). El texto no sale del celular: no hay llamadas a ninguna IA en la nube.
- **Se baja solo si la persona lo pide.** La primera vez, la app avisa el tamaño (unos **890 MB**, el número exacto lo calcula el servidor al armarse) y pregunta: **Bajar** o **Usar palabras clave**. Queda guardado en el navegador y se puede **Borrar la IA del celular**.
- **Se sirve desde el propio servidor**, como las tipografías (§18) y el lector de fotos (§28): sin CDN de terceros. Se baja al construir la imagen (`ia-local/bajar-modelo.mjs`, como los pesos de Whisper en §19) de Hugging Face en una revisión fija (`9bd564b0…`) y la biblioteca WebGPU del repositorio de MLC; cada parte se controla con el tamaño y la suma md5 de `tensor-cache.json`. En ese paso no se manda ningún dato. El servidor deja `/ia/ia.json` con las sumas sha256 y la app hace que WebLLM las verifique. Si la bajada falla, la imagen se arma igual y la app ordena por palabras clave. `--build-arg IA_LOCAL=0` la deja afuera.
- **Si el celular no puede, palabras clave.** Hace falta Chrome con WebGPU (en Android, desde Chrome 121 con Android 12 o más y placa Qualcomm o ARM), soporte `shader-f16`, unos 1,6 GB libres para el modelo y al menos 4 GB de memoria según el navegador. Si falta algo, o el modelo no carga, o la IA contesta algo inválido, la app avisa por qué y ordena con las mismas palabras clave del dictado con «esquema» (`ordenarPorPalabrasClave`).
- **Costo.** `render.yaml` no cambia y no hay servicios nuevos. Pero cada celular que baja el modelo usa unos 0,9 GB del tráfico de salida de Render: el plan Hobby trae 5 GB por mes y después cobra US$ 0,15 por GB (unos US$ 0,13 por celular). Si se prefiere no gastar ese tráfico, el celular lo podría bajar directo de Hugging Face (no recibe texto, solo ve que ese celular bajó el modelo), pero sería una excepción a la regla de servicios externos y la tiene que decidir el responsable.
- **Imagen más pesada.** La imagen de Docker suma unos 890 MB y el build tarda más la primera vez.
- **Falta probarlo en un celular real.** Las pruebas cubren el orden, la lectura de la respuesta, los avisos y el plan B; la IA misma (velocidad, calidad del orden, memoria) solo se puede ver en un Android con Chrome. Si el modelo de 1,5B no anda bien en los celulares de los profesionales, el siguiente a probar es Qwen2.5-0.5B (unos 290 MB).

## 34. Ayudante de carga OSEP: extensión que completa y no envía

Pedido del responsable del proyecto (16/12/2026, rama `ayudante-osep`): OSEP no tiene convenio de prestadores, API ni delegación como ARCA (§30), así que eligió "el ayudante" en vez de un bot.

- **Qué es.** Una extensión de Chrome o Edge (carpeta [`ayudante-osep`](../ayudante-osep/README.md)) que el profesional instala en la computadora donde entra a OSEP. Desde **Obras sociales → Carga**, **Pasar al ayudante** le pasa las sesiones sin cargar y sin bloqueos; en la pestaña de OSEP el ayudante completa los campos y **el profesional revisa y aprieta el botón de OSEP**.
- **Por qué no un bot.** Un bot necesitaría guardar la clave de OSEP de cada profesional y enviar por él: si OSEP lo detecta puede bloquear la cuenta, y cualquier error se envía sin que nadie lo vea. Con el ayudante, el profesional entra con su usuario, ve lo que se va a enviar y decide. El sistema no pide, no ve y no guarda claves de OSEP.
- **Aprende las pantallas.** Todavía no tenemos las pantallas de OSEP, así que el ayudante no trae los campos fijos: la primera vez el profesional hace clic en el campo de OSEP y toca **Poner** al lado del dato; el ayudante recuerda ese campo (por su id, su nombre o su lugar en la página) para esa pantalla y la próxima vez **Completar todo** los pone de una. Si OSEP cambia la página, se vuelve a enseñar ese campo. Con capturas de las pantallas se pueden dejar los campos ya armados.
- **Límites a propósito.** No aprieta botones, no envía formularios, no escribe en campos de contraseña. Solo completa en el sitio que la persona confirmó como OSEP. Solo puede tocar la pestaña cuando se aprieta su ícono (`activeTab`); no pide permiso para leer ningún sitio. No marca la sesión como cargada: eso se hace en el sistema, cuando OSEP la aceptó.
- **Sin servicios externos (AGENTS.md regla 5).** La página le pasa las sesiones por un mensaje dentro del mismo navegador (`postMessage` al mismo origen); la extensión no usa la red. Guarda las sesiones en la memoria del navegador, que se borra al cerrarlo y a las 12 horas; los campos aprendidos y el sitio de OSEP quedan en el navegador, sin datos de pacientes. Lo que llega a OSEP es lo que el profesional envía, como cuando lo tipea.
- **Qué se pasa.** Apellido, nombre, afiliado, DNI, fecha a declarar, token y número de autorización de cada sesión, y el nombre del profesional y de la obra social para mostrar. Nada clínico.
- **Instalación.** Por ahora "Cargar descomprimida" en modo de desarrollador (sin tienda de Chrome). Publicarla en la tienda, con su revisión, queda para cuando esté probada con OSEP. No anda en el celular.
- **Pendiente:** probar con las pantallas reales de OSEP; ver si el profesional con rol "profesional" debería poder pasar sus propias sesiones (hoy la carga es de administración y recepción, que en el plan Individual es el propio profesional).
- `render.yaml` sin cambios; no hay costos nuevos.


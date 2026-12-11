# Guion de demostración (unos 10 minutos)

Para mostrar Centro Integral en **https://centro-integral.onrender.com** con los datos demo. Todos los usuarios demo entran con la contraseña de `DEMO_PASSWORD` (la que está en Render; no se escribe acá).

## Antes de empezar (5 minutos antes)

- **Despertar el servidor:** el plan gratis de Render se duerme tras 15 minutos sin uso y tarda en arrancar. Abrir la página y entrar con cualquier usuario unos minutos antes.
- Tener dos pestañas: una para el centro (`admin@demo.local`) y otra para la profesional que trabaja sola (`independiente@demo.local`).
- Para el dictado, usar Chrome o Edge en la computadora (el reconocimiento de voz del navegador) y permitir el micrófono.

## 1. Un centro con varios profesionales (4 minutos) · `admin@demo.local`

1. **Panel:** turnos de hoy, anillo de asistencia, salas en tiempo real con el color de cada disciplina y el próximo turno.
2. **Agenda → Semana:** turnos de Pablo Profesional (Psicología) y Lucía Fonseca (Fonoaudiología). Cambiar a la vista **Salas**. Arrastrar un turno a otra hora: pide confirmación y lo mueve.
3. **Nuevo turno** desde un hueco: paciente, profesional, sala; tildar "Repetir todas las semanas".
4. **Profesionales → Nuevo profesional:** mostrar el alta en un solo paso, con la ficha y la cuenta para entrar juntas.
5. **Pacientes → Martina Gómez:** ficha con OSEP, orden con vencimiento y cupo, CUD, historial de asistencia.
6. **Cobros y liquidación:** cobros del mes, conciliación y liquidación por profesional con su comprobante.
7. **Reportes:** asistencia, facturado y cobrado por mes; "Descargar Excel".

8. **Obras sociales → OSEP:** el aviso de fin de mes, la carga asistida (copiar autorización, afiliado, fecha y token; marcar "Cargada"), lo que falta en cada sesión, **Pedidos de orden** y la planilla de firmas de Héctor Romero, que no usa token por la edad. Desde el celular: **Fotos de órdenes** y **Capturas de token** leen la imagen y proponen los datos (llevar una foto de orden y una captura de prueba).

Si sobra tiempo: **Asistencia** del día (marcar presente o ausente con aviso) y **Presentación del mes**.

## 2. Una profesional que trabaja sola (4 minutos) · `independiente@demo.local`

1. **Lugares:** Consultorio centro, Clínica norte y Escuela San José, cada uno con su dirección, y abajo el **horario semanal** de lunes a viernes.
2. **Agenda → Nuevo turno** un lunes a las 10:00: el lugar se completa solo ("Según el horario: Consultorio centro"). Cambiar a miércoles 15:00: pasa a Clínica norte.
3. **Pacientes → Lautaro Díaz → Expediente → Nueva evolución → Dictar:**
   - Decir "**esquema**", después "**motivo** consulta por dificultades en la lectura", "**desarrollo de la sesión** trabajamos con …", "**observaciones** …", "**plan** …" y "**fin del esquema**". Cada parte cae en su sección.
   - Guardar: las **palabras destacadas** (riesgo, avance, ansiedad…) aparecen resaltadas en la evolución.
4. **Usuarios → Palabras para resaltar:** mostrar que cada centro elige su lista.

## 3. La plataforma (1 minuto) · superadmin

- **Centros y planes:** crear un centro en un paso ("el administrador también atiende" para quien trabaja solo) y ver los planes Individual y Centro con sus módulos y límites. Se pueden cambiar módulos y límites sin tocar código.

## Cierre (1 minuto)

- Funciona en el celular: el menú pasa a una barra abajo, con "Más" para el resto.
- Los datos clínicos van cifrados y cada centro ve solo lo suyo.

## Lo que todavía no está listo

- **Facturación electrónica con ARCA:** el sistema emite Factura C, pero falta probarla en homologación con un certificado real. El paso que queda es tuyo en ARCA: dar de alta el servicio **WSASS** y pedir el certificado de prueba (ver [arca-paso-a-paso.md](arca-paso-a-paso.md)). Hasta entonces, en la demo mostrarla en modo simulado o no mostrarla.
- **OSEP:** la carga asistida y los avisos están, pero la carga en el portal de OSEP la sigue haciendo una persona (no se automatiza el portal). Las fotos de órdenes y las capturas de token se leen en el celular, pero falta probarlas con fotos reales de OSEP. Faltan respuestas de RENACER para ajustar las reglas:
  - Cómo se parte el número de autorización al cargarlo (en qué dígito).
  - El máximo exacto por semana y si hay máximo por mes.
  - Desde qué edad el paciente no usa token.
  - Qué pasa con una sesión anterior a la fecha de la orden.
  - El formato de la planilla que se presenta en el Colegio.
  - Si el token llega como texto, como captura o de las dos formas.
- **Cruce de pagos de obras sociales:** el sistema cruza lo atendido y presentado con lo que se esperaba cobrar y con los pagos que se registran, pero el descuento y los plazos los carga el centro. Faltan respuestas (de RENACER o de Anita) para dejarlo afinado:
  - Cuánto descuenta el Colegio de Psicólogos a cada profesional (gastos administrativos, cuota) y si hay retenciones impositivas.
  - Si el coseguro que paga el afiliado llega al profesional por el Colegio o se cobra aparte en el centro.
  - Cuánto tarda de verdad el pago desde el fin del mes (el convenio dice 60 días desde la presentación; en la práctica se habla de unos 90).
  - Cómo informa el Colegio cada pago: si manda una liquidación con el detalle por sesión o solo el total, y si los débitos (sesiones observadas) vienen aparte.
  - En el centro, si el Colegio le paga a cada profesional o al centro, y si cada profesional tiene que poder ver y registrar sus propios pagos.
- **Dictado inteligente con IA** (que ordene el texto solo, sin decir las secciones): anotado para más adelante. Hoy el esquema funciona con palabras clave.
- **Página pública de venta y app nativa:** anotadas para más adelante.
- **Base de datos en Render:** es la gratis y vence alrededor del 10 de enero de 2027. Para no perder datos reales hay que pasarla a un plan pago en `render.yaml`.

# Guion de demostración (unos 10 minutos)

Para mostrar Centro Integral en **https://centro-integral.onrender.com** con los datos demo. Todos los usuarios demo entran con la contraseña de `DEMO_PASSWORD` (la que está en Render; no se escribe acá).

## Antes de empezar (5 minutos antes)

- **Despertar el servidor:** el plan gratis de Render se duerme tras 15 minutos sin uso y tarda en arrancar. Abrir la página y entrar con cualquier usuario unos minutos antes.
- Tener dos pestañas: una para el centro (`admin@demo.local`) y otra para la profesional que trabaja sola (`independiente@demo.local`).
- Para el dictado, usar Chrome o Edge en la computadora (el reconocimiento de voz del navegador) y permitir el micrófono.

## 1. Un centro con varios profesionales (4 minutos) · `admin@demo.local`

1. **Panel:** turnos de hoy, anillo de asistencia, salas en tiempo real con el color de cada disciplina y el próximo turno.
2. **Agenda → Semana:** turnos de Pablo Profesional (Psicología) y Lucía Fonseca (Fonoaudiología). Cambiar a la vista **Salas**. Arrastrar un turno a otra hora: pide confirmación y lo mueve.
3. **Nuevo turno** desde un hueco: paciente, profesional, sala; tildar "Repetir cada semana".
4. **Profesionales → Nuevo profesional:** mostrar el alta en un solo paso, con la ficha y la cuenta para entrar juntas.
5. **Pacientes → Martina Gómez:** ficha con OSEP, orden con vencimiento y cupo, CUD, historial de asistencia.
6. **Cobros y liquidación:** cobros del mes, conciliación y liquidación por profesional con su comprobante.
7. **Reportes:** asistencia, facturado y cobrado por mes; "Descargar Excel".

Si sobra tiempo: **Asistencia** del día (marcar presente o ausente con aviso) y **Presentación a obras sociales**.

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

- Funciona en el celular: barra inferior con Panel, Agenda, Asistencia, Pacientes y "Más".
- Los datos clínicos van cifrados y cada centro ve solo lo suyo.

## Lo que todavía no está listo

- **Facturación electrónica con ARCA:** el sistema emite Factura C, pero falta probarla en homologación con un certificado real. El paso que queda es tuyo en ARCA: dar de alta el servicio **WSASS** y pedir el certificado de prueba (ver [arca-paso-a-paso.md](arca-paso-a-paso.md)). Hasta entonces, en la demo mostrarla en modo simulado o no mostrarla.
- **OSEP:** la presentación a obras sociales arma la fecha a declarar y empareja los tokens pegados como texto, pero la validación del token en el sistema de OSEP sigue siendo manual. Faltan tus respuestas sobre cómo carga hoy los tokens y la facturación (SIA o papel) para seguir.
- **Dictado inteligente con IA** (que ordene el texto solo, sin decir las secciones): anotado para más adelante. Hoy el esquema funciona con palabras clave.
- **Página pública de venta y app nativa:** anotadas para más adelante.
- **Base de datos en Render:** es la gratis y vence alrededor del 10 de enero de 2027. Para no perder datos reales hay que pasarla a un plan pago en `render.yaml`.

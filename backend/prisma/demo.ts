/**
 * Datos de demostración para desarrollo: dos centros, un profesional que trabaja
 * solo y un usuario por rol, con pacientes, agenda y evoluciones para probar todo
 * sin cargar nada a mano.
 * Idempotente. Uso: npm run db:demo   (requiere DEMO_PASSWORD en .env)
 *
 * Usuarios (todos con la contraseña DEMO_PASSWORD):
 *   superadmin@demo.local     superadministrador de la plataforma
 *   admin@demo.local          admin de Centro Demo
 *   recepcion@demo.local      recepción de Centro Demo
 *   profesional@demo.local    profesional en Centro Demo y recepción en Centro Demo Norte
 *   independiente@demo.local  profesional que trabaja solo (Consultorio Inés, plan
 *                             Individual Full: admin que atiende, con dictado)
 *
 * Pacientes, turnos, evoluciones y órdenes se crean solo junto con su paciente: si el
 * paciente ya existe (mismo DNI en el centro), no se le agrega nada. Así se puede
 * correr en cada arranque sin duplicar ni pisar lo que se cargó desde la app.
 */
import 'dotenv/config';
import { adaptadorPg } from '../src/prisma/adaptador.js';
import { hashPassword } from '../src/auth/password.js';
import { PrestacionesService } from '../src/cobros/prestaciones.service.js';
import { textoBusquedaPaciente } from '../src/common/texto.js';
import { CifradoService } from '../src/notas/cifrado.js';
import { clienteDeCentro } from '../src/prisma/centro.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import {
  EstadoAsistencia,
  PrismaClient,
  Rol,
  TipoFinanciador,
} from '../src/generated/prisma/client.js';

// En un servidor (NODE_ENV=production) solo se cargan si se pide explícitamente
// con CARGAR_DEMO=true, por ejemplo en un ambiente de demostración.
if (
  process.env.NODE_ENV === 'production' &&
  process.env.CARGAR_DEMO !== 'true'
) {
  throw new Error(
    'Los datos demo no se cargan en producción (salvo CARGAR_DEMO=true)',
  );
}
const password = process.env.DEMO_PASSWORD;
if (!password || password.length < 10) {
  throw new Error('Definí DEMO_PASSWORD (al menos 10 caracteres) en .env');
}

const prisma = new PrismaClient({
  adapter: adaptadorPg(process.env.DATABASE_URL!),
});

async function usuario(email: string, nombre: string, esSuperadmin = false) {
  const passwordHash = await hashPassword(password!);
  return prisma.usuario.upsert({
    where: { email },
    update: { passwordHash, activo: true, esSuperadmin },
    create: { email, nombre, passwordHash, esSuperadmin },
  });
}

async function centro(slug: string, nombre: string, planCodigo: string) {
  const plan = await prisma.plan.findUniqueOrThrow({
    where: { codigo: planCodigo },
  });
  return prisma.centro.upsert({
    where: { slug },
    update: {},
    create: { slug, nombre, planId: plan.id },
  });
}

async function miembro(centroId: string, usuarioId: string, rol: Rol) {
  await prisma.miembro.upsert({
    where: { centroId_usuarioId: { centroId, usuarioId } },
    update: { rol, activo: true },
    create: { centroId, usuarioId, rol },
  });
}

/** Obras sociales de ejemplo; no pisa cambios hechos desde la app. */
async function financiador(
  centroId: string,
  nombre: string,
  tipo: TipoFinanciador,
  reglas: {
    codigoPrestacion?: string;
    requiereOrden?: boolean;
    requiereToken?: boolean;
    maxSesionesSemana?: number;
    diasValidezOrden?: number;
    sesionesSemanaIdeal?: number;
    sesionesPorOrden?: number;
    edadSinToken?: number;
    diasGraciaCarga?: number;
    cargaAsistida?: boolean;
    instruccionesCarga?: string;
  } = {},
) {
  return prisma.financiador.upsert({
    where: { centroId_nombre: { centroId, nombre } },
    update: {},
    create: { centroId, nombre, tipo, ...reglas },
  });
}

/** Valor de la sesión desde 2026-01-01, si esa cobertura todavía no tiene precio. */
async function precio(
  centroId: string,
  financiadorId: string | null,
  monto: number,
) {
  const hay = await prisma.precio.count({
    where: { centroId, financiadorId, pacienteId: null },
  });
  if (hay) return;
  await prisma.precio.create({
    data: {
      centroId,
      financiadorId,
      monto,
      vigenteDesde: new Date('2026-01-01T00:00:00Z'),
    },
  });
}

// ───────── Pacientes, agenda y evoluciones ─────────

// Las fechas se arman en la hora de Argentina (UTC-3, sin horario de verano), la
// zona con la que se crean los centros.
const ZONA = 'America/Argentina/Catamarca';
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(
  new Date(),
);
function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
/** Lunes de la semana de esa fecha. */
function lunesDe(fecha: string): string {
  const dia = (new Date(`${fecha}T12:00:00Z`).getUTCDay() + 6) % 7;
  return sumarDias(fecha, -dia);
}
const enZona = (fecha: string, hora: string) =>
  new Date(`${fecha}T${hora}:00-03:00`);
const diaDb = (fecha: string) => new Date(`${fecha}T00:00:00Z`);

// Mismos servicios que usa la API, para que las evoluciones queden cifradas y las
// sesiones con su precio y su orden como si se hubieran cargado desde la app.
const maestra = process.env.DATOS_CLAVE_MAESTRA;
const cifrado = maestra
  ? new CifradoService(
      { get: () => maestra } as never,
      prisma as unknown as PrismaService,
    )
  : null;
const prestaciones = new PrestacionesService(
  prisma as unknown as PrismaService,
);

/** Ficha de profesional (con su cuenta, si tiene). No pisa cambios hechos desde la app. */
async function fichaProfesional(
  centroId: string,
  usuarioId: string | null,
  datos: {
    nombre: string;
    apellido: string;
    disciplina: string;
    matricula?: string;
  },
) {
  const existe = await prisma.profesional.findFirst({
    where: usuarioId
      ? { centroId, usuarioId }
      : {
          centroId,
          usuarioId: null,
          nombre: datos.nombre,
          apellido: datos.apellido,
        },
  });
  return (
    existe ??
    prisma.profesional.create({ data: { centroId, usuarioId, ...datos } })
  );
}

async function sala(
  centroId: string,
  nombre: string,
  descripcion?: string,
  direccion?: string,
) {
  const existe = await prisma.sala.findFirst({ where: { centroId, nombre } });
  if (!existe)
    return prisma.sala.create({
      data: { centroId, nombre, descripcion, direccion },
    });
  // Solo completa la dirección si falta: no pisa lo que se cargó desde la app.
  if (direccion && !existe.direccion)
    return prisma.sala.update({
      where: { id: existe.id },
      data: { direccion },
    });
  return existe;
}

/** Horario semanal de ejemplo, solo si el profesional todavía no tiene ninguno. */
async function horarioSemanal(
  centroId: string,
  profesionalId: string,
  franjas: { dia: number; desde: string; hasta: string; salaId: string }[],
) {
  const tiene = await prisma.horarioAtencion.count({
    where: { centroId, profesionalId },
  });
  if (tiene > 0) return;
  await prisma.horarioAtencion.createMany({
    data: franjas.map(({ dia, ...f }) => ({
      centroId,
      profesionalId,
      diaSemana: dia,
      ...f,
    })),
  });
}

interface PacienteDemo {
  nombre: string;
  apellido: string;
  dni: string;
  telefono?: string;
  fechaNacimiento?: string;
  responsableNombre?: string;
  responsableTelefono?: string;
  financiadorId?: string | null;
  nroAfiliado?: string;
  /** El primero es quien lo atiende en la agenda; los demás lo comparten. */
  profesionales: string[];
  salaId?: string | null;
  /** Día del turno semanal (0 = lunes) y hora. */
  dia: number;
  hora: string;
  /** Con una orden de 8 sesiones de su obra social. */
  orden?: boolean;
  /** Token en sus sesiones pasadas, menos la última (para ver "Falta el token"). */
  tokens?: boolean;
}

/** Reglas de OSEP de la demo (las mismas que pone la migración de obras sociales). */
const REGLAS_OSEP = {
  requiereOrden: true,
  requiereToken: true,
  maxSesionesSemana: 3,
  sesionesSemanaIdeal: 2,
  sesionesPorOrden: 8,
  edadSinToken: 70,
  diasGraciaCarga: 3,
  cargaAsistida: true,
  instruccionesCarga:
    'Autorizaciones → Profesionales → Autorización de prestador → Modalidad «Consumo autorización previa». Pegar la autorización y el n.º de afiliado, confirmar, cargar la fecha y el token de la sesión, y guardar. Una vez por sesión.',
};

const EVOLUCIONES = [
  'Llegó puntual y con buena disposición. Trabajamos registro de emociones de la semana y respiración. Plan: seguir con el diario de emociones.',
  'Refiere una semana más tranquila. Revisamos las tareas acordadas y practicamos la técnica de relajación. Plan: sostener la rutina de sueño.',
  'Sesión centrada en lo que le pasó en la escuela. Buena participación con el juego reglado. Plan: hablar con la familia la próxima vez.',
];

/**
 * Paciente con sus profesionales y, si es nuevo, una orden y su turno de cada semana
 * desde hace dos semanas hasta la próxima: los pasados quedan presentes, con la
 * sesión para cobrar y su evolución; los de hoy en adelante, pendientes.
 */
async function paciente(
  centroId: string,
  creadoPorId: string,
  p: PacienteDemo,
) {
  const asignar = () =>
    prisma.pacienteProfesional.createMany({
      data: p.profesionales.map((profesionalId) => ({
        centroId,
        pacienteId: existente?.id ?? creado!.id,
        profesionalId,
      })),
      skipDuplicates: true,
    });
  const existente = await prisma.paciente.findFirst({
    where: { centroId, dni: p.dni },
  });
  let creado: { id: string } | null = null;
  if (existente) {
    await asignar();
    return;
  }
  creado = await prisma.paciente.create({
    data: {
      centroId,
      nombre: p.nombre,
      apellido: p.apellido,
      dni: p.dni,
      telefono: p.telefono,
      fechaNacimiento: p.fechaNacimiento ? diaDb(p.fechaNacimiento) : null,
      responsableNombre: p.responsableNombre,
      responsableTelefono: p.responsableTelefono,
      financiadorId: p.financiadorId ?? null,
      nroAfiliado: p.nroAfiliado,
      busqueda: textoBusquedaPaciente(p),
    },
  });
  await asignar();
  const pacienteId = creado.id;
  const profesionalId = p.profesionales[0];
  const lunes = lunesDe(hoy);

  if (p.orden && p.financiadorId) {
    const emision = sumarDias(lunes, -14);
    await prisma.orden.create({
      data: {
        centroId,
        pacienteId,
        financiadorId: p.financiadorId,
        numero: `1290${p.dni}`,
        fechaEmision: diaDb(emision),
        vence: diaDb(sumarDias(emision, 30)),
        sesiones: 8,
      },
    });
  }

  const db = clienteDeCentro(prisma, centroId);
  let n = 0;
  for (const semana of [-2, -1, 0, 1]) {
    const fecha = sumarDias(lunes, semana * 7 + p.dia);
    const inicio = enZona(fecha, p.hora);
    const pasado = fecha < hoy;
    let turno;
    try {
      turno = await prisma.turno.create({
        data: {
          centroId,
          pacienteId,
          profesionalId,
          salaId: p.salaId ?? null,
          inicio,
          fin: new Date(inicio.getTime() + 45 * 60_000),
          estadoAsistencia: pasado
            ? EstadoAsistencia.presente
            : EstadoAsistencia.pendiente,
          creadoPorId,
        },
      });
    } catch {
      // Se superpone con un turno cargado desde la app: se saltea.
      console.log(`  Turno salteado (horario ocupado): ${fecha} ${p.hora}`);
      continue;
    }
    if (!pasado) continue;
    await prestaciones.crearParaTurno(db as never, turno, ZONA);
    if (p.tokens && semana === -2) {
      await prisma.prestacion.updateMany({
        where: { centroId, turnoId: turno.id },
        data: { token: `T${p.dni.slice(-4)}${n}` },
      });
    }
    if (cifrado) {
      const ctx = { centroId, pacienteId, profesionalId };
      await prisma.notaSesion.create({
        data: {
          ...ctx,
          turnoId: turno.id,
          texto: await cifrado.cifrarNota(
            EVOLUCIONES[n++ % EVOLUCIONES.length],
            ctx,
          ),
        },
      });
    }
  }
}

try {
  const demo = await centro('demo', 'Centro Demo', 'centro-full');
  const norte = await centro(
    'demo-norte',
    'Centro Demo Norte',
    'centro-basico',
  );

  await usuario('superadmin@demo.local', 'Superadmin Demo', true);
  const admin = await usuario('admin@demo.local', 'Ana Admin');
  const recepcion = await usuario('recepcion@demo.local', 'Rita Recepción');
  const profesional = await usuario(
    'profesional@demo.local',
    'Pablo Profesional',
  );

  await miembro(demo.id, admin.id, Rol.admin);
  await miembro(demo.id, recepcion.id, Rol.recepcion);
  await miembro(demo.id, profesional.id, Rol.profesional);
  await miembro(norte.id, profesional.id, Rol.recepcion);

  const osep = await financiador(demo.id, 'OSEP', TipoFinanciador.obra_social, {
    codigoPrestacion: '250101',
    diasValidezOrden: 30,
    ...REGLAS_OSEP,
  });
  const prepaga = await financiador(
    demo.id,
    'Prepaga Salud',
    TipoFinanciador.prepaga,
    { requiereToken: true },
  );
  // El CUD no es una cobertura: es un dato del paciente (ficha → Tiene CUD).

  // Valor de la sesión: particular y por cobertura.
  await precio(demo.id, null, 12000);
  await precio(demo.id, osep.id, 9500);
  await precio(demo.id, prepaga.id, 11000);

  // Fichas de profesional, salas y pacientes de Centro Demo.
  const pablo = await fichaProfesional(demo.id, profesional.id, {
    nombre: 'Pablo',
    apellido: 'Profesional',
    disciplina: 'Psicología',
    matricula: 'MP 0001',
  });
  const lucia = await fichaProfesional(demo.id, null, {
    nombre: 'Lucía',
    apellido: 'Fonseca',
    disciplina: 'Fonoaudiología',
  });
  const c1 = await sala(demo.id, 'Consultorio 1');
  const c2 = await sala(demo.id, 'Consultorio 2');
  const pacientesDemo: PacienteDemo[] = [
    {
      nombre: 'Martina',
      apellido: 'Gómez',
      dni: '40111001',
      telefono: '3834000101',
      financiadorId: osep.id,
      nroAfiliado: 'OSEP-111001',
      profesionales: [pablo.id, lucia.id],
      salaId: c1.id,
      dia: 0,
      hora: '09:00',
      orden: true,
      tokens: true,
    },
    {
      nombre: 'Joaquín',
      apellido: 'Pérez',
      dni: '40111002',
      telefono: '3834000102',
      profesionales: [pablo.id],
      salaId: c1.id,
      dia: 1,
      hora: '10:00',
    },
    {
      nombre: 'Valentina',
      apellido: 'Ruiz',
      dni: '50111003',
      fechaNacimiento: '2018-05-14',
      responsableNombre: 'Carla Ruiz',
      responsableTelefono: '3834000103',
      financiadorId: prepaga.id,
      nroAfiliado: 'PS-111003',
      profesionales: [pablo.id],
      salaId: c2.id,
      dia: 2,
      hora: '11:00',
    },
    {
      nombre: 'Tomás',
      apellido: 'Herrera',
      dni: '40111004',
      telefono: '3834000104',
      financiadorId: osep.id,
      nroAfiliado: 'OSEP-111004',
      profesionales: [pablo.id],
      salaId: c2.id,
      dia: 3,
      hora: '16:00',
      orden: true,
      tokens: true,
    },
    {
      // Mayor de 70: no usa token, firma la planilla (Obras sociales → Planilla).
      nombre: 'Héctor',
      apellido: 'Romero',
      dni: '10111006',
      fechaNacimiento: '1951-06-20',
      telefono: '3834000106',
      financiadorId: osep.id,
      nroAfiliado: 'OSEP-111006',
      profesionales: [lucia.id],
      salaId: c2.id,
      dia: 2,
      hora: '15:00',
      orden: true,
    },
    {
      nombre: 'Sofía',
      apellido: 'Medina',
      dni: '40111005',
      telefono: '3834000105',
      profesionales: [pablo.id, lucia.id],
      salaId: c1.id,
      dia: 4,
      hora: '17:00',
    },
  ];
  for (const p of pacientesDemo) await paciente(demo.id, admin.id, p);

  // Profesional que trabaja solo: es la admin de su consultorio y también atiende
  // (como al crear un centro desde Plataforma con "El administrador también atiende").
  const consultorio = await centro(
    'consultorio-ines',
    'Consultorio Inés',
    'individual-full',
  );
  const ines = await usuario('independiente@demo.local', 'Inés Independiente');
  await miembro(consultorio.id, ines.id, Rol.admin);
  const inesProf = await fichaProfesional(consultorio.id, ines.id, {
    nombre: 'Inés',
    apellido: 'Independiente',
    disciplina: 'Psicopedagogía',
    matricula: 'MP 0002',
  });
  // Lugares donde atiende (en los planes Individual, las salas se ven como
  // "Lugares") y su horario semanal, que la agenda usa para sugerir el lugar.
  const centroInes = await sala(
    consultorio.id,
    'Consultorio centro',
    'Lunes y martes a la mañana',
    'Rivadavia 640',
  );
  const clinicaNorte = await sala(
    consultorio.id,
    'Clínica norte',
    'Miércoles y jueves',
    'Av. Belgrano 1200',
  );
  const escuela = await sala(
    consultorio.id,
    'Escuela San José',
    'Viernes',
    'Esquiú 350',
  );
  await horarioSemanal(consultorio.id, inesProf.id, [
    { dia: 1, desde: '08:00', hasta: '13:00', salaId: centroInes.id },
    { dia: 2, desde: '08:00', hasta: '13:00', salaId: centroInes.id },
    { dia: 3, desde: '13:00', hasta: '19:00', salaId: clinicaNorte.id },
    { dia: 4, desde: '13:00', hasta: '19:00', salaId: clinicaNorte.id },
    { dia: 5, desde: '14:00', hasta: '19:00', salaId: escuela.id },
  ]);
  const osepInes = await financiador(
    consultorio.id,
    'OSEP',
    TipoFinanciador.obra_social,
    {
      codigoPrestacion: '330202',
      diasValidezOrden: 30,
      ...REGLAS_OSEP,
    },
  );
  await precio(consultorio.id, null, 15000);
  await precio(consultorio.id, osepInes.id, 9500);
  const pacientesInes: PacienteDemo[] = [
    {
      nombre: 'Lautaro',
      apellido: 'Díaz',
      dni: '50222001',
      fechaNacimiento: '2017-09-02',
      responsableNombre: 'Marcela Díaz',
      responsableTelefono: '3834000201',
      profesionales: [inesProf.id],
      salaId: centroInes.id,
      dia: 0,
      hora: '08:30',
    },
    {
      nombre: 'Camila',
      apellido: 'Sosa',
      dni: '50222002',
      fechaNacimiento: '2016-03-21',
      responsableNombre: 'Julio Sosa',
      responsableTelefono: '3834000202',
      financiadorId: osepInes.id,
      nroAfiliado: 'OSEP-222002',
      profesionales: [inesProf.id],
      salaId: clinicaNorte.id,
      dia: 2,
      hora: '14:00',
      orden: true,
      tokens: true,
    },
    {
      nombre: 'Bruno',
      apellido: 'Vega',
      dni: '50222003',
      fechaNacimiento: '2019-11-30',
      responsableNombre: 'Ana Vega',
      responsableTelefono: '3834000203',
      profesionales: [inesProf.id],
      salaId: escuela.id,
      dia: 4,
      hora: '18:00',
    },
  ];
  for (const p of pacientesInes) await paciente(consultorio.id, ines.id, p);
  if (!cifrado) {
    console.log(
      '  Sin DATOS_CLAVE_MAESTRA: los pacientes quedan sin evoluciones de ejemplo.',
    );
  }

  console.log(
    'Datos demo listos: Centro Demo, Centro Demo Norte y Consultorio Inés (ver usuarios en prisma/demo.ts).',
  );
} finally {
  await prisma.$disconnect();
}

import type { Modulo } from '../auth/auth.models';

export interface Pagina<T> {
  items: T[];
  total: number;
  pagina: number;
  porPagina: number;
}

export interface Miembro {
  id: string;
  rol: 'admin' | 'recepcion' | 'profesional';
  activo: boolean;
  usuario: { id: string; email: string; nombre: string; activo: boolean };
}

/** Alta de una persona en el centro. */
export interface DatosMiembro {
  email: string;
  nombre: string;
  rol: Miembro['rol'];
  /** Obligatoria si el email todavía no tiene cuenta; se ignora si ya existe. */
  password?: string;
}

export interface Sala {
  id: string;
  nombre: string;
  descripcion: string | null;
  /** Dirección del lugar (para quien atiende en varios lugares). */
  direccion: string | null;
  /** Presencial o virtual (Talita Note). */
  tipo: TipoLugar;
  /** Enlace de la videollamada (lugar virtual). */
  enlace: string | null;
  activa: boolean;
}

export type TipoLugar = 'presencial' | 'virtual';
export type FrecuenciaPago = 'semanal' | 'quincenal' | 'mensual';

/** Convenio con un lugar: se suman los componentes cargados. */
export interface ConvenioLugar {
  id: string;
  /** AAAA-MM-DD desde el que rige. */
  vigenteDesde: string;
  porcentaje: number | null;
  montoFijo: number | null;
  montoPorSesion: number | null;
  sesionesEquivalentes: number | null;
  frecuencia: FrecuenciaPago;
  nota: string | null;
}

export type DatosConvenio = Omit<ConvenioLugar, 'id' | 'vigenteDesde'>;

/** Lo que le toca a un lugar en un período. */
export interface PeriodoLugar {
  desde: string;
  hasta: string;
  cerrado: boolean;
  sesiones: number;
  cobrado: number;
  aPasar: number;
  componentes: { tipo: string; valor: number; base: number | null; monto: number }[];
  faltaPrecio: boolean;
  pago: { id: string; monto: number; pagadoEn: string; nota: string | null } | null;
}

export interface CuentaLugar {
  lugar: Pick<Sala, 'id' | 'nombre' | 'tipo'>;
  convenio: ConvenioLugar | null;
  /** El período en curso y el anterior. Vacío si el lugar no tiene convenio. */
  periodos: PeriodoLugar[];
}

/** Franja del horario semanal de un profesional en una sala o lugar. */
export interface HorarioAtencion {
  id: string;
  profesionalId: string;
  /** 1 = lunes … 7 = domingo. */
  diaSemana: number;
  desde: string;
  hasta: string;
  sala: Pick<Sala, 'id' | 'nombre' | 'direccion' | 'activa'>;
}

export type DatosHorario = Pick<
  HorarioAtencion,
  'profesionalId' | 'diaSemana' | 'desde' | 'hasta'
> & {
  salaId: string;
};

export interface Profesional {
  id: string;
  nombre: string;
  apellido: string;
  disciplina: string;
  matricula: string | null;
  usuarioId: string | null;
  activo: boolean;
  /** Regla de faltazo: si está activa y la tolerancia (para preguntar al marcar). */
  faltazo?: { activo: boolean; toleranciaHoras: number };
}

/** Regla de faltazo de un profesional. */
export interface ReglaFaltazo {
  activo: boolean;
  toleranciaHoras: number;
  modo: 'completa' | 'mitad' | 'fijo';
  monto: number | null;
}

export type ProfesionalResumen = Pick<Profesional, 'id' | 'nombre' | 'apellido' | 'disciplina'>;

/** El CUD no es una cobertura: es un dato del paciente (Paciente.tieneCud). */
export type TipoFinanciador = 'particular' | 'obra_social' | 'prepaga';

/** Obra social o prepaga con sus reglas. */
export interface Financiador {
  id: string;
  nombre: string;
  tipo: TipoFinanciador;
  activo: boolean;
  codigoPrestacion: string | null;
  requiereOrden: boolean;
  requiereToken: boolean;
  maxSesionesSemana: number | null;
  diasValidezOrden: number | null;
  /** Sesiones por semana que se toleran sin aviso (lo habitual). */
  sesionesSemanaIdeal: number | null;
  maxSesionesMes: number | null;
  /** Sesiones que trae una orden si no se dice otra cosa. */
  sesionesPorOrden: number | null;
  /** Desde esta edad el paciente no usa token: firma una planilla. */
  edadSinToken: number | null;
  /** Días del mes siguiente en que todavía se aceptan las cargas. */
  diasGraciaCarga: number | null;
  /** En qué posición se parte el número de autorización (null: entero). */
  corteAutorizacion: number | null;
  /** Se carga sesión por sesión en su sistema (como OSEP). */
  cargaAsistida: boolean;
  instruccionesCarga: string | null;
  /** Quién paga las sesiones, si no es la obra social (ej. Colegio de Psicólogos). */
  pagaPor: string | null;
  /** Porcentaje que descuenta quien paga (gastos, aportes). Lo carga el centro. */
  descuentoPago: number | null;
  /** Días que suele tardar el pago desde el fin del mes de las sesiones. */
  diasEsperaPago: number | null;
  observaciones: string | null;
}

export type DatosFinanciador = Partial<Omit<Financiador, 'id'>>;

export interface Paciente {
  id: string;
  nombre: string;
  apellido: string;
  dni: string | null;
  /** AAAA-MM-DD */
  fechaNacimiento: string | null;
  telefono: string | null;
  email: string | null;
  responsableNombre: string | null;
  responsableTelefono: string | null;
  financiador: {
    id: string;
    nombre: string;
    tipo: TipoFinanciador;
    maxSesionesSemana: number | null;
    requiereOrden: boolean;
    requiereToken: boolean;
  } | null;
  nroAfiliado: string | null;
  /** Lugar donde se atiende habitualmente. */
  lugar: Pick<Sala, 'id' | 'nombre' | 'tipo'> | null;
  /** Certificado Único de Discapacidad (lo emite la junta evaluadora). */
  tieneCud: boolean;
  /** AAAA-MM-DD */
  cudVencimiento: string | null;
  /** AAAA-MM-DD */
  cudEmision: string | null;
  estadoCud: EstadoCud | null;
  activo: boolean;
  profesionales: ProfesionalResumen[];
}

export type EstadoCud = 'vigente' | 'por_vencer' | 'vencido' | 'sin_vencimiento';

export interface AvisoCud {
  caso: 'por_vencer' | 'vencido' | 'sin_vencimiento' | 'turnos_despues' | 'sin_cobertura';
  nivel: 'error' | 'aviso';
  texto: string;
}

/** Ficha del paciente: lo del listado, los avisos del CUD y, si el rol lo permite, el detalle. */
export interface PacienteFicha extends Paciente {
  avisosCud: AvisoCud[];
  puedeVerDetalleCud: boolean;
  /** Solo llega a admin y a los profesionales asignados. */
  cudDetalle?: string | null;
}

export type DatosPaciente = Partial<
  Omit<Paciente, 'id' | 'financiador' | 'profesionales' | 'estadoCud' | 'lugar'> & {
    financiadorId: string | null;
    lugarId: string | null;
    profesionalIds: string[];
  }
>;

export type EstadoTurno =
  'pendiente' | 'presente' | 'ausente_con_aviso' | 'ausente_sin_aviso' | 'cancelado_profesional';

/** Turno de la agenda. fecha/hora en la zona horaria del centro. */
export interface Turno {
  id: string;
  /** AAAA-MM-DD */
  fecha: string;
  /** HH:MM */
  hora: string;
  horaFin: string;
  duracionMin: number;
  inicio: string;
  fin: string;
  estado: EstadoTurno;
  observaciones: string | null;
  recurrenciaId: string | null;
  paciente: { id: string; nombre: string; apellido: string };
  profesional: { id: string; nombre: string; apellido: string; disciplina: string };
  sala: { id: string; nombre: string } | null;
}

/** Ocupación sin datos de pacientes. */
export interface Ocupacion {
  salaId: string | null;
  profesionalId: string;
  fecha: string;
  hora: string;
  horaFin: string;
}

export interface DatosTurno {
  pacienteId: string;
  profesionalId: string;
  salaId: string | null;
  fecha: string;
  hora: string;
  duracionMin: number;
  observaciones?: string | null;
}

export interface DatosRecurrencia {
  pacienteId: string;
  profesionalId: string;
  salaId: string | null;
  diaSemana: number;
  hora: string;
  duracionMin: number;
  fechaDesde: string;
  fechaHasta?: string;
  observaciones?: string | null;
}

export interface ResultadoRecurrencia {
  recurrenciaId: string;
  creados: Turno[];
  conflictos: { fecha: string; motivo: string }[];
}

export interface Aviso {
  id: string;
  tipo: 'turno_creado' | 'turno_movido' | 'turno_cancelado' | 'cud_por_vencer' | 'cud_vencido';
  mensaje: string;
  turnoId: string | null;
  /** En los avisos de CUD: el paciente, para abrir su ficha. */
  pacienteId: string | null;
  creadoEn: string;
  leidoEn: string | null;
  autor: { id: string; nombre: string } | null;
}

/** Un equipo (celular o computadora) que recibe los avisos de la persona. */
export interface EquipoAvisos {
  id: string;
  /** Ej. "Android · Chrome"; null si el navegador no lo dice. */
  dispositivo: string | null;
  creadaEn: string;
  ultimoEnvio: string | null;
}

export interface EstadoAvisosCelular {
  /** Clave pública (VAPID) para suscribir el navegador. */
  clavePublica: string;
  equipos: EquipoAvisos[];
}

/** Qué avisos al celular recibe cada persona en este centro (decisiones.md §31). */
export interface PreferenciasAvisos {
  proximaConsulta: boolean;
  minutosAntes: number;
  resumenDelDia: boolean;
  /** "HH:MM", hora del centro. */
  horaResumen: string;
  avisosCampana: boolean;
  /** Mostrar el nombre del paciente abreviado ("Ana G.") en la pantalla bloqueada. */
  mostrarNombre: boolean;
}

/** Estados que se marcan a mano desde la agenda. */
export type EstadoMarcable = Exclude<EstadoTurno, 'cancelado_profesional'>;

export interface CambioAsistencia {
  estadoAnterior: EstadoTurno;
  estadoNuevo: EstadoTurno;
  usuario: { id: string; nombre: string } | null;
  fecha: string;
}

export interface TurnoDeHistorial {
  id: string;
  fecha: string;
  hora: string;
  horaFin: string;
  estado: EstadoTurno;
  profesional: { id: string; nombre: string; apellido: string; disciplina: string };
  sala: { id: string; nombre: string } | null;
  observaciones: string | null;
}

export interface HistorialAsistencia {
  desde: string;
  hasta: string;
  resumen: Record<EstadoTurno, number> & { porcentajeAsistencia: number | null };
  turnos: TurnoDeHistorial[];
}

export interface Planilla {
  mes: string;
  centro: string;
  paciente: {
    id: string;
    nombre: string;
    apellido: string;
    dni: string | null;
    financiador: { id: string; nombre: string; tipo: string } | null;
    nroAfiliado: string | null;
    tieneCud: boolean;
  };
  profesionales: { id: string; nombre: string; apellido: string; disciplina: string }[];
  filas: {
    turnoId: string;
    fecha: string;
    hora: string;
    horaFin: string;
    profesional: { id: string; nombre: string; apellido: string; disciplina: string };
    estado: EstadoTurno;
  }[];
}

/** Escrita con el teclado o dictada (transcripta y revisada antes de guardarla). */
export type OrigenNota = 'escrita' | 'dictada';

/** Evolución del expediente (nota de sesión). El texto llega ya descifrado. */
export interface Nota {
  id: string;
  texto: string;
  compartida: boolean;
  origen: OrigenNota;
  /** La escribí yo. */
  propia: boolean;
  profesional: { id: string; nombre: string; apellido: string; disciplina: string };
  turno: { id: string; inicio: string; sala: string | null } | null;
  creadaEn: string;
  actualizadaEn: string;
  /** Última vez que cambió el texto (cambiar quién la ve no cuenta). */
  editadaEn: string | null;
}

/** Una sesión mía con el paciente, para vincular la evolución. */
export interface SesionNota {
  id: string;
  /** AAAA-MM-DD y HH:MM, en la zona del centro. */
  fecha: string;
  hora: string;
  inicio: string;
  estadoAsistencia: EstadoTurno;
  sala: { id: string; nombre: string } | null;
  /** Ya tiene una evolución mía. */
  conNota: boolean;
}

export interface SesionesNota {
  /** Hoy en la zona del centro (AAAA-MM-DD). */
  hoy: string;
  turnos: SesionNota[];
}

/** Evolución sin guardar. Vive en el servidor, cifrada, y la ve solo su autor. */
export interface BorradorNota {
  texto: string;
  compartida: boolean;
  origen: OrigenNota;
  turnoId: string | null;
  actualizadoEn: string;
}

// ───────── Dictado ─────────

/**
 * Dónde se pasa la voz a texto: en nuestro servidor (Whisper), en el navegador de
 * quien dicta (Web Speech API, decisiones §19) o en ningún lado.
 */
export type MotorDictado = 'servidor' | 'navegador' | 'apagado';

export interface EstadoDictado {
  /** El servidor recibe grabaciones y las transcribe. */
  disponible: boolean;
  /** Lo elige el servidor (DICTADO_MOTOR); falta en versiones anteriores de la API. */
  motor?: MotorDictado;
  /** Máximo de un tramo, en segundos. */
  maxSegundos: number;
}

/** Clave pública (ECDH P-256) con la que el teléfono cifra cada grabación. */
export interface ClaveDictado {
  version: number;
  clave: JsonWebKey;
}

/** Cómo va un dictado. Sin texto: el texto va directo al borrador del servidor. */
export interface TrabajoDictado {
  id: string;
  estado: 'en_cola' | 'transcribiendo' | 'listo' | 'error';
  duracionSeg: number;
  procesadoSeg: number;
  /** Dictados en la cola antes que este. */
  antes: number;
  /** Palabras que el motor entendió con poca seguridad. */
  dudosas: string[];
  codigo: string | null;
  /** No se entendió nada (silencio o ruido). */
  sinTexto: boolean;
}

// ───────── Cobros y liquidación ─────────

export type MedioPago = 'efectivo' | 'transferencia' | 'tarjeta' | 'otro';
export type EstadoPago = 'pendiente' | 'cobrado' | 'rechazado';
export type EstadoCobro = 'pendiente' | 'parcial' | 'cobrada' | 'rechazada';
export type AvisoPrestacion =
  | 'sin_precio'
  | 'falta_orden'
  | 'orden_vencida'
  | 'falta_token'
  | 'sin_facturar'
  | 'facturada_sin_cobrar'
  | 'rechazada'
  | 'impaga';

export interface Pago {
  id: string;
  monto: number;
  /** AAAA-MM-DD */
  fecha: string;
  medio: MedioPago;
  estado: EstadoPago;
  observaciones: string | null;
}

/** Sesión asistida que se cobra (una por turno presente). */
export interface Prestacion {
  id: string;
  turnoId: string;
  /** Sesión atendida o faltazo cobrado por la regla del profesional. */
  tipo: 'sesion' | 'faltazo';
  /** Faltazo anulado: no se cobra ni se liquida. */
  anulada: { en: string; motivo: string | null } | null;
  fecha: string;
  hora: string;
  paciente: { id: string; nombre: string; apellido: string };
  profesional: ProfesionalResumen;
  /** null: particular. */
  financiador: {
    id: string;
    nombre: string;
    tipo: TipoFinanciador;
    requiereOrden: boolean;
    requiereToken: boolean;
  } | null;
  monto: number;
  montoManual: boolean;
  facturada: boolean;
  /** Mes en que se facturó o presentó ("AAAA-MM"); null si no está facturada. */
  periodoFacturacion: string | null;
  token: string | null;
  /** Fecha que se declara a la obra social. */
  fechaDeclarada: string | null;
  /** Factura electrónica que la incluye. */
  facturaId: string | null;
  orden: { id: string; numero: string | null; fechaEmision: string; vence: string | null } | null;
  cobrado: number;
  saldo: number;
  estadoCobro: EstadoCobro;
  pagos: Pago[];
  avisos: AvisoPrestacion[];
  /** La liquidación del mes está cerrada. */
  cerrada: boolean;
}

export interface DatosPago {
  monto?: number;
  fecha?: string;
  medio: MedioPago;
  estado?: EstadoPago;
  observaciones?: string | null;
}

export interface ResumenCobros {
  mes: string;
  sesiones: number;
  facturado: number;
  cobrado: number;
  porCobrar: number;
  porCobrarSesiones: number;
  /** Lo que los profesionales le deben al centro por alquiler. */
  alquiler: number;
  /** Suma de los saldos de los profesionales (positivo: el centro les paga). */
  saldoProfesionales: number;
  cobradoPorMedio: { medio: MedioPago; monto: number }[];
  cobradoPorDia: { fecha: string; monto: number }[];
  porProfesional: { profesional: ProfesionalResumen; sesiones: number; facturado: number }[];
}

export interface Conciliacion {
  mes: string;
  porProfesional: {
    profesional: ProfesionalResumen;
    presentes: number;
    prestaciones: number;
    facturadas: number;
    cobradas: number;
    facturado: number;
    cobrado: number;
  }[];
  conteo: Partial<Record<AvisoPrestacion | 'sin_prestacion', number>>;
  sinPrestacion: {
    turnoId: string;
    fecha: string;
    hora: string;
    paciente: { id: string; nombre: string; apellido: string };
    profesional: ProfesionalResumen;
  }[];
  diferencias: Prestacion[];
}

/** Cantidad de sesiones y su monto. */
export interface CantidadConciliacion {
  sesiones: number;
  monto: number;
}

/** Una fila de la conciliación: un profesional con una cobertura (null: particular). */
export interface FilaConciliacion {
  profesional: ProfesionalResumen;
  financiador: { id: string; nombre: string; tipo: TipoFinanciador } | null;
  asistidas: CantidadConciliacion;
  /** Presentes sin registrar para cobrar (sin monto). */
  sinRegistrar: number;
  facturadas: CantidadConciliacion & { otroPeriodo: number };
  cobradas: CantidadConciliacion;
  sinFacturar: CantidadConciliacion;
  /** Facturadas sin terminar de cobrar (monto: el saldo). */
  sinCobrar: CantidadConciliacion;
  faltazos: CantidadConciliacion & { cobrado: number };
}

export interface RenglonConciliacion {
  prestacionId: string | null;
  turnoId: string;
  fecha: string;
  hora: string;
  paciente: { id: string; nombre: string; apellido: string };
  profesional: ProfesionalResumen;
  financiador: FilaConciliacion['financiador'];
  monto: number;
  sinRegistrar: boolean;
  periodoFacturacion: string | null;
}

/** GET /conciliacion: asistidas, facturadas y cobradas del mes (módulo conciliacion). */
export interface ConciliacionMes {
  mes: string;
  filas: FilaConciliacion[];
  totales: Omit<FilaConciliacion, 'profesional' | 'financiador'>;
  /** Informativo: lo cobrado con fecha de pago en el mes. */
  cobradoEnElMes: { pagos: number; monto: number; deOtrosMeses: number };
  sinFacturar: RenglonConciliacion[];
  otroPeriodo: RenglonConciliacion[];
}

export type EstadoLiquidacion = 'borrador' | 'cerrada' | 'pagada';

export type TipoComponente =
  'fijo' | 'porcentaje' | 'por_sesion' | 'por_hora' | 'sesiones_equivalentes';

/** Un renglón del cálculo del alquiler del mes. */
export interface ComponenteAlquiler {
  tipo: TipoComponente;
  /** Monto, porcentaje, monto por unidad o N sesiones. */
  valor: number;
  /** Facturado, sesiones, horas de sala o precio de la sesión. */
  base: number | null;
  monto: number;
}

/** Acuerdo de alquiler de un profesional, vigente desde un mes. */
export interface AcuerdoAlquiler {
  id: string;
  /** YYYY-MM */
  vigenteDesde: string;
  montoFijo: number | null;
  porcentaje: number | null;
  montoPorSesion: number | null;
  montoPorHora: number | null;
  sesionesEquivalentes: number | null;
  cobraElCentro: boolean;
  nota: string | null;
  creadoEn: string;
}

export type DatosAcuerdo = Omit<AcuerdoAlquiler, 'id' | 'vigenteDesde' | 'creadoEn'>;

export interface LiquidacionProfesional {
  profesional: ProfesionalResumen;
  sesiones: number;
  /** Faltazos cobrables del mes (incluidos en lo facturado). */
  faltazos: number;
  montoFaltazos: number;
  facturado: number;
  cobrado: number;
  /** Lo que el profesional le debe al centro por su acuerdo de alquiler. */
  alquiler: number;
  componentes: ComponenteAlquiler[];
  /** El centro cobra a los pacientes por el profesional. */
  cobraElCentro: boolean;
  /** Positivo: el centro le paga al profesional. Negativo: el profesional le debe al centro. */
  saldo: number;
  acuerdo: { id: string | null; vigenteDesde: string | null; nota: string | null } | null;
  liquidacion: {
    id: string;
    estado: EstadoLiquidacion;
    cerradaEn: string | null;
    pagadaEn: string | null;
  } | null;
  /** Turnos del mes sin asistencia marcada. */
  sinMarcar: number;
  sinPrestacion: number;
}

/** Orden de autorización de una obra social. */
export type EstadoOrden = 'pedida' | 'autorizada' | 'en_curso' | 'consumida';

export interface Orden {
  id: string;
  pacienteId: string;
  financiador: { id: string; nombre: string };
  profesional?: ProfesionalResumen | null;
  /** null: pedida, todavía sin número de autorización. */
  numero: string | null;
  estado?: EstadoOrden;
  fechaEmision: string;
  vence: string | null;
  sesiones: number;
  usadas: number;
  disponibles: number;
  fechasUsadas: string[];
  vigente: boolean;
  observaciones: string | null;
}

export interface DatosOrden {
  pacienteId: string;
  financiadorId: string;
  /** Vacío: la orden queda pedida. */
  numero?: string | null;
  profesionalId?: string | null;
  fechaEmision: string;
  vence?: string | null;
  /** Sin dato: las que trae la orden de esa obra social. */
  sesiones?: number;
  observaciones?: string | null;
}

/** Valor de la sesión desde una fecha. */
export interface Precio {
  id: string;
  /** null: particular. */
  financiador: { id: string; nombre: string } | null;
  pacienteId: string | null;
  monto: number;
  vigenteDesde: string;
  vigente: boolean;
  futuro: boolean;
}

// ───────── Plataforma (superadmin) ─────────

export interface Plan {
  id: string;
  codigo: string;
  nombre: string;
  precioMensual: number;
  activo: boolean;
  modulos: Modulo[];
  /** Límites del plan; null = sin límite. */
  maxProfesionales: number | null;
  maxSalas: number | null;
  maxUsuarios: number | null;
  /** Centros que lo usan. */
  centros: number;
}

export interface CentroPlataforma {
  id: string;
  nombre: string;
  slug: string;
  activo: boolean;
  creadoEn: string;
  plan: { codigo: string; nombre: string };
  _count: { miembros: number };
}

// ───────── Facturación ARCA ─────────

export type ModoArca = 'simulado' | 'homologacion' | 'produccion';
/** Certificado propio del emisor, o delegación en el CUIT de la plataforma. */
export type ConexionArca = 'certificado_propio' | 'delegacion';
export type ModoArcaReal = Exclude<ModoArca, 'simulado'>;

/** A quién delegar en ARCA, por ambiente (nada secreto). */
export interface PlataformaArcaPublica {
  cuit: string | null;
  alias: string | null;
  /** La plataforma tiene su certificado cargado y vigente. */
  listo: boolean;
}

/** Certificado de la plataforma en un ambiente (superadmin). */
export interface ProveedorArca {
  modo: ModoArcaReal;
  cuit: string | null;
  alias: string | null;
  tieneClave: boolean;
  tieneCertificado: boolean;
  certificadoVence: string | null;
}

/** Emisor que eligió facturar por delegación (superadmin). */
export interface DelegacionArca {
  centroId: string;
  centro: string;
  configId: string;
  /** null: el centro; si no, "Apellido, Nombre" del profesional. */
  emisor: string | null;
  cuit: string | null;
  razonSocial: string | null;
  modo: ModoArca;
  aprobada: boolean;
}

export interface ConfigFiscal {
  /** null: datos del centro. */
  profesionalId: string | null;
  /** El centro eligió que cada profesional facture con su propio CUIT. */
  facturaCadaProfesional: boolean;
  cuit: string | null;
  razonSocial: string | null;
  domicilio: string | null;
  inicioActividades: string | null;
  ptoVta: number;
  modo: ModoArca;
  textoItem: string;
  tieneClave: boolean;
  tieneCertificado: boolean;
  certificadoVence: string | null;
  conexion: ConexionArca;
  /** El superadmin aprobó la delegación para el CUIT cargado. */
  delegacionAprobada: boolean;
  plataforma: Record<ModoArcaReal, PlataformaArcaPublica>;
}

// ───────── Reportes ─────────

interface ConteoTurnos {
  turnos: number;
  presentes: number;
  ausentesConAviso: number;
  ausentesSinAviso: number;
  cancelados: number;
  pendientes: number;
  /** % de presentes sobre los turnos que tenían que ocurrir; null sin datos. */
  asistencia: number | null;
}

export interface Reporte {
  desde: string;
  hasta: string;
  /** Es el reporte de un profesional: solo lo suyo. */
  soloProfesional: boolean;
  total: ConteoTurnos & {
    facturado: number;
    cobrado: number;
    pacientes: number;
    /** null para un profesional. */
    pacientesNuevos: number | null;
  };
  meses: (ConteoTurnos & { mes: string; pacientes: number; facturado: number; cobrado: number })[];
  porProfesional: (ConteoTurnos & {
    profesional: ProfesionalResumen;
    facturado: number;
    cobrado: number;
  })[];
  porCobertura: {
    financiador: { id: string; nombre: string } | null;
    sesiones: number;
    facturado: number;
  }[];
}

/** Profesional y el estado de sus datos fiscales (si factura cada uno). */
export interface EmisorProfesional {
  profesional: ProfesionalResumen;
  cuit: string | null;
  modo: ModoArca;
  tieneCertificado: boolean;
}

export interface PendienteFactura {
  paciente: { id: string; nombre: string; apellido: string; dni: string | null };
  sesiones: number;
  /** Faltazos cobrados sin facturar (se suman solo si se pide). */
  faltazos: number;
  totalFaltazos: number;
  prestacionIds: string[];
  items: { cantidad: number; precio: number }[];
  itemsFaltazos: { cantidad: number; precio: number }[];
  total: number;
  impagas: number;
  sinDni: boolean;
}

export interface Factura {
  id: string;
  paciente: { id: string; nombre: string; apellido: string; telefono: string | null };
  /** Emisor, si factura cada profesional. */
  profesional: { id: string; nombre: string; apellido: string } | null;
  numero: number | null;
  ptoVta: number;
  fecha: string;
  total: number;
  sesiones: number;
  cae: string | null;
  caeVence: string | null;
  modo: ModoArca;
  estado: 'emitida' | 'rechazada';
  error: string | null;
  enviada: boolean;
}

// ───────── Presentación a obras sociales ─────────

export interface SesionPresentacion {
  prestacionId: string;
  fecha: string;
  fechaDeclarada: string | null;
  fechaSugerida: string | null;
  aviso: string | null;
  orden: { id: string; numero: string | null } | null;
  token: string | null;
  presentada: boolean;
}

export interface Presentacion {
  mes: string;
  financiador: {
    id: string;
    nombre: string;
    codigoPrestacion: string | null;
    requiereOrden: boolean;
    requiereToken: boolean;
    maxSesionesSemana: number | null;
  };
  resumen: { sesiones: number; conOrden: number; conToken: number; presentadas: number };
  pacientes: {
    paciente: {
      id: string;
      nombre: string;
      apellido: string;
      dni: string | null;
      nroAfiliado: string | null;
    };
    sesiones: SesionPresentacion[];
  }[];
}

export interface ResultadoToken {
  token: string;
  pacienteId: string | null;
  paciente: string | null;
  por: 'manual' | 'afiliado' | 'dni' | null;
  prestacionId: string | null;
  fecha: string | null;
  estado: 'ok' | 'duplicado' | 'sin_paciente' | 'sin_sesion' | 'invalido';
}

// ───────── Mi jornada ─────────

/** Cobertura de un renglón de Mi jornada. */
export interface CoberturaJornada {
  /** De la sesión (registrada para cobrar) o, si todavía no hay, del paciente. */
  origen: 'sesion' | 'paciente';
  financiador: { id: string; nombre: string; tipo: TipoFinanciador } | null;
  /** Sin cobertura en un centro que no atiende particulares. */
  faltante: boolean;
  prestacionId: string | null;
  editable: boolean;
  motivo: string | null;
}

export interface RenglonJornada {
  id: string;
  /** AAAA-MM-DD */
  fecha: string;
  hora: string;
  horaFin: string;
  inicio: string;
  estado: EstadoTurno;
  paciente: { id: string; nombre: string; apellido: string };
  profesional: ProfesionalResumen;
  sala: { id: string; nombre: string } | null;
  cobertura: CoberturaJornada;
  /** null si el plan no incluye notas. */
  nota: { tiene: boolean; puedeEscribir: boolean } | null;
}

export interface PendienteJornada {
  turnoId: string;
  fecha: string;
  hora: string;
  paciente: { id: string; nombre: string; apellido: string };
  profesional: { id: string; apellido: string };
}

export interface Jornada {
  fecha: string;
  atiendeParticulares: boolean;
  turnos: RenglonJornada[];
  pendientes: {
    sinAsistencia: PendienteJornada[];
    sinNota: PendienteJornada[];
    total: number;
  };
}

/** Opciones de cómo trabaja el centro (las cambia el admin). */
export interface OpcionesCentro {
  atiendeParticulares: boolean;
  /** Se resaltan al leer y revisar las evoluciones. */
  palabrasDestacadas: string[];
}

/** Carga sesión por sesión en el sistema de una obra social (OSEP la primera). */
export type EstadoCarga = 'pendiente' | 'cargada' | 'rechazada';
export type EstadoPlazo = 'futuro' | 'abierto' | 'cierra_pronto' | 'ultimos_dias' | 'vencido';

export interface PlazoCarga {
  limite: string | null;
  estado: EstadoPlazo;
  diasRestantes: number | null;
}

export interface AvisoCarga {
  /** bloquea: no se puede cargar así; aviso: se puede, pero conviene mirarlo. */
  nivel: 'bloquea' | 'aviso';
  texto: string;
}

/** Reglas de carga de una obra social (sin lo de pagos ni las observaciones). */
export type ReglasCarga = Omit<
  Financiador,
  'observaciones' | 'pagaPor' | 'descuentoPago' | 'diasEsperaPago'
>;

export interface ObraSocialTablero extends ReglasCarga {
  sesiones: { pendientes: number; cargadas: number; rechazadas: number };
  plazo: PlazoCarga;
}

export interface SesionCarga {
  prestacionId: string;
  fechaReal: string;
  /** Fecha a declarar (la declarada o, si no hay, la real). */
  fecha: string;
  paciente: {
    id: string;
    nombre: string;
    apellido: string;
    dni: string | null;
    nroAfiliado: string | null;
    edad: number | null;
  };
  profesional: ProfesionalResumen;
  orden: {
    id: string;
    numero: string | null;
    partes: string[];
    fechaEmision: string | null;
    sesiones: number;
    posicion: number | null;
    /** Foto de la orden (id), si se subió. */
    foto: string | null;
  } | null;
  token: string | null;
  /** Cuándo se generó el token, según su captura (ISO). null: no se sabe. */
  tokenCapturadoEn: string | null;
  /** Captura del token (id), si se subió. */
  captura: string | null;
  sinToken: boolean;
  estadoCarga: EstadoCarga;
  cargadaEn: string | null;
  motivoRechazo: string | null;
  avisos: AvisoCarga[];
}

/** Paciente encontrado por el n.º de afiliado o el DNI leídos en una credencial. */
export interface PacienteIdentificado {
  id: string;
  nombre: string;
  apellido: string;
  dni: string | null;
  nroAfiliado: string | null;
  /** AAAA-MM-DD */
  fechaNacimiento: string | null;
  financiadorId: string | null;
  activo: boolean;
}

/** Token de una captura guardado con el paciente hasta que tenga sesión. */
export interface TokenGuardado {
  id: string;
  token: string;
  /** Cuándo se generó, según la captura (ISO). null: no se sabe. */
  capturadoEn: string | null;
  creadoEn: string;
  /** Id de la captura, si se subió. */
  captura: string | null;
  paciente: PacienteIdentificado;
}

export interface CargaObraSocial {
  mes: string;
  financiador: ReglasCarga;
  plazo: PlazoCarga;
  resumen: {
    sesiones: number;
    listas: number;
    conFaltantes: number;
    cargadas: number;
    rechazadas: number;
  };
  sesiones: SesionCarga[];
}

export interface PedidoMes {
  paciente: {
    id: string;
    nombre: string;
    apellido: string;
    dni: string | null;
    nroAfiliado: string | null;
  };
  profesionales: { id: string; nombre: string; apellido: string }[];
  turnos: number;
  orden: {
    id: string;
    numero: string | null;
    fechaEmision: string | null;
    sesiones: number;
    usadas: number;
    /** Foto de la orden (id), si se subió. */
    foto: string | null;
  } | null;
  /** pedir: no tiene orden; esperando: pedida sin número; agotada: usó todas. */
  estado: 'pedir' | 'esperando' | 'agotada' | 'lista';
}

/** Foto de una orden o captura de token recién subida. */
export interface FotoCargaSubida {
  id: string;
  tipo: 'orden' | 'token';
  ordenId?: string;
  prestacionId?: string;
  mime: string;
  tamano: number;
}

export interface ResumenProfesionalCarga {
  profesional: ProfesionalResumen;
  ordenes: number;
  sesiones: number;
  cargadas: number;
  pendientes: number;
  conFaltantes: number;
  rechazadas: number;
}

/** Cómo está lo cobrado de un mes contra lo que se esperaba. */
export type EstadoCruce =
  'sin_presentar' | 'esperando' | 'atrasado' | 'pagado' | 'pagado_de_menos' | 'pagado_de_mas';

export interface FilaCruce {
  atendidas: number;
  presentadas: number;
  rechazadas: number;
  sinPresentar: number;
  /** Presentadas sin valor cargado (cuentan $0 en lo esperado). */
  sinValor: number;
  esperado: number;
  netoEsperado: number;
  pagadoBruto: number;
  descuentos: number;
  pagadoNeto: number;
  /** Positivo: falta que paguen; negativo: pagaron de más. null: sin pagos. */
  diferencia: number | null;
  cobradoSesiones: number;
  /** null: la fila no tiene estado propio (hubo un pago al centro por todos). */
  estado: EstadoCruce | null;
}

export type ProfesionalCruce = Pick<Profesional, 'id' | 'nombre' | 'apellido'>;

export interface PagoObraSocial {
  id: string;
  profesional: ProfesionalCruce | null;
  fecha: string;
  montoBruto: number;
  descuentos: number;
  neto: number;
  sesiones: number | null;
  referencia: string | null;
  observaciones: string | null;
  sesionesCobradas: number;
}

export interface PeriodoCruce {
  mes: string;
  /** Fecha en que suele llegar el pago (null: sin plazo cargado). */
  esperadoPara: string | null;
  total: FilaCruce;
  profesionales: (FilaCruce & { profesional: ProfesionalCruce })[];
  pagos: PagoObraSocial[];
}

export interface CruceObraSocial {
  financiador: {
    id: string;
    nombre: string;
    pagaPor: string | null;
    descuentoPago: number | null;
    diasEsperaPago: number | null;
  };
  desde: string;
  hasta: string;
  hoy: string;
  periodos: PeriodoCruce[];
}

export interface DatosPagoObraSocial {
  mes: string;
  profesionalId: string | null;
  fecha: string;
  montoBruto: number;
  descuentos?: number;
  sesiones?: number | null;
  referencia?: string | null;
  observaciones?: string | null;
  darPorCobradas: boolean;
}

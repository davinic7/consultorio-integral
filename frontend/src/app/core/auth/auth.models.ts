export type Rol = 'admin' | 'recepcion' | 'profesional';

/** Módulos que un plan puede habilitar. */
export type Modulo =
  | 'agenda'
  | 'asistencia'
  | 'pacientes'
  | 'cobros'
  | 'liquidacion'
  | 'reportes'
  | 'obras_sociales'
  | 'facturacion_arca'
  | 'notas'
  | 'salas'
  | 'dictado'
  | 'arca_por_profesional';

export interface HorarioAgenda {
  horaInicio: number;
  horaFin: number;
}

export interface CentroResumen {
  id: string;
  nombre: string;
  slug: string;
  /** Zona horaria IANA del centro (ej. America/Argentina/Catamarca). */
  zonaHoraria?: string;
  /** Horario visible de la agenda (horas enteras; solo el centro de la sesión). */
  agenda?: HorarioAgenda;
  /** Hasta qué día está pago el servicio o dura la prueba (null: sin vencimiento). */
  pagoHasta?: string | null;
  /** Venció el pago o la prueba: el centro está en solo lectura. */
  vencido?: boolean;
  /** Plan del centro (solo el centro de la sesión). */
  plan?: { codigo: string; nombre: string };
  /** Módulos que habilita el plan (solo el centro de la sesión). */
  modulos?: Modulo[];
}

export interface CentroDeUsuario extends CentroResumen {
  rol: Rol;
}

export interface UsuarioResumen {
  id: string;
  email: string;
  nombre: string;
  esSuperadmin: boolean;
}

/** Datos de la sesión que la app muestra (sin tokens). */
export interface DatosSesion {
  usuario: UsuarioResumen;
  centro: CentroResumen | null;
  rol: Rol | null;
  /** Tiene ficha de profesional en el centro (atiende pacientes y escribe notas). */
  atiende?: boolean;
  centros: CentroDeUsuario[];
}

/** Respuesta de login, refresh y cambio de centro. */
export interface RespuestaSesion extends DatosSesion {
  accessToken: string;
  accessTokenExpiraEn: string;
  /** Solo para la app móvil: la web lo recibe en una cookie httpOnly. */
  refreshToken?: string;
}

/** Alta pública de un centro (o consultorio de quien trabaja solo). */
export interface DatosRegistro {
  centro: string;
  plan: string;
  admin: { nombre: string; email: string; password: string };
  atiende?: { nombre: string; apellido: string; disciplina: string; matricula?: string };
}

/** Plan que se puede elegir al registrarse. */
export interface PlanRegistro {
  codigo: string;
  nombre: string;
  precioMensual: number;
  maxProfesionales: number | null;
  maxSalas: number | null;
  maxUsuarios: number | null;
  modulos: Modulo[];
}

export interface OfertaRegistro {
  abierto: boolean;
  diasPrueba: number;
  planes: PlanRegistro[];
}

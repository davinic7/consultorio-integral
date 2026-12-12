import { HttpClient, HttpErrorResponse, HttpEventType, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { filter, firstValueFrom, map, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { Modulo } from '../auth/auth.models';
import type {
  CargaObraSocial,
  ConvenioLugar,
  CuentaLugar,
  DatosConvenio,
  CruceObraSocial,
  DatosPagoObraSocial,
  EstadoCarga,
  FotoCargaSubida,
  ObraSocialTablero,
  PacienteIdentificado,
  TokenGuardado,
  PedidoMes,
  ResumenProfesionalCarga,
  Aviso,
  EstadoAvisosCelular,
  PreferenciasAvisos,
  Jornada,
  OpcionesCentro,
  ConfigFiscal,
  DelegacionArca,
  ModoArcaReal,
  ProveedorArca,
  EmisorProfesional,
  Factura,
  PendienteFactura,
  Reporte,
  Presentacion,
  ResultadoToken,
  CentroPlataforma,
  Plan,
  Conciliacion,
  ConciliacionMes,
  DatosOrden,
  DatosPago,
  LiquidacionProfesional,
  AcuerdoAlquiler,
  DatosAcuerdo,
  ReglaFaltazo,
  MedioPago,
  Orden,
  Precio,
  Prestacion,
  ResumenCobros,
  CambioAsistencia,
  DatosFinanciador,
  Financiador,
  EstadoMarcable,
  HistorialAsistencia,
  BorradorNota,
  ClaveDictado,
  EstadoDictado,
  TrabajoDictado,
  Nota,
  OrigenNota,
  SesionesNota,
  Planilla,
  DatosPaciente,
  DatosRecurrencia,
  DatosTurno,
  DatosMiembro,
  Miembro,
  Ocupacion,
  Pagina,
  Paciente,
  PacienteFicha,
  Profesional,
  ResultadoRecurrencia,
  Sala,
  HorarioAtencion,
  DatosHorario,
  Turno,
} from './modelos';

const API = environment.apiUrl;

@Injectable({ providedIn: 'root' })
export class UsuariosApi {
  private readonly http = inject(HttpClient);

  /** Personas del centro (solo admin). */
  listar() {
    return firstValueFrom(this.http.get<Miembro[]>(`${API}/usuarios`));
  }
  /** Suma una persona al centro; la contraseña solo hace falta si el email no tiene cuenta. */
  crear(datos: DatosMiembro) {
    return firstValueFrom(this.http.post<Miembro>(`${API}/usuarios`, datos));
  }
  actualizar(id: string, datos: Partial<Pick<Miembro, 'rol' | 'activo'>>) {
    return firstValueFrom(this.http.patch<Miembro>(`${API}/usuarios/${id}`, datos));
  }
}

/** Arma HttpParams salteando valores vacíos. */
function params(valores: Record<string, string | number | boolean | undefined>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(valores)) {
    if (v !== undefined && v !== '') p = p.set(k, String(v));
  }
  return p;
}

@Injectable({ providedIn: 'root' })
export class SalasApi {
  private readonly http = inject(HttpClient);

  listar(incluirInactivas = false) {
    return firstValueFrom(
      this.http.get<Sala[]>(`${API}/salas`, { params: params({ incluirInactivas }) }),
    );
  }
  crear(datos: Partial<Pick<Sala, 'nombre' | 'descripcion' | 'direccion' | 'tipo' | 'enlace'>>) {
    return firstValueFrom(this.http.post<Sala>(`${API}/salas`, datos));
  }
  actualizar(id: string, datos: Partial<Sala>) {
    return firstValueFrom(this.http.patch<Sala>(`${API}/salas/${id}`, datos));
  }
}

/** Convenios con los lugares y lo que le toca a cada uno (Talita Note). */
@Injectable({ providedIn: 'root' })
export class LugaresApi {
  private readonly http = inject(HttpClient);

  cuentas(fecha?: string) {
    return firstValueFrom(
      this.http.get<CuentaLugar[]>(`${API}/lugares/cuentas`, { params: params({ fecha }) }),
    );
  }
  convenios(salaId: string) {
    return firstValueFrom(this.http.get<ConvenioLugar[]>(`${API}/lugares/${salaId}/convenios`));
  }
  guardarConvenio(salaId: string, desde: string, datos: DatosConvenio) {
    return firstValueFrom(
      this.http.put<ConvenioLugar>(`${API}/lugares/${salaId}/convenios/${desde}`, datos),
    );
  }
  borrarConvenio(salaId: string, desde: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/lugares/${salaId}/convenios/${desde}`));
  }
  marcarPagado(salaId: string, datos: { desde: string; hasta: string; monto: number }) {
    return firstValueFrom(this.http.post<unknown>(`${API}/lugares/${salaId}/pagos`, datos));
  }
  desmarcarPago(id: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/lugares/pagos/${id}`));
  }
}

@Injectable({ providedIn: 'root' })
export class HorariosApi {
  private readonly http = inject(HttpClient);

  listar(profesionalId?: string) {
    return firstValueFrom(
      this.http.get<HorarioAtencion[]>(`${API}/horarios`, { params: params({ profesionalId }) }),
    );
  }
  crear(datos: DatosHorario) {
    return firstValueFrom(this.http.post<HorarioAtencion>(`${API}/horarios`, datos));
  }
  borrar(id: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/horarios/${id}`));
  }
}

@Injectable({ providedIn: 'root' })
export class ProfesionalesApi {
  private readonly http = inject(HttpClient);

  listar(incluirInactivos = false) {
    return firstValueFrom(
      this.http.get<Profesional[]>(`${API}/profesionales`, {
        params: params({ incluirInactivos }),
      }),
    );
  }
  /** Con cuenta, le crea la suya (o suma la que ya tiene) y la vincula en un paso. */
  crear(datos: Partial<Profesional> & { cuenta?: { email: string; password?: string } }) {
    return firstValueFrom(this.http.post<Profesional>(`${API}/profesionales`, datos));
  }
  actualizar(id: string, datos: Partial<Profesional>) {
    return firstValueFrom(this.http.patch<Profesional>(`${API}/profesionales/${id}`, datos));
  }
}

@Injectable({ providedIn: 'root' })
export class FinanciadoresApi {
  private readonly http = inject(HttpClient);

  listar(incluirInactivos = false) {
    return firstValueFrom(
      this.http.get<Financiador[]>(`${API}/financiadores`, {
        params: params({ incluirInactivos }),
      }),
    );
  }
  crear(datos: DatosFinanciador) {
    return firstValueFrom(this.http.post<Financiador>(`${API}/financiadores`, datos));
  }
  actualizar(id: string, datos: DatosFinanciador) {
    return firstValueFrom(this.http.patch<Financiador>(`${API}/financiadores/${id}`, datos));
  }
}

@Injectable({ providedIn: 'root' })
export class PacientesApi {
  private readonly http = inject(HttpClient);

  listar(filtro: {
    q?: string;
    pagina?: number;
    porPagina?: number;
    incluirInactivos?: boolean;
    /** Un lugar, o "sin" para los que no tienen lugar. */
    lugarId?: string;
  }) {
    return firstValueFrom(
      this.http.get<Pagina<Paciente>>(`${API}/pacientes`, { params: params(filtro) }),
    );
  }
  obtener(id: string) {
    return firstValueFrom(this.http.get<PacienteFicha>(`${API}/pacientes/${id}`));
  }
  /** Detalle del CUD (cifrado en el servidor). Solo admin y profesionales asignados. */
  guardarDetalleCud(id: string, detalle: string | null) {
    return firstValueFrom(
      this.http.put<{ cudDetalle: string | null }>(`${API}/pacientes/${id}/cud-detalle`, {
        detalle,
      }),
    );
  }
  crear(datos: DatosPaciente) {
    return firstValueFrom(this.http.post<Paciente>(`${API}/pacientes`, datos));
  }
  actualizar(id: string, datos: DatosPaciente) {
    return firstValueFrom(this.http.patch<Paciente>(`${API}/pacientes/${id}`, datos));
  }
  asignarProfesionales(id: string, profesionalIds: string[]) {
    return firstValueFrom(
      this.http.put<void>(`${API}/pacientes/${id}/profesionales`, { profesionalIds }),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class TurnosApi {
  private readonly http = inject(HttpClient);

  listar(filtro: {
    desde: string;
    hasta: string;
    profesionalId?: string;
    salaId?: string;
    pacienteId?: string;
  }) {
    return firstValueFrom(this.http.get<Turno[]>(`${API}/turnos`, { params: params(filtro) }));
  }
  ocupacion(desde: string, hasta: string) {
    return firstValueFrom(
      this.http.get<Ocupacion[]>(`${API}/turnos/ocupacion`, { params: params({ desde, hasta }) }),
    );
  }
  crear(datos: DatosTurno) {
    return firstValueFrom(this.http.post<Turno>(`${API}/turnos`, datos));
  }
  mover(id: string, datos: Partial<DatosTurno>) {
    return firstValueFrom(this.http.patch<Turno>(`${API}/turnos/${id}`, datos));
  }
  cancelar(id: string, motivo?: string) {
    return firstValueFrom(
      this.http.post<Turno>(`${API}/turnos/${id}/cancelar`, { motivo: motivo || undefined }),
    );
  }
  /** `avisoTarde`: ausente con aviso que llegó tarde (cuenta como faltazo si la regla está activa). */
  marcarAsistencia(id: string, estado: EstadoMarcable, avisoTarde?: boolean) {
    return firstValueFrom(
      this.http.post<Turno>(`${API}/turnos/${id}/asistencia`, { estado, avisoTarde }),
    );
  }
  cambiosAsistencia(id: string) {
    return firstValueFrom(
      this.http.get<CambioAsistencia[]>(`${API}/turnos/${id}/asistencia/cambios`),
    );
  }
  crearRecurrencia(datos: DatosRecurrencia) {
    return firstValueFrom(this.http.post<ResultadoRecurrencia>(`${API}/recurrencias`, datos));
  }
  finalizarRecurrencia(id: string, desde: string) {
    return firstValueFrom(
      this.http.post<{ cancelados: number }>(`${API}/recurrencias/${id}/finalizar`, { desde }),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class AsistenciaApi {
  private readonly http = inject(HttpClient);

  historial(pacienteId: string, desde?: string, hasta?: string) {
    return firstValueFrom(
      this.http.get<HistorialAsistencia>(`${API}/pacientes/${pacienteId}/asistencia`, {
        params: params({ desde, hasta }),
      }),
    );
  }
  planilla(pacienteId: string, mes: string, profesionalId?: string) {
    return firstValueFrom(
      this.http.get<Planilla>(`${API}/pacientes/${pacienteId}/planilla`, {
        params: params({ mes, profesionalId }),
      }),
    );
  }
}

/**
 * Dictado (solo quien escribe notas, con los módulos notas y dictado). La grabación
 * viaja cifrada con la clave pública de la persona; el texto queda en el borrador.
 */
@Injectable({ providedIn: 'root' })
export class DictadoApi {
  private readonly http = inject(HttpClient);

  estado() {
    return firstValueFrom(this.http.get<EstadoDictado>(`${API}/dictados/estado`));
  }
  clave() {
    return firstValueFrom(this.http.get<ClaveDictado>(`${API}/dictados/clave`));
  }
  /**
   * Sube la grabación cifrada; `alAvanzar` recibe de 0 a 1 lo subido. Va por
   * XMLHttpRequest (ver `BackendConAvance`), porque fetch no informa el avance.
   */
  subir(
    pacienteId: string,
    paquete: Uint8Array<ArrayBuffer>,
    turnoId: string | null,
    alAvanzar: (fraccion: number) => void = () => undefined,
  ) {
    return firstValueFrom(
      this.http
        .post<TrabajoDictado>(`${API}/pacientes/${pacienteId}/dictados`, paquete.buffer, {
          params: params({ turnoId: turnoId ?? undefined }),
          headers: { 'Content-Type': 'application/octet-stream' },
          reportUploadProgress: true,
          observe: 'events',
        })
        .pipe(
          tap((e) => {
            if (e.type === HttpEventType.UploadProgress && e.total) alAvanzar(e.loaded / e.total);
          }),
          filter((e) => e.type === HttpEventType.Response),
          map((e) => e.body as TrabajoDictado),
        ),
    );
  }
  consultar(id: string) {
    return firstValueFrom(this.http.get<TrabajoDictado>(`${API}/dictados/${id}`));
  }
  descartar(id: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/dictados/${id}`));
  }
}

/** Datos de una evolución nueva o de un borrador. */
export interface DatosEvolucion {
  texto: string;
  compartida: boolean;
  turnoId?: string | null;
  origen?: OrigenNota;
}

/** Evoluciones del expediente (solo quien escribe notas: profesional o admin que atiende). */
@Injectable({ providedIn: 'root' })
export class NotasApi {
  private readonly http = inject(HttpClient);

  listar(pacienteId: string) {
    return firstValueFrom(this.http.get<Nota[]>(`${API}/pacientes/${pacienteId}/notas`));
  }
  crear(pacienteId: string, datos: DatosEvolucion) {
    return firstValueFrom(this.http.post<Nota>(`${API}/pacientes/${pacienteId}/notas`, datos));
  }
  editar(id: string, datos: { texto?: string; compartida?: boolean }) {
    return firstValueFrom(this.http.patch<Nota>(`${API}/notas/${id}`, datos));
  }
  /** Mi nota de una sesión (Mi jornada), o null si todavía no la escribí. */
  deTurno(turnoId: string) {
    return firstValueFrom(
      this.http.get<{ pacienteId: string; nota: Nota | null }>(`${API}/notas/turno/${turnoId}`),
    );
  }
  /** Mis sesiones recientes con el paciente, para vincular la evolución. */
  sesiones(pacienteId: string) {
    return firstValueFrom(
      this.http.get<SesionesNota>(`${API}/pacientes/${pacienteId}/notas/sesiones`),
    );
  }
  borrador(pacienteId: string) {
    return firstValueFrom(
      this.http.get<{ borrador: BorradorNota | null }>(
        `${API}/pacientes/${pacienteId}/notas/borrador`,
      ),
    );
  }
  guardarBorrador(pacienteId: string, datos: DatosEvolucion) {
    return firstValueFrom(
      this.http.put<{ borrador: BorradorNota }>(
        `${API}/pacientes/${pacienteId}/notas/borrador`,
        datos,
      ),
    );
  }
  descartarBorrador(pacienteId: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/pacientes/${pacienteId}/notas/borrador`));
  }
}

@Injectable({ providedIn: 'root' })
export class AvisosApi {
  private readonly http = inject(HttpClient);

  listar() {
    return firstValueFrom(this.http.get<{ items: Aviso[]; noLeidos: number }>(`${API}/avisos`));
  }
  noLeidos() {
    return firstValueFrom(this.http.get<{ noLeidos: number }>(`${API}/avisos/no-leidos`));
  }
  marcarLeido(id: string) {
    return firstValueFrom(this.http.post<void>(`${API}/avisos/${id}/leido`, {}));
  }
  marcarTodos() {
    return firstValueFrom(this.http.post<{ marcados: number }>(`${API}/avisos/leer-todos`, {}));
  }
}

/** Avisos al celular (Web Push) de la persona logueada. */
@Injectable({ providedIn: 'root' })
export class NotificacionesApi {
  private readonly http = inject(HttpClient);

  estado() {
    return firstValueFrom(this.http.get<EstadoAvisosCelular>(`${API}/notificaciones`));
  }
  suscribir(suscripcion: PushSubscriptionJSON) {
    return firstValueFrom(
      this.http.post<{ id: string }>(`${API}/notificaciones/suscripciones`, {
        endpoint: suscripcion.endpoint,
        keys: { p256dh: suscripcion.keys?.['p256dh'], auth: suscripcion.keys?.['auth'] },
      }),
    );
  }
  baja(endpoint: string) {
    return firstValueFrom(
      this.http.post<void>(`${API}/notificaciones/suscripciones/baja`, { endpoint }),
    );
  }
  quitarEquipo(id: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/notificaciones/suscripciones/${id}`));
  }
  preferencias() {
    return firstValueFrom(
      this.http.get<PreferenciasAvisos & { atiende: boolean }>(
        `${API}/notificaciones/preferencias`,
      ),
    );
  }
  guardarPreferencias(p: PreferenciasAvisos) {
    return firstValueFrom(
      this.http.put<PreferenciasAvisos & { atiende: boolean }>(
        `${API}/notificaciones/preferencias`,
        p,
      ),
    );
  }
  prueba() {
    return firstValueFrom(this.http.post<{ enviados: number }>(`${API}/notificaciones/prueba`, {}));
  }
}

/** Prestaciones, pagos, resumen y conciliación del mes. */
@Injectable({ providedIn: 'root' })
export class CobrosApi {
  private readonly http = inject(HttpClient);

  prestaciones(filtro: {
    mes?: string;
    pacienteId?: string;
    profesionalId?: string;
    financiadorId?: string;
    estado?: 'por_cobrar' | 'cobrada';
  }) {
    return firstValueFrom(
      this.http.get<Prestacion[]>(`${API}/prestaciones`, { params: params(filtro) }),
    );
  }
  actualizar(
    id: string,
    datos: Partial<{
      monto: number | null;
      financiadorId: string | null;
      ordenId: string | null;
      token: string | null;
      facturada: boolean;
      /** "AAAA-MM": se pide al marcarla facturada. */
      periodoFacturacion: string;
      fechaDeclarada: string | null;
    }>,
  ) {
    return firstValueFrom(this.http.patch<Prestacion>(`${API}/prestaciones/${id}`, datos));
  }
  /** Marca facturadas en un período ("AAAA-MM"), o las desmarca con null. */
  facturar(ids: string[], periodo: string | null) {
    const cuerpo = periodo ? { ids, facturada: true, periodo } : { ids, facturada: false };
    return firstValueFrom(
      this.http.post<{ actualizadas: number }>(`${API}/prestaciones/facturar`, cuerpo),
    );
  }
  /** Asistidas, facturadas y cobradas del mes (módulo conciliacion). */
  conciliacionMes(mes: string, filtro: { profesionalId?: string; financiadorId?: string } = {}) {
    return firstValueFrom(
      this.http.get<ConciliacionMes>(`${API}/conciliacion`, {
        params: params({ mes, ...filtro }),
      }),
    );
  }
  generarFaltantes(mes: string) {
    return firstValueFrom(
      this.http.post<{ creadas: number; omitidas: number }>(`${API}/prestaciones/generar`, { mes }),
    );
  }
  /** Anula un faltazo con motivo. */
  anular(prestacionId: string, motivo: string) {
    return firstValueFrom(
      this.http.post<Prestacion>(`${API}/prestaciones/${prestacionId}/anular`, { motivo }),
    );
  }
  pagar(prestacionId: string, datos: DatosPago) {
    return firstValueFrom(
      this.http.post<Prestacion>(`${API}/prestaciones/${prestacionId}/pagos`, datos),
    );
  }
  pagarLote(prestacionIds: string[], medio: MedioPago, fecha?: string) {
    return firstValueFrom(
      this.http.post<{ pagos: number; total: number; sinSaldo: number }>(`${API}/pagos/lote`, {
        prestacionIds,
        medio,
        fecha,
      }),
    );
  }
  actualizarPago(id: string, datos: Partial<DatosPago>) {
    return firstValueFrom(this.http.patch<Prestacion>(`${API}/pagos/${id}`, datos));
  }
  borrarPago(id: string) {
    return firstValueFrom(this.http.delete<Prestacion>(`${API}/pagos/${id}`));
  }
  resumen(mes: string) {
    return firstValueFrom(
      this.http.get<ResumenCobros>(`${API}/cobros/resumen`, { params: params({ mes }) }),
    );
  }
  conciliacion(mes: string) {
    return firstValueFrom(
      this.http.get<Conciliacion>(`${API}/cobros/conciliacion`, { params: params({ mes }) }),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class LiquidacionesApi {
  private readonly http = inject(HttpClient);

  listar(mes: string) {
    return firstValueFrom(
      this.http.get<LiquidacionProfesional[]>(`${API}/liquidaciones`, { params: params({ mes }) }),
    );
  }
  generar(profesionalId: string, mes: string) {
    return firstValueFrom(
      this.http.post<LiquidacionProfesional>(`${API}/liquidaciones`, { profesionalId, mes }),
    );
  }
  pagar(id: string) {
    return firstValueFrom(
      this.http.post<LiquidacionProfesional>(`${API}/liquidaciones/${id}/pagar`, {}),
    );
  }
  reabrir(id: string) {
    return firstValueFrom(
      this.http.post<LiquidacionProfesional>(`${API}/liquidaciones/${id}/reabrir`, {}),
    );
  }
}

/** Regla de faltazo de un profesional (la decide él o la administración). */
@Injectable({ providedIn: 'root' })
export class ReglaFaltazoApi {
  private readonly http = inject(HttpClient);

  obtener(profesionalId: string) {
    return firstValueFrom(
      this.http.get<ReglaFaltazo>(`${API}/profesionales/${profesionalId}/faltazo`),
    );
  }
  guardar(profesionalId: string, regla: ReglaFaltazo) {
    return firstValueFrom(
      this.http.put<ReglaFaltazo>(`${API}/profesionales/${profesionalId}/faltazo`, regla),
    );
  }
}

/** Acuerdos de alquiler de un profesional con el centro. */
@Injectable({ providedIn: 'root' })
export class AcuerdosApi {
  private readonly http = inject(HttpClient);

  listar(profesionalId: string) {
    return firstValueFrom(
      this.http.get<AcuerdoAlquiler[]>(`${API}/profesionales/${profesionalId}/acuerdos`),
    );
  }
  /** Carga o reemplaza el acuerdo que rige desde `mes` (YYYY-MM). */
  guardar(profesionalId: string, mes: string, datos: DatosAcuerdo) {
    return firstValueFrom(
      this.http.put<AcuerdoAlquiler>(
        `${API}/profesionales/${profesionalId}/acuerdos/${mes}`,
        datos,
      ),
    );
  }
  borrar(profesionalId: string, mes: string) {
    return firstValueFrom(
      this.http.delete<void>(`${API}/profesionales/${profesionalId}/acuerdos/${mes}`),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class OrdenesApi {
  private readonly http = inject(HttpClient);

  listar(pacienteId: string) {
    return firstValueFrom(
      this.http.get<Orden[]>(`${API}/ordenes`, { params: params({ pacienteId }) }),
    );
  }
  crear(datos: DatosOrden) {
    return firstValueFrom(this.http.post<Orden>(`${API}/ordenes`, datos));
  }
  actualizar(id: string, datos: Partial<Omit<DatosOrden, 'pacienteId' | 'financiadorId'>>) {
    return firstValueFrom(this.http.patch<Orden>(`${API}/ordenes/${id}`, datos));
  }
  borrar(id: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/ordenes/${id}`));
  }
}

@Injectable({ providedIn: 'root' })
export class PreciosApi {
  private readonly http = inject(HttpClient);

  /** Sin paciente: los valores generales de cada cobertura. */
  listar(pacienteId?: string) {
    return firstValueFrom(
      this.http.get<Precio[]>(`${API}/precios`, { params: params({ pacienteId }) }),
    );
  }
  crear(datos: {
    financiadorId: string | null;
    pacienteId?: string | null;
    monto: number;
    vigenteDesde: string;
  }) {
    return firstValueFrom(
      this.http.post<{ id: string; recalculadas: number }>(`${API}/precios`, datos),
    );
  }
  borrar(id: string) {
    return firstValueFrom(this.http.delete<{ recalculadas: number }>(`${API}/precios/${id}`));
  }
}

/** Centros y planes de la plataforma (solo superadmin). */
@Injectable({ providedIn: 'root' })
export class PlataformaApi {
  private readonly http = inject(HttpClient);

  centros() {
    return firstValueFrom(this.http.get<CentroPlataforma[]>(`${API}/centros`));
  }
  crearCentro(datos: {
    nombre: string;
    slug: string;
    plan: string;
    admin: { email: string; nombre: string; password?: string };
    /** El administrador también atiende: se crea su ficha de profesional. */
    atiende?: { nombre: string; apellido: string; disciplina: string; matricula?: string };
  }) {
    return firstValueFrom(this.http.post<{ id: string }>(`${API}/centros`, datos));
  }
  actualizarCentro(id: string, datos: { nombre?: string; plan?: string; activo?: boolean }) {
    return firstValueFrom(this.http.patch<unknown>(`${API}/centros/${id}`, datos));
  }
  planes() {
    return firstValueFrom(this.http.get<Plan[]>(`${API}/planes`));
  }
  crearPlan(datos: {
    codigo: string;
    nombre: string;
    precioMensual: number;
    modulos: Modulo[];
    maxProfesionales?: number | null;
    maxSalas?: number | null;
    maxUsuarios?: number | null;
  }) {
    return firstValueFrom(this.http.post<Plan>(`${API}/planes`, datos));
  }
  actualizarPlan(
    id: string,
    datos: Partial<{
      nombre: string;
      precioMensual: number;
      modulos: Modulo[];
      activo: boolean;
      maxProfesionales: number | null;
      maxSalas: number | null;
      maxUsuarios: number | null;
    }>,
  ) {
    return firstValueFrom(this.http.patch<Plan>(`${API}/planes/${id}`, datos));
  }

  // ARCA por delegación: certificado de la plataforma y aprobación de cada CUIT.
  arca() {
    return firstValueFrom(this.http.get<ProveedorArca[]>(`${API}/plataforma/arca`));
  }
  guardarArca(modo: ModoArcaReal, datos: { cuit: string; alias?: string | null }) {
    return firstValueFrom(this.http.put<ProveedorArca[]>(`${API}/plataforma/arca/${modo}`, datos));
  }
  pedirCertificadoArca(modo: ModoArcaReal) {
    return firstValueFrom(
      this.http.post<{ csr: string }>(`${API}/plataforma/arca/${modo}/pedido-certificado`, {}),
    );
  }
  guardarCertificadoArca(modo: ModoArcaReal, certificado: string) {
    return firstValueFrom(
      this.http.put<ProveedorArca[]>(`${API}/plataforma/arca/${modo}/certificado`, {
        certificado,
      }),
    );
  }
  probarArca(modo: ModoArcaReal) {
    return firstValueFrom(
      this.http.post<{ ok: boolean; mensaje: string }>(`${API}/plataforma/arca/${modo}/probar`, {}),
    );
  }
  delegaciones() {
    return firstValueFrom(this.http.get<DelegacionArca[]>(`${API}/plataforma/arca/delegaciones`));
  }
  aprobarDelegacion(d: DelegacionArca, aprobada: boolean) {
    return firstValueFrom(
      this.http.put<DelegacionArca[]>(
        `${API}/plataforma/arca/delegaciones/${d.centroId}/${d.configId}`,
        { aprobada },
      ),
    );
  }
}

/** Factura electrónica C con ARCA. */
@Injectable({ providedIn: 'root' })
export class FacturacionApi {
  private readonly http = inject(HttpClient);

  // profesionalId: emisor cuando factura cada profesional (sin él, el centro o uno mismo).
  config(profesionalId?: string) {
    return firstValueFrom(
      this.http.get<ConfigFiscal>(`${API}/facturacion/config`, {
        params: params({ profesionalId }),
      }),
    );
  }
  emisores() {
    return firstValueFrom(this.http.get<EmisorProfesional[]>(`${API}/facturacion/emisores`));
  }
  guardarConfig(
    datos: Partial<
      Omit<
        ConfigFiscal,
        | 'profesionalId'
        | 'tieneClave'
        | 'tieneCertificado'
        | 'certificadoVence'
        | 'delegacionAprobada'
        | 'plataforma'
      >
    >,
    profesionalId?: string,
  ) {
    return firstValueFrom(
      this.http.put<ConfigFiscal>(`${API}/facturacion/config`, datos, {
        params: params({ profesionalId }),
      }),
    );
  }
  pedirCertificado(profesionalId?: string) {
    return firstValueFrom(
      this.http.post<{ csr: string }>(
        `${API}/facturacion/config/pedido-certificado`,
        {},
        {
          params: params({ profesionalId }),
        },
      ),
    );
  }
  guardarCertificado(certificado: string, profesionalId?: string) {
    return firstValueFrom(
      this.http.put<ConfigFiscal>(
        `${API}/facturacion/config/certificado`,
        { certificado },
        { params: params({ profesionalId }) },
      ),
    );
  }
  probar(profesionalId?: string) {
    return firstValueFrom(
      this.http.post<{ ok: boolean; mensaje: string }>(
        `${API}/facturacion/probar`,
        {},
        {
          params: params({ profesionalId }),
        },
      ),
    );
  }
  pendientes(mes: string, profesionalId?: string, incluirFaltazos = false) {
    return firstValueFrom(
      this.http.get<PendienteFactura[]>(`${API}/facturacion/pendientes`, {
        params: params({
          mes,
          profesionalId,
          incluirFaltazos: incluirFaltazos ? 'true' : undefined,
        }),
      }),
    );
  }
  emitir(mes: string, pacienteIds: string[], profesionalId?: string, incluirFaltazos = false) {
    return firstValueFrom(
      this.http.post<{
        emitidas: number;
        resultados: { pacienteId: string; ok: boolean; facturaId?: string; error?: string }[];
      }>(`${API}/facturacion/emitir`, {
        mes,
        pacienteIds,
        incluirFaltazos,
        ...(profesionalId ? { profesionalId } : {}),
      }),
    );
  }
  facturas(mes: string, profesionalId?: string) {
    return firstValueFrom(
      this.http.get<Factura[]>(`${API}/facturacion/facturas`, {
        params: params({ mes, profesionalId }),
      }),
    );
  }
  marcarEnviada(id: string, enviada: boolean) {
    return firstValueFrom(
      this.http.patch<unknown>(`${API}/facturacion/facturas/${id}`, { enviada }),
    );
  }
  pdf(id: string) {
    return firstValueFrom(
      this.http.get(`${API}/facturacion/facturas/${id}/pdf`, { responseType: 'blob' }),
    );
  }
}

@Injectable({ providedIn: 'root' })
export class ReportesApi {
  private readonly http = inject(HttpClient);

  reporte(desde: string, hasta: string) {
    return firstValueFrom(
      this.http.get<Reporte>(`${API}/reportes`, { params: params({ desde, hasta }) }),
    );
  }
}

/** Presentación mensual a una obra social. */
@Injectable({ providedIn: 'root' })
export class PresentacionApi {
  private readonly http = inject(HttpClient);

  ver(mes: string, financiadorId: string) {
    return firstValueFrom(
      this.http.get<Presentacion>(`${API}/presentacion`, {
        params: params({ mes, financiadorId }),
      }),
    );
  }
  completarFechas(mes: string, financiadorId: string) {
    return firstValueFrom(
      this.http.post<{ asignadas: number }>(`${API}/presentacion/fechas`, { mes, financiadorId }),
    );
  }
  tokens(mes: string, financiadorId: string, texto: string, guardar: boolean) {
    return firstValueFrom(
      this.http.post<{ guardados: number; items: ResultadoToken[] }>(`${API}/presentacion/tokens`, {
        mes,
        financiadorId,
        texto,
        guardar,
      }),
    );
  }
}

/** Obras sociales: carga asistida en su sistema, pedidos de orden y planilla. */
@Injectable({ providedIn: 'root' })
export class ObrasSocialesApi {
  private readonly http = inject(HttpClient);

  tablero(mes: string) {
    return firstValueFrom(
      this.http.get<ObraSocialTablero[]>(`${API}/obras-sociales`, { params: params({ mes }) }),
    );
  }
  carga(id: string, mes: string, profesionalId?: string) {
    return firstValueFrom(
      this.http.get<CargaObraSocial>(`${API}/obras-sociales/${id}/carga`, {
        params: params({ mes, profesionalId }),
      }),
    );
  }
  marcar(
    prestacionId: string,
    datos: {
      estadoCarga?: EstadoCarga;
      motivoRechazo?: string | null;
      token?: string | null;
      /** Cuándo se generó el token, según la captura (ISO). */
      tokenCapturadoEn?: string | null;
    },
  ) {
    return firstValueFrom(
      this.http.patch<{
        prestacionId: string;
        token: string | null;
        estadoCarga: EstadoCarga;
        cargadaEn: string | null;
        motivoRechazo: string | null;
      }>(`${API}/obras-sociales/sesiones/${prestacionId}`, datos),
    );
  }
  pedidos(id: string, mes: string) {
    return firstValueFrom(
      this.http.get<PedidoMes[]>(`${API}/obras-sociales/${id}/pedidos`, {
        params: params({ mes }),
      }),
    );
  }
  resumen(id: string, mes: string) {
    return firstValueFrom(
      this.http.get<ResumenProfesionalCarga[]>(`${API}/obras-sociales/${id}/resumen`, {
        params: params({ mes }),
      }),
    );
  }
  planilla(id: string, mes: string, profesionalId?: string) {
    return firstValueFrom(
      this.http.get(`${API}/obras-sociales/${id}/planilla`, {
        params: params({ mes, profesionalId }),
        responseType: 'blob',
      }),
    );
  }
  /** Foto de la orden (reemplaza la anterior). */
  subirFotoOrden(ordenId: string, foto: Blob) {
    return firstValueFrom(
      this.http.put<FotoCargaSubida>(`${API}/obras-sociales/ordenes/${ordenId}/foto`, foto, {
        headers: { 'Content-Type': 'application/octet-stream' },
      }),
    );
  }
  /** Captura del token de una sesión (reemplaza la anterior). */
  subirCaptura(prestacionId: string, foto: Blob) {
    return firstValueFrom(
      this.http.put<FotoCargaSubida>(
        `${API}/obras-sociales/sesiones/${prestacionId}/captura`,
        foto,
        { headers: { 'Content-Type': 'application/octet-stream' } },
      ),
    );
  }
  foto(id: string) {
    return firstValueFrom(
      this.http.get(`${API}/obras-sociales/fotos/${id}`, { responseType: 'blob' }),
    );
  }
  /** Pacientes del centro con ese n.º de afiliado o DNI (leídos en credenciales). */
  identificar(credenciales: { afiliado?: string; dni?: string }[]) {
    return firstValueFrom(
      this.http.post<PacienteIdentificado[]>(`${API}/obras-sociales/identificar`, {
        credenciales,
      }),
    );
  }
  /** Tokens guardados con el paciente que todavía no tienen sesión. */
  tokensGuardados(id: string) {
    return firstValueFrom(
      this.http.get<TokenGuardado[]>(`${API}/obras-sociales/${id}/tokens-guardados`),
    );
  }
  guardarToken(
    id: string,
    datos: { pacienteId: string; token: string; capturadoEn: string | null },
  ) {
    return firstValueFrom(
      this.http.post<{ id: string }>(`${API}/obras-sociales/${id}/tokens-guardados`, datos),
    );
  }
  subirCapturaGuardada(tokenId: string, foto: Blob) {
    return firstValueFrom(
      this.http.put<FotoCargaSubida>(
        `${API}/obras-sociales/tokens-guardados/${tokenId}/captura`,
        foto,
        { headers: { 'Content-Type': 'application/octet-stream' } },
      ),
    );
  }
  /** Pasa un token guardado a una sesión del mismo paciente (con su captura). */
  usarToken(tokenId: string, prestacionId: string) {
    return firstValueFrom(
      this.http.post<{ prestacionId: string }>(
        `${API}/obras-sociales/tokens-guardados/${tokenId}/usar`,
        { prestacionId },
      ),
    );
  }
  borrarTokenGuardado(tokenId: string) {
    return firstValueFrom(
      this.http.delete<void>(`${API}/obras-sociales/tokens-guardados/${tokenId}`),
    );
  }
  borrarFoto(id: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/obras-sociales/fotos/${id}`));
  }
  /** Cruce por mes y profesional: atendido, presentado, esperado y pagado. */
  cruce(id: string, desde?: string, hasta?: string) {
    return firstValueFrom(
      this.http.get<CruceObraSocial>(`${API}/obras-sociales/${id}/cruce`, {
        params: params({ desde, hasta }),
      }),
    );
  }
  registrarPago(id: string, datos: DatosPagoObraSocial) {
    return firstValueFrom(
      this.http.post<{ id: string; sesionesCobradas: number }>(
        `${API}/obras-sociales/${id}/pagos`,
        datos,
      ),
    );
  }
  borrarPago(id: string) {
    return firstValueFrom(this.http.delete<void>(`${API}/obras-sociales/pagos/${id}`));
  }
}

/** Mensaje para mostrar a partir de un error de la API. */
export function mensajeDeError(
  e: unknown,
  porDefecto = 'No se pudo completar la operación.',
): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 0) return 'No se pudo conectar con el servidor.';
    const m = (e.error as { message?: string | string[] } | null)?.message;
    if (Array.isArray(m)) return m.join('. ');
    if (typeof m === 'string' && m) return m;
    if (e.status === 403) return 'No tenés permiso para esta acción.';
  }
  return porDefecto;
}

@Injectable({ providedIn: 'root' })
export class JornadaApi {
  private readonly http = inject(HttpClient);

  /** Mi jornada: los turnos del día con cobertura y nota, y lo pendiente de días anteriores. */
  dia(fecha: string) {
    return firstValueFrom(this.http.get<Jornada>(`${API}/jornada`, { params: { fecha } }));
  }
}

@Injectable({ providedIn: 'root' })
export class OpcionesCentroApi {
  private readonly http = inject(HttpClient);

  obtener() {
    return firstValueFrom(this.http.get<OpcionesCentro>(`${API}/centro/opciones`));
  }
  actualizar(datos: Partial<OpcionesCentro>) {
    return firstValueFrom(this.http.patch<OpcionesCentro>(`${API}/centro/opciones`, datos));
  }
}

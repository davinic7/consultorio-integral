import {
  Component,
  computed,
  effect,
  inject,
  input,
  OnDestroy,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeDeError, ObrasSocialesApi, PacientesApi } from '../../core/api/api';
import type {
  DatosPaciente,
  PacienteIdentificado,
  SesionCarga,
  TokenGuardado,
} from '../../core/api/modelos';
import {
  leerToken,
  limpiarToken,
  momentoDeCaptura,
  separarNombre,
  ubicarCapturas,
  type CapturaUbicada,
  type EstadoCaptura,
  type LecturaToken,
  type MomentoCaptura,
} from './lectura';
import { achicarFoto, LectorOcr, masViejasPrimero } from './ocr';

/** Una captura de token subida, o un token ya guardado con su paciente. */
export interface CapturaToken {
  clave: string;
  /** Token guardado con el paciente en el servidor, todavía sin sesión. */
  guardadoId: string | null;
  foto: Blob | null;
  url: string | null;
  leyendo: boolean;
  aviso: string;
  lectura: LecturaToken;
  /** Cuándo se sacó la captura. null: no se sabe. */
  momento: MomentoCaptura | null;
  /** Elegidos a mano (vacío: los que se reconocen solos). */
  pacienteId: string;
  prestacionId: string;
  /** Qué pasó al guardar: fue a una sesión o quedó con el paciente. */
  guardada: 'sesion' | 'paciente' | null;
  error: string | null;
}

export const NOMBRE_ESTADO: Record<EstadoCaptura, string> = {
  ok: 'Lista',
  guardar: 'Se guarda con el paciente',
  revisar: '¿Es este paciente? Confirmalo',
  duplicado: 'Ya estaba cargado',
  sin_paciente: 'Elegí o da de alta al paciente',
  invalido: 'Revisá el token',
};

const NOMBRE_CAMPO: Partial<Record<keyof DatosPaciente, string>> = {
  nroAfiliado: 'n.º de afiliado',
  fechaNacimiento: 'fecha de nacimiento',
  dni: 'DNI',
  financiadorId: 'obra social',
};

const LECTURA_VACIA: LecturaToken = {
  token: '',
  afiliado: '',
  dni: '',
  nombre: '',
  nacimiento: '',
  hora: '',
  quedan: null,
};

let siguiente = 0;

const dos = (n: number) => String(n).padStart(2, '0');

/** Momento de un token guardado, con la fecha y hora que guardó el servidor. */
function momentoGuardado(instante: string | null): MomentoCaptura | null {
  if (!instante) return null;
  const d = new Date(instante);
  return {
    fecha: `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`,
    hora: `${dos(d.getHours())}:${dos(d.getMinutes())}`,
    instante,
    fuente: 'nombre',
  };
}

/** Para ordenar de la captura más vieja a la más nueva; sin fecha, al final. */
const clave = (c: CapturaToken) =>
  c.momento?.instante ?? (c.momento ? `${c.momento.fecha}T99` : '9');

/**
 * Capturas de la credencial de OSEP desde la galería del celular, varias a la vez
 * (decisiones.md §28 y §30). Cada captura se lee en este dispositivo y el paciente
 * se reconoce por el n.º de afiliado o el DNI, entre todos los del centro. El token
 * va a la primera sesión registrada del paciente que no tiene token, con su fecha
 * real; nunca se inventa una sesión ni una fecha. Si el paciente no tiene sesión
 * libre, el token queda guardado con él y vuelve a aparecer acá cuando la tenga.
 * Si el paciente no está en el sistema, se lo da de alta con los datos leídos.
 */
@Component({
  selector: 'app-lector-tokens',
  imports: [FormsModule],
  templateUrl: './lector-tokens.html',
  styleUrl: './lectores.scss',
})
export class LectorTokens implements OnDestroy {
  private readonly api = inject(ObrasSocialesApi);
  private readonly pacientesApi = inject(PacientesApi);

  readonly financiadorId = input.required<string>();
  readonly sesiones = input.required<SesionCarga[]>();
  readonly guardado = output<void>();

  protected readonly capturas = signal<CapturaToken[]>([]);
  protected readonly ocupado = signal(false);
  protected readonly nombreEstado = NOMBRE_ESTADO;
  /** Pacientes encontrados por lo leído, dados de alta acá o con tokens guardados. */
  protected readonly conocidos = signal<ReadonlyMap<string, PacienteIdentificado>>(new Map());
  private readonly lector = new LectorOcr('eng');

  constructor() {
    // Al abrir y al volver a cargar el mes, trae los tokens guardados sin sesión.
    effect(() => {
      const financiadorId = this.financiadorId();
      this.sesiones();
      untracked(() => void this.cargarGuardados(financiadorId));
    });
  }

  /** Pacientes para elegir: los del mes que usan token y los encontrados acá. */
  protected readonly pacientes = computed(() => {
    const todos = new Map<
      string,
      {
        id: string;
        nombre: string;
        apellido: string;
        dni: string | null;
        nroAfiliado: string | null;
      }
    >();
    for (const s of this.sesiones()) if (!s.sinToken) todos.set(s.paciente.id, s.paciente);
    for (const p of this.conocidos().values()) if (!todos.has(p.id)) todos.set(p.id, p);
    return [...todos.values()].sort((a, b) =>
      `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`, 'es'),
    );
  });

  /**
   * Dónde va cada captura (se recalcula con cada corrección), en el orden de la
   * lista. Se ubican de la captura más vieja a la más nueva: así el token más viejo
   * va a la sesión más vieja.
   */
  protected readonly ubicadas = computed<(CapturaUbicada | undefined)[]>(() => {
    const pendientes = this.capturas()
      .filter((c) => !c.leyendo && !c.guardada)
      .sort((a, b) => clave(a).localeCompare(clave(b)));
    const r = ubicarCapturas(
      pendientes.map((c) => ({
        token: c.lectura.token,
        afiliado: c.lectura.afiliado,
        dni: c.lectura.dni,
        nombre: c.lectura.nombre,
        pacienteId: c.pacienteId || null,
        prestacionId: c.prestacionId || null,
      })),
      this.pacientes().map((p) => ({
        id: p.id,
        dni: p.dni,
        nroAfiliado: p.nroAfiliado,
        apellido: p.apellido,
      })),
      this.sesiones().map((s) => ({
        prestacionId: s.prestacionId,
        fecha: s.fecha,
        pacienteId: s.paciente.id,
        token: s.token,
        sinToken: s.sinToken,
        estadoCarga: s.estadoCarga,
      })),
    );
    return this.capturas().map((c) => r[pendientes.indexOf(c)]);
  });

  /** Qué hace el botón de guardar con cada captura (null: nada). */
  protected accion(c: CapturaToken, u: CapturaUbicada | undefined): 'sesion' | 'paciente' | null {
    if (c.guardada || c.leyendo || !u?.pacienteId) return null;
    if (u.estado === 'ok' && u.prestacionId) return 'sesion';
    // Un token ya guardado que sigue sin sesión se queda como está.
    if (u.estado === 'guardar' && !c.guardadoId) return 'paciente';
    return null;
  }

  protected readonly listas = computed(
    () => this.capturas().filter((c, i) => this.accion(c, this.ubicadas()[i])).length,
  );

  ngOnDestroy(): void {
    for (const c of this.capturas()) if (c.url) URL.revokeObjectURL(c.url);
    void this.lector.terminar();
  }

  /** Trae los tokens guardados con pacientes de esta obra social (reemplaza los de la lista). */
  private async cargarGuardados(financiadorId: string): Promise<void> {
    let lista: TokenGuardado[];
    try {
      lista = await this.api.tokensGuardados(financiadorId);
    } catch {
      return;
    }
    this.conocidos.update((m) => {
      const n = new Map(m);
      for (const t of lista) n.set(t.paciente.id, t.paciente);
      return n;
    });
    const nuevas: CapturaToken[] = lista.map((t) => ({
      clave: `tg-${t.id}`,
      guardadoId: t.id,
      foto: null,
      url: null,
      leyendo: false,
      aviso: '',
      lectura: { ...LECTURA_VACIA, token: t.token },
      momento: momentoGuardado(t.capturadoEn),
      pacienteId: t.paciente.id,
      prestacionId: '',
      guardada: null,
      error: null,
    }));
    // Las que se acaban de guardar quedan en la lista hasta que se saquen.
    const quedan = this.capturas().filter((c) => !c.guardadoId || c.guardada);
    const vistos = new Set(quedan.map((c) => c.guardadoId));
    for (const c of this.capturas()) if (!quedan.includes(c) && c.url) URL.revokeObjectURL(c.url);
    const traer = nuevas.filter((c) => !vistos.has(c.guardadoId));
    this.capturas.set([...traer, ...quedan]);
    for (const t of lista) {
      if (vistos.has(t.id)) continue;
      if (!t.captura) continue;
      try {
        const url = URL.createObjectURL(await this.api.foto(t.captura));
        this.capturas.update((l) => l.map((x) => (x.clave === `tg-${t.id}` ? { ...x, url } : x)));
      } catch {
        // Sin la imagen igual se puede usar el token.
      }
    }
  }

  protected async elegir(ev: Event): Promise<void> {
    const campo = ev.target as HTMLInputElement;
    const archivos = masViejasPrimero([...(campo.files ?? [])]);
    campo.value = '';
    if (!archivos.length) return;
    const nuevas: CapturaToken[] = archivos.map(() => ({
      clave: `ct${++siguiente}`,
      guardadoId: null,
      foto: null,
      url: null,
      leyendo: true,
      aviso: 'En espera…',
      lectura: LECTURA_VACIA,
      momento: null,
      pacienteId: '',
      prestacionId: '',
      guardada: null,
      error: null,
    }));
    this.capturas.update((l) => [...l, ...nuevas]);
    for (const [i, archivo] of archivos.entries()) await this.leer(nuevas[i]!.clave, archivo);
  }

  private async leer(clave: string, archivo: File): Promise<void> {
    const cambiar = (c: Partial<CapturaToken>) =>
      this.capturas.update((l) => l.map((x) => (x.clave === clave ? { ...x, ...c } : x)));
    try {
      cambiar({ aviso: 'Leyendo la captura…' });
      // Se lee la original (en una captura el texto es nítido) y se sube achicada.
      const { texto, palabras } = await this.lector.leerCaptura(archivo);
      const lectura = leerToken(texto, palabras);
      const foto = await achicarFoto(archivo);
      await this.buscarPaciente(lectura);
      cambiar({
        foto,
        url: URL.createObjectURL(foto),
        leyendo: false,
        aviso: '',
        lectura,
        momento: momentoDeCaptura(archivo, lectura.hora),
      });
    } catch (e) {
      const foto = await achicarFoto(archivo).catch(() => null);
      cambiar({
        foto,
        url: foto ? URL.createObjectURL(foto) : null,
        leyendo: false,
        aviso: '',
        momento: momentoDeCaptura(archivo, ''),
        error: !foto
          ? 'No se pudo abrir la imagen.'
          : e instanceof Error && /fetch|network|load/i.test(e.message)
            ? 'No se pudo cargar el lector (hace falta internet la primera vez). Escribí el token a mano.'
            : 'No se pudo leer la captura. Escribí el token a mano.',
      });
    }
  }

  /** Busca en todo el centro al paciente de la credencial, por afiliado o DNI. */
  private async buscarPaciente(l: LecturaToken): Promise<void> {
    if (!l.afiliado && !l.dni) return;
    try {
      const encontrados = await this.api.identificar([
        { afiliado: l.afiliado || undefined, dni: l.dni || undefined },
      ]);
      if (!encontrados.length) return;
      this.conocidos.update((m) => {
        const n = new Map(m);
        for (const p of encontrados) n.set(p.id, p);
        return n;
      });
    } catch {
      // Sin la búsqueda se puede elegir al paciente a mano.
    }
  }

  protected cambiar(c: CapturaToken, cambios: Partial<CapturaToken>): void {
    this.capturas.update((l) => l.map((x) => (x.clave === c.clave ? { ...x, ...cambios } : x)));
  }

  protected cambiarToken(c: CapturaToken, valor: string): void {
    this.cambiar(c, { lectura: { ...c.lectura, token: limpiarToken(valor) } });
  }

  protected cambiarPaciente(c: CapturaToken, pacienteId: string): void {
    this.cambiar(c, { pacienteId, prestacionId: '' });
  }

  /** Saca la captura de la lista; si era un token guardado, lo borra. */
  protected async quitar(c: CapturaToken): Promise<void> {
    if (c.guardadoId) {
      this.ocupado.set(true);
      try {
        await this.api.borrarTokenGuardado(c.guardadoId);
      } catch (e) {
        this.cambiar(c, { error: mensajeDeError(e, 'No se pudo quitar.') });
        return;
      } finally {
        this.ocupado.set(false);
      }
    }
    if (c.url) URL.revokeObjectURL(c.url);
    this.capturas.update((l) => l.filter((x) => x.clave !== c.clave));
  }

  protected nombrePaciente(id: string | null | undefined): string {
    const p = this.pacientes().find((x) => x.id === id);
    return p ? `${p.apellido}, ${p.nombre}` : '';
  }

  /** Apellido y nombre para dar de alta, si la credencial alcanza para hacerlo. */
  protected paraAlta(c: CapturaToken): { apellido: string; nombre: string } | null {
    if (c.guardadoId || (!c.lectura.dni && !c.lectura.afiliado)) return null;
    const n = separarNombre(c.lectura.nombre);
    return n.apellido && n.nombre ? n : null;
  }

  /** Da de alta al paciente con los datos de la credencial, en esta obra social. */
  protected async darDeAlta(c: CapturaToken): Promise<void> {
    const n = this.paraAlta(c);
    if (!n) return;
    this.ocupado.set(true);
    try {
      const p = await this.pacientesApi.crear({
        apellido: n.apellido,
        nombre: n.nombre,
        dni: c.lectura.dni || null,
        fechaNacimiento: c.lectura.nacimiento || null,
        financiadorId: this.financiadorId(),
        nroAfiliado: c.lectura.afiliado || null,
      });
      this.conocidos.update((m) =>
        new Map(m).set(p.id, {
          id: p.id,
          nombre: p.nombre,
          apellido: p.apellido,
          dni: p.dni,
          nroAfiliado: p.nroAfiliado,
          fechaNacimiento: p.fechaNacimiento,
          financiadorId: p.financiador?.id ?? null,
          activo: p.activo,
        }),
      );
      this.cambiar(c, { pacienteId: p.id, prestacionId: '', error: null });
    } catch (e) {
      this.cambiar(c, { error: mensajeDeError(e, 'No se pudo dar de alta.') });
    } finally {
      this.ocupado.set(false);
    }
  }

  /**
   * Lo que le falta a la ficha del paciente y trae la credencial. Solo se
   * completan campos vacíos: nunca se pisa lo que ya está cargado.
   */
  protected faltantes(c: CapturaToken, pacienteId: string | null | undefined): DatosPaciente {
    const p = pacienteId ? this.conocidos().get(pacienteId) : undefined;
    if (!p || c.guardadoId) return {};
    const d: DatosPaciente = {};
    if (!p.nroAfiliado && c.lectura.afiliado) d.nroAfiliado = c.lectura.afiliado;
    if (!p.fechaNacimiento && c.lectura.nacimiento) d.fechaNacimiento = c.lectura.nacimiento;
    if (!p.dni && c.lectura.dni) d.dni = c.lectura.dni;
    if (!p.financiadorId) d.financiadorId = this.financiadorId();
    return d;
  }

  protected camposACompletar(c: CapturaToken, pacienteId: string | null | undefined): string {
    return (Object.keys(this.faltantes(c, pacienteId)) as (keyof DatosPaciente)[])
      .map((k) => NOMBRE_CAMPO[k])
      .join(', ');
  }

  /** Sesiones registradas del paciente que puede tomar la captura: sin token y sin cargar, o la elegida. */
  protected sesionesDe(c: CapturaToken, u: CapturaUbicada | undefined) {
    const pacienteId = u?.pacienteId;
    if (!pacienteId) return [];
    return this.sesiones().filter(
      (s) =>
        s.paciente.id === pacienteId &&
        !s.sinToken &&
        ((!s.token && s.estadoCarga !== 'cargada') ||
          s.prestacionId === (c.prestacionId || u.prestacionId)),
    );
  }

  protected readonly dmy = (f: string | null | undefined) =>
    f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : '';

  /** "del 25/11/2026 a las 20:50": cuándo se sacó la captura. */
  protected cuando(m: MomentoCaptura | null): string {
    if (!m) return '';
    return `del ${this.dmy(m.fecha)}${m.hora ? ` a las ${m.hora}` : ''}`;
  }

  /**
   * Guarda cada captura: el token y su captura van a la sesión, o quedan guardados
   * con el paciente. Antes completa en la ficha lo que falte (afiliado, nacimiento).
   */
  protected async guardarTodas(): Promise<void> {
    this.ocupado.set(true);
    let alguna = false;
    const completados = new Set<string>();
    try {
      const lista = this.capturas().map((c, i) => [c, this.ubicadas()[i]] as const);
      for (const [c, u] of lista) {
        const accion = this.accion(c, u);
        if (!accion || !u?.pacienteId) continue;
        try {
          const falta = this.faltantes(c, u.pacienteId);
          if (Object.keys(falta).length && !completados.has(u.pacienteId)) {
            await this.pacientesApi.actualizar(u.pacienteId, falta);
            completados.add(u.pacienteId);
          }
          const capturadoEn = c.momento?.instante ?? null;
          let guardadoId = c.guardadoId;
          if (accion === 'sesion' && c.guardadoId) {
            await this.api.usarToken(c.guardadoId, u.prestacionId!);
          } else if (accion === 'sesion') {
            await this.api.marcar(u.prestacionId!, {
              token: u.token,
              tokenCapturadoEn: capturadoEn,
            });
            if (c.foto) await this.api.subirCaptura(u.prestacionId!, c.foto);
          } else {
            const t = await this.api.guardarToken(this.financiadorId(), {
              pacienteId: u.pacienteId,
              token: u.token,
              capturadoEn,
            });
            guardadoId = t.id;
            if (c.foto) await this.api.subirCapturaGuardada(t.id, c.foto);
          }
          // Fija el destino: al recargar, la sesión ya tiene token y no se reubica.
          this.cambiar(c, {
            guardada: accion,
            guardadoId,
            error: null,
            pacienteId: u.pacienteId,
            prestacionId: u.prestacionId ?? '',
          });
          alguna = true;
        } catch (e) {
          this.cambiar(c, { error: mensajeDeError(e, 'No se pudo guardar.') });
        }
      }
    } finally {
      this.ocupado.set(false);
      if (alguna) this.guardado.emit();
    }
  }

  protected readonly hayGuardadas = computed(() => this.capturas().some((c) => c.guardada));

  protected limpiarGuardadas(): void {
    for (const c of this.capturas()) if (c.guardada && c.url) URL.revokeObjectURL(c.url);
    this.capturas.update((l) => l.filter((c) => !c.guardada));
  }
}

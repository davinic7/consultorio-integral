import {
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  HostListener,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/auth/auth.service';
import { esIndividual, nombreSalas, tieneModulo } from '../../core/auth/modulos';
import { NOMBRE_ROL, puede } from '../../core/auth/roles';
import { AppCelularService } from '../../core/app-celular.service';
import { AvisosService } from '../../core/avisos.service';
import { DictadoService } from '../../core/dictado/dictado.service';
import { Isotipo, Logotipo, SelloDavinic } from '../../core/marca/marca';
import { MarcaService, NOMBRE_MARCA } from '../../core/marca/marca.service';
import { TemaService } from '../../core/tema.service';
import { ICONOS, type Icono } from './iconos';
import { type ItemMenu, MAS_TALITA, MENU_TALITA, TODOS, visibles } from './menu';
import { PildoraDictado } from './pildora-dictado';

const MENU: ItemMenu[] = [
  { ruta: '/', texto: 'Panel', icono: 'panel', roles: TODOS, abajo: true },
  { ruta: '/agenda', texto: 'Agenda', icono: 'agenda', roles: TODOS, abajo: true },
  {
    ruta: '/asistencia',
    texto: 'Asistencia',
    textoPara: { profesional: 'Mi jornada' },
    icono: 'asistencia',
    roles: TODOS,
    abajo: true,
  },
  { ruta: '/pacientes', texto: 'Pacientes', icono: 'pacientes', roles: TODOS, abajo: false },
  // En celular la barra inferior es Panel, Agenda, Asistencia, Cobros y Más (Celular.dc.html).
  {
    ruta: '/cobros',
    texto: 'Cobros y liquidación',
    icono: 'cobros',
    roles: TODOS,
    abajo: true,
    modulo: 'cobros',
  },
  {
    ruta: '/profesionales',
    texto: 'Profesionales',
    icono: 'profesionales',
    roles: TODOS,
    abajo: false,
  },
  { ruta: '/salas', texto: 'Salas', icono: 'salas', roles: TODOS, abajo: false, modulo: 'salas' },
  // Obras sociales reúne la carga asistida (OSEP), la presentación y las reglas.
  {
    ruta: '/obras-sociales',
    texto: 'Obras sociales',
    icono: 'financiadores',
    roles: ['admin', 'recepcion'],
    abajo: false,
    modulo: 'obras_sociales',
  },
  {
    ruta: '/facturacion',
    texto: 'Facturación',
    icono: 'facturacion',
    roles: TODOS,
    abajo: false,
    modulo: 'facturacion_arca',
  },
  {
    ruta: '/reportes',
    texto: 'Reportes',
    icono: 'reportes',
    roles: TODOS,
    abajo: false,
    modulo: 'reportes',
  },
  { ruta: '/usuarios', texto: 'Usuarios', icono: 'usuarios', roles: ['admin'], abajo: false },
];

/** Superadministrador sin centro elegido. */
const MENU_PLATAFORMA: ItemMenu[] = [
  { ruta: '/', texto: 'Panel', icono: 'panel', roles: [], abajo: true },
  { ruta: '/plataforma', texto: 'Centros y planes', icono: 'plataforma', roles: [], abajo: true },
];

/**
 * Marco de las pantallas con sesión (Órbita Cian): menú lateral con la marca y el
 * sello DaviNic, barra superior con buscador, tema, avisos y cuenta, y en celular
 * una barra inferior.
 */
@Component({
  selector: 'app-shell',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    Isotipo,
    Logotipo,
    SelloDavinic,
    PildoraDictado,
  ],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly avisos = inject(AvisosService);
  protected readonly tema = inject(TemaService);
  private readonly marca = inject(MarcaService);
  protected readonly nombreMarca = computed(() => NOMBRE_MARCA[this.marca.marca()]);
  private readonly dictado = inject(DictadoService);
  private readonly celular = inject(AppCelularService);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);

  protected readonly version = environment.version;
  private readonly buscador = viewChild<ElementRef<HTMLInputElement>>('buscador');

  protected readonly rol = computed(() => {
    const rol = this.auth.sesion()?.rol;
    return rol ? NOMBRE_ROL[rol] : null;
  });
  /** Plan Individual: menú corto de Talita Note. */
  protected readonly talita = computed(() => esIndividual(this.auth.sesion()));
  /** Lo que en Talita Note queda guardado en «Más». */
  protected readonly menuExtra = computed(() =>
    this.talita() ? visibles(MAS_TALITA, this.auth.sesion()) : [],
  );
  protected readonly menu = computed(() => {
    const sesion = this.auth.sesion();
    const rol = sesion?.rol;
    if (this.talita() && rol) return visibles(MENU_TALITA, this.auth.sesion());
    const items = rol
      ? MENU.filter((m) => m.roles.includes(rol) && (!m.modulo || tieneModulo(sesion, m.modulo)))
          .map((m) => (m.textoPara?.[rol] ? { ...m, texto: m.textoPara[rol]! } : m))
          .map((m) => (m.ruta === '/salas' ? { ...m, texto: nombreSalas(sesion).plural } : m))
      : [];
    if (sesion?.usuario.esSuperadmin)
      return rol ? [...items, MENU_PLATAFORMA[1]!] : MENU_PLATAFORMA;
    return items;
  });
  /** Ruta actual, para dejar «Más» abierto si se está en una de sus pantallas. */
  private readonly ruta = signal(this.router.url);
  protected readonly enExtra = computed(() =>
    this.menuExtra().some((m) => this.ruta().split('?')[0]!.startsWith(m.ruta)),
  );
  protected readonly menuAbajo = computed(() => this.menu().filter((m) => m.abajo));
  protected readonly menuMas = computed(() => [
    ...this.menu().filter((m) => !m.abajo),
    ...this.menuExtra(),
  ]);
  protected readonly variosCentros = computed(() => (this.auth.sesion()?.centros.length ?? 0) > 1);
  /** Admin y recepción reciben avisos de cambios de agenda. */
  protected readonly recibeAvisos = computed(() =>
    puede(this.auth.sesion()?.rol, 'admin', 'recepcion'),
  );
  protected readonly iniciales = computed(() =>
    (this.auth.sesion()?.usuario.nombre ?? '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join(''),
  );

  /** Hora del centro para el indicador "en vivo"; se actualiza cada 20 s. */
  protected readonly hora = signal('');

  private readonly svgs = new Map<Icono, SafeHtml>();

  constructor() {
    // Seguir el centro de la sesión: al cambiar de centro o de rol, se reinicia el contador.
    effect(() => {
      void this.auth.sesion()?.centro?.id; // dependencia del efecto
      this.avisos.detener();
      if (this.recibeAvisos()) this.avisos.iniciar();
    });
    // Avisos al celular: renueva el registro de este equipo, o lo apaga si era de otra cuenta.
    // Una vez por cuenta: el id no cambia al renovar la sesión.
    const usuarioId = computed(() => this.auth.sesion()?.usuario.id ?? null);
    effect(() => {
      if (usuarioId()) void this.celular.sincronizar();
    });
    const navegacion = this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.ruta.set(e.urlAfterRedirects);
    });
    inject(DestroyRef).onDestroy(() => navegacion.unsubscribe());
    this.actualizarHora();
    const reloj = setInterval(() => this.actualizarHora(), 20_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(reloj);
      this.avisos.detener();
    });
  }

  /** SVG interno de un ícono (texto fijo de iconos.ts, no viene del usuario). */
  protected icono(nombre: Icono): SafeHtml {
    let svg = this.svgs.get(nombre);
    if (!svg) {
      svg = this.sanitizer.bypassSecurityTrustHtml(ICONOS[nombre]);
      this.svgs.set(nombre, svg);
    }
    return svg;
  }

  /** Busca pacientes por nombre, DNI o teléfono. */
  protected buscar(texto: string): void {
    const q = texto.trim();
    void this.router.navigate(['/pacientes'], { queryParams: q ? { q } : {} });
  }

  /** Ctrl+K (o ⌘K) lleva al buscador. */
  @HostListener('document:keydown', ['$event'])
  protected atajo(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      this.buscador()?.nativeElement.focus();
    }
  }

  protected async salir(): Promise<void> {
    // Las grabaciones sin enviar se borran del dispositivo al cerrar sesión (decisiones.md §20).
    const pendientes = this.dictado.pendientes().length;
    if (this.dictado.ocupado() || pendientes) {
      const motivo = this.dictado.ocupado()
        ? 'Hay un dictado en curso.'
        : `Tenés ${pendientes} ${pendientes === 1 ? 'dictado' : 'dictados'} sin enviar.`;
      if (!confirm(`${motivo} Si salís, se borra de este dispositivo y no se transcribe.`)) return;
      const fase = this.dictado.fase();
      if (fase === 'grabando' || fase === 'pausado') this.dictado.descartarGrabacion();
      await this.dictado.olvidarPendientes();
    }
    this.avisos.detener();
    // Este equipo deja de recibir los avisos de la cuenta (decisiones.md §31).
    await this.celular.alSalir();
    await this.auth.logout();
    await this.router.navigateByUrl('/login');
  }

  private actualizarHora(): void {
    const zona = this.auth.sesion()?.centro?.zonaHoraria;
    try {
      this.hora.set(
        new Intl.DateTimeFormat('es-AR', {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23',
          timeZone: zona,
        }).format(new Date()),
      );
    } catch {
      this.hora.set('');
    }
  }
}

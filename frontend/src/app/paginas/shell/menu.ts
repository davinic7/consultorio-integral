import type { DatosSesion, Modulo, Rol } from '../../core/auth/auth.models';
import { tieneModulo } from '../../core/auth/modulos';
import type { Icono } from './iconos';

export interface ItemMenu {
  ruta: string;
  texto: string;
  icono: Icono;
  roles: Rol[];
  /** Va en la barra inferior del celular (las demás quedan en "Más"). */
  abajo: boolean;
  /** Módulo del plan que hace falta para verlo. */
  modulo?: Modulo;
  /** Otro nombre según el rol (ej. "Mi jornada" para el profesional). */
  textoPara?: Partial<Record<Rol, string>>;
}

export const TODOS: Rol[] = ['admin', 'recepcion', 'profesional'];

/**
 * Talita Note (plan Individual): menú corto con nombres simples. Lo de todos los días
 * arriba; lo demás, solo si el plan lo trae, queda guardado en «Más».
 */
export const MENU_TALITA: ItemMenu[] = [
  { ruta: '/', texto: 'Hoy', icono: 'hoy', roles: TODOS, abajo: true },
  { ruta: '/agenda', texto: 'Agenda', icono: 'agenda', roles: TODOS, abajo: true },
  { ruta: '/pacientes', texto: 'Pacientes', icono: 'pacientes', roles: TODOS, abajo: true },
  {
    ruta: '/salas',
    texto: 'Lugares',
    icono: 'salas',
    roles: TODOS,
    abajo: true,
    modulo: 'salas',
  },
  {
    ruta: '/avisos-celular',
    texto: 'Recordatorios',
    icono: 'recordatorios',
    roles: TODOS,
    abajo: false,
  },
];

export const MAS_TALITA: ItemMenu[] = [
  {
    ruta: '/cobros',
    texto: 'Cobros',
    icono: 'cobros',
    roles: TODOS,
    abajo: false,
    modulo: 'cobros',
  },
  {
    ruta: '/lugares/cuentas',
    texto: 'Pagos a lugares',
    icono: 'cobros',
    roles: ['admin'],
    abajo: false,
    modulo: 'salas',
  },
  {
    ruta: '/asistencia',
    texto: 'Asistencia',
    icono: 'asistencia',
    roles: TODOS,
    abajo: false,
  },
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
    texto: 'Facturas',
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
  {
    ruta: '/profesionales',
    texto: 'Mis datos profesionales',
    icono: 'profesionales',
    roles: TODOS,
    abajo: false,
  },
  {
    ruta: '/usuarios',
    texto: 'Cuentas de acceso',
    icono: 'usuarios',
    roles: ['admin'],
    abajo: false,
  },
];

/** Lo que la persona ve de una lista: según su rol y los módulos de su plan. */
export function visibles(lista: ItemMenu[], sesion: DatosSesion | null | undefined): ItemMenu[] {
  const rol = sesion?.rol;
  return rol
    ? lista.filter((m) => m.roles.includes(rol) && (!m.modulo || tieneModulo(sesion, m.modulo)))
    : [];
}

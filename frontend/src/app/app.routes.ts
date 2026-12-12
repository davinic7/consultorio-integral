import { Routes } from '@angular/router';
import {
  autenticadoGuard,
  conSesionGuard,
  invitadoGuard,
  superadminGuard,
} from './core/auth/auth.guards';
import { moduloGuard } from './core/auth/modulos';
import { rolGuard } from './core/auth/roles';

const conCentro = rolGuard('admin', 'recepcion', 'profesional');

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [invitadoGuard],
    title: 'Ingresar · Centro Integral',
    loadComponent: () => import('./paginas/login/login').then((m) => m.Login),
  },
  {
    path: 'elegir-centro',
    canActivate: [conSesionGuard],
    title: 'Elegir centro · Centro Integral',
    loadComponent: () =>
      import('./paginas/elegir-centro/elegir-centro').then((m) => m.ElegirCentro),
  },
  {
    path: '',
    canActivate: [autenticadoGuard],
    loadComponent: () => import('./paginas/shell/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Centro Integral',
        loadComponent: () => import('./paginas/inicio/inicio').then((m) => m.Inicio),
      },
      {
        path: 'agenda',
        canActivate: [conCentro],
        title: 'Agenda · Centro Integral',
        loadComponent: () => import('./paginas/agenda/agenda').then((m) => m.Agenda),
      },
      {
        path: 'asistencia',
        canActivate: [conCentro],
        title: 'Asistencia · Centro Integral',
        loadComponent: () => import('./paginas/asistencia/asistencia').then((m) => m.Asistencia),
      },
      {
        path: 'cobros',
        canActivate: [conCentro, moduloGuard('cobros')],
        title: 'Cobros y liquidación · Centro Integral',
        loadComponent: () => import('./paginas/cobros/cobros').then((m) => m.Cobros),
      },
      {
        path: 'cobros/liquidacion/:profesionalId',
        canActivate: [rolGuard('admin', 'profesional'), moduloGuard('liquidacion')],
        title: 'Comprobante de liquidación · Centro Integral',
        loadComponent: () =>
          import('./paginas/comprobante-liquidacion/comprobante-liquidacion').then(
            (m) => m.ComprobanteLiquidacion,
          ),
      },
      {
        path: 'reportes',
        canActivate: [conCentro, moduloGuard('reportes')],
        title: 'Reportes · Centro Integral',
        loadComponent: () => import('./paginas/reportes/reportes').then((m) => m.Reportes),
      },
      {
        path: 'facturacion',
        // El profesional entra si el centro eligió que factura cada uno (si no, la pantalla lo avisa).
        canActivate: [
          rolGuard('admin', 'recepcion', 'profesional'),
          moduloGuard('facturacion_arca'),
        ],
        title: 'Facturación · Centro Integral',
        loadComponent: () => import('./paginas/facturacion/facturacion').then((m) => m.Facturacion),
      },
      {
        path: 'obras-sociales',
        canActivate: [rolGuard('admin', 'recepcion'), moduloGuard('obras_sociales')],
        title: 'Obras sociales · Centro Integral',
        loadComponent: () =>
          import('./paginas/obras-sociales/obras-sociales').then((m) => m.ObrasSociales),
      },
      {
        path: 'presentacion',
        canActivate: [rolGuard('admin', 'recepcion'), moduloGuard('obras_sociales')],
        title: 'Presentación a obras sociales · Centro Integral',
        loadComponent: () =>
          import('./paginas/presentacion/presentacion').then((m) => m.Presentacion),
      },
      {
        path: 'plataforma',
        canActivate: [superadminGuard],
        title: 'Centros y planes · Centro Integral',
        loadComponent: () => import('./paginas/plataforma/plataforma').then((m) => m.Plataforma),
      },
      {
        path: 'avisos',
        canActivate: [rolGuard('admin', 'recepcion')],
        title: 'Avisos · Centro Integral',
        loadComponent: () => import('./paginas/avisos/avisos').then((m) => m.Avisos),
      },
      {
        path: 'avisos-celular',
        canActivate: [conCentro],
        title: 'App y avisos en el celular · Centro Integral',
        loadComponent: () =>
          import('./paginas/avisos-celular/avisos-celular').then((m) => m.AvisosCelular),
      },
      {
        path: 'pacientes',
        canActivate: [conCentro],
        title: 'Pacientes · Centro Integral',
        loadComponent: () => import('./paginas/pacientes/pacientes').then((m) => m.Pacientes),
      },
      {
        path: 'pacientes/nuevo',
        canActivate: [rolGuard('admin', 'recepcion')],
        title: 'Nuevo paciente · Centro Integral',
        loadComponent: () =>
          import('./paginas/paciente-ficha/paciente-ficha').then((m) => m.PacienteFicha),
      },
      {
        path: 'pacientes/:id/planilla',
        canActivate: [conCentro],
        title: 'Planilla de asistencia · Centro Integral',
        loadComponent: () => import('./paginas/planilla/planilla').then((m) => m.Planilla),
      },
      {
        path: 'pacientes/:id',
        canActivate: [conCentro],
        title: 'Paciente · Centro Integral',
        loadComponent: () =>
          import('./paginas/paciente-ficha/paciente-ficha').then((m) => m.PacienteFicha),
      },
      {
        path: 'profesionales',
        canActivate: [conCentro],
        title: 'Profesionales · Centro Integral',
        loadComponent: () =>
          import('./paginas/profesionales/profesionales').then((m) => m.Profesionales),
      },
      {
        path: 'financiadores',
        canActivate: [conCentro],
        title: 'Reglas de obras sociales · Centro Integral',
        loadComponent: () =>
          import('./paginas/financiadores/financiadores').then((m) => m.Financiadores),
      },
      {
        path: 'usuarios',
        canActivate: [rolGuard('admin')],
        title: 'Usuarios · Centro Integral',
        loadComponent: () => import('./paginas/usuarios/usuarios').then((m) => m.Usuarios),
      },
      {
        // Talita Note (plan Individual): lo que se le pasa a cada lugar donde atiende.
        path: 'lugares/cuentas',
        canActivate: [rolGuard('admin'), moduloGuard('salas')],
        title: 'Pagos a lugares · Talita Note',
        loadComponent: () =>
          import('./paginas/cuentas-lugares/cuentas-lugares').then((m) => m.CuentasLugares),
      },
      {
        path: 'salas',
        canActivate: [conCentro],
        title: 'Salas · Centro Integral',
        loadComponent: () => import('./paginas/salas/salas').then((m) => m.Salas),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];

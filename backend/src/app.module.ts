import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AsistenciaModule } from './asistencia/asistencia.js';
import { AuthModule } from './auth/auth.module.js';
import { AvisosModule } from './avisos/avisos.js';
import { CentrosModule } from './centros/centros.module.js';
import { CobrosModule } from './cobros/cobros.module.js';
import { validateEnv } from './config/env.js';
import { DictadoModule } from './dictado/dictado.js';
import { FacturacionModule } from './facturacion/facturacion.js';
import { ReportesModule } from './reportes/reportes.js';
import { FinanciadoresModule } from './financiadores/financiadores.js';
import { HealthModule } from './health/health.module.js';
import { NotasModule } from './notas/notas.js';
import { NotificacionesModule } from './notificaciones/notificaciones.js';
import { ObrasSocialesModule } from './obras-sociales/obras-sociales.js';
import { PacientesModule } from './pacientes/pacientes.js';
import { PlanesModule } from './planes/planes.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProfesionalesModule } from './profesionales/profesionales.js';
import { SalasModule } from './salas/salas.js';
import { ConciliacionModule } from './conciliacion/conciliacion.js';
import { JornadaModule } from './jornada/jornada.js';
import { TurnosModule } from './turnos/turnos.controller.js';
import { UsuariosModule } from './usuarios/usuarios.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    // Límite general por IP; el login tiene uno más estricto.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    PrismaModule,
    PlanesModule,
    HealthModule,
    AuthModule,
    UsuariosModule,
    CentrosModule,
    SalasModule,
    ProfesionalesModule,
    FinanciadoresModule,
    ObrasSocialesModule,
    PacientesModule,
    AvisosModule,
    NotificacionesModule,
    TurnosModule,
    AsistenciaModule,
    JornadaModule,
    ConciliacionModule,
    NotasModule,
    DictadoModule,
    CobrosModule,
    FacturacionModule,
    ReportesModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}

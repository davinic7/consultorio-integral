import { Module } from '@nestjs/common';
import { CentrosController } from './centros.controller.js';
import { CentrosService } from './centros.service.js';
import { OpcionesCentroController, OpcionesCentroService } from './opciones.js';

@Module({
  controllers: [CentrosController, OpcionesCentroController],
  providers: [CentrosService, OpcionesCentroService],
})
export class CentrosModule {}

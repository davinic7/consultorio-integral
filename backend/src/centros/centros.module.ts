import { Module } from '@nestjs/common';
import { CentrosController } from './centros.controller.js';
import { CentrosService } from './centros.service.js';
import {
  ConfigCentroController,
  ConfigCentroService,
} from './config-centro.js';

@Module({
  controllers: [CentrosController, ConfigCentroController],
  providers: [CentrosService, ConfigCentroService],
  exports: [CentrosService],
})
export class CentrosModule {}

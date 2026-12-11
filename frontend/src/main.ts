import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { AppCelularService } from './app/core/app-celular.service';

bootstrapApplication(App, appConfig)
  // Service worker de la app instalable y de los avisos al celular (decisiones.md §31).
  .then((app) => app.injector.get(AppCelularService).iniciar())
  .catch((err) => console.error(err));

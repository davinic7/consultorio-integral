import { effect, inject, Injectable, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { type RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { esIndividual } from '../auth/modulos';

/** Centro Integral (centros) o Talita Note (plan Individual, docs/decisiones.md §32). */
export type Marca = 'centro' | 'talita';

export const NOMBRE_MARCA: Record<Marca, string> = {
  centro: 'Centro Integral',
  talita: 'Talita Note',
};

/** Color de la barra del celular y de la app instalada, por marca (tema oscuro). */
const COLOR_BARRA: Record<Marca, string> = { centro: '#05080F', talita: '#140D0A' };
const MANIFIESTO: Record<Marca, string> = {
  centro: 'manifest.webmanifest',
  talita: 'manifest-talita.webmanifest',
};
const FAVICON: Record<Marca, string> = {
  centro: 'marca/favicon.svg',
  talita: 'marca/favicon-talita.svg',
};
const ICONO_IOS: Record<Marca, string> = {
  centro: 'app/apple-touch-icon.png',
  talita: 'app/talita-apple-touch-icon.png',
};

/**
 * Marca de la app según el plan del centro elegido: el plan Individual se ve como
 * Talita Note (la misma Órbita, en cálido, con Nunito). Se aplica como `data-marca`
 * en <html> y se recuerda en este equipo, así el ingreso ya se ve con la última.
 */
@Injectable({ providedIn: 'root' })
export class MarcaService {
  private readonly clave = 'ci-marca';
  private readonly auth = inject(AuthService);

  readonly marca = signal<Marca>(this.leer());

  constructor() {
    // Con un centro elegido manda su plan; sin centro (ingreso, elegir centro) queda la última.
    effect(() => {
      const sesion = this.auth.sesion();
      if (sesion?.centro) this.marca.set(esIndividual(sesion) ? 'talita' : 'centro');
    });
    effect(() => this.aplicar(this.marca()));
  }

  private aplicar(marca: Marca): void {
    const html = document.documentElement;
    if (marca === 'talita') html.setAttribute('data-marca', 'talita');
    else html.removeAttribute('data-marca');
    document.querySelector('link[rel="manifest"]')?.setAttribute('href', MANIFIESTO[marca]);
    document.querySelector('link[rel="icon"]')?.setAttribute('href', FAVICON[marca]);
    document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute('href', ICONO_IOS[marca]);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLOR_BARRA[marca]);
    document
      .querySelector('meta[name="apple-mobile-web-app-title"]')
      ?.setAttribute('content', NOMBRE_MARCA[marca]);
    try {
      if (marca === 'talita') localStorage.setItem(this.clave, marca);
      else localStorage.removeItem(this.clave);
    } catch {
      // Sin almacenamiento (modo privado): vale para esta visita.
    }
  }

  private leer(): Marca {
    try {
      return localStorage.getItem(this.clave) === 'talita' ? 'talita' : 'centro';
    } catch {
      return 'centro';
    }
  }
}

/** Títulos de pestaña con el nombre de la marca ("Agenda · Talita Note"). */
@Injectable({ providedIn: 'root' })
export class TituloConMarca extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly marca = inject(MarcaService);

  override updateTitle(estado: RouterStateSnapshot): void {
    const titulo = this.buildTitle(estado) ?? NOMBRE_MARCA.centro;
    const nombre = NOMBRE_MARCA[this.marca.marca()];
    this.title.setTitle(titulo.replace(/Centro Integral|Talita Note/, nombre));
  }
}

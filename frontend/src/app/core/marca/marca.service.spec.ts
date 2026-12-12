import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import type { DatosSesion } from '../auth/auth.models';
import { MarcaService } from './marca.service';

function sesionCon(codigo: string): DatosSesion {
  return { centro: { id: 'c1', nombre: 'Prueba', plan: { codigo } } } as unknown as DatosSesion;
}

describe('MarcaService', () => {
  const sesion = signal<DatosSesion | null>(null);

  beforeEach(() => {
    localStorage.clear();
    sesion.set(null);
    document.documentElement.removeAttribute('data-marca');
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: { sesion } }],
    });
  });

  it('sin sesión ni marca guardada queda Centro Integral', () => {
    const marca = TestBed.inject(MarcaService);
    TestBed.tick();
    expect(marca.marca()).toBe('centro');
    expect(document.documentElement.hasAttribute('data-marca')).toBe(false);
  });

  it('el plan Individual se ve como Talita Note y se recuerda', () => {
    const marca = TestBed.inject(MarcaService);
    sesion.set(sesionCon('individual'));
    TestBed.tick();
    expect(marca.marca()).toBe('talita');
    expect(document.documentElement.getAttribute('data-marca')).toBe('talita');
    expect(localStorage.getItem('ci-marca')).toBe('talita');
  });

  it('un centro vuelve a Centro Integral y olvida la marca', () => {
    localStorage.setItem('ci-marca', 'talita');
    const marca = TestBed.inject(MarcaService);
    expect(marca.marca()).toBe('talita');
    sesion.set(sesionCon('centro-completo'));
    TestBed.tick();
    expect(marca.marca()).toBe('centro');
    expect(document.documentElement.hasAttribute('data-marca')).toBe(false);
    expect(localStorage.getItem('ci-marca')).toBeNull();
  });
});

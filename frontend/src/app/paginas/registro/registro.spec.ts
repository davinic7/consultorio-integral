import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RegistroApi } from '../../core/api/api';
import type { OfertaRegistro } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { Registro } from './registro';

const ABIERTO: OfertaRegistro = {
  abierto: true,
  diasPrueba: 14,
  planes: [
    {
      codigo: 'individual',
      nombre: 'Individual',
      precioMensual: 15000,
      maxProfesionales: 1,
      maxSalas: null,
      maxUsuarios: 2,
      modulos: ['agenda', 'pacientes'],
    },
    {
      codigo: 'centro',
      nombre: 'Centro',
      precioMensual: 0,
      maxProfesionales: null,
      maxSalas: null,
      maxUsuarios: null,
      modulos: ['agenda'],
    },
  ],
};

describe('Registro', () => {
  const registrar = vi.fn();

  async function crear(oferta: OfertaRegistro) {
    registrar.mockReset().mockResolvedValue({});
    await TestBed.configureTestingModule({
      imports: [Registro],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { registrar } },
        { provide: RegistroApi, useValue: { oferta: () => Promise.resolve(oferta) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Registro);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  const escribir = (el: HTMLElement, nombre: string, valor: string) => {
    const input = el.querySelector(`[formControlName=${nombre}]`) as HTMLInputElement;
    input.value = valor;
    input.dispatchEvent(new Event('input'));
  };

  it('cerrado: lo dice y manda a ingresar', async () => {
    const { el } = await crear({ abierto: false, diasPrueba: 0, planes: [] });
    expect(el.textContent).toContain('El registro está cerrado');
    expect(el.querySelector('form')).toBeNull();
  });

  it('muestra los planes con su precio y lo que incluyen', async () => {
    const { el } = await crear(ABIERTO);
    expect(el.textContent).toContain('Probalo 14 días');
    const planes = Array.from(el.querySelectorAll('.registro__plan')).map((p) =>
      p.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(planes[0]).toContain('Individual');
    expect(planes[0]).toMatch(/15\.000/);
    expect(planes[1]).toContain('Precio a convenir');
    expect(el.querySelector('.registro__detalle')?.textContent).toContain('1 profesional');
  });

  it('registra el centro, con su ficha de profesional, y entra', async () => {
    const { fixture, el } = await crear(ABIERTO);
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    escribir(el, 'centro', 'Consultorio Ríos');
    escribir(el, 'nombre', 'Laura Ríos');
    escribir(el, 'email', 'laura@x.com');
    escribir(el, 'password', 'clave-larga-123');
    fixture.detectChanges();
    // Sin apellido ni disciplina, con «Atiendo pacientes» tildado, no sigue.
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(registrar).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Completá tu apellido y tu disciplina');
    escribir(el, 'apellido', 'Ríos');
    escribir(el, 'disciplina', 'Psicología');
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(registrar).toHaveBeenCalledWith({
      centro: 'Consultorio Ríos',
      plan: 'individual',
      admin: { nombre: 'Laura Ríos', email: 'laura@x.com', password: 'clave-larga-123' },
      atiende: { nombre: 'Laura', apellido: 'Ríos', disciplina: 'Psicología' },
    });
    expect(navegar).toHaveBeenCalledWith('/');
  });
});

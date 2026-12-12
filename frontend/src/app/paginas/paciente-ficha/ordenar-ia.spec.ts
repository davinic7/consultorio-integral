import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { type EstadoIa, IaLocalService } from '../../core/ia/ia-local.service';
import { OrdenarIa } from './ordenar-ia';

class IaFalsa {
  readonly estado = signal<EstadoIa>('sin-revisar');
  readonly motivo = signal<string | null>(null);
  readonly avance = signal(0);
  readonly bytes = signal<number | null>(930_000_000);
  proximo: EstadoIa = 'no-disponible';
  respuesta: string | null = null;
  pedidos = 0;
  async revisar(): Promise<EstadoIa> {
    this.estado.set(this.proximo);
    if (this.proximo === 'no-disponible') this.motivo.set('este navegador no tiene WebGPU');
    return this.proximo;
  }
  async ordenar(): Promise<string | null> {
    this.pedidos++;
    this.estado.set('lista');
    return this.respuesta;
  }
  async borrar(): Promise<void> {
    this.estado.set('sin-bajar');
  }
}

@Component({
  imports: [OrdenarIa],
  template: `<app-ordenar-ia [texto]="texto()" (cambiar)="texto.set($event)" />`,
})
class Anfitrion {
  readonly texto = signal('');
}

async function armar(texto: string, ia: IaFalsa) {
  TestBed.configureTestingModule({
    imports: [Anfitrion],
    providers: [{ provide: IaLocalService, useValue: ia }],
  });
  const f = TestBed.createComponent(Anfitrion);
  f.componentInstance.texto.set(texto);
  f.detectChanges();
  const boton = (t: string) =>
    [...(f.nativeElement as HTMLElement).querySelectorAll('button')].find((b) =>
      b.textContent?.includes(t),
    ) as HTMLButtonElement | undefined;
  const tocar = async (t: string) => {
    boton(t)!.click();
    await new Promise((r) => setTimeout(r));
    f.detectChanges();
  };
  return { f, boton, tocar, texto: () => f.componentInstance.texto() };
}

describe('Ordenar en partes', () => {
  it('sin IA en el celular, ordena por palabras clave y se puede deshacer', async () => {
    const ia = new IaFalsa();
    const t = await armar('motivo le cuesta leer plan seguir con lectura', ia);
    await t.tocar('Ordenar en partes');
    expect(t.texto()).toBe('Motivo\nLe cuesta leer\n\nPlan\nSeguir con lectura\n');
    expect(t.f.nativeElement.textContent).toContain('no puede usar la IA');
    expect(t.f.nativeElement.textContent).toContain('palabras clave');
    await t.tocar('Deshacer');
    expect(t.texto()).toBe('motivo le cuesta leer plan seguir con lectura');
  });

  it('antes de bajar el modelo avisa el tamaño y no baja nada sin el sí', async () => {
    const ia = new IaFalsa();
    ia.proximo = 'sin-bajar';
    const t = await armar('Vino contento. Jugamos.', ia);
    await t.tocar('Ordenar en partes');
    expect(t.f.nativeElement.textContent).toContain('887 MB');
    expect(ia.pedidos).toBe(0);
    await t.tocar('Usar palabras clave');
    expect(ia.pedidos).toBe(0);
    expect(t.texto()).toBe('Vino contento. Jugamos.');
    expect(t.f.nativeElement.textContent).toContain('no hay nada para mover');
  });

  it('con el sí, ordena con la IA', async () => {
    const ia = new IaFalsa();
    ia.proximo = 'sin-bajar';
    ia.respuesta = 'Motivo\nVino contento.\n\nDesarrollo de la sesión\nJugamos.\n';
    const t = await armar('Vino contento. Jugamos.', ia);
    await t.tocar('Ordenar en partes');
    await t.tocar('Bajar 887 MB');
    expect(ia.pedidos).toBe(1);
    expect(t.texto()).toBe(ia.respuesta);
    expect(t.f.nativeElement.textContent).toContain('IA del celular');
    expect(t.boton('Borrar la IA del celular')).toBeTruthy();
  });

  it('si la IA no contesta bien, usa palabras clave', async () => {
    const ia = new IaFalsa();
    ia.proximo = 'bajada';
    const t = await armar('motivo no lee', ia);
    await t.tocar('Ordenar en partes');
    expect(t.texto()).toBe('Motivo\nNo lee\n');
    expect(t.f.nativeElement.textContent).toContain('La IA no pudo ordenarlo');
  });
});

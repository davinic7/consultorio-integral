import { Component, computed, inject, input, output, signal } from '@angular/core';
import { IaLocalService, tamanoLegible } from '../../core/ia/ia-local.service';
import { ordenarPorPalabrasClave } from '../../core/ia/ordenar';

/**
 * «Ordenar en partes» (Talita Note): pone cada oración de la evolución en su parte
 * de la guía (motivo, desarrollo de la sesión, observaciones, plan) con la IA del
 * celular. Si el celular no puede, o la persona no quiere bajar el modelo, ordena
 * por palabras clave. Siempre se puede deshacer (decisiones §33).
 */
@Component({
  selector: 'app-ordenar-ia',
  templateUrl: './ordenar-ia.html',
  styleUrl: './ordenar-ia.scss',
})
export class OrdenarIa {
  readonly texto = input.required<string>();
  /** Texto ya ordenado: el panel lo guarda igual que lo escrito. */
  readonly cambiar = output<string>();

  protected readonly ia = inject(IaLocalService);
  protected readonly ofrecerBajada = signal(false);
  protected readonly aviso = signal<string | null>(null);
  private readonly anterior = signal<{ antes: string; despues: string } | null>(null);

  protected readonly tamano = computed(() => {
    const b = this.ia.bytes();
    return b ? tamanoLegible(b) : '';
  });
  protected readonly porcentaje = computed(() => Math.round(this.ia.avance() * 100));
  protected readonly ocupada = computed(() => ['cargando', 'ordenando'].includes(this.ia.estado()));
  /** Deshacer solo mientras el texto sigue como lo dejó el orden (si se escribió encima, no). */
  protected readonly puedeDeshacer = computed(() => this.anterior()?.despues === this.texto());
  protected readonly modeloGuardado = computed(() =>
    ['bajada', 'lista'].includes(this.ia.estado()),
  );

  async ordenar(): Promise<void> {
    this.aviso.set(null);
    const estado = await this.ia.revisar();
    if (estado === 'no-disponible') {
      return this.porPalabras(`Este celular no puede usar la IA: ${this.ia.motivo()}.`);
    }
    if (estado === 'sin-bajar') {
      this.ofrecerBajada.set(true);
      return;
    }
    await this.conIa();
  }

  /** La persona aceptó bajar el modelo. */
  async bajar(): Promise<void> {
    this.ofrecerBajada.set(false);
    await this.conIa();
  }

  /** La persona prefirió no bajarlo: palabras clave. */
  noBajar(): void {
    this.ofrecerBajada.set(false);
    this.porPalabras();
  }

  private async conIa(): Promise<void> {
    const antes = this.texto();
    const ordenado = await this.ia.ordenar(antes);
    // Si se escribió o dictó mientras pensaba, no se pisa.
    if (this.texto() !== antes) {
      this.aviso.set('El texto cambió mientras se ordenaba: probá de nuevo.');
      return;
    }
    if (ordenado === null) {
      const motivo =
        this.ia.estado() === 'no-disponible'
          ? `Este celular no puede usar la IA: ${this.ia.motivo()}.`
          : 'La IA no pudo ordenarlo.';
      return this.porPalabras(motivo);
    }
    this.aplicar(
      antes,
      ordenado,
      'Ordenado con la IA del celular, sin internet. Revisalo antes de guardar.',
    );
  }

  private porPalabras(motivo = ''): void {
    const antes = this.texto();
    const ordenado = ordenarPorPalabrasClave(antes);
    const prefijo = motivo ? `${motivo} ` : '';
    if (ordenado.trim() === antes.trim()) {
      this.aviso.set(
        `${prefijo}Por palabras clave no hay nada para mover: decí o escribí «motivo», «desarrollo de la sesión», «observaciones» o «plan» antes de cada parte.`,
      );
      return;
    }
    this.aplicar(
      antes,
      ordenado,
      `${prefijo}Lo ordené por palabras clave. Revisalo antes de guardar.`,
    );
  }

  private aplicar(antes: string, despues: string, mensaje: string): void {
    this.anterior.set({ antes, despues });
    this.cambiar.emit(despues);
    this.aviso.set(mensaje);
  }

  deshacer(): void {
    const a = this.anterior();
    if (!a) return;
    this.anterior.set(null);
    this.cambiar.emit(a.antes);
    this.aviso.set(null);
  }

  async borrarModelo(): Promise<void> {
    await this.ia.borrar();
    this.aviso.set('Borré la IA de este celular. Si la volvés a usar, se baja de nuevo.');
  }
}

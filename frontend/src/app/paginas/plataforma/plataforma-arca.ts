import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { mensajeDeError, PlataformaApi } from '../../core/api/api';
import type { DelegacionArca, ModoArcaReal, ProveedorArca } from '../../core/api/modelos';
import { CampoFormato } from '../../core/formulario/campo-formato';
import { formatearCuit } from '../../core/formulario/formato';
import { ResultadoAccion } from '../../core/formulario/resultado-accion';

const NOMBRE_AMBIENTE: Record<ModoArcaReal, string> = {
  homologacion: 'Homologación (pruebas)',
  produccion: 'Producción',
};

/** Lo que se edita de cada ambiente antes de guardarlo. */
interface Edicion {
  cuit: string;
  alias: string;
  certificado: string;
}

/**
 * ARCA por delegación (docs/decisiones.md §24): el certificado del sistema, por
 * ambiente, y la aprobación de cada CUIT que delegó en él. La clave privada se
 * genera en el servidor; acá solo se descarga el pedido y se sube el certificado.
 */
@Component({
  selector: 'app-plataforma-arca',
  imports: [FormsModule, CampoFormato, ResultadoAccion],
  styles: `
    .ambientes {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
      gap: 1rem;
    }
    .ambiente {
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .grilla {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
      gap: 0.75rem;
    }
    textarea {
      display: block;
      margin-bottom: 0.5rem;
      box-sizing: border-box;
      width: 100%;
      min-height: 6rem;
      font-family: var(--oc-mono, monospace);
      font-size: 0.75rem;
    }
    .num {
      white-space: nowrap;
    }
  `,
  template: `
    <section class="seccion" aria-labelledby="arca-t">
      <h2 id="arca-t">Facturación ARCA por delegación</h2>
      <p class="oc-suave">
        Con el certificado del sistema, los centros y profesionales facturan sin tramitar uno
        propio: en ARCA delegan «Facturación electrónica» en este CUIT. Las facturas salen con el
        CUIT de cada uno. La clave privada se genera y queda cifrada en el servidor.
      </p>

      <div class="ambientes">
        @for (p of ambientes(); track p.modo) {
          @let e = edicion[p.modo];
          <article class="oc-tarjeta ambiente">
            <h3>{{ nombreAmbiente[p.modo] }}</h3>
            <p>
              @if (p.tieneCertificado) {
                <span class="oc-estado oc-estado--ok">Certificado cargado</span>
                vence el {{ fecha(p.certificadoVence) }}.
              } @else if (p.tieneClave) {
                <span class="oc-estado oc-estado--aviso">Falta el certificado</span>
              } @else {
                <span class="oc-estado">Sin certificado</span>
              }
            </p>
            <form class="grilla" (ngSubmit)="guardarDatos(p.modo)">
              <label class="oc-campo">
                CUIT del sistema
                <input appFormato="cuit" [name]="'cuit-' + p.modo" [(ngModel)]="e.cuit" />
              </label>
              <label class="oc-campo">
                Alias en ARCA
                <input
                  [name]="'alias-' + p.modo"
                  [(ngModel)]="e.alias"
                  placeholder="centrointegral"
                />
              </label>
              <div class="acciones" style="grid-column: 1 / -1">
                <button type="submit" class="oc-btn oc-btn--chico" [disabled]="ocupado()">
                  Guardar
                </button>
                <app-resultado
                  [ok]="origen() === p.modo + ':datos' && mensaje()"
                  [error]="origen() === p.modo + ':datos' ? error() : null"
                />
              </div>
            </form>
            <ol class="pasos">
              <li>
                <div class="acciones">
                  <button
                    type="button"
                    class="oc-btn oc-btn--chico"
                    (click)="pedirCertificado(p)"
                    [disabled]="ocupado() || !p.cuit"
                  >
                    Generar pedido de certificado
                  </button>
                  <app-resultado
                    [ok]="origen() === p.modo + ':pedido' && mensaje()"
                    [error]="origen() === p.modo + ':pedido' ? error() : null"
                  />
                </div>
                <small class="oc-suave">
                  Se descarga el .csr. En ARCA:
                  @if (p.modo === 'homologacion') {
                    WSASS → «Nuevo certificado» con el alias, y «Crear autorización a servicio» para
                    <span class="oc-mono">wsfe</span>.
                  } @else {
                    «Administración de certificados digitales» → agregar el alias → subir el pedido.
                    Después, en «Administrador de relaciones», autorizá «Facturación electrónica»
                    para ese certificado.
                  }
                </small>
              </li>
              <li>
                <textarea
                  [(ngModel)]="e.certificado"
                  [name]="'crt-' + p.modo"
                  placeholder="-----BEGIN CERTIFICATE-----"
                  aria-label="Certificado de ARCA"
                ></textarea>
                <div class="acciones">
                  <button
                    type="button"
                    class="oc-btn oc-btn--chico oc-btn--primario"
                    (click)="guardarCertificado(p.modo)"
                    [disabled]="ocupado() || !e.certificado.trim()"
                  >
                    Guardar certificado
                  </button>
                  <app-resultado
                    [ok]="origen() === p.modo + ':certificado' && mensaje()"
                    [error]="origen() === p.modo + ':certificado' ? error() : null"
                  />
                </div>
              </li>
              <li>
                <div class="acciones">
                  <button
                    type="button"
                    class="oc-btn oc-btn--chico"
                    (click)="probar(p.modo)"
                    [disabled]="ocupado() || !p.tieneCertificado"
                  >
                    Probar conexión
                  </button>
                  <app-resultado
                    [ok]="origen() === p.modo + ':probar' && mensaje()"
                    [error]="origen() === p.modo + ':probar' ? error() : null"
                  />
                </div>
              </li>
            </ol>
          </article>
        }
      </div>

      <h3>Delegaciones de los centros</h3>
      <p class="oc-suave">
        Aprobá un CUIT solo si sabés que es de ese centro o profesional: con la aprobación, el
        sistema factura en su nombre. Si después cambia el CUIT, vuelve a quedar sin aprobar.
      </p>
      @if (origen() === 'delegacion' && error(); as e) {
        <p class="oc-alerta oc-alerta--error" role="alert">{{ e }}</p>
      }
      @if (delegaciones().length) {
        <div class="oc-tabla-caja">
          <table class="oc-tabla">
            <thead>
              <tr>
                <th>Centro</th>
                <th>Emisor</th>
                <th>CUIT</th>
                <th>Ambiente</th>
                <th>Estado</th>
                <th><span class="visualmente-oculto">Acción</span></th>
              </tr>
            </thead>
            <tbody>
              @for (d of delegaciones(); track d.configId) {
                <tr>
                  <td>{{ d.centro }}</td>
                  <td>
                    {{ d.emisor ?? 'El centro' }}{{ d.razonSocial ? ' · ' + d.razonSocial : '' }}
                  </td>
                  <td class="oc-mono num">{{ cuit(d.cuit) }}</td>
                  <td>
                    {{
                      d.modo === 'produccion'
                        ? 'Producción'
                        : d.modo === 'homologacion'
                          ? 'Homologación'
                          : 'Simulado'
                    }}
                  </td>
                  <td>
                    @if (d.aprobada) {
                      <span class="oc-estado oc-estado--ok">Aprobada</span>
                    } @else {
                      <span class="oc-estado oc-estado--aviso">Pendiente</span>
                    }
                  </td>
                  <td>
                    @if (d.aprobada) {
                      <button
                        type="button"
                        class="enlace"
                        (click)="aprobar(d, false)"
                        [disabled]="ocupado()"
                      >
                        Quitar
                      </button>
                    } @else {
                      <button
                        type="button"
                        class="oc-btn oc-btn--chico oc-btn--primario"
                        (click)="aprobar(d, true)"
                        [disabled]="ocupado() || !d.cuit"
                      >
                        Aprobar
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <p class="oc-suave">Ningún centro eligió todavía facturar por delegación.</p>
      }
    </section>
  `,
})
export class PlataformaArca implements OnInit {
  private readonly api = inject(PlataformaApi);

  protected readonly ambientes = signal<ProveedorArca[]>([]);
  protected readonly delegaciones = signal<DelegacionArca[]>([]);
  protected readonly ocupado = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly mensaje = signal<string | null>(null);
  /** Botón junto al que va el resultado: "homologacion:datos", "delegacion", etc. */
  protected readonly origen = signal<string | null>(null);
  protected readonly nombreAmbiente = NOMBRE_AMBIENTE;
  protected readonly edicion: Record<ModoArcaReal, Edicion> = {
    homologacion: { cuit: '', alias: '', certificado: '' },
    produccion: { cuit: '', alias: '', certificado: '' },
  };
  protected readonly cuit = (c: string | null) => (c ? formatearCuit(c) : '—');
  protected readonly fecha = (iso: string | null) =>
    iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—';

  ngOnInit(): void {
    void this.cargar();
  }

  protected guardarDatos(modo: ModoArcaReal) {
    const e = this.edicion[modo];
    return this.hacer(`${modo}:datos`, async () => {
      this.mostrar(
        await this.api.guardarArca(modo, { cuit: e.cuit, alias: e.alias.trim() || null }),
      );
      this.mensaje.set('Guardado.');
    });
  }

  protected pedirCertificado(p: ProveedorArca) {
    if (
      p.tieneClave &&
      !confirm(
        'Ya hay una clave generada. Un pedido nuevo la reemplaza y deja sin efecto el certificado actual. ¿Seguir?',
      )
    )
      return;
    return this.hacer(`${p.modo}:pedido`, async () => {
      const { csr } = await this.api.pedirCertificadoArca(p.modo);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csr], { type: 'application/pkcs10' }));
      a.download = `pedido-arca-sistema-${p.modo}.csr`;
      a.click();
      this.mostrar(await this.api.arca());
      this.mensaje.set('Pedido descargado.');
    });
  }

  protected guardarCertificado(modo: ModoArcaReal) {
    return this.hacer(`${modo}:certificado`, async () => {
      this.mostrar(await this.api.guardarCertificadoArca(modo, this.edicion[modo].certificado));
      this.edicion[modo].certificado = '';
      this.mensaje.set('Certificado guardado.');
    });
  }

  protected probar(modo: ModoArcaReal) {
    return this.hacer(`${modo}:probar`, async () =>
      this.mensaje.set((await this.api.probarArca(modo)).mensaje),
    );
  }

  protected aprobar(d: DelegacionArca, aprobada: boolean) {
    if (
      aprobada &&
      !confirm(
        `¿Aprobar la delegación del CUIT ${this.cuit(d.cuit)} para ${d.emisor ?? d.centro}? El sistema va a poder facturar en su nombre.`,
      )
    )
      return;
    return this.hacer('delegacion', async () =>
      this.delegaciones.set(await this.api.aprobarDelegacion(d, aprobada)),
    );
  }

  private mostrar(lista: ProveedorArca[]): void {
    this.ambientes.set(lista);
    for (const p of lista) {
      this.edicion[p.modo].cuit = p.cuit ?? '';
      this.edicion[p.modo].alias = p.alias ?? '';
    }
  }

  private async hacer(origen: string, op: () => Promise<unknown>): Promise<void> {
    this.origen.set(origen);
    this.ocupado.set(true);
    this.error.set(null);
    this.mensaje.set(null);
    try {
      await op();
    } catch (e) {
      this.error.set(mensajeDeError(e));
    } finally {
      this.ocupado.set(false);
    }
  }

  private async cargar(): Promise<void> {
    try {
      const [ambientes, delegaciones] = await Promise.all([
        this.api.arca(),
        this.api.delegaciones(),
      ]);
      this.mostrar(ambientes);
      this.delegaciones.set(delegaciones);
    } catch (e) {
      this.origen.set('delegacion');
      this.error.set(mensajeDeError(e, 'No se pudo cargar la configuración de ARCA.'));
    }
  }
}

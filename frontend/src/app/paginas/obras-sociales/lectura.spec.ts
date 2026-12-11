import type { PedidoMes } from '../../core/api/modelos';
import { destinoOrden } from './lector-ordenes';
import { leerOrden, leerToken, ubicarCapturas, type SesionParaToken } from './lectura';

const ORDEN = `OSEP Obra Social de los Empleados Publicos
COMPROBANTE AUTORIZACION  Delegacion Capital
Fecha Solicitud: 03/12/2026 10:15
Comprobante: 45678912
Beneficiario: PEREZ JUAN  DNI 30111222
Afiliado 12-345678-00
Practica 33-020200-01 Psicoterapia individual  Cantidad 8,00
Fecha Autorizacion 03/12/2026
Vencimiento 02/01/2027`;

const JUAN = { id: 'pa1', dni: '30.111.222', nroAfiliado: '12-345678-00' };
const ROSA = { id: 'pa2', dni: '27999888', nroAfiliado: '12-111111-00' };

describe('lectura de la foto de una orden', () => {
  it('saca número, fecha, vencimiento, sesiones y reconoce al paciente por el DNI', () => {
    const r = leerOrden(ORDEN, [ROSA, JUAN], '2027-01-05');
    expect(r).toMatchObject({
      esOrden: true,
      pacienteId: 'pa1',
      por: 'dni',
      numero: '45678912',
      fechaEmision: '2026-12-03',
      vence: '2027-01-02',
      venceEstimado: false,
      sesiones: 8,
    });
  });

  it('toma el vencimiento aunque sea futuro y, si no está, lo estima a un mes', () => {
    const r = leerOrden(ORDEN, [JUAN], '2026-12-11');
    expect(r.fechaEmision).toBe('2026-12-03');
    expect(r.vence).toBe('2027-01-02');
    expect(r.venceEstimado).toBe(false);

    const sin = leerOrden(ORDEN.replace('Vencimiento 02/01/2027', ''), [JUAN], '2026-12-11');
    expect(sin.vence).toBe('2027-01-03');
    expect(sin.venceEstimado).toBe(true);
  });

  it('no toma como emisión una fecha futura', () => {
    const r = leerOrden(
      ORDEN.replace('Fecha Solicitud: 03/12/2026', 'Turno 20/12/2026'),
      [JUAN],
      '2026-12-11',
    );
    expect(r.fechaEmision).toBe('2026-12-03');
  });

  it('acepta el DNI con un dígito mal leído sin confundirlo con el número', () => {
    const r = leerOrden(ORDEN.replace('30111222', '30111223'), [ROSA, JUAN], '2027-01-05');
    expect(r).toMatchObject({ pacienteId: 'pa1', por: 'dni_aproximado', numero: '45678912' });
  });

  it('si no lee el DNI, reconoce por el número de afiliado', () => {
    const r = leerOrden(ORDEN.replace('DNI 30111222', ''), [ROSA, JUAN], '2027-01-05');
    expect(r).toMatchObject({ pacienteId: 'pa1', por: 'afiliado' });
  });

  it('corrige la O leída en lugar de cero y avisa si no parece una orden', () => {
    expect(leerOrden(ORDEN.replace('45678912', '4567891O'), [JUAN], '2027-01-05').numero).toBe(
      '45678910',
    );
    const r = leerOrden('foto de un gato', [JUAN], '2027-01-05');
    expect(r).toMatchObject({ esOrden: false, pacienteId: null, numero: '', fechaEmision: '' });
  });
});

describe('lectura de la captura del token', () => {
  it('toma el texto más grande de 6 caracteres, sin los números del afiliado', () => {
    const texto = `Credencial virtual
Nombre PEREZ; JUAN
Afiliado 12-345678-00
Documento 30.111.222
Nacimiento 01/02/1990
9BF2O8
Se renueva en 30 segundos`;
    const palabra = (text: string, alto: number) => ({ text, bbox: { y0: 0, y1: alto } });
    const r = leerToken(texto, [
      palabra('345678', 30),
      palabra('ABCDEF', 12),
      palabra('9BF2O8', 60),
      palabra('Credencial', 18),
    ]);
    expect(r).toEqual({
      token: '9BF208',
      afiliado: '12-345678-00',
      dni: '30111222',
      nombre: 'PEREZ, JUAN',
    });
  });
});

describe('ubicar cada captura en su sesión', () => {
  const ses = (
    prestacionId: string,
    pacienteId: string,
    fecha: string,
    extra: Partial<SesionParaToken> = {},
  ): SesionParaToken => ({
    prestacionId,
    pacienteId,
    fecha,
    token: null,
    sinToken: false,
    estadoCarga: 'pendiente',
    ...extra,
  });
  const sesiones = [
    ses('s2', 'pa1', '2026-12-12'),
    ses('s1', 'pa1', '2026-12-05'),
    ses('s3', 'pa1', '2026-12-19', { token: 'AAA111' }),
    ses('s4', 'pa2', '2026-12-05', { estadoCarga: 'cargada' }),
  ];

  it('va a la primera sesión sin token del paciente, por afiliado o DNI', () => {
    const r = ubicarCapturas(
      [
        { token: '9BF208', afiliado: '12-345678-00' },
        { token: '111aaa', dni: '30111222' },
        { token: 'AAA111', afiliado: '12345678 00' },
        { token: 'X1' },
        { token: 'CCCCCC', dni: '1' },
        { token: 'DDDDDD', afiliado: '12-345678-00' },
        { token: 'EEEEEE', dni: '27999888' },
      ],
      [JUAN, ROSA],
      sesiones,
    );
    expect(r.map((x) => [x.estado, x.prestacionId, x.por])).toEqual([
      ['ok', 's1', 'afiliado'],
      ['ok', 's2', 'dni'],
      ['duplicado', null, 'afiliado'],
      ['invalido', null, null],
      ['sin_paciente', null, null],
      ['sin_sesion', null, 'afiliado'],
      // La sesión cargada no recibe tokens.
      ['sin_sesion', null, 'dni'],
    ]);
    expect(r[1]!.token).toBe('111AAA');
  });

  it('respeta la sesión elegida a mano', () => {
    const r = ubicarCapturas(
      [
        { token: '9BF208', afiliado: '12-345678-00' },
        { token: '111AAA', prestacionId: 's1' },
      ],
      [JUAN, ROSA],
      sesiones,
    );
    expect(r.map((x) => [x.prestacionId, x.por])).toEqual([
      ['s2', 'afiliado'],
      ['s1', 'manual'],
    ]);
  });
});

describe('qué hace guardar la foto de una orden', () => {
  const pedido = (orden: PedidoMes['orden']): PedidoMes => ({
    paciente: { id: 'pa1', nombre: 'Juan', apellido: 'Pérez', dni: null, nroAfiliado: null },
    profesionales: [],
    turnos: 2,
    orden,
    estado: 'lista',
  });
  const orden = (numero: string | null) => ({
    id: 'o1',
    numero,
    fechaEmision: '2026-12-01',
    sesiones: 8,
    usadas: 0,
    foto: null,
  });

  it('completa la pedida, agrega la foto a la misma o crea una nueva', () => {
    const f = { pacienteId: 'pa1', numero: '45678912' };
    expect(destinoOrden(f, [pedido(orden(null))])).toEqual({ tipo: 'completar', ordenId: 'o1' });
    expect(destinoOrden(f, [pedido(orden('45678912'))])).toEqual({ tipo: 'misma', ordenId: 'o1' });
    expect(destinoOrden(f, [pedido(orden('11112222'))])).toEqual({ tipo: 'nueva', ordenId: null });
    expect(destinoOrden(f, [pedido(null)])).toEqual({ tipo: 'nueva', ordenId: null });
    expect(destinoOrden({ ...f, pacienteId: 'otro' }, [pedido(null)])).toBeNull();
  });
});

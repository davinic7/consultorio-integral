import { difierenEnUno, leerOrden } from './orden';

// Texto como lo devuelve el lector de una foto del «Comprobante de autorización».
const TEXTO = `OSEP Obra Social de Empleados Públicos
COMPROBANTE AUTORIZACIÓN N° 45871236
Delegación Capital Fecha 03/11/2026 10:42
Beneficiario 30111222 GIL TOMAS
Afiliado 01-123456-00
Práctica 33-020200-01 PSICOTERAPIA INDIVIDUAL 4,00
Solicitud 03/11/2026 Vencimiento 03/12/2026
Importe $ 12.500,00`;

const PACIENTE = { dni: '30.111.222', nroAfiliado: '01-123456-00' };

describe('leerOrden', () => {
  it('saca número, fechas, sesiones y código de una orden bien leída', () => {
    const r = leerOrden(TEXTO, PACIENTE, '2026-11-26');
    expect(r).toEqual({
      esOrden: true,
      numero: '45871236',
      fechaEmision: '2026-11-03',
      vence: '2026-12-03',
      venceEstimado: false,
      sesiones: 4,
      codigo: '33-020200-01',
      esDelPaciente: true,
    });
  });

  it('tolera la O por cero y calcula el vencimiento si no se leyó', () => {
    const texto = TEXTO.replace('45871236', '4587I236 45871O36').replace(
      'Vencimiento 03/12/2026',
      'Vencimiento ??',
    );
    const r = leerOrden(texto, PACIENTE, '2026-11-26');
    expect(r.numero).toBe('45871036');
    expect(r.vence).toBe('2026-12-03');
    expect(r.venceEstimado).toBe(true);
  });

  it('descarta fechas imposibles (futuras o de hace más de un año)', () => {
    const texto = TEXTO.replaceAll('/2026', '/2028');
    const r = leerOrden(texto, PACIENTE, '2026-11-26');
    expect(r.fechaEmision).toBe('');
    expect(r.vence).toBe('');
  });

  it('reconoce al paciente con un dígito mal leído, o por el afiliado', () => {
    const conError = leerOrden(TEXTO.replace('30111222', '30111282'), PACIENTE, '2026-11-26');
    expect(conError.esDelPaciente).toBe(true);
    // El DNI mal leído no se toma como número de orden.
    expect(conError.numero).toBe('45871236');
    const sinDni = leerOrden(TEXTO.replace('30111222', ''), PACIENTE, '2026-11-26');
    expect(sinDni.esDelPaciente).toBe(true);
  });

  it('avisa si la orden parece de otra persona', () => {
    const r = leerOrden(
      TEXTO.replace('30111222', '27999888'),
      { dni: '30111222', nroAfiliado: null },
      '2026-11-26',
    );
    expect(r.esDelPaciente).toBe(false);
  });

  it('un texto que no es una orden', () => {
    const r = leerOrden('Lista del súper: pan, leche', PACIENTE, '2026-11-26');
    expect(r.esOrden).toBe(false);
    expect(r.numero).toBe('');
    expect(r.sesiones).toBeNull();
  });
});

describe('difierenEnUno', () => {
  it('acepta un dígito cambiado, agregado o perdido', () => {
    expect(difierenEnUno('30111222', '30111282')).toBe(true);
    expect(difierenEnUno('30111222', '3011222')).toBe(true);
    expect(difierenEnUno('30111222', '301112222')).toBe(true);
    expect(difierenEnUno('30111222', '30181282')).toBe(false);
  });
});

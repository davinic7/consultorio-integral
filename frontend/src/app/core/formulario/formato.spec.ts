import {
  cuitValido,
  formatearCuit,
  formatearDni,
  formatearMonto,
  formatearTelefono,
  leerMonto,
  mostrarMonto,
  posicionTras,
  significativosAntes,
  valorDe,
  visibleDe,
} from './formato';

describe('formato de carga', () => {
  it('arma el CUIT con guiones a medida que se escribe', () => {
    expect(formatearCuit('2')).toBe('2');
    expect(formatearCuit('20')).toBe('20');
    expect(formatearCuit('201')).toBe('20-1');
    expect(formatearCuit('2012345678')).toBe('20-12345678');
    expect(formatearCuit('20123456786')).toBe('20-12345678-6');
    expect(formatearCuit('20-12.345.678/6 99')).toBe('20-12345678-6');
  });

  it('valida el dígito verificador del CUIT', () => {
    expect(cuitValido('20-12345678-6')).toBe(true);
    expect(cuitValido('20123456786')).toBe(true);
    expect(cuitValido('20-12345678-3')).toBe(false);
    expect(cuitValido('2012345678')).toBe(false);
    expect(cuitValido('30-71234567-1')).toBe(true);
  });

  it('pone los puntos del DNI', () => {
    expect(formatearDni('3')).toBe('3');
    expect(formatearDni('1234')).toBe('1.234');
    expect(formatearDni('30111222')).toBe('30.111.222');
    expect(formatearDni('30.111.222')).toBe('30.111.222');
    expect(formatearDni('5.123.456')).toBe('5.123.456');
  });

  it('agrupa el teléfono con el código de área', () => {
    expect(formatearTelefono('3834123456')).toBe('383 412-3456');
    expect(formatearTelefono('1141234567')).toBe('11 4123-4567');
    expect(formatearTelefono('4123456')).toBe('412-3456');
    expect(formatearTelefono('383')).toBe('383');
    expect(formatearTelefono('38341')).toBe('383 41');
    expect(formatearTelefono('3834123')).toBe('383 4123');
    expect(formatearTelefono('38341234')).toBe('383 412-34');
    expect(formatearTelefono('41234')).toBe('412-34');
    expect(formatearTelefono('154123456')).toBe('15 412-3456');
    expect(formatearTelefono('383154123456')).toBe('383 15 412-3456');
    expect(formatearTelefono('+5493834123456')).toBe('+54 9 383 412-3456');
    expect(formatearTelefono('5493834123456')).toBe('+54 9 383 412-3456');
    expect(formatearTelefono('+')).toBe('+');
    expect(formatearTelefono('')).toBe('');
  });

  it('formatea montos con puntos de miles y coma decimal', () => {
    expect(formatearMonto('12500')).toBe('12.500');
    expect(formatearMonto('1234567')).toBe('1.234.567');
    expect(formatearMonto('12500,')).toBe('12.500,');
    expect(formatearMonto('12500,5')).toBe('12.500,5');
    expect(formatearMonto('12500,567')).toBe('12.500,56');
    expect(formatearMonto(',5')).toBe('0,5');
    expect(formatearMonto('$ 12.500,50')).toBe('12.500,50');
    expect(formatearMonto('007')).toBe('7');
    expect(formatearMonto('-50')).toBe('50');
    expect(formatearMonto('')).toBe('');
  });

  it('lee y muestra montos', () => {
    expect(leerMonto('12.500,50')).toBe(12500.5);
    expect(leerMonto('12.500')).toBe(12500);
    expect(leerMonto('')).toBeNull();
    expect(mostrarMonto(12500)).toBe('12.500');
    expect(mostrarMonto(12500.5)).toBe('12.500,50');
    expect(mostrarMonto('8000.00')).toBe('8.000');
    expect(mostrarMonto(null)).toBe('');
  });

  it('entrega al formulario el valor limpio', () => {
    expect(valorDe('cuit', '20-12345678-6')).toBe('20123456786');
    expect(valorDe('dni', '30.111.222')).toBe('30111222');
    expect(valorDe('telefono', '383 412-3456')).toBe('383 412-3456');
    expect(valorDe('monto', '1.500,25')).toBe(1500.25);
    expect(valorDe('monto', '')).toBeNull();
    expect(visibleDe('cuit', '20123456786')).toBe('20-12345678-6');
    expect(visibleDe('dni', null)).toBe('');
    expect(visibleDe('monto', 1500)).toBe('1.500');
  });

  it('calcula dónde dejar el cursor después de formatear', () => {
    // Escribió "1250|0" → "12.50|0": quedan 4 dígitos antes del cursor.
    const n = significativosAntes('12500', 4, 'monto');
    expect(posicionTras('12.500', n, 'monto')).toBe(5);
    // En el CUIT los guiones no cuentan.
    expect(posicionTras('20-12345678-6', significativosAntes('201', 3, 'cuit'), 'cuit')).toBe(4);
    expect(posicionTras('+', 0, 'telefono')).toBe(1);
  });
});

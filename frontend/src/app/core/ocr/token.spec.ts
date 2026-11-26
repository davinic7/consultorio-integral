import { leerToken, lineaDeToken } from './token';

const TEXTO = `Credencial virtual
Nombre GIL TOMAS
Afiliado 01-123456-00
Documento 30.111.222
Nacimiento 12/03/1990
9BF2O8
Vence en 45 segundos`;

const palabras = [
  { texto: '123456', alto: 30 },
  { texto: '9BF2O8', alto: 60 },
  { texto: 'CAFE12', alto: 20 },
  { texto: 'Documento', alto: 14 },
];

describe('leerToken', () => {
  it('el token es la palabra hexadecimal más grande, con la O como cero', () => {
    expect(leerToken(TEXTO, palabras)).toEqual({
      token: '9BF208',
      afiliado: '01-123456-00',
      dni: '30111222',
    });
  });

  it('no confunde con el token un número del afiliado o de la fecha de nacimiento', () => {
    const r = leerToken(TEXTO, [
      { texto: '123456', alto: 90 },
      { texto: '031990', alto: 80 },
      { texto: 'AB12CD', alto: 40 },
    ]);
    expect(r.token).toBe('AB12CD');
  });

  it('línea para cargar: token y afiliado o DNI; sin token, nada', () => {
    expect(lineaDeToken({ token: 'AB12CD', afiliado: '01-123456-00', dni: '30111222' })).toBe(
      'AB12CD 01-123456-00',
    );
    expect(lineaDeToken({ token: 'AB12CD', afiliado: '', dni: '30111222' })).toBe(
      'AB12CD 30111222',
    );
    expect(lineaDeToken({ token: '', afiliado: '01-123456-00', dni: '' })).toBeNull();
  });
});

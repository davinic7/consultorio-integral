import type { PedidoMes } from '../../core/api/modelos';
import { destinoOrden } from './lector-ordenes';
import {
  leerOrden,
  leerToken,
  momentoDeCaptura,
  separarNombre,
  ubicarCapturas,
  type SesionParaToken,
} from './lectura';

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
      nacimiento: '1990-02-01',
      hora: '',
      quedan: null,
    });
  });

  // Como lee el OCR la pantalla "Credenciales" de la app de OSEP (datos inventados).
  const CREDENCIAL = `20:50 ©

Credenciales

TOKEN

TITULAR

OSEP

7C1E2A

OBRA SOCIAL DE LOS EMPLEADOS PUBLICOS

Se renovara en 01:12

Nombre GOMEZ PAZ, ANA LAURA

segundos

Numero afiliado 12-345678-00

Documento 30111222

Fecha nacimiento 05/06/1988
`;
  const w = (text: string, y0: number, alto = 16) => ({ text, bbox: { y0, y1: y0 + alto } });
  const PALABRAS = [
    w('20:50', 27, 17),
    w('Credenciales', 99, 18),
    w('TOKEN', 172, 17),
    w('TITULAR', 196, 18),
    w('OSEP', 194, 55),
    w('7C1E2A', 217, 24),
    w('Se', 273),
    w('renovara', 273),
    w('01:12', 273, 17),
    w('Nombre', 311, 15),
    w('GOMEZ', 309, 21),
    w('12-345678-00', 368, 17),
    w('30111222', 427, 16),
    w('05/06/1988', 485, 19),
  ];

  it('lee la pantalla de credenciales de la app de OSEP', () => {
    expect(leerToken(CREDENCIAL, PALABRAS)).toEqual({
      token: '7C1E2A',
      afiliado: '12-345678-00',
      dni: '30111222',
      nombre: 'GOMEZ PAZ, ANA LAURA',
      nacimiento: '1988-06-05',
      hora: '20:50',
      quedan: 72,
    });
    expect(separarNombre('GOMEZ PAZ, ANA LAURA')).toEqual({
      apellido: 'Gomez Paz',
      nombre: 'Ana Laura',
    });
    expect(separarNombre('NUÑEZ MARIA')).toEqual({ apellido: 'Nuñez', nombre: 'Maria' });
  });

  it('la hora de la barra del celular solo si está arriba del título', () => {
    const sinBarra = PALABRAS.filter((p) => p.text !== '20:50');
    expect(leerToken(CREDENCIAL, sinBarra).hora).toBe('');
    // Sin título no se sabe qué es la barra: el contador no se toma como hora.
    expect(leerToken('01:12', [w('01:12', 10)]).hora).toBe('');
  });

  it('cuándo se sacó: del nombre del archivo, de la barra o de la fecha del archivo', () => {
    const local = (f: string, h: string) => new Date(`${f}T${h}:00`).getTime();
    // Captura del celular: fecha y hora en el nombre.
    expect(
      momentoDeCaptura({ name: 'Screenshot_20261125-205012_OSEP.jpg', lastModified: 0 }, '09:00'),
    ).toMatchObject({ fecha: '2026-11-25', hora: '20:50', fuente: 'nombre' });
    // De WhatsApp: el día del nombre y la hora de la barra del celular.
    const wa = momentoDeCaptura(
      { name: 'IMG-20261125-WA0081.jpg', lastModified: local('2026-12-11', '18:52') },
      '20:50',
    );
    expect(wa).toMatchObject({ fecha: '2026-11-25', hora: '20:50', fuente: 'nombre' });
    expect(wa.instante).toBe(new Date('2026-11-25T20:50:00').toISOString());
    // Sin hora en la barra y el archivo de otro día: solo el día.
    expect(
      momentoDeCaptura(
        { name: 'IMG-20261125-WA0081.jpg', lastModified: local('2026-12-11', '18:52') },
        '',
      ),
    ).toMatchObject({ fecha: '2026-11-25', hora: '', instante: null });
    // Sin fecha en el nombre: la del archivo.
    expect(
      momentoDeCaptura({ name: 'credencial.png', lastModified: local('2026-12-03', '10:05') }, ''),
    ).toMatchObject({ fecha: '2026-12-03', hora: '10:05', fuente: 'archivo' });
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
      // Sin sesión libre: se guarda con el paciente hasta que la tenga.
      ['guardar', null, 'afiliado'],
      // La sesión cargada no recibe tokens.
      ['guardar', null, 'dni'],
    ]);
    expect(r[1]!.token).toBe('111AAA');
  });

  it('pide revisar si el nombre leído no es el de la ficha, salvo que se elija a mano', () => {
    const conApellido = [
      { ...JUAN, apellido: 'Pérez' },
      { ...ROSA, apellido: 'Ríos' },
    ];
    const r = ubicarCapturas(
      [
        { token: '9BF208', afiliado: '12-345678-00', nombre: 'PEREZ, JUAN' },
        { token: '111AAA', afiliado: '12-345678-00', nombre: 'GOMEZ, ANA' },
        { token: '222BBB', afiliado: '12-345678-00', nombre: 'GOMEZ, ANA', pacienteId: 'pa1' },
        { token: '333CCC', afiliado: '12-345678-00', nombre: '' },
      ],
      conApellido,
      sesiones,
    );
    expect(r.map((x) => [x.estado, x.prestacionId])).toEqual([
      ['ok', 's1'],
      ['revisar', null],
      ['ok', 's2'],
      ['guardar', null],
    ]);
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

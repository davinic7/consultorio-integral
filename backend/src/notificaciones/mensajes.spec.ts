import { TipoAviso } from '../generated/prisma/client.js';
import {
  avisoDeCampana,
  avisoProximaConsulta,
  avisoResumenDelDia,
  nombreCorto,
  nombreDispositivo,
} from './mensajes.js';

describe('Textos de los avisos al celular', () => {
  it('abrevia el nombre: primer nombre e inicial del apellido', () => {
    expect(nombreCorto('Ana María', 'gómez')).toBe('Ana G.');
    expect(nombreCorto('Juan', '')).toBe('Juan');
  });

  it('próxima consulta, con y sin nombre ni lugar', () => {
    const base = { turnoId: 't1', hora: '10:30', lugar: null, paciente: null };
    expect(avisoProximaConsulta({ ...base, minutosQueFaltan: 15 }).cuerpo).toBe(
      'En 15 minutos',
    );
    expect(avisoProximaConsulta({ ...base, minutosQueFaltan: 0 }).cuerpo).toBe(
      'Ya empieza',
    );
    expect(
      avisoProximaConsulta({
        ...base,
        minutosQueFaltan: 90,
        lugar: 'Consultorio 2',
        paciente: 'Ana G.',
      }),
    ).toEqual({
      titulo: 'Consulta a las 10:30',
      cuerpo: 'En 1 hora y 30 min con Ana G. · Consultorio 2',
      url: '/asistencia',
      etiqueta: 'consulta-t1',
    });
    expect(
      avisoProximaConsulta({ ...base, minutosQueFaltan: 120 }).cuerpo,
    ).toBe('En 2 horas');
  });

  it('resumen del día', () => {
    expect(
      avisoResumenDelDia('2030-01-01', [{ hora: '09:00', paciente: null }]),
    ).toMatchObject({ titulo: 'Hoy tenés 1 consulta', cuerpo: 'A las 09:00.' });
    expect(
      avisoResumenDelDia('2030-01-01', [
        { hora: '09:00', paciente: 'Ana G.' },
        { hora: '10:00', paciente: 'Juan P.' },
      ]).cuerpo,
    ).toBe('09:00 Ana G. · 10:00 Juan P.');
  });

  it('aviso de la campana sin detalle por defecto', () => {
    const aviso = {
      id: 'a1',
      tipo: TipoAviso.cud_vencido,
      mensaje: 'El CUD de Pérez, Juan venció',
    };
    expect(avisoDeCampana(aviso, false)).toEqual({
      titulo: 'Un CUD venció',
      cuerpo: 'Abrí Avisos para ver el detalle.',
      url: '/avisos',
      etiqueta: 'aviso-a1',
    });
    expect(avisoDeCampana(aviso, true).cuerpo).toBe(aviso.mensaje);
  });

  it('nombra el equipo por su user agent', () => {
    expect(
      nombreDispositivo(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('iPhone · Safari');
    expect(
      nombreDispositivo(
        'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36',
      ),
    ).toBe('Android · Samsung Internet');
    expect(nombreDispositivo(undefined)).toBeNull();
  });
});

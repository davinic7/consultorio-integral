import PDFDocument from 'pdfkit';

export interface DatosPlanilla {
  centro: string;
  financiador: string;
  codigoPrestacion: string | null;
  /** "AAAA-MM". */
  mes: string;
  pacientes: {
    nombre: string;
    dni: string | null;
    afiliado: string | null;
    profesional: string;
    autorizacion: string | null;
    /** "AAAA-MM-DD", en orden. */
    fechas: string[];
  }[];
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const DIAS = [
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
  'domingo',
];
const dmy = (f: string) => f.split('-').reverse().join('/');
const diaSemana = (f: string) => {
  const d = new Date(`${f}T12:00:00Z`).getUTCDay();
  return DIAS[(d + 6) % 7]!;
};

/**
 * Planilla de asistencia para presentar en papel: una hoja por paciente (y
 * profesional) con cada sesión del mes y lugar para la firma del paciente.
 * Es para quienes no usan token (por edad). El formato exacto que pide el
 * Colegio está por confirmar: esto es una base.
 */
export async function pdfPlanilla(d: DatosPlanilla): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, autoFirstPage: false });
  const partes: Buffer[] = [];
  doc.on('data', (b: Buffer) => partes.push(b));
  const fin = new Promise<Buffer>((ok) =>
    doc.on('end', () => ok(Buffer.concat(partes))),
  );
  const X = 40;
  const W = 515;
  const mesTexto = `${MESES[Number(d.mes.slice(5)) - 1]} de ${d.mes.slice(0, 4)}`;

  const encabezado = () => {
    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .text(`Planilla de asistencia · ${d.financiador}`, X, 40, { width: W });
    doc
      .font('Helvetica')
      .fontSize(10)
      .text(
        `${d.centro} · ${mesTexto}${d.codigoPrestacion ? ` · Código de prestación ${d.codigoPrestacion}` : ''}`,
        X,
        60,
        { width: W },
      );
  };

  if (!d.pacientes.length) {
    doc.addPage();
    encabezado();
    doc
      .fontSize(11)
      .text('No hay sesiones de pacientes sin token en este mes.', X, 100, {
        width: W,
      });
  }

  for (const p of d.pacientes) {
    doc.addPage();
    encabezado();
    const dato = (y: number, k: string, v: string) => {
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(k, X, y, { continued: true });
      doc.font('Helvetica').text(` ${v}`);
    };
    dato(90, 'Paciente:', p.nombre);
    dato(106, 'DNI:', p.dni ?? '—');
    dato(122, 'N.º de afiliado:', p.afiliado ?? '—');
    dato(138, 'Profesional:', p.profesional);
    dato(154, 'Autorización:', p.autorizacion ?? '—');

    // Tabla: fecha | firma del paciente | aclaración
    let y = 182;
    const cols = [
      { t: 'Fecha', w: 150 },
      { t: 'Firma del paciente', w: 200 },
      { t: 'Aclaración', w: W - 350 },
    ];
    const fila = (textos: string[], alto: number, negrita = false) => {
      let x = X;
      cols.forEach((c, i) => {
        doc.rect(x, y, c.w, alto).stroke();
        doc
          .font(negrita ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(10)
          .text(textos[i] ?? '', x + 6, y + (alto - 10) / 2, {
            width: c.w - 12,
          });
        x += c.w;
      });
      y += alto;
    };
    doc.lineWidth(0.8);
    fila(
      cols.map((c) => c.t),
      22,
      true,
    );
    for (const f of p.fechas) {
      if (y > 740) {
        doc.addPage();
        encabezado();
        y = 90;
      }
      fila([`${diaSemana(f)} ${dmy(f)}`, '', ''], 38);
    }
    doc
      .font('Helvetica')
      .fontSize(9)
      .text(`Sesiones: ${p.fechas.length}`, X, Math.min(y + 12, 770));
    doc.text(
      'Firma y sello del profesional: ______________________',
      X + 250,
      Math.min(y + 40, 790),
    );
  }
  doc.end();
  return fin;
}

/**
 * Token de una captura de la credencial virtual de la obra social (portado de
 * referencia-php/public/assets/tokens.js): el token son 6 caracteres
 * hexadecimales y es el texto más grande de la pantalla.
 */

export interface PalabraLeida {
  texto: string;
  /** Alto en píxeles del recuadro de la palabra. */
  alto: number;
}

export interface TokenLeido {
  token: string;
  /** NN-NNNNNN-NN, si se leyó. */
  afiliado: string;
  /** Solo dígitos, si se leyó. */
  dni: string;
}

export function leerToken(texto: string, palabras: PalabraLeida[]): TokenLeido {
  const af = texto.match(/(\d{2})\s*-\s*(\d{4,8})\s*-\s*(\d{2})/);
  const dniCrudo = texto.match(/Documento\D{0,4}(\d[\d.]{6,10})/i);
  const dni = dniCrudo ? dniCrudo[1].replace(/\D/g, '') : '';
  // Se descartan los números que son parte del afiliado, del DNI o de la fecha de nacimiento.
  const otros = `${af?.[0] ?? ''} ${dni} ${(texto.match(/\d{2}\/\d{2}\/\d{4}/)?.[0] ?? '').replace(/\D/g, '')}`;
  const candidatos = palabras
    .map((p) => ({
      t: p.texto
        .replace(/[^0-9A-Za-z]/g, '')
        .toUpperCase()
        .replace(/O/g, '0'),
      alto: p.alto,
    }))
    .filter((p) => /^[0-9A-F]{6}$/.test(p.t) && !(/^\d+$/.test(p.t) && otros.includes(p.t)))
    .sort((a, b) => b.alto - a.alto);
  return {
    token: candidatos[0]?.t ?? '',
    afiliado: af ? `${af[1]}-${af[2]}-${af[3]}` : '',
    dni,
  };
}

/**
 * Línea para «Cargar tokens» (token y, al lado, el afiliado o el DNI), o null si
 * no se leyó el token.
 */
export function lineaDeToken(t: TokenLeido): string | null {
  if (!t.token) return null;
  const quien = t.afiliado || t.dni;
  return quien ? `${t.token} ${quien}` : t.token;
}

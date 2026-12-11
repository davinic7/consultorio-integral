import { z } from 'zod';

/** Variables de entorno validadas al arrancar: si falta algo, la app no levanta. */
export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  /** Orígenes permitidos para CORS, separados por coma (web, app móvil). */
  CORS_ORIGINS: z.string().default('http://localhost:4200'),
  /** Clave para firmar los access tokens (JWT). Mínimo 32 caracteres, al azar. */
  JWT_SECRET: z.string().min(32, 'debe tener al menos 32 caracteres'),
  /**
   * Clave maestra que protege las claves de datos de cada centro (notas
   * clínicas cifradas). Mínimo 32 caracteres, al azar. Si se pierde o se cambia,
   * las notas guardadas quedan ilegibles: guardarla aparte de la base.
   */
  DATOS_CLAVE_MAESTRA: z.string().min(32, 'debe tener al menos 32 caracteres'),
  /** Vida del access token, en segundos (15 minutos por defecto). */
  ACCESS_TOKEN_TTL_SEG: z.coerce.number().int().positive().default(900),
  /** Vida del refresh token, en días. */
  REFRESH_TOKEN_TTL_DIAS: z.coerce.number().int().positive().default(30),
  /**
   * Carpeta con la app Angular compilada (frontend/dist/frontend/browser).
   * Si se define, la API también sirve la web. En desarrollo no hace falta.
   */
  FRONTEND_DIR: z.string().optional(),
  /**
   * Motor del dictado: `navegador` (reconocimiento de voz del navegador, que manda
   * el audio a Google o Apple; decisiones §19), `whisper` (servicio propio de
   * transcripción), `simulado` (texto fijo, solo desarrollo y tests) o `apagado`.
   * Sin definir: simulado fuera de producción y apagado en producción.
   */
  DICTADO_MOTOR: z
    .enum(['navegador', 'whisper', 'simulado', 'apagado'])
    .optional(),
  /**
   * Dirección del servicio de transcripción propio (whisper.cpp server) en la red
   * privada, por ejemplo http://whisper:8080. Obligatoria con DICTADO_MOTOR=whisper.
   */
  WHISPER_URL: z.string().url().optional(),
  /**
   * Contacto que se manda a los servicios de avisos del navegador (Google, Apple,
   * Mozilla) con cada aviso al celular, por si hay un problema con los envíos:
   * `mailto:...` o una dirección https. Sin definir se usa la dirección pública del
   * servicio (RENDER_EXTERNAL_URL, la pone Render sola). Decisiones §31.
   */
  AVISOS_CONTACTO: z
    .string()
    .regex(/^(mailto:|https:\/\/)/, 'debe empezar con mailto: o https://')
    .optional(),
  /** Dirección pública del servicio. Render la define sola. */
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  /**
   * Avisos al celular programados (próxima consulta, resumen del día, campana).
   * "false" los apaga sin tocar el código. Por defecto, prendidos.
   */
  AVISOS_CELULAR: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const detalle = result.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Variables de entorno inválidas:\n${detalle}`);
  }
  return result.data;
}

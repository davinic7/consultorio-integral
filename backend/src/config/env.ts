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
   * Motor del dictado: `whisper` (servicio propio de transcripción), `simulado`
   * (texto fijo, solo desarrollo y tests) o `apagado`. Sin definir: simulado fuera
   * de producción y apagado en producción.
   */
  DICTADO_MOTOR: z.enum(['whisper', 'simulado', 'apagado']).optional(),
  /**
   * Dirección del servicio de transcripción propio (whisper.cpp server) en la red
   * privada, por ejemplo http://whisper:8080. Obligatoria con DICTADO_MOTOR=whisper.
   * Acepta también «host:puerto» sin http:// (así la da Render para un servicio
   * privado, ver docs/dictado-whisper.md).
   */
  /**
   * Registro público de centros (/registro): cualquiera da de alta su centro con
   * días de prueba. Cerrado por defecto (docs/decisiones.md §25).
   */
  REGISTRO_PUBLICO: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  /** Días de prueba de un centro que se registra solo. */
  REGISTRO_DIAS_PRUEBA: z.coerce.number().int().min(1).max(365).default(14),
  WHISPER_URL: z.preprocess(
    (v) =>
      typeof v === 'string' && v && !/^[a-z]+:\/\//i.test(v)
        ? `http://${v}`
        : v,
    z.string().url().optional(),
  ),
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

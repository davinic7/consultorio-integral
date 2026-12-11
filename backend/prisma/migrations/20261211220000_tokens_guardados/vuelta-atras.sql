-- Vuelta atrás de 20261211220000_tokens_guardados. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261211220000_tokens_guardados/vuelta-atras.sql
-- Se pierden los tokens guardados sin sesión (con sus capturas) y la hora de
-- captura de los tokens de las sesiones.
DELETE FROM "fotos_carga" WHERE "token_guardado_id" IS NOT NULL;
ALTER TABLE "fotos_carga" DROP CONSTRAINT IF EXISTS "fotos_carga_destino_check";
ALTER TABLE "fotos_carga" DROP CONSTRAINT IF EXISTS "fotos_carga_centro_id_token_guardado_id_fkey";
DROP INDEX IF EXISTS "fotos_carga_centro_id_token_guardado_id_key";
ALTER TABLE "fotos_carga" DROP COLUMN IF EXISTS "token_guardado_id";
ALTER TABLE "fotos_carga" ADD CONSTRAINT "fotos_carga_destino_check" CHECK (
    ("tipo" = 'orden' AND "orden_id" IS NOT NULL AND "prestacion_id" IS NULL)
    OR ("tipo" = 'token' AND "prestacion_id" IS NOT NULL AND "orden_id" IS NULL)
);
DROP TABLE IF EXISTS "tokens_guardados";
ALTER TABLE "prestaciones" DROP COLUMN IF EXISTS "token_capturado_en";

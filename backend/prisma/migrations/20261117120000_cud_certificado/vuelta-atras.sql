-- Vuelta atrás de 20261117120000_cud_certificado. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261117120000_cud_certificado/vuelta-atras.sql
-- Al final borra el registro de la migración, así "migrate deploy" la puede volver a aplicar.
--
-- Se pierden la fecha de emisión y los avisos de CUD (son
-- columnas nuevas). El tipo de financiador no se toca: lo cambió 20261116120000.

DELETE FROM "avisos" WHERE "tipo" IN ('cud_por_vencer', 'cud_vencido');
ALTER TABLE "avisos" DROP CONSTRAINT "avisos_centro_id_paciente_id_fkey";
ALTER TABLE "avisos" DROP COLUMN "paciente_id";

ALTER TABLE "pacientes" ADD COLUMN "cud_discapacidad" TEXT;
-- El detalle vuelve a "cud_discapacidad" (queda con el contexto de cifrado nuevo:
-- la versión vieja de la app no lo lee y hay que volver a cargarlo).
UPDATE "pacientes" SET "cud_discapacidad" = "cud_detalle" WHERE "cud_detalle" IS NOT NULL;

ALTER TABLE "pacientes" DROP CONSTRAINT "pacientes_cud_fechas";
ALTER TABLE "pacientes" DROP CONSTRAINT "pacientes_cud_datos";
ALTER TABLE "pacientes"
  DROP COLUMN "cud_emision",
  DROP COLUMN "cud_detalle",
  DROP COLUMN "cud_avisado";
ALTER TABLE "pacientes" ADD CONSTRAINT "pacientes_cud_vencimiento"
  CHECK ("tiene_cud" OR "cud_vencimiento" IS NULL);
ALTER TABLE "pacientes" ADD CONSTRAINT "pacientes_cud_discapacidad"
  CHECK ("tiene_cud" OR "cud_discapacidad" IS NULL);
DROP TYPE "aviso_cud";

ALTER TYPE "tipo_aviso" RENAME TO "tipo_aviso_nuevo";
CREATE TYPE "tipo_aviso" AS ENUM ('turno_creado', 'turno_movido', 'turno_cancelado');
ALTER TABLE "avisos"
  ALTER COLUMN "tipo" TYPE "tipo_aviso" USING ("tipo"::text::"tipo_aviso");
DROP TYPE "tipo_aviso_nuevo";


DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261117120000_cud_certificado';

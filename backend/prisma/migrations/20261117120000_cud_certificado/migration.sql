-- El CUD es un certificado del paciente (lo emite la junta evaluadora), no una
-- cobertura: las sesiones las paga su obra social o prepaga. Se saca "cud" de los
-- tipos de financiador y se suman la fecha de emisión, el detalle cifrado y los
-- avisos de vencimiento.
--
-- Las coberturas que eran de tipo CUD no se borran (tienen sesiones, pagos y
-- precios): pasan a obra social dada de baja, y a sus pacientes se les marca que
-- tienen CUD. La vuelta atrás está en vuelta-atras.sql.

-- 1. Datos: lo que estaba cargado como cobertura CUD.
UPDATE "pacientes" p
SET "tiene_cud" = true
FROM "financiadores" f
WHERE f."centro_id" = p."centro_id"
  AND f."id" = p."financiador_id"
  AND f."tipo" = 'cud';

UPDATE "financiadores" SET "tipo" = 'obra_social', "activo" = false WHERE "tipo" = 'cud';

-- 2. Tipo de financiador sin "cud".
ALTER TYPE "tipo_financiador" RENAME TO "tipo_financiador_viejo";
CREATE TYPE "tipo_financiador" AS ENUM ('particular', 'obra_social', 'prepaga');
ALTER TABLE "financiadores"
  ALTER COLUMN "tipo" TYPE "tipo_financiador" USING ("tipo"::text::"tipo_financiador");
DROP TYPE "tipo_financiador_viejo";

-- 3. Avisos de vencimiento del CUD.
CREATE TYPE "aviso_cud" AS ENUM ('por_vencer', 'vencido');
ALTER TYPE "tipo_aviso" ADD VALUE 'cud_por_vencer';
ALTER TYPE "tipo_aviso" ADD VALUE 'cud_vencido';

ALTER TABLE "avisos" ADD COLUMN "paciente_id" UUID;
ALTER TABLE "avisos" ADD CONSTRAINT "avisos_centro_id_paciente_id_fkey"
  FOREIGN KEY ("centro_id", "paciente_id") REFERENCES "pacientes"("centro_id", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. Datos del certificado.
ALTER TABLE "pacientes"
  ADD COLUMN "cud_emision" DATE,
  ADD COLUMN "cud_detalle" TEXT,
  ADD COLUMN "cud_avisado" "aviso_cud";

-- Emisión, detalle y aviso solo si tiene CUD; la emisión no después del vencimiento.
ALTER TABLE "pacientes" DROP CONSTRAINT "pacientes_cud_vencimiento";
ALTER TABLE "pacientes" ADD CONSTRAINT "pacientes_cud_datos" CHECK (
  "tiene_cud" OR (
    "cud_vencimiento" IS NULL AND "cud_emision" IS NULL
    AND "cud_detalle" IS NULL AND "cud_avisado" IS NULL
  )
);
ALTER TABLE "pacientes" ADD CONSTRAINT "pacientes_cud_fechas" CHECK (
  "cud_emision" IS NULL OR "cud_vencimiento" IS NULL OR "cud_emision" <= "cud_vencimiento"
);

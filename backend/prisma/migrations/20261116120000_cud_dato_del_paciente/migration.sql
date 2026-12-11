-- El CUD deja de ser un tipo de obra social: es un dato del paciente (decisiones.md §21).
-- No se borra nada: las obras sociales de tipo CUD pasan a ser una obra social más,
-- con el mismo id y nombre, así sus pacientes, valores, órdenes y sesiones quedan igual.
--
-- Para revertir (a mano, si hiciera falta):
--   ALTER TABLE "pacientes" DROP CONSTRAINT "pacientes_cud_discapacidad";
--   ALTER TABLE "pacientes" DROP COLUMN "cud_discapacidad";
--   ALTER TYPE "tipo_financiador" ADD VALUE 'cud';
--   UPDATE "financiadores" SET "tipo" = 'cud'
--     WHERE "observaciones" LIKE 'Antes era tipo CUD%';
--   (los pacientes marcados con CUD por este paso siguen marcados: es un dato correcto).

-- 1. Los pacientes cubiertos por una "obra social" CUD tienen CUD.
UPDATE "pacientes" AS p
SET "tiene_cud" = true
FROM "financiadores" AS f
WHERE f."centro_id" = p."centro_id"
  AND f."id" = p."financiador_id"
  AND f."tipo" = 'cud';

-- 2. Las de tipo CUD que no usa nadie (sin pacientes, sesiones, órdenes ni valores
--    por paciente) se desactivan, no se borran.
UPDATE "financiadores" AS f
SET "activo" = false
WHERE f."tipo" = 'cud'
  AND NOT EXISTS (SELECT 1 FROM "pacientes" x WHERE x."centro_id" = f."centro_id" AND x."financiador_id" = f."id")
  AND NOT EXISTS (SELECT 1 FROM "prestaciones" x WHERE x."centro_id" = f."centro_id" AND x."financiador_id" = f."id")
  AND NOT EXISTS (SELECT 1 FROM "ordenes" x WHERE x."centro_id" = f."centro_id" AND x."financiador_id" = f."id")
  AND NOT EXISTS (SELECT 1 FROM "precios" x WHERE x."centro_id" = f."centro_id" AND x."financiador_id" = f."id" AND x."paciente_id" IS NOT NULL);

-- 3. Queda anotado para que el centro revise la cobertura real (ej. Incluir Salud).
UPDATE "financiadores"
SET "observaciones" = left(concat_ws(' · ', 'Antes era tipo CUD: revisar la cobertura real', "observaciones"), 500)
WHERE "tipo" = 'cud';

-- 4. Se saca el valor 'cud' del tipo.
ALTER TYPE "tipo_financiador" RENAME TO "tipo_financiador_viejo";
CREATE TYPE "tipo_financiador" AS ENUM ('particular', 'obra_social', 'prepaga');
ALTER TABLE "financiadores"
  ALTER COLUMN "tipo" TYPE "tipo_financiador"
  USING (CASE WHEN "tipo"::text = 'cud' THEN 'obra_social' ELSE "tipo"::text END)::"tipo_financiador";
DROP TYPE "tipo_financiador_viejo";

-- 5. Qué discapacidad acredita el CUD (cifrado por la app), solo si tiene CUD.
ALTER TABLE "pacientes" ADD COLUMN "cud_discapacidad" TEXT;
ALTER TABLE "pacientes" ADD CONSTRAINT "pacientes_cud_discapacidad"
  CHECK ("tiene_cud" OR "cud_discapacidad" IS NULL);

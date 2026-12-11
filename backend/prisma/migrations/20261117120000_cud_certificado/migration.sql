-- El CUD es un certificado del paciente (lo emite la junta evaluadora), no una
-- cobertura: las sesiones las paga su obra social o prepaga. Se suman la fecha de
-- emisión, el detalle cifrado y los avisos de vencimiento.
--
-- Va después de 20261116120000_cud_dato_del_paciente (rama main), que ya sacó "cud"
-- de los tipos de financiador y sumó "cud_discapacidad". Al unir las ramas, esta
-- migración se ajustó para partir de ahí: no vuelve a tocar el tipo de financiador,
-- y pasa "cud_discapacidad" a "cud_detalle" (la app lo sigue leyendo con el
-- contexto de cifrado viejo hasta que se vuelva a guardar). La vuelta atrás está en
-- vuelta-atras.sql.
--
-- Una base que ya tenía aplicada la versión anterior de esta migración (solo las de
-- prueba de la rama etapa-2) hay que recrearla.

-- 1. y 2. (tipo de financiador sin "cud"): ya los hizo 20261116120000.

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

-- Lo que se cargó como "qué discapacidad acredita" pasa al detalle (mismo cifrado
-- con la clave del centro; cambia solo el contexto, ver pacientes.ts).
UPDATE "pacientes" SET "cud_detalle" = "cud_discapacidad"
WHERE "cud_discapacidad" IS NOT NULL;
ALTER TABLE "pacientes" DROP CONSTRAINT "pacientes_cud_discapacidad";
ALTER TABLE "pacientes" DROP COLUMN "cud_discapacidad";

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

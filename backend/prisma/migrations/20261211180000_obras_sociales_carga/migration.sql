-- Obras sociales: reglas de carga por financiador (OSEP como la primera), orden pedida
-- sin número y estado de carga de cada sesión en el sistema del financiador.
-- CreateEnum
CREATE TYPE "estado_carga" AS ENUM ('pendiente', 'cargada', 'rechazada');

-- AlterTable
ALTER TABLE "financiadores" ADD COLUMN     "carga_asistida" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "corte_autorizacion" SMALLINT,
ADD COLUMN     "dias_gracia_carga" SMALLINT,
ADD COLUMN     "edad_sin_token" SMALLINT,
ADD COLUMN     "instrucciones_carga" VARCHAR(500),
ADD COLUMN     "max_sesiones_mes" SMALLINT,
ADD COLUMN     "sesiones_por_orden" SMALLINT,
ADD COLUMN     "sesiones_semana_ideal" SMALLINT;

-- AlterTable
ALTER TABLE "ordenes" ADD COLUMN     "profesional_id" UUID,
ALTER COLUMN "numero" DROP NOT NULL;

-- AlterTable
ALTER TABLE "prestaciones" ADD COLUMN     "cargada_en" TIMESTAMPTZ(3),
ADD COLUMN     "estado_carga" "estado_carga" NOT NULL DEFAULT 'pendiente',
ADD COLUMN     "motivo_rechazo" VARCHAR(200);

-- AddForeignKey
ALTER TABLE "ordenes" ADD CONSTRAINT "ordenes_centro_id_profesional_id_fkey" FOREIGN KEY ("centro_id", "profesional_id") REFERENCES "profesionales"("centro_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Datos: OSEP queda configurada con lo que se sabe hoy (se puede cambiar en Obras sociales).
UPDATE "financiadores" SET
  "carga_asistida" = true,
  "requiere_orden" = true,
  "requiere_token" = true,
  "max_sesiones_semana" = COALESCE("max_sesiones_semana", 3),
  "sesiones_semana_ideal" = 2,
  "sesiones_por_orden" = 8,
  "edad_sin_token" = 70,
  "dias_gracia_carga" = 3,
  "instrucciones_carga" = 'Autorizaciones → Profesionales → Autorización de prestador → Modalidad «Consumo autorización previa». Pegar la autorización y el n.º de afiliado, confirmar, cargar la fecha y el token de la sesión, y guardar. Una vez por sesión.'
WHERE upper(trim("nombre")) = 'OSEP';

-- Lo ya presentado de esos financiadores cuenta como cargado.
UPDATE "prestaciones" p SET "estado_carga" = 'cargada', "cargada_en" = now()
FROM "financiadores" f
WHERE f."centro_id" = p."centro_id" AND f."id" = p."financiador_id"
  AND f."carga_asistida" AND p."facturada";

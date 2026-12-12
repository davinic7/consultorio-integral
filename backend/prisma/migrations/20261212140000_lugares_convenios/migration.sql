-- Talita Note, primer paso (docs/decisiones.md §32). Los lugares de quien trabaja
-- solo pueden ser presenciales o virtuales (con enlace), cada paciente puede tener
-- su lugar habitual, y cada lugar su convenio de pago (porcentaje, monto fijo, por
-- sesión o N sesiones; semanal, quincenal o mensual) con la marca de pagado por
-- período. No toca datos existentes: todo lo nuevo es opcional o tiene valor por defecto.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.

-- CreateEnum
CREATE TYPE "tipo_lugar" AS ENUM ('presencial', 'virtual');

-- CreateEnum
CREATE TYPE "frecuencia_pago" AS ENUM ('semanal', 'quincenal', 'mensual');

-- AlterTable
ALTER TABLE "pacientes" ADD COLUMN     "lugar_id" UUID;

-- AlterTable
ALTER TABLE "salas" ADD COLUMN     "enlace" VARCHAR(500),
ADD COLUMN     "tipo" "tipo_lugar" NOT NULL DEFAULT 'presencial';

-- CreateTable
CREATE TABLE "convenios_lugar" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "sala_id" UUID NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "porcentaje" DECIMAL(5,2),
    "monto_fijo" DECIMAL(12,2),
    "monto_por_sesion" DECIMAL(12,2),
    "sesiones_equivalentes" SMALLINT,
    "frecuencia" "frecuencia_pago" NOT NULL DEFAULT 'mensual',
    "nota" VARCHAR(200),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "convenios_lugar_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pagos_lugar" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "sala_id" UUID NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "pagado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nota" VARCHAR(200),

    CONSTRAINT "pagos_lugar_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "convenios_lugar_centro_id_id_key" ON "convenios_lugar"("centro_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "convenios_lugar_centro_id_sala_id_vigente_desde_key" ON "convenios_lugar"("centro_id", "sala_id", "vigente_desde");

-- CreateIndex
CREATE UNIQUE INDEX "pagos_lugar_centro_id_id_key" ON "pagos_lugar"("centro_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "pagos_lugar_centro_id_sala_id_desde_key" ON "pagos_lugar"("centro_id", "sala_id", "desde");

-- CreateIndex
CREATE INDEX "pacientes_centro_id_lugar_id_idx" ON "pacientes"("centro_id", "lugar_id");

-- AddForeignKey
ALTER TABLE "pacientes" ADD CONSTRAINT "pacientes_centro_id_lugar_id_fkey" FOREIGN KEY ("centro_id", "lugar_id") REFERENCES "salas"("centro_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "convenios_lugar" ADD CONSTRAINT "convenios_lugar_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "convenios_lugar" ADD CONSTRAINT "convenios_lugar_centro_id_sala_id_fkey" FOREIGN KEY ("centro_id", "sala_id") REFERENCES "salas"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_lugar" ADD CONSTRAINT "pagos_lugar_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_lugar" ADD CONSTRAINT "pagos_lugar_centro_id_sala_id_fkey" FOREIGN KEY ("centro_id", "sala_id") REFERENCES "salas"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Valores coherentes (Prisma no declara CHECK).
ALTER TABLE "convenios_lugar" ADD CONSTRAINT "convenios_lugar_valores_check"
  CHECK (
    ("porcentaje" IS NULL OR ("porcentaje" > 0 AND "porcentaje" <= 100))
    AND ("monto_fijo" IS NULL OR "monto_fijo" > 0)
    AND ("monto_por_sesion" IS NULL OR "monto_por_sesion" > 0)
    AND ("sesiones_equivalentes" IS NULL OR "sesiones_equivalentes" > 0)
  );
ALTER TABLE "pagos_lugar" ADD CONSTRAINT "pagos_lugar_periodo_check"
  CHECK ("desde" <= "hasta" AND "monto" >= 0);

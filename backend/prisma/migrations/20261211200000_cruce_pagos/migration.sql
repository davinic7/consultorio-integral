-- AlterTable
ALTER TABLE "financiadores" ADD COLUMN     "descuento_pago" DECIMAL(5,2),
ADD COLUMN     "dias_espera_pago" SMALLINT,
ADD COLUMN     "paga_por" VARCHAR(120);

-- AlterTable
ALTER TABLE "pagos" ADD COLUMN     "pago_financiador_id" UUID;

-- CreateTable
CREATE TABLE "pagos_financiador" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "financiador_id" UUID NOT NULL,
    "profesional_id" UUID,
    "periodo" DATE NOT NULL,
    "fecha" DATE NOT NULL,
    "monto_bruto" DECIMAL(12,2) NOT NULL,
    "descuentos" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sesiones" SMALLINT,
    "referencia" VARCHAR(60),
    "observaciones" VARCHAR(300),
    "creado_por_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_financiador_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pagos_financiador_centro_id_financiador_id_periodo_idx" ON "pagos_financiador"("centro_id", "financiador_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "pagos_financiador_centro_id_id_key" ON "pagos_financiador"("centro_id", "id");

-- AddForeignKey
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_centro_id_pago_financiador_id_fkey" FOREIGN KEY ("centro_id", "pago_financiador_id") REFERENCES "pagos_financiador"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_financiador" ADD CONSTRAINT "pagos_financiador_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_financiador" ADD CONSTRAINT "pagos_financiador_centro_id_financiador_id_fkey" FOREIGN KEY ("centro_id", "financiador_id") REFERENCES "financiadores"("centro_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pagos_financiador" ADD CONSTRAINT "pagos_financiador_centro_id_profesional_id_fkey" FOREIGN KEY ("centro_id", "profesional_id") REFERENCES "profesionales"("centro_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Montos coherentes (Prisma no declara CHECK).
ALTER TABLE "pagos_financiador" ADD CONSTRAINT "pagos_financiador_montos_check"
  CHECK ("monto_bruto" > 0 AND "descuentos" >= 0 AND "descuentos" <= "monto_bruto");
ALTER TABLE "financiadores" ADD CONSTRAINT "financiadores_descuento_pago_check"
  CHECK ("descuento_pago" IS NULL OR ("descuento_pago" >= 0 AND "descuento_pago" < 100));

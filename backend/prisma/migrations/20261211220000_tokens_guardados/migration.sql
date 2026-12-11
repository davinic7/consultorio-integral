-- Tokens guardados con el paciente hasta que aparezca su sesión, y la hora de la
-- captura de cada token (decisiones.md §30).

-- AlterTable
ALTER TABLE "fotos_carga" ADD COLUMN     "token_guardado_id" UUID;

-- AlterTable
ALTER TABLE "prestaciones" ADD COLUMN     "token_capturado_en" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "tokens_guardados" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "paciente_id" UUID NOT NULL,
    "financiador_id" UUID NOT NULL,
    "token" VARCHAR(20) NOT NULL,
    "capturado_en" TIMESTAMPTZ(3),
    "creado_por_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_guardados_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tokens_guardados_centro_id_financiador_id_idx" ON "tokens_guardados"("centro_id", "financiador_id");

-- CreateIndex
CREATE UNIQUE INDEX "tokens_guardados_centro_id_id_key" ON "tokens_guardados"("centro_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tokens_guardados_centro_id_paciente_id_token_key" ON "tokens_guardados"("centro_id", "paciente_id", "token");

-- CreateIndex
CREATE UNIQUE INDEX "fotos_carga_centro_id_token_guardado_id_key" ON "fotos_carga"("centro_id", "token_guardado_id");

-- AddForeignKey
ALTER TABLE "fotos_carga" ADD CONSTRAINT "fotos_carga_centro_id_token_guardado_id_fkey" FOREIGN KEY ("centro_id", "token_guardado_id") REFERENCES "tokens_guardados"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tokens_guardados" ADD CONSTRAINT "tokens_guardados_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tokens_guardados" ADD CONSTRAINT "tokens_guardados_centro_id_paciente_id_fkey" FOREIGN KEY ("centro_id", "paciente_id") REFERENCES "pacientes"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tokens_guardados" ADD CONSTRAINT "tokens_guardados_centro_id_financiador_id_fkey" FOREIGN KEY ("centro_id", "financiador_id") REFERENCES "financiadores"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Token en mayúsculas, sin espacios ni signos (como lo limpia la app).
ALTER TABLE "tokens_guardados" ADD CONSTRAINT "tokens_guardados_token_check" CHECK ("token" ~ '^[0-9A-Z]{4,20}$');

-- Una captura de token va a una sesión o a un token guardado, nunca a los dos.
ALTER TABLE "fotos_carga" DROP CONSTRAINT "fotos_carga_destino_check";
ALTER TABLE "fotos_carga" ADD CONSTRAINT "fotos_carga_destino_check" CHECK (
    ("tipo" = 'orden' AND "orden_id" IS NOT NULL AND "prestacion_id" IS NULL AND "token_guardado_id" IS NULL)
    OR ("tipo" = 'token' AND "orden_id" IS NULL AND (("prestacion_id" IS NULL) <> ("token_guardado_id" IS NULL)))
);

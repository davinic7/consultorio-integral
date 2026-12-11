-- Fotos de órdenes y capturas de token de obras sociales (docs/decisiones.md §28).
-- Se suben desde el celular; la lectura (OCR) se hace en el navegador. La imagen
-- va cifrada con la clave de datos del centro y se guarda en la base, porque el
-- disco del servidor no se conserva entre reinicios.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.
-- CreateEnum
CREATE TYPE "tipo_foto_carga" AS ENUM ('orden', 'token');

-- CreateTable
CREATE TABLE "fotos_carga" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "tipo" "tipo_foto_carga" NOT NULL,
    "orden_id" UUID,
    "prestacion_id" UUID,
    "mime" VARCHAR(20) NOT NULL,
    "tamano" INTEGER NOT NULL,
    "datos" BYTEA NOT NULL,
    "creado_por_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fotos_carga_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fotos_carga_centro_id_id_key" ON "fotos_carga"("centro_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "fotos_carga_centro_id_orden_id_key" ON "fotos_carga"("centro_id", "orden_id");

-- CreateIndex
CREATE UNIQUE INDEX "fotos_carga_centro_id_prestacion_id_key" ON "fotos_carga"("centro_id", "prestacion_id");

-- AddForeignKey
ALTER TABLE "fotos_carga" ADD CONSTRAINT "fotos_carga_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fotos_carga" ADD CONSTRAINT "fotos_carga_centro_id_orden_id_fkey" FOREIGN KEY ("centro_id", "orden_id") REFERENCES "ordenes"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fotos_carga" ADD CONSTRAINT "fotos_carga_centro_id_prestacion_id_fkey" FOREIGN KEY ("centro_id", "prestacion_id") REFERENCES "prestaciones"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Una foto de orden va con su orden; una captura de token, con su sesión.
ALTER TABLE "fotos_carga" ADD CONSTRAINT "fotos_carga_destino_check" CHECK (
    ("tipo" = 'orden' AND "orden_id" IS NOT NULL AND "prestacion_id" IS NULL)
    OR ("tipo" = 'token' AND "prestacion_id" IS NOT NULL AND "orden_id" IS NULL)
);

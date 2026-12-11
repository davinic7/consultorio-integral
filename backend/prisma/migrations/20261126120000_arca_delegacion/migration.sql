-- ARCA por delegación (docs/decisiones.md §24). Los emisores que ya existen quedan
-- con su certificado propio: no cambia nada para ellos.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.
CREATE TYPE "conexion_arca" AS ENUM ('certificado_propio', 'delegacion');

ALTER TABLE "config_fiscal"
  ADD COLUMN "conexion" "conexion_arca" NOT NULL DEFAULT 'certificado_propio',
  ADD COLUMN "delegacion_cuit" VARCHAR(11);

-- Certificado de la plataforma (tabla global, una fila por ambiente).
CREATE TABLE "proveedor_arca" (
  "modo" "modo_arca" NOT NULL,
  "cuit" VARCHAR(11),
  "alias" VARCHAR(60),
  "clave_privada" TEXT,
  "certificado" TEXT,
  "certificado_vence" TIMESTAMPTZ(3),
  "ticket_token" TEXT,
  "ticket_sign" TEXT,
  "ticket_vence" TIMESTAMPTZ(3),
  "actualizado" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "proveedor_arca_pkey" PRIMARY KEY ("modo")
);

-- Lugares y horario semanal (docs/decisiones.md §26). Quien trabaja solo y atiende
-- en varios lugares los carga como salas con dirección, y arma su horario semanal:
-- qué día y de qué hora a qué hora está en cada lugar. La agenda lo usa para
-- sugerir el lugar del turno.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.
ALTER TABLE "salas" ADD COLUMN "direccion" VARCHAR(255);

CREATE TABLE "horarios_atencion" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "profesional_id" UUID NOT NULL,
    "sala_id" UUID NOT NULL,
    "dia_semana" SMALLINT NOT NULL,
    "desde" VARCHAR(5) NOT NULL,
    "hasta" VARCHAR(5) NOT NULL,

    CONSTRAINT "horarios_atencion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "horarios_atencion_centro_id_profesional_id_dia_semana_idx" ON "horarios_atencion"("centro_id", "profesional_id", "dia_semana");
CREATE UNIQUE INDEX "horarios_atencion_centro_id_id_key" ON "horarios_atencion"("centro_id", "id");

ALTER TABLE "horarios_atencion" ADD CONSTRAINT "horarios_atencion_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "horarios_atencion" ADD CONSTRAINT "horarios_atencion_centro_id_profesional_id_fkey" FOREIGN KEY ("centro_id", "profesional_id") REFERENCES "profesionales"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "horarios_atencion" ADD CONSTRAINT "horarios_atencion_centro_id_sala_id_fkey" FOREIGN KEY ("centro_id", "sala_id") REFERENCES "salas"("centro_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Los planes Individual pasan a incluir salas (se muestran como "Lugares") y sin
-- tope de lugares. Una sola vez: después el superadmin los ajusta desde Plataforma.
INSERT INTO "plan_modulos" ("plan_id", "modulo")
SELECT "id", 'salas' FROM "planes" WHERE "codigo" LIKE 'individual-%'
ON CONFLICT DO NOTHING;
UPDATE "planes" SET "max_salas" = NULL
WHERE "codigo" LIKE 'individual-%' AND "max_salas" = 0;

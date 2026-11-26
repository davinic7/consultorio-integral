-- Horario visible de la agenda por centro (antes fijo en 07:00 a 22:00 en la web).
-- Los centros existentes quedan con ese mismo horario.
ALTER TABLE "centros"
  ADD COLUMN "agenda_hora_inicio" SMALLINT NOT NULL DEFAULT 7,
  ADD COLUMN "agenda_hora_fin" SMALLINT NOT NULL DEFAULT 22,
  ADD CONSTRAINT "centros_horario_agenda_valido"
    CHECK ("agenda_hora_inicio" >= 0 AND "agenda_hora_fin" <= 24 AND "agenda_hora_inicio" < "agenda_hora_fin");

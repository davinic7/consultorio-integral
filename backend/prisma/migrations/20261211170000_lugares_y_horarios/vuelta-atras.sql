-- Vuelta atrás de 20261211170000_lugares_y_horarios. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261211170000_lugares_y_horarios/vuelta-atras.sql
-- Se pierden los horarios semanales y las direcciones de las salas. Los planes
-- Individual quedan otra vez sin salas (las salas cargadas no se borran).
DROP TABLE "horarios_atencion";
ALTER TABLE "salas" DROP COLUMN "direccion";
DELETE FROM "plan_modulos"
WHERE "modulo" = 'salas'
  AND "plan_id" IN (SELECT "id" FROM "planes" WHERE "codigo" LIKE 'individual-%');
UPDATE "planes" SET "max_salas" = 0
WHERE "codigo" LIKE 'individual-%' AND "max_salas" IS NULL;
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261211170000_lugares_y_horarios';

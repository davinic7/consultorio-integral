-- Vuelta atrás de 20261119120001_modulo_conciliacion. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261119120001_modulo_conciliacion/vuelta-atras.sql
-- Los planes quedan sin el módulo de conciliación.
DELETE FROM "plan_modulos" WHERE "modulo" = 'conciliacion';
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261119120001_modulo_conciliacion';

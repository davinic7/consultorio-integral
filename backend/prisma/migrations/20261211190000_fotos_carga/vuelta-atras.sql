-- Vuelta atrás de 20261211190000_fotos_carga. Prisma no la corre sola:
--   npx prisma db execute --file prisma/migrations/20261211190000_fotos_carga/vuelta-atras.sql
-- Se pierden las fotos de órdenes y las capturas de token subidas.
DROP TABLE IF EXISTS "fotos_carga";
DROP TYPE IF EXISTS "tipo_foto_carga";

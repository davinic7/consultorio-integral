-- Opción del centro: si atiende particulares. Por defecto sí (como hasta ahora).
-- Solo agrega una columna: los datos existentes quedan como estaban.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.
ALTER TABLE "centros" ADD COLUMN "atiende_particulares" BOOLEAN NOT NULL DEFAULT true;

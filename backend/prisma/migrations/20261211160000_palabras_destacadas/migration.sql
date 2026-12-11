-- Opción del centro: palabras que se resaltan en las evoluciones (las edita el admin).
-- Solo agrega una columna con una lista inicial: los datos existentes quedan como estaban.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.
ALTER TABLE "centros" ADD COLUMN "palabras_destacadas" TEXT[] NOT NULL DEFAULT ARRAY['riesgo', 'urgente', 'derivación', 'medicación', 'ansiedad', 'angustia', 'avance', 'retroceso']::TEXT[];

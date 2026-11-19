-- Los planes que ya existen y llevan conciliación: Centro Intermedio, Centro Full
-- e Individual Full. El superadmin la puede sacar o sumar después.
-- Vuelta atrás: vuelta-atras.sql en esta carpeta.
INSERT INTO "plan_modulos" ("plan_id", "modulo")
SELECT "id", 'conciliacion'::"modulo" FROM "planes"
WHERE "codigo" IN ('centro-intermedio', 'centro-full', 'individual-full')
ON CONFLICT DO NOTHING;

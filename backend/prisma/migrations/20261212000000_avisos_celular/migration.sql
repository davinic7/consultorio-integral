-- Avisos al celular (Web Push): suscripciones de cada persona, qué avisos quiere
-- en cada centro y avisos programados ya enviados (decisiones.md §31).

-- AlterTable
ALTER TABLE "avisos" ADD COLUMN     "push_revisado_en" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "suscripciones_push" (
    "id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "endpoint" VARCHAR(1000) NOT NULL,
    "p256dh" VARCHAR(120) NOT NULL,
    "auth" VARCHAR(40) NOT NULL,
    "dispositivo" VARCHAR(60),
    "creada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimo_envio" TIMESTAMPTZ(3),
    "fallas" SMALLINT NOT NULL DEFAULT 0,

    CONSTRAINT "suscripciones_push_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preferencias_avisos" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "proxima_consulta" BOOLEAN NOT NULL DEFAULT true,
    "minutos_antes" SMALLINT NOT NULL DEFAULT 15,
    "resumen_del_dia" BOOLEAN NOT NULL DEFAULT true,
    "hora_resumen" VARCHAR(5) NOT NULL DEFAULT '07:30',
    "avisos_campana" BOOLEAN NOT NULL DEFAULT true,
    "mostrar_nombre" BOOLEAN NOT NULL DEFAULT false,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preferencias_avisos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "avisos_push_enviados" (
    "id" UUID NOT NULL,
    "centro_id" UUID NOT NULL,
    "usuario_id" UUID NOT NULL,
    "clave" VARCHAR(100) NOT NULL,
    "enviado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "avisos_push_enviados_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "suscripciones_push_endpoint_key" ON "suscripciones_push"("endpoint");

-- CreateIndex
CREATE INDEX "suscripciones_push_usuario_id_idx" ON "suscripciones_push"("usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "preferencias_avisos_centro_id_id_key" ON "preferencias_avisos"("centro_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "preferencias_avisos_centro_id_usuario_id_key" ON "preferencias_avisos"("centro_id", "usuario_id");

-- CreateIndex
CREATE INDEX "avisos_push_enviados_centro_id_enviado_en_idx" ON "avisos_push_enviados"("centro_id", "enviado_en");

-- CreateIndex
CREATE UNIQUE INDEX "avisos_push_enviados_centro_id_id_key" ON "avisos_push_enviados"("centro_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "avisos_push_enviados_centro_id_usuario_id_clave_key" ON "avisos_push_enviados"("centro_id", "usuario_id", "clave");

-- CreateIndex
CREATE INDEX "avisos_centro_id_push_revisado_en_idx" ON "avisos"("centro_id", "push_revisado_en");

-- AddForeignKey
ALTER TABLE "suscripciones_push" ADD CONSTRAINT "suscripciones_push_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferencias_avisos" ADD CONSTRAINT "preferencias_avisos_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferencias_avisos" ADD CONSTRAINT "preferencias_avisos_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "avisos_push_enviados" ADD CONSTRAINT "avisos_push_enviados_centro_id_fkey" FOREIGN KEY ("centro_id") REFERENCES "centros"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "avisos_push_enviados" ADD CONSTRAINT "avisos_push_enviados_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Los avisos que ya existían no se mandan al celular: quedan como revisados.
UPDATE "avisos" SET "push_revisado_en" = CURRENT_TIMESTAMP WHERE "push_revisado_en" IS NULL;

-- Valores válidos de las preferencias (la API valida lo mismo).
ALTER TABLE "preferencias_avisos" ADD CONSTRAINT "preferencias_avisos_minutos_check" CHECK ("minutos_antes" BETWEEN 5 AND 240);
ALTER TABLE "preferencias_avisos" ADD CONSTRAINT "preferencias_avisos_hora_check" CHECK ("hora_resumen" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

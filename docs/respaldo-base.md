# Respaldo de la base y vencimiento de la base gratis de Render

La base gratis de Render **vence a los 30 días de creada**. La actual se recreó el 11/12/2026 y vence el **10 de enero de 2027**. Después Render da 14 días para pasarla a un plan pago; pasado ese plazo, **la borra**. Verificá la fecha exacta en el panel de Render (base `centro-integral-db`).

Hay dos caminos. En los dos, **primero se hace un respaldo**.

## 1. Hacer un respaldo (siempre, antes de tocar nada)

Se necesita PostgreSQL 17 instalado en la PC (para `pg_dump`). En esta PC ya está, en `C:\Program Files\PostgreSQL\17\bin`.

1. En Render: base `centro-integral-db` → **Connect** → copiar la **External Database URL**.
2. En una terminal Git Bash, desde la carpeta `backend`:

```bash
RESPALDO_DATABASE_URL='pegar-acá-la-URL-externa' sh scripts/respaldar-base.sh
```

Deja un archivo `centro-integral-AAAA-MM-DD-HHMM.dump` en `~/respaldos-centro-integral` (fuera del repositorio; el script no deja guardarlo adentro). Al final dice cuántas tablas respaldó.

**Cuidado con ese archivo:** tiene los datos personales de los pacientes. Las notas de sesión van cifradas, pero nombres, DNI y teléfonos no. Guardalo en un lugar seguro y no lo subas a ningún servicio sin cifrarlo.

**La clave de las notas:** para leer las notas después de restaurar hace falta la misma `DATOS_CLAVE_MAESTRA` del servicio (Render → servicio `centro-integral` → *Environment*). Guardala en un gestor de contraseñas, **separada** del respaldo.

## 2a. Pasar la base a un plan pago (lo más simple)

En Render: base `centro-integral-db` → **Upgrade** → elegir un plan pago. La base sigue siendo la misma: no cambia la URL, no hay que restaurar nada y el servicio sigue andando. Los planes pagos de Render incluyen respaldos automáticos (revisá en el panel cuántos días guarda el plan que elijas).

Es lo recomendado si ya hay datos que importan.

## 2b. Pasar los datos a una base nueva

Sirve para cambiar de proveedor o de región, o para empezar otra base gratis mientras se muestra el prototipo (otra vez vence a los 30 días: no sirve para datos reales).

1. Crear la base nueva (PostgreSQL 17) y copiar su URL externa.
2. Restaurar el respaldo **en la base nueva, vacía**:

```bash
RESTAURAR_DATABASE_URL='URL-de-la-base-nueva' sh scripts/restaurar-base.sh ~/respaldos-centro-integral/centro-integral-AAAA-MM-DD-HHMM.dump
```

El script se niega a restaurar en una base que ya tiene tablas, para no pisar nada. Al terminar muestra cuántos centros y pacientes quedaron.

3. En el servicio `centro-integral` → *Environment*: cambiar `DATABASE_URL` por la URL **interna** de la base nueva. `DATOS_CLAVE_MAESTRA` y `JWT_SECRET` quedan igual.
4. El servicio se reinicia solo. Al arrancar aplica las migraciones que falten. Comprobar en `/api/v1/health` que diga `"db":"up"` y entrar a la app.

## 2c. Base gratis nueva con el Blueprint (lo que se repite cada mes)

Decisión del 16/12/2026: seguir con base gratis y volver a crearla cuando vence. Render permite **una sola base gratis por cuenta a la vez** y la base gratis **no tiene respaldos propios**, así que el orden importa. Hacerlo **antes** de que venza: una base vencida ya no se puede leer, ni para respaldarla.

1. **Respaldo** (paso 1). Mirar que el script diga cuántas tablas respaldó y guardar `DATOS_CLAVE_MAESTRA` aparte.
2. **Suspender el servicio** `centro-integral` (Render → servicio → *Suspend*). Así no arranca contra la base nueva vacía y no le carga planes ni datos demo antes de restaurar.
3. **Borrar la base vieja** `centro-integral-db` (Render → base → *Settings* → *Delete*). Solo después del paso 1: esto no se puede deshacer.
4. **Crear la nueva con el Blueprint:** Render → *Blueprints* → el de este repo → *Manual sync*. Crea `centro-integral-db` otra vez, gratis, con el mismo nombre, y el servicio toma su `DATABASE_URL` solo (`fromDatabase` en `render.yaml`). Si la sincronización no la crea, crearla a mano con el mismo nombre, PostgreSQL 17 y región Virginia. **No hace falta tocar `render.yaml`.**
5. **Restaurar** en la base nueva (paso 2b.2, con su URL externa). El script se niega si la base no está vacía.
6. **Reanudar el servicio** (*Resume*). Al arrancar aplica las migraciones que falten. Comprobar `/api/v1/health` (`"db":"up"`) y entrar con un usuario real.
7. Anotar la fecha: la base nueva vence a los 30 días de creada.

Si algo sale mal entre el 3 y el 5, el respaldo del paso 1 es lo único que queda: no borrarlo hasta comprobar el paso 6.

## Mientras tanto

Hasta decidir, conviene hacer un respaldo por semana (o antes de cada publicación con migraciones) con el paso 1.

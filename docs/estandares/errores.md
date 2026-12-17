# Estándar de errores

Código: `src/modules/errores/errores.js` (puro, con tests en `tests/modules/errores-estandar.test.js`).

## Lo que ve la persona
Todo mensaje de error contesta tres preguntas:
1. **Qué ha pasado**, en lenguaje de la persona («Ese identificador de factura no es válido»).
2. **Si se ha guardado algo** («No se ha borrado nada», «no se ha guardado a medias»).
3. **Qué hacer** (campo `accion`: «Recarga la lista», «Pásale a Dirección la referencia E-7K2Q9»).

Nunca se enseña: texto de PostgreSQL, nombres de tablas o columnas, pilas, rutas de ficheros.

## Respuesta del servidor
```json
{ "ok": false, "error": "…qué pasó y si se guardó…", "accion": "…qué hacer…", "codigo": "23505", "ref": "E-XXXXX" }
```
- **4xx (lo puede arreglar la persona):** `throw new ErrorDeUsuario(mensaje, {status, accion})` o
  `res.status(4xx).json({ok:false, error, accion})`. Sin `ref`.
- **Errores de PostgreSQL conocidos** se traducen solos (`traducirPostgres`): 22P02/22003 dato mal
  formado (400), 23505 duplicado (409), 23503 referencia rota (409), 23502 falta un dato (400),
  40001 conflicto concurrente (409), P0001/P3001 mensajes de los triggers de negocio (409, p. ej.
  «Mes de compras cerrado»).
- **Todo lo demás es un 500 con referencia** `E-XXXXX`: el mensaje público es genérico y el detalle
  se guarda en `incidencias_tecnicas` (ruta, método, usuario, rol, código, mensaje, pila).

## Cómo se conecta en un módulo
1. Añadir los prefijos del módulo a la lista que se pasa a `capturarAsync(app, prefijos)` y a
   `manejadorErrores({prefijos, registrar})` (en `server.js`, junto a `PREFIJOS_CONTABILIDAD`).
   Así un `throw` o un `await` rechazado dentro de una ruta async llega al manejador en vez de
   dejar la petición colgada.
2. En los `catch` que ya existían: `return responderErrorContable(req, res, e, {status})` (o el
   equivalente del módulo) en lugar de `res.status(500).json({error: e.message})`.
3. Mensajes 4xx propios: escribirlos con las tres partes.

## En el panel
`api` / `apiSend` / `apiRaw` (app.js) ya convierten cualquier respuesta en un `Error` legible:
sin red → «No hay conexión…», respuesta no JSON / 502 → «El servidor no responde…», y añaden
`accion` y `ref` al texto. `toast()` quita el prefijo «Error: » y alarga la duración con el texto.
**No** mostrar `e.message` crudo en `alert()`; usar `toast(e.message)`.

## Registro técnico
- Tabla `incidencias_tecnicas` (aditiva, `CREATE TABLE IF NOT EXISTS`).
- Solo **Dirección** la consulta: `GET /api/facturas/incidencias` (últimos 7 días) y
  `?ref=E-XXXXX` (con la pila). En el panel: Contabilidad → Qué hago hoy → «Fallos internos».
- Si el registro falla, la respuesta al usuario sale igual (nunca se pierde la respuesta por el log).

# Estándar de fiabilidad de datos

- **Migraciones solo aditivas** (`ADD COLUMN IF NOT EXISTS`, tablas nuevas). Nunca `DROP`,
  renombrar o cambiar tipos sobre datos reales. Si Replit lo propone, se cancela.
- **Escrituras de varias filas en una transacción** (`BEGIN … COMMIT`, `FOR UPDATE` sobre la fila
  que se decide). O se hace entero o no se hace, y el mensaje lo dice.
- **Borrar es la última opción.** Antes: marcar (duplicado, anulado, archivado), que se puede
  deshacer. Si hay que borrar: comprobar dependencias (conciliaciones bancarias, albaranes,
  abonos, hijas) y bloquear con 409 explicando qué deshacer; guardar **copia completa** de la
  fila en `fic_auditoria`.
- **Libros append-only** donde la ley o el dinero lo piden (fichajes, bolsa de horas): se corrige
  escribiendo otra fila.
- **Un cálculo, un sitio.** Las cifras fiscales salen de `prepararLibroFiscal`; el resumen del
  trimestre usa la misma función que el libro. Los filtros de «no contar» viven en constantes SQL
  (`SIN_DUDAS`, `RESERVADA_CONCILIACION`) y no se reescriben a mano.
- **Fechas:** `hoyISO()` en hora de Madrid; validar con `fechaIsoValida` antes de escribir.
- **Ficheros subidos:** se comprueba el tipo real por contenido (`archivo-subido.js`), no por
  extensión, con tope de tamaño; se sirven con `X-Content-Type-Options: nosniff`.
- **Pruebas:** nunca sobre datos reales. Tests de base en esquema propio (`tests/db/`), datos de
  prueba con prefijo reconocible y borrados al terminar.
- **Criterios fiscales y contables no se inventan**: lo que dependa de la asesoría se documenta
  como pendiente de validar (ver `docs/contabilidad/REGISTRO.md`).

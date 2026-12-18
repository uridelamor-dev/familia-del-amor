# ADR 0007 — Contabilidad como módulo de referencia: errores, borrados y fuente única de cifras

- **Estado:** aceptado (18 dic 2026), pendiente de publicar.
- **Contexto:** auditoría completa del módulo de Contabilidad (`docs/contabilidad/REGISTRO.md`).
  Se encontraron errores internos visibles al usuario, borrados sin rastro, cifras de IVA que no
  coincidían con el libro fiscal y permisos que solo escondían botones.

## Decisiones

1. **Estándar de errores único** (`src/modules/errores/errores.js`). Todo error dice qué pasó, si
   se guardó y qué hacer. Los fallos internos llevan referencia `E-XXXXX` y se registran en
   `incidencias_tecnicas`, que solo ve Dirección. Las rutas async se envuelven con
   `capturarAsync` para que ningún `throw` deje la petición colgada.
   *Alternativa descartada:* tocar `errorHandler` global — afectaba a todos los módulos a la vez.
2. **Una sola fuente para el IVA.** El resumen trimestral sale de `prepararLibroFiscal`, igual que el
   libro fiscal. Se renombra a «IVA soportado del trimestre» porque no es el modelo 303 (no lleva
   IVA repercutido de ventas).
3. **Repetidos fuera de todos los totales** con la constante `SIN_DUDAS` (`duda` y `duplicado`).
4. **Borrar es la última opción.** Primero se marca (duplicado, desactivar). Borrar bloquea si hay
   dependencias y guarda la copia completa en `fic_auditoria` dentro de la misma transacción.
5. **Permisos en tres capas en el servidor** (rol, módulo, local). La configuración que afecta a
   todo el grupo solo la cambian Dirección o Contabilidad con todos los locales.
6. **El encargado no ve precios de compra** en inventario ni en pedidos (detalle, PDF, albaranes).

## Consecuencias

- Los demás módulos se auditan con `docs/estandares/checklist-modulo.md` y amplían los prefijos de
  `capturarAsync`/`manejadorErrores`.
- Vuelta atrás: todo es código; la única tabla nueva (`incidencias_tecnicas`) es aditiva y se
  puede ignorar. No hay migraciones destructivas.
- Quedan decisiones de negocio abiertas (pago con mes cerrado, quién reabre meses, revocar
  sesiones, criterios fiscales de la asesoría): ver el registro.

## Ampliación (18 dic 2026, decisiones de Dirección)

7. **El pago cuenta en el mes en que se paga.** Con el mes de la factura cerrado se puede registrar
   su pago si la fecha del pago cae en un mes abierto; el trigger mira el mes de `fecha_pago`.
8. **Reabrir un mes cerrado es solo de Dirección.**
9. **Las sesiones se cortan al cambiar permisos o dar de baja** (`users.token_version`, trigger,
   `src/modules/usuarios/sesiones.js`). Vuelta atrás: quitar la comprobación en `requireAuth`;
   la columna y el trigger son inofensivos si no se leen.
10. **«Por pagar» tiene una sola definición** (`src/modules/facturas/por-pagar.js`), con las
    domiciliadas siempre aparte.

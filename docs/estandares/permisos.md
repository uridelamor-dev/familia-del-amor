# Estándar de permisos

**Regla:** el panel esconde, el servidor decide. Ocultar un botón no es un permiso.

Tres capas, en este orden, todas en el servidor:
1. **Rol** — `requireAuth([...roles])` en la ruta. Acciones de configuración, reglas de pago,
   borrados masivos y precios de referencia: solo `direccion`.
2. **Módulo** — `MODULO_POR_RUTA` (server.js) asocia cada prefijo a uno o varios módulos;
   `moduloPermitido()` lo comprueba dentro de `requireAuth`. Una ruta compartida por dos pantallas
   lleva la lista (`["/api/facturas", ["facturas","productos"]]`). Quitar el módulo a un usuario
   bloquea también la API, no solo el menú.
3. **Local** — toda ruta que lee o escribe datos de un local filtra por `localesScope(req)` o
   comprueba `puedeAccederLocal`/`puedeAccederFactura` sobre la fila **leída de la base**, nunca
   sobre el local que manda el cliente.

Además:
- El encargado no ve importes ni valoraciones de inventario (`sinPreciosParaEncargado`).
- Toda ruta de escritura sensible deja rastro en `fic_auditoria` (`ficAuditar`) con antes/después.
- Rutas de prueba o de reseteo: 404 en producción y frase de confirmación escrita.
- Tests: `tests/contabilidad-acceso.test.js` contiene una **lista cerrada** de rutas de solo
  Dirección; añadir una ruta sensible sin ponerla ahí rompe el test (a propósito).

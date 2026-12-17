# Checklist para auditar un módulo (plantilla de Contabilidad)

**Inventario**
- [ ] Rutas (método, prefijo, roles), tablas, pantallas, integraciones, tests existentes.

**Errores**
- [ ] Prefijos del módulo en `capturarAsync` y `manejadorErrores`.
- [ ] Ningún `res.json({error: e.message})` en un 500.
- [ ] Mensajes 4xx con qué pasó, si se guardó y qué hacer.

**Permisos**
- [ ] `requireAuth` con roles en todas las rutas; `MODULO_POR_RUTA` completo.
- [ ] Filtro por local en lecturas y escrituras, sobre la fila de la base.
- [ ] Rutas solo Dirección en la lista cerrada de su test.

**Datos**
- [ ] Transacciones en escrituras múltiples; borrados con dependencias y copia en auditoría.
- [ ] Auditoría antes/después de cambios de configuración y dinero.
- [ ] Cálculos con una sola fuente; prueba con datos sintéticos que cuadren a mano.

**Interfaz**
- [ ] 1440 y 390 sin errores JS ni desbordes; cuatro estados por bloque; confirmaciones.

**Documentación**
- [ ] REGISTRO.md, capítulos de ayuda, ADR si aplica, global pendiente actualizado.

**Cierre**
- [ ] `npm test` sin fallos nuevos frente a la base; auditoría independiente (otro agente);
      informe con nota 0–100 por área basada en evidencias.

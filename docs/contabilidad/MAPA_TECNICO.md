# Contabilidad — mapa técnico

Generado a partir del código (18 dic 2026). Para regenerar la tabla de rutas, ver el script al final.

## Piezas

| Pieza | Dónde |
| --- | --- |
| Rutas de compras (monolito) | `server.js` (buscar `app.*("/api/facturas`) |
| Lógica pura de compras (~100 módulos) | `src/modules/facturas/` — libro fiscal `libro-fiscal.js`, borrado/duplicados `duplicados-decision.js`, cierre `cierre-mes.js`, subida `archivo-subido.js`, páginas `paginas-rutas.js`, memoria de proveedores `memoria.js` |
| Bancos | `src/modules/bancos/` (`servicio.js` rutas, `importacion.js` extractos) |
| Inventarios y pedidos | `server.js` (`/api/inventario`) + `src/modules/inventario/` |
| Escandallos | `src/modules/escandallos/` |
| Errores | `src/modules/errores/errores.js` (ver `docs/estandares/errores.md`) |
| Permisos | `src/modules/usuarios/permisos.js` (`MODULO_POR_RUTA`), `contabilidad-global.js` |
| Panel | `public/panel/app.js` (Compras, Qué hago hoy, Inventarios…), `public/panel/bancos.js` |
| Ayuda | `src/modules/guias-catalogo.js` (guía «contabilidad»), `public/panel/guias.js` (ayuda contextual) |

## Reglas que no se tocan

- Totales y «por pagar» excluyen `dup_estado IN (duda, duplicado)` con la constante `SIN_DUDAS`; las compras reservadas para conciliación con `RESERVADA_CONCILIACION`.
- El IVA soportado del trimestre sale de `prepararLibroFiscal` (misma fuente que el libro fiscal). Un abono es una factura con importe negativo.
- Las compras `#3147` y `#3025` están excluidas a propósito en el listado y en `RESERVADA_CONCILIACION` (decisión de Uriel; no tocar).
- `libro-fiscal.js` lleva notas de cotejo fijas para documentos concretos de 2026 (`cotejoSlu2026`) y la previsión de pagos tiene un corte en `2026-11-01`: son datos históricos validados a mano, no reglas. Si se generaliza, pasar a tabla.
- Pagos: lógica congelada (D1 del registro). Mes cerrado: el trigger impide cambios, también el pago (decisión pendiente D-G2).
- Borrar una compra: bloqueado si hay conciliación bancaria, albaranes enlazados, abonos o tickets dependientes; la copia (fila, líneas y tablas en cascada) se escribe en `fic_auditoria` dentro de la misma transacción.

## Tablas principales

`facturas`, `factura_lineas`, `facturas_locales` (titular y CIF por local), `facturas_grupos`, `facturas_drive_carpetas`, `facturas_email_reglas`, `facturas_recepciones`, `facturas_paginas`, `facturas_auditoria_completa`, `facturas_repercusiones`, `facturas_incidencias_entrega`, `productos_canonicos`, `producto_alias`, `banco_cuentas`, `banco_importaciones`, `banco_movimientos`, `banco_conciliaciones`, `inv_proveedores`, `inv_productos`, `inv_sesiones`, `inv_lineas`, `inv_pedidos`, `inv_pedido_lineas`, `fic_auditoria` (auditoría común), `incidencias_tecnicas` (registro de errores).

## Rutas

### /api/bancos (42)

| Método | Ruta | Roles | Fichero |
| --- | --- | --- | --- |
| GET | `/api/bancos` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/anos` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/anular-importacion` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/automaticos` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/buscar-facturas/:id` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/cierre-conciliacion` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/clasificar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/clasificar-tpv` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/cobertura` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/columnas` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/comercios-tpv` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/comercios-tpv` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/conciliar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/conciliar-claras` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/conciliar-resumen` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/confirmar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/cuentas` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/descartar-propuesta` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/desconciliar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/deshacer-automatico` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/deshacer-descarte` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/detectar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/estado` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/factura-por-reclamar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/facturas-por-reclamar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/formato` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/limite-automaticos` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/movimientos` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/nota-revision` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/plantillas` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/plantillas/borrar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/previsualizar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/propuestas-lote` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/propuestas-lote` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/propuestas/:id` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/reglas` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/reglas` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/reglas-conciliacion` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/reglas-conciliacion/configurar` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/reglas-conciliacion/estado` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| POST | `/api/bancos/traspasos` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |
| GET | `/api/bancos/traspasos/:id` | direccion, contabilidad (acceso bancario global) | src/modules/bancos/servicio.js |

### /api/escandallos (6)

| Método | Ruta | Roles | Fichero |
| --- | --- | --- | --- |
| GET | `/api/escandallos` | (ver módulo) | src/modules/escandallos/rutas.js |
| POST | `/api/escandallos` | (ver módulo) | src/modules/escandallos/rutas.js |
| PUT | `/api/escandallos/:id` | (ver módulo) | src/modules/escandallos/rutas.js |
| POST | `/api/escandallos/:id/estado` | (ver módulo) | src/modules/escandallos/rutas.js |
| GET | `/api/escandallos/:id/versiones` | (ver módulo) | src/modules/escandallos/rutas.js |
| GET | `/api/escandallos/fuentes` | (ver módulo) | src/modules/escandallos/rutas.js |

### /api/facturas (171)

| Método | Ruta | Roles | Fichero |
| --- | --- | --- | --- |
| GET | `/api/facturas` | (ver módulo) | server.js |
| DELETE | `/api/facturas/:id` | (ver módulo) | server.js |
| PATCH | `/api/facturas/:id` | (ver módulo) | server.js |
| GET | `/api/facturas/:id/abono-factura` | (ver módulo) | server.js |
| PUT | `/api/facturas/:id/abono-factura` | (ver módulo) | server.js |
| PATCH | `/api/facturas/:id/albaran-pago-directo` | (ver módulo) | server.js |
| GET | `/api/facturas/:id/albaranes-vinculos` | (ver módulo) | server.js |
| GET | `/api/facturas/:id/archivo` | (ver módulo) | server.js |
| GET | `/api/facturas/:id/auditoria-completa` | (ver módulo) | src/modules/facturas/auditoria-completa.js |
| POST | `/api/facturas/:id/auditoria-completa` | (ver módulo) | src/modules/facturas/auditoria-completa.js |
| GET | `/api/facturas/:id/conciliacion-detalle` | (ver módulo) | server.js |
| POST | `/api/facturas/:id/conciliar` | (ver módulo) | server.js |
| POST | `/api/facturas/:id/descartar` | (ver módulo) | server.js |
| DELETE | `/api/facturas/:id/descartar/:albaranId` | (ver módulo) | server.js |
| POST | `/api/facturas/:id/detalle/propuesta` | (ver módulo) | server.js |
| POST | `/api/facturas/:id/detalle/sin-desglose` | (ver módulo) | server.js |
| POST | `/api/facturas/:id/fecha` | (ver módulo) | server.js |
| GET | `/api/facturas/:id/lineas` | (ver módulo) | server.js |
| POST | `/api/facturas/:id/lineas` | (ver módulo) | server.js |
| GET | `/api/facturas/:id/miniatura` | (ver módulo) | server.js |
| PATCH | `/api/facturas/:id/pago` | (ver módulo) | server.js |
| PATCH | `/api/facturas/:id/pago-direccion` | direccion | server.js |
| PUT | `/api/facturas/:id/referencias-albaranes` | (ver módulo) | server.js |
| POST | `/api/facturas/:id/sin-albaran` | (ver módulo) | server.js |
| GET | `/api/facturas/:id/tickets-mensuales` | (ver módulo) | server.js |
| PUT | `/api/facturas/:id/tickets-mensuales` | (ver módulo) | server.js |
| GET | `/api/facturas/calidad-lectura` | (ver módulo) | src/modules/facturas/calidad-lectura.js |
| POST | `/api/facturas/calidad-lectura/:id` | (ver módulo) | src/modules/facturas/calidad-lectura.js |
| GET | `/api/facturas/cambios-total` | (ver módulo) | server.js |
| GET | `/api/facturas/categorias` | (ver módulo) | server.js |
| PUT | `/api/facturas/categorias` | (ver módulo) | server.js |
| GET | `/api/facturas/categorias/herencia` | (ver módulo) | server.js |
| POST | `/api/facturas/categorias/herencia` | (ver módulo) | server.js |
| GET | `/api/facturas/compras` | (ver módulo) | server.js |
| GET | `/api/facturas/compras.csv` | (ver módulo) | server.js |
| GET | `/api/facturas/compras/producto` | (ver módulo) | server.js |
| GET | `/api/facturas/conciliacion` | (ver módulo) | server.js |
| GET | `/api/facturas/diccionario` | (ver módulo) | server.js |
| POST | `/api/facturas/diccionario` | (ver módulo) | server.js |
| DELETE | `/api/facturas/diccionario/:clave` | (ver módulo) | server.js |
| GET | `/api/facturas/diccionario/grupos` | (ver módulo) | server.js |
| POST | `/api/facturas/diccionario/grupos` | (ver módulo) | server.js |
| POST | `/api/facturas/diccionario/unificar` | (ver módulo) | server.js |
| GET | `/api/facturas/documento/:id` | (ver módulo) | server.js |
| GET | `/api/facturas/drive-carpetas` | (ver módulo) | server.js |
| POST | `/api/facturas/drive-carpetas` | (ver módulo) | server.js |
| DELETE | `/api/facturas/drive-carpetas/:local` | (ver módulo) | server.js |
| POST | `/api/facturas/drive-colocar-raiz` | (ver módulo) | server.js |
| GET | `/api/facturas/drive-diagnostico` | (ver módulo) | server.js |
| GET | `/api/facturas/duplicados` | (ver módulo) | server.js |
| POST | `/api/facturas/duplicados/:id/historico` | (ver módulo) | server.js |
| POST | `/api/facturas/duplicados/:id/resolver` | (ver módulo) | server.js |
| GET | `/api/facturas/email-reglas` | (ver módulo) | server.js |
| POST | `/api/facturas/email-reglas` | (ver módulo) | server.js |
| DELETE | `/api/facturas/email-reglas/:id` | (ver módulo) | server.js |
| GET | `/api/facturas/empresas` | (ver módulo) | server.js |
| GET | `/api/facturas/export.csv` | (ver módulo) | server.js |
| POST | `/api/facturas/export.csv` | (ver módulo) | server.js |
| POST | `/api/facturas/export.zip` | (ver módulo) | server.js |
| GET | `/api/facturas/foto-pdf` | (ver módulo) | server.js |
| POST | `/api/facturas/foto-pdf/:id/deshacer` | (ver módulo) | server.js |
| POST | `/api/facturas/foto-pdf/distintas` | (ver módulo) | server.js |
| POST | `/api/facturas/foto-pdf/juntar` | (ver módulo) | server.js |
| POST | `/api/facturas/gmail-poll` | (ver módulo) | server.js |
| GET | `/api/facturas/gmail-status` | (ver módulo) | server.js |
| GET | `/api/facturas/grupos` | (ver módulo) | server.js |
| POST | `/api/facturas/grupos` | (ver módulo) | server.js |
| GET | `/api/facturas/grupos-disponibles` | (ver módulo) | server.js |
| DELETE | `/api/facturas/grupos/:id` | (ver módulo) | server.js |
| GET | `/api/facturas/incidencias` | direccion | server.js |
| GET | `/api/facturas/libro-fiscal` | (ver módulo) | server.js |
| GET | `/api/facturas/libros-anuales` | (ver módulo) | server.js |
| POST | `/api/facturas/libros-anuales/aviso` | (ver módulo) | server.js |
| DELETE | `/api/facturas/lineas/:id` | (ver módulo) | server.js |
| PATCH | `/api/facturas/lineas/:id` | (ver módulo) | server.js |
| GET | `/api/facturas/lineas/paquetes` | (ver módulo) | server.js |
| GET | `/api/facturas/lineas/pendientes` | (ver módulo) | server.js |
| POST | `/api/facturas/lineas/recuadrar` | (ver módulo) | server.js |
| POST | `/api/facturas/lineas/releer` | (ver módulo) | server.js |
| GET | `/api/facturas/locales` | (ver módulo) | server.js |
| POST | `/api/facturas/locales` | (ver módulo) | server.js |
| PUT | `/api/facturas/locales-fiscal` | (ver módulo) | server.js |
| GET | `/api/facturas/locales-raros` | (ver módulo) | server.js |
| POST | `/api/facturas/locales-raros/arreglar` | (ver módulo) | server.js |
| DELETE | `/api/facturas/locales/:local` | (ver módulo) | server.js |
| GET | `/api/facturas/maestro/correcciones` | (ver módulo) | server.js |
| POST | `/api/facturas/maestro/correcciones/:id` | (ver módulo) | server.js |
| POST | `/api/facturas/maestro/salvi-nif` | (ver módulo) | server.js |
| GET | `/api/facturas/master` | (ver módulo) | server.js |
| GET | `/api/facturas/memoria` | (ver módulo) | src/modules/facturas/memoria.js |
| PUT | `/api/facturas/memoria/local` | (ver módulo) | src/modules/facturas/memoria.js |
| PUT | `/api/facturas/memoria/proveedor` | (ver módulo) | src/modules/facturas/memoria.js |
| POST | `/api/facturas/migrar-estructura` | (ver módulo) | server.js |
| GET | `/api/facturas/modelo303` | (ver módulo) | server.js |
| POST | `/api/facturas/nif-propio/limpiar` | (ver módulo) | server.js |
| POST | `/api/facturas/paginas` | (ver módulo) | src/modules/facturas/paginas-rutas.js |
| GET | `/api/facturas/paginas/:id` | (ver módulo) | src/modules/facturas/paginas-rutas.js |
| POST | `/api/facturas/paginas/:id/:accion` | (ver módulo) | src/modules/facturas/paginas-rutas.js |
| POST | `/api/facturas/pago-lote` | (ver módulo) | server.js |
| GET | `/api/facturas/pagos` | (ver módulo) | server.js |
| GET | `/api/facturas/pendientes` | (ver módulo) | server.js |
| GET | `/api/facturas/pendientes/:id/archivo` | (ver módulo) | server.js |
| POST | `/api/facturas/pendientes/:id/asignar` | (ver módulo) | server.js |
| POST | `/api/facturas/pendientes/:id/descartar` | (ver módulo) | server.js |
| POST | `/api/facturas/pendientes/fusionar` | (ver módulo) | server.js |
| DELETE | `/api/facturas/productos/:id` | (ver módulo) | server.js |
| PUT | `/api/facturas/productos/:id` | (ver módulo) | server.js |
| POST | `/api/facturas/productos/:id/fusionar` | (ver módulo) | server.js |
| GET | `/api/facturas/productos/apartados` | (ver módulo) | server.js |
| GET | `/api/facturas/productos/contrastar-historico` | (ver módulo) | server.js |
| POST | `/api/facturas/productos/devolver` | (ver módulo) | server.js |
| GET | `/api/facturas/productos/por-revisar` | (ver módulo) | server.js |
| GET | `/api/facturas/productos/precios-por-revisar` | (ver módulo) | server.js |
| GET | `/api/facturas/proveedor` | (ver módulo) | server.js |
| PUT | `/api/facturas/proveedor` | (ver módulo) | server.js |
| GET | `/api/facturas/proveedor-ficha` | (ver módulo) | server.js |
| PUT | `/api/facturas/proveedor-ficha` | (ver módulo) | server.js |
| PUT | `/api/facturas/proveedor-pago` | (ver módulo) | server.js |
| GET | `/api/facturas/proveedor-pago-local` | (ver módulo) | server.js |
| PUT | `/api/facturas/proveedor-pago-local` | direccion | server.js |
| GET | `/api/facturas/proveedores` | (ver módulo) | server.js |
| GET | `/api/facturas/proveedores-duplicados` | (ver módulo) | server.js |
| GET | `/api/facturas/proveedores-unir` | (ver módulo) | server.js |
| POST | `/api/facturas/proveedores-unir` | (ver módulo) | server.js |
| POST | `/api/facturas/proveedores-unir/preview` | (ver módulo) | server.js |
| GET | `/api/facturas/provisionales` | (ver módulo) | server.js |
| GET | `/api/facturas/recepciones` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/borrador` | (ver módulo) | server.js |
| PUT | `/api/facturas/recepciones/:id/carta-pago` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/deshacer-separacion` | (ver módulo) | server.js |
| GET | `/api/facturas/recepciones/:id/destinos-duplicado` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/detalle/propuesta` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/espera` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/nif-ficha` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/nif-provisional` | (ver módulo) | server.js |
| GET | `/api/facturas/recepciones/:id/original` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/pedir-foto` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/proveedor` | (ver módulo) | server.js |
| GET | `/api/facturas/recepciones/:id/recorte` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/reintentar` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/resolver` | (ver módulo) | server.js |
| GET | `/api/facturas/recepciones/:id/revision` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/revision` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/seguimiento` | (ver módulo) | server.js |
| POST | `/api/facturas/recepciones/:id/separar-pdf` | (ver módulo) | server.js |
| POST | `/api/facturas/reconstruir-maestro` | (ver módulo) | server.js |
| GET | `/api/facturas/referencias-historicas` | direccion | server.js |
| POST | `/api/facturas/referencias-historicas` | direccion | server.js |
| GET | `/api/facturas/reglas-local` | direccion | server.js |
| PUT | `/api/facturas/reglas-local` | direccion | server.js |
| POST | `/api/facturas/reparar` | (ver módulo) | server.js |
| GET | `/api/facturas/repaso` | (ver módulo) | server.js |
| POST | `/api/facturas/repaso` | (ver módulo) | server.js |
| GET | `/api/facturas/repaso-unico` | (ver módulo) | server.js |
| POST | `/api/facturas/repaso-unico/control` | (ver módulo) | server.js |
| GET | `/api/facturas/repaso-unico/documento/:origen/:id` | (ver módulo) | server.js |
| POST | `/api/facturas/repaso-unico/documento/:origen/:id` | (ver módulo) | server.js |
| POST | `/api/facturas/repaso-unico/iniciar` | (ver módulo) | server.js |
| GET | `/api/facturas/repaso-unico/resultados` | (ver módulo) | server.js |
| POST | `/api/facturas/repaso-unico/visto` | (ver módulo) | server.js |
| POST | `/api/facturas/repaso/lineas` | (ver módulo) | server.js |
| POST | `/api/facturas/reproyectar` | (ver módulo) | server.js |
| POST | `/api/facturas/reset-test` | direccion | server.js |
| GET | `/api/facturas/revisar-hoy` | (ver módulo) | server.js |
| POST | `/api/facturas/revision/deshacer` | (ver módulo) | server.js |
| POST | `/api/facturas/somos-nosotros` | (ver módulo) | server.js |
| GET | `/api/facturas/stats` | (ver módulo) | server.js |
| GET | `/api/facturas/status` | (ver módulo) | server.js |
| POST | `/api/facturas/subir` | (ver módulo) | server.js |
| GET | `/api/facturas/umbral-producto` | direccion | server.js |
| PUT | `/api/facturas/umbral-producto` | direccion | server.js |

### /api/inventario (27)

| Método | Ruta | Roles | Fichero |
| --- | --- | --- | --- |
| GET | `/api/inventario/facturas-proveedores` | (ver módulo) | server.js |
| GET | `/api/inventario/historial` | (ver módulo) | server.js |
| GET | `/api/inventario/locales` | (ver módulo) | server.js |
| GET | `/api/inventario/mensual` | (ver módulo) | server.js |
| PUT | `/api/inventario/mensual` | (ver módulo) | server.js |
| PUT | `/api/inventario/mensual/config` | (ver módulo) | server.js |
| GET | `/api/inventario/mensual/ventas` | (ver módulo) | server.js |
| POST | `/api/inventario/pedido` | (ver módulo) | server.js |
| GET | `/api/inventario/pedido/:id` | (ver módulo) | server.js |
| PUT | `/api/inventario/pedido/:id` | (ver módulo) | server.js |
| GET | `/api/inventario/pedido/:id/entrega` | (ver módulo) | server.js |
| PUT | `/api/inventario/pedido/:id/entrega` | (ver módulo) | server.js |
| GET | `/api/inventario/pedido/:id/pdf` | (ver módulo) | server.js |
| GET | `/api/inventario/pedidos` | (ver módulo) | server.js |
| GET | `/api/inventario/productos` | (ver módulo) | server.js |
| POST | `/api/inventario/productos` | (ver módulo) | server.js |
| DELETE | `/api/inventario/productos/:id` | (ver módulo) | server.js |
| PUT | `/api/inventario/productos/:id` | (ver módulo) | server.js |
| POST | `/api/inventario/productos/lote` | (ver módulo) | server.js |
| GET | `/api/inventario/proveedores` | (ver módulo) | server.js |
| POST | `/api/inventario/proveedores` | (ver módulo) | server.js |
| DELETE | `/api/inventario/proveedores/:id` | (ver módulo) | server.js |
| PUT | `/api/inventario/proveedores/:id` | (ver módulo) | server.js |
| GET | `/api/inventario/proveedores/:id/catalogo` | (ver módulo) | server.js |
| GET | `/api/inventario/sesion` | (ver módulo) | server.js |
| POST | `/api/inventario/sesion/:id/linea` | (ver módulo) | server.js |
| GET | `/api/inventario/sesion/:id/revision` | (ver módulo) | server.js |

### /api/ventas (2)

| Método | Ruta | Roles | Fichero |
| --- | --- | --- | --- |
| GET | `/api/ventas` | (ver módulo) | server.js |
| POST | `/api/ventas/sync-ping` |  | server.js |

## Regenerar

La tabla se generó escaneando `app.get/post/put/patch/delete` con prefijo contable en `server.js` y `src/modules`. Las rutas de Bancos se registran con `ruta + "…"` en `servicio.js`.

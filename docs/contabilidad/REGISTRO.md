# Contabilidad — registro de trabajo

Registro persistente del perfeccionamiento del módulo de contabilidad (iniciado el 18 dic 2026).
Si una sesión se corta, se continúa desde aquí: estado, decisiones, pruebas y siguiente paso.

## Alcance

Pantallas del grupo «Contabilidad» del panel: Qué hago hoy, Compras (facturas, albaranes,
pendientes, recepción), Bancos, Proveedores, Productos (+ escandallos), Inventarios y
Analítica de ventas. Fuera de alcance salvo dependencia directa: el resto de módulos (lo que se
vea se apunta en `docs/AUDITORIA_GLOBAL_PENDIENTE.md`).

## Estado inicial (18 dic 2026, rama nominas-2026-12-02)

| Pieza | Tamaño |
|---|---|
| Rutas `/api/facturas*` en server.js | 113 (+ 18 en módulos de facturas) |
| Rutas `/api/bancos*` (src/modules/bancos/servicio.js) | 42 |
| Rutas `/api/inventario*` | 27 |
| Escandallos (src/modules/escandallos/rutas.js) | 6 |
| Módulos puros en src/modules/facturas | ~90 |
| Tablas contables (facturas_*, banco_*, inv_*, productos, escandallos…) | 68 |
| Archivos de test del ámbito | 140 (1.601 pruebas) |

Resultado de los tests del ámbito al empezar: **1.570 pasan, 18 fallan, 13 se saltan.**
Auditorías anteriores: `docs/auditorias/2026-09-30-contabilidad-haddock.md` (C01–C08) y
`docs/contabilidad/HADDOCK_PARIDAD.md`. Comprobado hoy que C01 (Gmail marcado como leído),
C03 (paginación Gmail/Drive) y C06 (no contado = agotado) ya están corregidos en el código.

## Triaje de los 18 tests que fallaban

| Test | Causa | Tipo |
|---|---|---|
| contabilidad-acceso: «Contabilidad supera el middleware…» | 8 rutas son de Dirección a propósito (pago-direccion, reglas-local, umbral-producto, proveedor-pago-local, referencias-historicas) y el test no lo contemplaba | test desfasado |
| facturas-acceso-documento (2) y avisos-destino-directo (1) | la comprobación se llama ahora `puedeAccederFactura` (añade el acceso de grupo); el test buscaba el nombre viejo | test desfasado |
| facturas-nif-propio (3) | el CIF de ejemplo A08000006 no pasa la validación de dígito de control que se añadió después | test desfasado |
| facturas-vencimiento (2) | los tests leen el texto del código de pagos, que se reorganizó (`regla = reglaLocal || acordada`); el comportamiento se mantiene | test desfasado |
| contabilidad-filtros-lineas, compras-filtros-carga, panel-carga-progresiva, panel-compras-vista, panel-productos-modulo | la búsqueda se amplió a descripción y proveedor; el contexto de prueba no tenía `location`; el menú y las pestañas cambiaron a propósito | test desfasado |
| rrhh-fase7-cierre-ux (2) | RR. HH., no contabilidad | apuntado en la auditoría global |

Tests de base de datos del ámbito (con `TEST_DATABASE_URL` a la base local, cada test en su esquema): 98 pruebas, **10 fallaban ya antes** de empezar (mismos 10 después de cada ciclo). Causa: esquemas de prueba sin columnas nuevas (`tipo` en un trigger, `inv_productos`), CIF de ejemplo inválidos y constantes que el test no inyecta (`RECEPCIONES_ACCION`). Deuda de tests, no de código: pendiente (P-T1).

## Decisiones

- D1. No se toca la lógica de pagos ni los medios de pago (instrucción de Uriel). Solo se
  actualizan tests que leen su texto.
- D2. Las rutas reservadas a Dirección se mantienen así; el test las enumera con el motivo.

## Hallazgos y estado

Revisiones independientes del 18 dic: seguridad y permisos (S), datos y cálculo (D), UX (U).

| ID | Hallazgo | Estado |
|---|---|---|
| S-C1 | `POST /api/facturas/reset-test` borraba todo el libro de compras, abierto a Contabilidad | Corregido: no existe en producción; fuera, solo Dirección escribiendo la frase; auditado |
| S-C2 | Un `async` sin `try` tumbaba el servidor (p. ej. `DELETE /api/facturas/grupos/abc`) | Corregido: `capturarAsync` en todas las rutas contables + manejador estándar |
| S-G1 | La allowlist de módulos no protegía `/api/facturas` ni `/api/ventas` | Corregido + test |
| S-G2 | Dashboard daba al encargado gasto y ventas de todos los locales | Corregido (`acotarDashboard`) |
| S-G3 / D-G3 | Borrar factura sin control de local, sin auditoría, dejando conciliaciones huérfanas | Corregido: comprueba local, bloquea si hay conciliación/albaranes/abonos, copia completa en auditoría |
| S-G4 | Los permisos van en el token 8 h y no se revocan | Corregido (decisión 3) |
| S-M1 | `:id/fecha`, `pendientes/:id/archivo`, `asignar`, `/api/ventas` sin control de local | Corregido |
| S-M2 | Configuración fiscal y de entrada sin auditoría | Corregido: foto antes/después en `fic_auditoria` |
| S-M3 | Pagos manuales, productos y alias sin historial | Corregido |
| S-M4 | Encargado veía precios y valoración del inventario | Corregido |
| S-M5 | ~70 rutas devolvían `e.message` (PostgreSQL) al cliente | Corregido: `responderErrorContable` |
| S-M6 | Subida sin tope total ni comprobación de contenido | Corregido: tipo por bytes, 120 MB por tanda, `nosniff` |
| D-C1 | «Modelo 303» sumaba duplicados y ponía en 0 % las facturas con varios tipos | Corregido: sale del libro fiscal; renombrado «IVA soportado del trimestre»; año elegible |
| D-G1 | Los `duplicado` contaban en «por pagar» y en la previsión (incluida la foto apartada por foto+PDF) | Corregido (`SIN_DUDAS`) |
| D-G2 | Cerrar un mes impide registrar el pago de sus facturas | Corregido (decisión 1) |
| D-G4 | PATCH permitía local y titular que no encajan | Corregido |
| D-G5 | PATCH aceptaba cualquier texto como fecha | Corregido |

### Auditoría final independiente (18 dic, dos agentes nuevos) y seguimiento

| ID | Hallazgo | Estado |
|---|---|---|
| F-A1 | El encargado veía precios de compra en el detalle del pedido, su PDF y los albaranes | Corregido + test |
| F-A2 | El encargado podía borrar un proveedor/producto de inventario y con él (en cascada) recuentos y pedidos, sin rastro | Corregido: con historial se bloquea («desactívalo»), sin historial deja copia |
| F-A3 | Texto de PostgreSQL en 500 sin referencia (`auditoria-completa`, `paginas`, listado, stats, empresas, releer, repaso…) | Corregido: estándar en todas; Bancos y Escandallos pasan sus 5xx al manejador (referencia E-) |
| F-A4 | Fecha del dashboard en UTC | Corregido (`hoyISO()` de Madrid) |
| F-M1 | Configuración de entrada (locales, grupos, carpetas, reglas de correo) cambiable por quien solo lleva un local | Corregido: solo Dirección o Contabilidad de todo el grupo |
| F-M2 | Copias de borrado fuera de la transacción o con el fallo ignorado | Corregido: compra dentro de la transacción (con líneas y cascada); producto, alias y línea: copia antes de borrar |
| F-M3 | `PATCH` aceptaba `total: 1e308` | Corregido: importes < 1.000 M y % de IVA 0–100 |
| F-M4 | La subida cargaba hasta ~620 MB en memoria antes de comprobar el tope | Corregido: tope por cabecera antes de multer; errores de multer en español |
| F-M5 | CSV «modelo303» con coma y punto decimal (Excel en español lo abre mal) | Corregido: «iva-soportado_…», punto y coma, coma decimal, BOM |
| F-M6 | Qué hago hoy cortaba botones a 390 px; sin capítulo de ayuda | Corregido |
| F-B | JSON roto en inglés, `prompt()` nativo, mensaje mal redactado, año 1999, ayuda desfasada | Corregido |
| F-P1 | Tres definiciones de «por pagar» (Compras excluye domiciliadas; el dashboard las incluye; la previsión las marca como vencidas) | Corregido (decisión 4) |
| F-P2 | Compra sin `empresa`: cuenta en Compras y no en el libro fiscal, sin aviso | **Pendiente**: añadir aviso «sin titular» en Fiscal; el `UPDATE` de arranque que lo rellena no deja auditoría |
| F-P3 | Ids y fechas fijas en código (#3147/#3025, `cotejoSlu2026`, corte 2026-11-01, «683 documentos» en el panel) | Documentado en `MAPA_TECNICO.md`; #3147/#3025 no se tocan por instrucción |
| F-P4 | Ventana «Tus facturas, ordenadas por empresa y año» aparece en cada carga | Pendiente (UX) |
| F-P5 | Fechas imposibles en filtros (`desde=2026-13-45`) se ignoran sin avisar; algunos 4xx sin `accion` | Pendiente (bajo) |

Tests tras el seguimiento: `npm test` 37 fallos frente a 51 de la línea base, **ninguno nuevo**;
tests de base contables tocados en verde. Capturas a 1440 y 390 sin errores ni desbordes.

## Decisiones de Uriel (18 dic 2026, «Adelante»)

1. **Pago de facturas de un mes cerrado: permitido.** El pago cuenta en el mes en que se paga: el
   trigger `facturas_proteger_mes` deja cambiar solo los campos de pago comprobando el mes de
   `fecha_pago` (antes y después), no el de la factura. Test en `tests/db/cierre-compras-fase6`.
2. **Reabrir un mes cerrado: solo Dirección** (403 con explicación; el panel no ofrece el botón). Test.
3. **Revocar sesiones (S-G4): hecho.** `users.token_version` (columna aditiva) sube por trigger al
   cambiar rol, módulos, local, locales, activo, contraseña o baja; el token lleva `tv`;
   `requireAuth` rechaza tokens más viejos (copia en memoria refrescada cada 10 s). El panel
   renueva el token por `/api/auth/me` y recarga sin pedir contraseña; una baja no puede renovar.
   `src/modules/usuarios/sesiones.js` + tests.
4. **«Por pagar» unificado (F-P1): hecho.** Definición única en `src/modules/facturas/por-pagar.js`:
   Compras e inicio dan la misma cifra, en céntimos; domiciliadas aparte en las tres pantallas y
   nunca como vencidas (grupo «Domiciliadas: comprobar el cargo» en la previsión); los abonos
   restan en «por pagar» y la previsión los indica aparte. Si la consulta falla, el inicio da
   `null`, no 0.

Sigue pendiente de la asesoría (no se implementa sin validación): imputación del IVA por fecha de
expedición; tickets con NIF; recargo de equivalencia de la Botiga; pagos entre sociedades; reparto
de gasto común; el 303 completo necesita el IVA repercutido de ventas.

## Bitácora

- 18 dic 00:05 — Inventario, línea base de tests y tres revisiones independientes lanzadas
  (seguridad y permisos; datos, cálculo e IVA; UX y frontend).
- 18 dic 00:20 — Triaje: los 18 tests del ámbito que fallaban eran tests desfasados; ya en verde.
- 18 dic 00:45 — Ciclo 1 (f92f213): estándar de errores, allowlist, borrar compra, empezar de cero.
- 18 dic 01:05 — Ciclo 2 (321255c): ámbito por local, dashboard, inventario, auditorías, subida.
- 18 dic 02:40 — Ciclo 4: centro de ayuda ampliado, visor de fallos internos, `docs/estandares/`,
  `docs/AUDITORIA_GLOBAL_PENDIENTE.md`, ADR 0007, `MAPA_TECNICO.md`.
- 18 dic 01:00 — Uriel aprueba las propuestas: pago con mes cerrado, reabrir solo Dirección,
  revocar sesiones y «por pagar» único. Implementado y probado en local; 37 fallos de test, ninguno nuevo.
- 18 dic 03:30 — Auditoría final independiente (2 agentes) y corrección de sus hallazgos (1b4a413).
- 18 dic 01:25 — Ciclo 3 (8c82fe5): duplicados fuera de totales, IVA soportado, PATCH fecha y titular.
  Se probó cambiar el trigger de cierre y se deshizo: el bloqueo del pago era una decisión.

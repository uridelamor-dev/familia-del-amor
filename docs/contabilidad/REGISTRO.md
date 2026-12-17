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
| (resto) | en análisis | — |

## Decisiones

- D1. No se toca la lógica de pagos ni los medios de pago (instrucción de Uriel). Solo se
  actualizan tests que leen su texto.
- D2. Las rutas reservadas a Dirección se mantienen así; el test las enumera con el motivo.

## Bitácora

- 18 dic 00:05 — Inventario, línea base de tests y tres revisiones independientes lanzadas
  (seguridad y permisos; datos, cálculo e IVA; UX y frontend).

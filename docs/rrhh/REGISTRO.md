# RR.HH. — registro de auditoría y perfeccionamiento

Segundo módulo auditado con `docs/estandares/checklist-modulo.md` (el primero fue Contabilidad).
Inicio: 18 dic 2026, 03:15. Objetivo: listo para fichar en los 6 locales el 1 de enero de 2027.
**Nada se publica sin el «publica» de Uriel.**

## Alcance
Rutas: `/api/rrhh`, `/api/horarios`, `/api/fichajes`, `/api/hr`, `/api/fichar` (tablets),
`/api/mis-ausencias`, `/api/mi-registro`, `/api/mi-horario`, `/api/mi-disponibilidad`,
`/api/mi-perfil`, `/api/mi-pin`, `/api/mi-cuadrante` (~190 rutas). Código: `server.js` y
`src/modules/rrhh/**`, `src/modules/horarios/**`, `src/modules/fichajes/**`.
Invariantes que no se tocan (CLAUDE.md): `fic_eventos` inmutable, nunca copiar
`min_planificado` ↔ `min_fichado`, bolsa append-only, hora del servidor, el generador solo propone.

## Estado inicial (18 dic 03:15)
- Ninguna ruta en el estándar de errores. 15 respuestas con `e.message`.
- Tests: 2 fallos heredados de RR.HH. en la base (`LA FICHA AGREGA, NO COPIA`, `cambiar rápido de trabajador…`).
- Trabajo previo (17 dic): revisión CTO, unión de 8 fichas, Puesta en marcha, tablets de 6 locales, PDF del cuadrante.

## Hallazgos

| ID | Hallazgo | Estado |
|---|---|---|
| R-E1 | Rutas de RR.HH. fuera del estándar de errores; `e.message` en 15 respuestas | Corregido (ef78ba1) |

## Bitácora
- 18 dic 03:15 — Inventario y tres auditorías independientes en paralelo (seguridad y permisos;
  datos y reglas legales; uso, pantallas y ayuda).
- 18 dic 03:40 — Estándar de errores aplicado a RR.HH. (ef78ba1).

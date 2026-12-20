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
| R-A1 | Tablet: fichajes simultáneos entraban duplicados y en orden imposible | Corregido (5b4bbc9): transacción + candado por persona; probado con 16 a la vez |
| R-A2 | PIN: el bloqueo se saltaba con peticiones en paralelo (≈80 PIN/min) | Corregido: serializado por persona; 40 a la vez → 5 comprobados, 35 bloqueados |
| R-A3 | Cupo por IP falseable (X-Forwarded-For) y 7 personas en un minuto bloqueaban la tablet; el 429 perdía el fichaje | Corregido: cupo por tableta, IP real, 429 a la cola |
| R-A4 | Encargado sin local veía a la plantilla de los 6 locales | Corregido: sin local = ninguno; probado |
| R-A5 | Revalidar un día con otros minutos no movía la bolsa | Corregido: contra-asiento + nuevo; la regla no recalcula el pasado |
| R-A6 | Vacaciones y asuntos propios sin contadores; aprobaba el encargado | Corregido (52f0330): contadores en panel y app; solo Dirección aprueba |
| R-M1 | `fic_jornadas` no se actualizaba al fichar: «Mi registro» decía 0 h | Corregido |
| R-M2 | Anular / añadir fichaje, nueva versión del cuadrante y contrato sin transacción | Corregido |
| R-M3 | Ficha (IBAN, DNI, activo) sin auditoría | Corregido: antes/después enmascarado en la misma transacción |
| R-M4 | Ticket de 48 h permitía meter fichajes con hora elegida | Corregido: solo dentro de la sesión del PIN |
| R-M5 | Diferido rechazado y hora de tablet mala solo en consola | Corregido: `fic_auditoria` |
| R-M6 | DNI en el CSV para el encargado; CSV sin fecha real ni protección de fórmulas | Corregido |
| R-M7 | Fechas imposibles aceptadas (ausencias, fecha de nacimiento, revisión) | Corregido |
| R-U1 | Horarios: vista clásica al entrar directo y táctil al navegar | Corregido |
| R-U2 | Ayuda desfasada («Fichajes todavía no se usa»), sin tablet, PIN, vacaciones ni app | Corregido: guía reescrita (12 capítulos, «Si algo falla», glosario) |
| R-U3 | «Salir» invisible en la app; fechas ISO; diálogos nativos; Mi registro mudo al fallar | Corregido |
| R-U4 | Pestaña activa fuera de la vista en el móvil; publicar sin bloqueo | Corregido |
| R-F1 | (auditoría final) El encargado podía cancelar vacaciones ya aprobadas por Dirección | Corregido + test |
| R-F2 | (auditoría final) Hora tomada antes del candado: fichajes en orden imposible | Corregido: hora dentro del candado; 24 a la vez → secuencia válida |
| R-F3 | (auditoría final) Diferido anterior a fichajes ya registrados se juzgaba con el estado final | Corregido: se juzga a su hora y se marca «llegó con retraso» + auditoría |
| R-F4 | (auditoría final) Fechas imposibles en solicitud del trabajador, fichaje a mano y validar | Corregido + test |
| R-F5 | (auditoría final) Un trabajador desactivado o de baja podía fichar | Corregido: PIN y fichaje comprueban que está en plantilla (el diferido, a su fecha) |
| R-F6 | (auditoría final UX) Fechas ISO restantes, tabla de contadores y lista de ausencias cortadas en el móvil, diálogo que no se cerraba al cambiar de pantalla, errores mudos en la app, textos «tu responsable», mapa técnico con permisos mal leídos, 4 frases de la ayuda | Corregido |
| R-P6 | Arrastre de vacaciones «sin tope» frente al art. 38 ET | **Validar con la gestoría** (se aplica lo decidido por Dirección) |
| R-P7 | Validar + bolsa + auditoría, y ajuste de vacaciones + auditoría, no van en una sola transacción | Pendiente (medio) |
| R-P1 | Corte del día a las 06:00: una entrada a las 05:45 cuenta para el día anterior | **Pendiente**: configurar el corte por local (Ajustes → Cómo cuenta las horas) si algún local abre antes de las 6 |
| R-P2 | Puesta en marcha cuenta 8 locales y la meta son 6 | Resuelto (20 dic): son 6 locales de cara al público, pero la Botiga d'en Mateu y la Oficina también tienen personal que ficha. Se quedan los 8 centros. |
| R-P3 | PIN legible por Dirección (`pin_visible_enc`) | **Decisión de Uriel** (comodidad frente a valor probatorio) |
| R-P4 | Tabla de Nóminas ancha en el móvil; 193 avisos al encargado; `rrhh.js` sin uso; sin helmet | Pendiente (bajo) |
| R-P5 | Sin trigger en la base que impida UPDATE/DELETE de `fic_eventos` (lo protegen tests) | Pendiente: añadir trigger (aditivo) tras validar en staging |

## Bitácora
- 18 dic 03:15 — Inventario y tres auditorías independientes en paralelo (seguridad y permisos;
  datos y reglas legales; uso, pantallas y ayuda).
- 18 dic 03:40 — Estándar de errores aplicado a RR.HH. (ef78ba1). Tests heredados de RR.HH. al día.
- 18 dic 04:30 — Correcciones de la auditoría (5b4bbc9), probadas en local contra la API real.
- 18 dic 05:15 — Contadores de vacaciones, pantallas y ayuda (52f0330). ADR 0008 y `MAPA_TECNICO.md`.

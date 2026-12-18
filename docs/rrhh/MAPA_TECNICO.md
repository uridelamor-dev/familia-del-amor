# RR.HH. — mapa técnico

Generado del código (18 dic 2026). Fichajes y horarios viven en `server.js`; la lógica pura en `src/modules/fichajes/`, `src/modules/rrhh/`, `src/modules/horarios/`.

## Piezas

| Pieza | Dónde |
| --- | --- |
| Tablet (kiosco) | `public/fichar.js` (cola sin conexión en IndexedDB) + rutas `/api/fichar/:token/*` |
| Registro de jornada | `fic_eventos` (inmutable: solo `anulado_por`), `fic_correcciones`, proyección `fic_jornadas` (`ficCalcularJornada`) |
| Bolsa de horas | `fic_bolsa_movimientos` (append-only; saldo = SUM) — `src/modules/fichajes/bolsa.js` |
| PIN | `src/modules/fichajes/pin.js` (bloqueo 5 fallos → 1, 5, 30 min) |
| Cuadrante | `hor_semanas` (borrador / publicado / cerrado, versiones), `hor_asignaciones`, generador `solver.js` (solo propone), PDF `schedule-pdf.service.js` |
| Ausencias y vacaciones | `hor_ausencias` (circuito: `src/modules/rrhh/ausencias.js`), contadores `src/modules/rrhh/vacaciones.js` + `rrhh_vacaciones_ajustes` |
| Fichas | `users`, `rrhh_datos_alta` (privado), `hr_documentos`, periodos `rrhh_periodos` |
| Panel | `public/panel/app.js` (Equipo, Fichajes, Horarios), `horarios-cuadrante.js` (táctil), `horarios-ajustes.js`, `horarios-vacaciones.js` |
| App del trabajador | `public/trabajadores.html` + `trabajadores.js` |
| Auditoría | `fic_auditoria` (`ficAuditar`) |

## Reglas que no se tocan

- `fic_eventos` es inmutable; corregir = otra fila con motivo y autor. Ningún `UPDATE` salvo `anulado_por`, y solo si es NULL.
- Nunca se copia `min_planificado` en `min_fichado` ni al revés.
- La hora la pone el servidor. Un diferido (`kiosco_offline`) solo se acepta dentro de la ventana en que valía el PIN (±10 min) y como mucho 48 h tarde; los rechazos quedan en `fic_auditoria`.
- Leer el estado y escribir un fichaje va en una transacción con `pg_advisory_xact_lock(4242, worker)`; el PIN con `SELECT … FOR UPDATE` de la persona.
- Cupos: tablet por token (`kioscoCupo`), público por IP real (último valor de `X-Forwarded-For`).
- Un encargado/trabajador sin local asignado ve **ninguno** (`SIN_LOCAL_ASIGNADO`), no todos.
- Vacaciones, permisos y asuntos propios: los aprueba solo Dirección (o rol `rrhh`).

## Rutas

Columna «Acceso»: lista de roles de `requireAuth([...])` o el nombre de la constante (`RRHH_ROLES` = rrhh, direccion, encargado; `HORARIOS_ROLES`, `FICHAJES_ROLES`, `VALIDAR_ROLES` en `server.js`). «sin sesión» = ruta pública a propósito (p. ej. `/api/hr/jobs`, vacantes). Además del rol, cada ruta comprueba módulo (`MODULO_POR_RUTA`) y local.

### /api/fichajes (26)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/fichajes/arranque` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/arranque/hoja-pines` | [direccion, rrhh] | server.js |
| POST | `/api/fichajes/arranque/pines` | [direccion, rrhh] | server.js |
| GET | `/api/fichajes/bolsa` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/bolsa/:workerId` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/bolsa/ajuste` | [direccion, rrhh] | server.js |
| POST | `/api/fichajes/bolsa/liquidar` | LIQ_ROLES | server.js |
| POST | `/api/fichajes/bolsa/revertir` | LIQ_ROLES | server.js |
| POST | `/api/fichajes/cerrar` | [direccion, rrhh] | server.js |
| GET | `/api/fichajes/cierres` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/comparativo` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/correcciones` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/dispositivos` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/dispositivos` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/dispositivos/:id/regenerar` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/dispositivos/:id/revocar` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/evento` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/evento/:id/anular` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/export` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/hoy` | FICHAJES_ROLES | server.js |
| GET | `/api/fichajes/jornada` | FICHAJES_ROLES | server.js |
| PUT | `/api/fichajes/pin/:workerId` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/reabrir` | [direccion] | server.js |
| GET | `/api/fichajes/revision` | FICHAJES_ROLES | server.js |
| POST | `/api/fichajes/validar` | VALIDAR_ROLES | server.js |
| POST | `/api/fichajes/validar-lote` | VALIDAR_ROLES | server.js |

### /api/fichar (5)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/fichar/:token` | tablet (token de dispositivo) | server.js |
| POST | `/api/fichar/:token/cupon/canjear` | tablet (token de dispositivo) | server.js |
| POST | `/api/fichar/:token/cupon/ver` | tablet (token de dispositivo) | server.js |
| POST | `/api/fichar/:token/evento` | tablet (token de dispositivo) | server.js |
| POST | `/api/fichar/:token/pin` | tablet (token de dispositivo) | server.js |

### /api/horarios (41)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| PUT | `/api/horarios/areas` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/asignacion` | HORARIOS_ROLES | server.js |
| DELETE | `/api/horarios/asignacion/:id` | HORARIOS_ROLES | server.js |
| PATCH | `/api/horarios/asignacion/:id` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/asignacion/:id/repetir` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/ausencia` | HORARIOS_ROLES | server.js |
| DELETE | `/api/horarios/ausencia/:id` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/ausencia/:id/resolver` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/ausencias` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/capacidades` | HORARIOS_ROLES | server.js |
| PUT | `/api/horarios/capacidades/:workerId` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/comunicaciones` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/config` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/config-operativa` | CONFIG_ROLES | server.js |
| PUT | `/api/horarios/config-operativa` | [direccion, rrhh] | server.js |
| POST | `/api/horarios/contrato` | [direccion, rrhh] | server.js |
| PUT | `/api/horarios/disponibilidad/:workerId` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/facturacion` | FAC_ROLES | server.js |
| PUT | `/api/horarios/facturacion` | [direccion] | server.js |
| POST | `/api/horarios/generar` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/generar/aceptar` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/grupos` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/historico` | HORARIOS_ROLES | server.js |
| PUT | `/api/horarios/necesidades` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/plantilla` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/plantillas` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/plantillas` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/semana` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/semana` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/semana/:id/conflictos` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/semana/:id/copiar` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/semana/:id/nueva-version` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/semana/:id/pdf` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/semana/:id/progreso` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/semana/:id/publicar` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/semana/:id/vaciar` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/semana/:id/whatsapp` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/semanas-publicadas` | HORARIOS_ROLES | server.js |
| GET | `/api/horarios/semanas/pdf` | HORARIOS_ROLES | server.js |
| POST | `/api/horarios/semanas/whatsapp` | HORARIOS_ROLES | server.js |
| PUT | `/api/horarios/tramos` | HORARIOS_ROLES | server.js |

### /api/hr (8)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/hr/applications` | [rrhh, direccion] | server.js |
| POST | `/api/hr/applications` | sin sesión (candidaturas públicas, a propósito) | server.js |
| PUT | `/api/hr/applications/:id` | [rrhh, direccion] | server.js |
| POST | `/api/hr/applications/:id/contratar` | [rrhh, direccion] | server.js |
| GET | `/api/hr/jobs` | sin sesión (vacantes públicas, a propósito) | server.js |
| POST | `/api/hr/jobs` | [rrhh, direccion] | server.js |
| PUT | `/api/hr/jobs/:id` | [rrhh, direccion] | server.js |
| GET | `/api/hr/jobs/admin` | [rrhh, direccion] | server.js |

### /api/mi-cuadrante (1)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/mi-cuadrante` | cualquier usuario con sesión | server.js |

### /api/mi-disponibilidad (2)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/mi-disponibilidad` | cualquier usuario con sesión | server.js |
| PUT | `/api/mi-disponibilidad` | cualquier usuario con sesión | server.js |

### /api/mi-horario (2)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/mi-horario/cambios` | cualquier usuario con sesión | server.js |
| POST | `/api/mi-horario/cambios/:id/entendido` | cualquier usuario con sesión | server.js |

### /api/mi-perfil (2)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/mi-perfil` | cualquier usuario con sesión | server.js |
| PUT | `/api/mi-perfil` | cualquier usuario con sesión | server.js |

### /api/mi-pin (1)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| PUT | `/api/mi-pin` | cualquier usuario con sesión | server.js |

### /api/mi-registro (2)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/mi-registro` | cualquier usuario con sesión | server.js |
| GET | `/api/mi-registro/csv` | cualquier usuario con sesión | server.js |

### /api/mis-ausencias (4)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| GET | `/api/mis-ausencias` | cualquier usuario con sesión | server.js |
| POST | `/api/mis-ausencias` | cualquier usuario con sesión | server.js |
| POST | `/api/mis-ausencias/:id/cancelar` | cualquier usuario con sesión | server.js |
| GET | `/api/mis-ausencias/contadores` | cualquier usuario con sesión | server.js |

### /api/rrhh (84)

| Método | Ruta | Acceso | Fichero |
| --- | --- | --- | --- |
| POST | `/api/rrhh/agora/enlazar` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/agora/operadores` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/atencion` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/avisos-datos` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/confirmaciones` | middleware del módulo (ver fichero) | src/modules/rrhh/confirmacion-alta.js |
| POST | `/api/rrhh/confirmaciones` | middleware del módulo (ver fichero) | src/modules/rrhh/confirmacion-alta.js |
| POST | `/api/rrhh/confirmaciones/:id/recuperar` | middleware del módulo (ver fichero) | src/modules/rrhh/confirmacion-alta.js |
| POST | `/api/rrhh/confirmaciones/:id/reenviar-acceso` | middleware del módulo (ver fichero) | src/modules/rrhh/confirmacion-alta.js |
| GET | `/api/rrhh/cumpleanos/calendario` | middleware del módulo (ver fichero) | src/modules/rrhh/calendario-cumpleanos.js |
| GET | `/api/rrhh/cumpleanos/config` | ['direccion', 'rrhh'] | server.js |
| PUT | `/api/rrhh/cumpleanos/config` | ['direccion', 'rrhh'] | server.js |
| GET | `/api/rrhh/direcciones` | middleware del módulo (ver fichero) | src/modules/rrhh/direcciones.js |
| DELETE | `/api/rrhh/documento/:id` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/documento/:id/archivo` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/documento/:id/firma-panel` | middleware del módulo (ver fichero) | src/modules/rrhh/firmas/panel.js |
| POST | `/api/rrhh/documento/:id/firma-panel` | middleware del módulo (ver fichero) | src/modules/rrhh/firmas/panel.js |
| POST | `/api/rrhh/documento/:id/firma-panel/:firma/cancelar` | middleware del módulo (ver fichero) | src/modules/rrhh/firmas/panel.js |
| GET | `/api/rrhh/documento/:id/firmado` | middleware del módulo (ver fichero) | src/modules/rrhh/firmas/panel.js |
| GET | `/api/rrhh/documento/:id/firmas` | middleware del módulo (ver fichero) | src/modules/rrhh/firmas/borradores.js |
| POST | `/api/rrhh/documento/:id/firmas` | middleware del módulo (ver fichero) | src/modules/rrhh/firmas/borradores.js |
| POST | `/api/rrhh/documento/:id/firmas/:solicitud/cancelar` | middleware del módulo (ver fichero) | src/modules/rrhh/firmas/borradores.js |
| GET | `/api/rrhh/documentos-masivos` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-masivos.js |
| POST | `/api/rrhh/documentos-masivos` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-masivos.js |
| GET | `/api/rrhh/documentos-masivos/:id` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-masivos.js |
| POST | `/api/rrhh/documentos-masivos/:id/descartar` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-masivos.js |
| POST | `/api/rrhh/documentos-masivos/:id/guardar` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-masivos.js |
| GET | `/api/rrhh/documentos-masivos/:id/pagina/:pagina` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-masivos.js |
| POST | `/api/rrhh/identidad/adjunto` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-identidad.js |
| POST | `/api/rrhh/identidad/estado` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-identidad.js |
| POST | `/api/rrhh/identidad/leer` | middleware del módulo (ver fichero) | src/modules/rrhh/documentos-identidad.js |
| POST | `/api/rrhh/llamada` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/llamadas/:mes` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/nominas/archivo/:id` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/cierre` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| GET | `/api/rrhh/nominas/enlaces` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/ficha` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/iban` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/iban/aprobar` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/ignorar` | [direccion] | server.js |
| POST | `/api/rrhh/nominas/ignorar/deshacer` | [direccion] | server.js |
| GET | `/api/rrhh/nominas/meses` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/periodo` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/periodo/todos` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| GET | `/api/rrhh/nominas/recibo/:id/:pagina` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| GET | `/api/rrhh/nominas/recordatorio` | [direccion] | server.js |
| PUT | `/api/rrhh/nominas/recordatorio` | [direccion] | server.js |
| POST | `/api/rrhh/nominas/remesa` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| GET | `/api/rrhh/nominas/repetidas` | [direccion] | server.js |
| POST | `/api/rrhh/nominas/repetidas/deshacer/:id` | [direccion] | server.js |
| POST | `/api/rrhh/nominas/repetidas/juntar` | [direccion] | server.js |
| POST | `/api/rrhh/nominas/repetidas/juntar-a-mano` | [direccion] | server.js |
| POST | `/api/rrhh/nominas/repetidas/ocultar/:id` | [direccion] | server.js |
| GET | `/api/rrhh/nominas/trabajador/:id` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| POST | `/api/rrhh/nominas/version` | `protegido()` del módulo de Nóminas (permiso de Nóminas por usuario) | src/modules/rrhh/nominas-panel.js |
| DELETE | `/api/rrhh/nota/:id` | [direccion, rrhh] | server.js |
| GET | `/api/rrhh/preguntas/:mes` | [direccion, rrhh] | server.js |
| PUT | `/api/rrhh/preguntas/:mes` | [rrhh, direccion] | server.js |
| GET | `/api/rrhh/pulso/config` | [direccion] | server.js |
| PUT | `/api/rrhh/pulso/config` | [direccion] | server.js |
| PUT | `/api/rrhh/pulso/contacto/:id` | PULSO_ROLES | server.js |
| GET | `/api/rrhh/pulso/contactos` | PULSO_ROLES | server.js |
| POST | `/api/rrhh/pulso/enviar` | [direccion] | server.js |
| GET | `/api/rrhh/pulso/participacion` | PULSO_ROLES | server.js |
| GET | `/api/rrhh/pulso/resumen` | PULSO_ROLES | server.js |
| GET | `/api/rrhh/resumen` | RRHH_ROLES | server.js |
| POST | `/api/rrhh/trabajador` | RRHH_ROLES | server.js |
| PUT | `/api/rrhh/trabajador/:id` | RRHH_ROLES | server.js |
| POST | `/api/rrhh/trabajador/:id/baja` | [direccion, rrhh] | server.js |
| GET | `/api/rrhh/trabajador/:id/baja/plan` | [direccion, rrhh] | server.js |
| POST | `/api/rrhh/trabajador/:id/corregir-fechas` | [direccion, rrhh] | server.js |
| POST | `/api/rrhh/trabajador/:id/documento` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/trabajador/:id/documentos` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/trabajador/:id/ficha` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/trabajador/:id/ficha-laboral` | RRHH_ROLES | server.js |
| POST | `/api/rrhh/trabajador/:id/nota` | [direccion, rrhh] | server.js |
| GET | `/api/rrhh/trabajador/:id/notas` | [direccion, rrhh] | server.js |
| POST | `/api/rrhh/trabajador/:id/recontratar` | [direccion, rrhh] | server.js |
| GET | `/api/rrhh/trabajador/:id/rendimiento` | RRHH_ROLES | server.js |
| POST | `/api/rrhh/trabajador/:id/reset-password` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/trabajadores` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/usuario-libre` | RRHH_ROLES | server.js |
| GET | `/api/rrhh/vacaciones` | RRHH_ROLES | server.js |
| POST | `/api/rrhh/vacaciones/ajuste` | [direccion, rrhh] | server.js |
| POST | `/api/rrhh/vacaciones/modalidad` | [direccion, rrhh] | server.js |

## Contadores de vacaciones

`GET /api/rrhh/vacaciones` y `GET /api/mis-ausencias/contadores` llaman a `vacContadores()` (server.js), que usa `contador()` de `src/modules/rrhh/vacaciones.js`. Ajustes: `POST /api/rrhh/vacaciones/ajuste` → `rrhh_vacaciones_ajustes`.

## Corte del día

El día de trabajo empieza a las 06:00 por defecto (`hor_config.corte_dia_min`, por local). Afecta al día al que pertenece un fichaje, a «Hoy» en Fichajes y a quién sale en la tablet: quien se da de alta hoy aparece en la tablet a partir del corte siguiente (`SQL_ACTIVO_EL_DIA`).

## Puesta en marcha

Bloquean que un local pueda fichar: tablet activa y personas sin PIN. Contratos, áreas, teléfono y cuadrante publicado salen como «importante», no bloquean (`src/modules/rrhh/puesta-en-marcha.js`).

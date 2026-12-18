# Auditoría global — hallazgos pendientes fuera de Contabilidad

Registrados durante la auditoría de Contabilidad (dic 2026). **No se han tocado**: cada uno se
resolverá cuando se audite su módulo con `docs/estandares/checklist-modulo.md`.

| Id | Módulo | Hallazgo | Gravedad |
| --- | --- | --- | --- |
| G-01 | Dashboard | Los KPI de clientes y reservas del panel de inicio no filtran por el local del usuario (sí lo hacen ya los de contabilidad, `acotarDashboard`). | Media |
| G-02 | Marketing / Fidelización / Promociones | ~20 `confirm()` nativos (app.js 17224–21266): no se ven bien en la tablet ni en móvil y no siguen el estándar de confirmación. | Baja |
| G-03 | Reservas / Mantenimiento | Toasts con «Error: » + `e.message` crudo (app.js ~2137–2369). Con el nuevo `toast` se limpia el prefijo, pero los mensajes del servidor de esas rutas no siguen el estándar de errores. | Media |
| G-04 | Toda la API fuera de Contabilidad | Las rutas async no pasan por `capturarAsync`: un `throw` fuera de `try` deja la petición colgada; muchos 500 devuelven `e.message` (texto de PostgreSQL). | Media |
| G-05 | Proceso | No hay política unificada de `unhandledRejection` / `uncaughtException` (qué se registra, cuándo se reinicia). | Media |
| G-06 | RR.HH. | Tests `rrhh-fase7` en rojo en la base de referencia (anteriores a esta auditoría). | Baja |
| G-07 | Bancos / lectura de IBAN | El lector de IBAN de extractos no tiene tests de formatos raros; revisarlo al auditar la importación. | Baja |
| G-08 | Seguridad | Sin `helmet` (cabeceras) y contraseña seed `tapeta2024` (ya en CLAUDE.md). Sesiones sin revocación al cambiar rol o desactivar usuario (ver S-G4 en el registro de contabilidad). | Media |
| G-09 | Usuarios | Comprobación por nombre de usuario literal (`'silvia'`) en vez de por rol/permiso. | Baja |
| G-10 | Analítica / Inventarios | Mantienen su propio selector de local (deuda ya conocida). | Baja |
| G-12 | Usuarios | La contraseña inicial de un alta es igual al nombre de usuario (se obliga a cambiarla, pero es adivinable hasta entonces). | Media |
| G-13 | Fidelización | `fidRateLimit` toma el PRIMER valor de X-Forwarded-For (falseable); RR.HH. ya usa el último. | Baja |
| G-11 | Tests | `tests/sara-entrada.test.js` intermitente (pasa al repetir). | Baja |

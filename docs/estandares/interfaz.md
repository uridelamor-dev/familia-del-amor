# Estándar de interfaz

- **Ordenador y móvil siempre**: 1440×800 y 390×844 (`node tools/barrido-rutas.mjs`). Sin
  desbordes horizontales, pestañas en una fila (desplazables), tablas anchas con el importe visible.
- **Cuatro estados por bloque**: cargando (con texto, que termina), vacío (explica por qué y qué
  hacer), error (mensaje del estándar + reintentar) y con datos. Un «contando…» que no acaba es un fallo.
- **Confirmación** antes de toda acción que borra o no se puede deshacer, con `confirmModal` /
  `promptModal` del panel, nunca `confirm()` nativo. Acciones masivas: escribir una frase.
- **Nada de botones deshabilitados «para el futuro»** ni tarjetas con fechas fijas en el código:
  si no funciona, no se enseña; las decisiones van a `docs/`.
- **Textos** en español de la persona que usa el panel: verbo + objeto en los botones, fechas
  `dd/mm/aaaa`, importes con `€` y separador de miles.
- **Ayuda contextual**: cada pantalla tiene su capítulo en `src/modules/guias-catalogo.js`
  (pasos, resultado esperado, nota de límites) y el panel lo enlaza desde el botón de ayuda.

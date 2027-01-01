# La Tapeta (Familia del Amor)

App de gestión interna + web pública de un grupo de restauración. **Responder siempre en español.**

## Stack
- Node.js + Express + **PostgreSQL** (`pg`, `DATABASE_URL`). ESM, **sin build ni bundler**.
  Frontend **vanilla** HTML/CSS/JS en `public/` (sin framework).
- `server.js` es un **monolito grande** — al editar, Read el rango antes de Edit (no editar a ciegas).
  La lógica nueva va en módulos **puros** bajo `src/modules/`, no dentro de `server.js`.
- Integración WhatsApp con **Baileys** (`whatsapp.js`), facturación en `facturas.js`.
- ⚠️ **No se pueden añadir dependencias npm.** `npm install` no funciona en local (el lockfile
  apunta al firewall de Replit) y un fallo de instalación en el despliegue es caída.

## Comandos
- **Arrancar:** `npm run dev` → `node server.js`.
- **Tests:** `npm test` → `node --test "tests/**/*.test.js"`. Sin `node_modules` fallan unas 50 al importar (no son fallos del código): pasarlas en una copia con las piezas instaladas y, con `TEST_DATABASE_URL`, también las de base de datos. Descripciones en español;
  hay tests de introspección que leen `server.js`/`app.js` como texto para blindar invariantes.
- **Puerto:** `5000` (en Replit sale por el 80).
- **Reiniciar** (mata puerto + chrome/puppeteer + SingletonLock + relanza): `/restart-tapeta`.
- **Inventario de bloques:** `node tools/inventario-bloques.mjs` lista cada tarjeta de cada
  pantalla con su título y su altura, numeradas. Sirve para pedir cambios por número («12
  plegar», «19 fuera») en vez de describirlos. Necesita `puppeteer`; si falta, se salta.
- **Probar API** (login + endpoints, sin pegar token a mano): skill `tapeta-api` → `.claude/skills/tapeta-api/api.sh <endpoint>`.
- **Barrido de pantallas:** `node tools/barrido-rutas.mjs` abre las 19 vistas del panel en Chrome
  sin ventana (servidor falso incluido) **en ordenador (1280) y en móvil (390)** y avisa de
  errores de JS, pantallas en blanco, desplegables abiertos de casa y páginas que se salen de
  ancho. Necesita `puppeteer`, que **no** es dependencia: si falta, se salta. `npm test` lee el
  código; esto lo ejecuta, y ahí salen otros fallos.
- Login de prueba: usuarios `direccion` / `encargado`, contraseña `tapeta2024`. En una base
  **recién creada** pide cambiarla al entrar (todas las altas nacen con `pass_temporal`).

## Git ↔ Replit (importante)
La app también vive en Replit, que commitea al **mismo `main`**. Por eso **siempre `pull --rebase` antes de push**.
Ya está configurado global `pull.rebase=true` + `rebase.autoStash=true`, así que basta con usar `/commit-push`
(hace add → commit → pull --rebase --autostash → push). Nunca `push --force` sobre `main`.

## WhatsApp / Baileys (hecho recurrente)
- **En cada redeploy de Replit la sesión de WhatsApp se desconecta** y hay que re-linkar (escanear QR).
- Antes de subir cambios que reinicien el server, avisar de que tocará reconectar WhatsApp (y Google si aplica).
- Al reiniciar en local, borrar `.wwebjs_auth/session/SingletonLock` si el navegador quedó bloqueado.

## Seguridad (deuda conocida)
- ~~`JWT_SECRET` con fallback inseguro~~ **Arreglado**: en producción no arranca sin un secreto
  fuerte (`resolveJwtSecret`, refuse-to-boot). El login **sí** tiene freno por usuario y en la
  base (`src/modules/usuarios/acceso.js`: 5 fallos → 30 s, 2, 5, 15 min, y se suelta solo).
  **Dic 2026:** la contraseña de ejemplo `tapeta2024` ya no deja entrar: el login da un pase de
  15 min que solo sirve para `/api/mi-password` y pide otra en el acto, sin excepciones: la cuenta genérica
  `direccion` está **cerrada** (baja, 31 dic 2026, Uriel); en el panel solo son Dirección `uriel` y `Mateu` (en local se permite con
  `PERMITIR_PASSWORD_EJEMPLO=1`). Sin helmet (no hay dependencias nuevas), pero cabeceras a mano
  en todas las respuestas (nosniff, Referrer-Policy, HSTS y no enmarcar lo interno).
- **Contraseña provisional (dic 2026):** trabajadores, **usuario + año** (`kevin.a2026`); encargados,
  oficina y el resto, al azar. Quien entra con la adivinable tiene que elegir otra en ese mismo
  login (pase `solo_cambiar`), y toda provisional **caduca a los 7 días** (`users.pass_prov_caduca`).
  Panel → Usuarios → **Contraseñas de arranque** se la pone a todo el personal activo que aún no
  ha elegido la suya y saca la lista por local. A quien ya tiene la suya no se le toca.
  **Al elegir la suya, los trabajadores no tienen mínimos** (largo, símbolos…): pueden poner
  hasta su PIN (decisión de Uriel). Solo se les impide dejarla vacía o repetir la provisional.
  Encargados, oficina y Dirección siguen con mínimo de 6. Puro en
  `src/modules/usuarios/acceso.js`; test `tests/password-arranque.test.js`.
- **Enviar acceso por WhatsApp (dic 2026):** botón en Equipo → ficha → Acceso (y se ofrece al poner
  el teléfono por primera vez). `POST /api/users/:id/enviar-acceso` (dirección y RR. HH.): manda la
  provisional vigente; si ya eligió la suya (nadie la sabe) o caducó, pide confirmar y pone una
  nueva (`nueva: true`). **Salen de uno en uno, cada 1,5-2,5 min** (`cola-accesos.js`, 28 dic 2026: once seguidos en 75 s acabaron
  en restricción de WhatsApp); la cola no guarda la contraseña y lo dudoso no se repite solo. La contraseña no vuelve en la respuesta ni va al registro. Puro en
  `src/modules/usuarios/envio-acceso.js`; test `tests/enviar-acceso.test.js`.
- **«Pedirle que la complete» (dic 2026):** botón en Equipo → ficha → Datos. Manda por WhatsApp un
  enlace personal (`/completar-ficha.html#token`, 7 días, se guarda solo el hash; pedirlo otra vez
  anula el anterior) que pide SOLO lo que falta y puede poner él: DNI, nacimiento, correo,
  dirección, cuenta y tallas. Nunca pisa lo que ya hay. Puro en `src/modules/rrhh/completar-ficha.js`.
  El acceso del alta confirmada usa el mismo mensaje que el botón (`mensajeAcceso`, a Mi app).
  **También se le pregunta qué día empezó** (28 dic 2026, Uriel): NO cambia `fecha_alta`; queda en `rrhh_datos_alta.inicio_dicho`, sale en «Necesita tu atención» y en su ficha, y RR. HH. pulsa
  «Poner esa fecha» (`corregir-fechas`) o «Dejar la que hay». No se pregunta si la fecha ya se corrigió o si aún no ha entrado.
- No commitear credenciales reales; el `.env` no va al repo.

## Cifrado de secretos en reposo (`DATA_ENC_KEY`)
Las credenciales de los TPV de Ágora (`agora_locales.token`, `.pass_enc`) y los certificados de
firma de la wallet (`wallet_config.datos_enc`) van cifrados en la base. Reglas:
- La clave es el Secret **`DATA_ENC_KEY`** (32 bytes en Base64), **independiente del `JWT_SECRET`**.
  Se carga en `src/modules/seguridad/clave-datos.js` y **no se convierte nada**: si no es una
  cadena, se rechaza. Ahí entró R01 (`derivarClave(resolveJwtSecret() …)` → `"[object Object]"`).
- **Sin la clave el servidor arranca igual**: lee todo lo guardado y solo se niega a *escribir* un
  secreto nuevo (503 explicando qué falta). **Nunca** hay clave de reserva ni se guarda en claro.
- Se escribe **siempre** en formato v2 (`enc:v2:<kid>:<iv>:<tag>:<ct>`, AES-256-GCM, dominio en el
  AAD). El lector del formato roto vive aislado en `legado-inseguro.js` y **no tiene función de
  cifrar**, a propósito.
- Migración: `node scripts/migrar-cifrado.js` (en seco) · `--aplicar --si-estoy-seguro` (escribe,
  en una transacción, con copia de los criptogramas en `cifrado_copia_v1`) · `--verificar` ·
  `--restaurar`. Se lanza desde el `run` del deployment, nunca desde una ruta HTTP.
- Ver **ADR 0005** para el porqué, el procedimiento de despliegue y la vuelta atrás.

## Copias de seguridad (31 dic 2026, Uriel)
- **Cada noche, desde las 4:00**, la base entera sale comprimida y cifrada al Drive de `facturas@la-tapeta.com` («Copias de seguridad del panel»), sin pasar por el disco. `src/modules/copias/`: `volcado.js` (el .sql, desde Node:
  sin `pg_dump` ni dependencias), `cifrado.js`, `drive.js`, `reglas.js` (pura), `servicio.js`. **Va en otro proceso con la prioridad más baja** (`scripts/copia-seguridad.mjs`): dentro del panel lo dejaba lento. Tres intentos; se quedan 30 días y la primera de cada mes durante un año (7 y 3 si el Drive va justo). El día 1 se baja y se abre sola.
- Si pasan 30 h sin copia, sale en la campana de Dirección. Se ve y se lanza a mano al pie de **Usuarios**.
- **La clave sale de `DATA_ENC_KEY`**: sin ella guardada fuera de Replit, la copia no se abre; y sin `NOMINAS_CLAVE_ARCHIVO` no se leen las nóminas de dentro. Recuperar: `scripts/abrir-copia.mjs` (cabecera) y `psql` en una base VACÍA.
- Si se usa algo que el volcado no sabe escribir (tablas partidas, dominios, RLS…), la copia FALLA y avisa. La prueba `tests/db/copias.test.js` compara con `pg_dump` (`PG_BIN`, `TEST_DATABASE_URL`).
- Además, en Replit: volver a cualquier momento de 7 días y copia diaria de 7 días (lo máximo del plan).
- **Nada se guarda solo en disco: Replit lo vacía al publicar.** Así se perdieron 22 currículos y 2 fotos de DNI. Los documentos sueltos y los currículos van por `archivosPrivados` (`src/modules/rrhh/archivos-privados.js`); lo de `/api/upload`, a `uploads_copia`.

## Imágenes
- Compresión de galería: `~/.claude/scripts/gallery-import.sh <prefijo> <glob-origen>` (usa `sips`, no hay PIL).

## Horarios y fichajes (registro de jornada)
Módulo grande y con reglas legales detrás (RD-ley 8/2019). Tres invariantes que **no se tocan**:
- `fic_eventos` es **inmutable**: la única columna que se actualiza es `anulado_por`. Corregir
  un fichaje es escribir otra fila, con motivo y autor. Hay un test que falla si aparece
  cualquier otro `UPDATE` o un `DELETE` sobre esa tabla.
- **Nunca** se copia `min_planificado` en `min_fichado` (ni al revés). La desviación entre el
  cuadrante y el reloj es la señal, y borrarla destruye la prueba.
- La bolsa de horas es un **libro de movimientos**, no un campo `saldo`: `fic_bolsa_movimientos`
  es 100 % append-only y el saldo es `SUM(minutos)`.

**La tablet (quiosco) es un reloj de fichar, como Skello**: inicio con fecha, reloj, **Llegada** y
**Salida**; sin lista de nombres. **El PIN dice quién eres**: `POST /api/fichar/:token/identificar`
busca por `users.pin_busqueda` (HMAC del PIN, `src/modules/fichajes/pin-unico.js`) y comprueba
igual el bcrypt. Por eso **el PIN es único por centro**: las cuatro vías que lo ponen llaman a
`ficPinEnUso` (409 si ya lo tiene otro). Freno de intentos **por tablet** (no se sabe de quién es).
Salida → «Me voy al descanso» / «He acabado mi turno». **«¡No soy yo!»** en la confirmación anula
lo recién fichado con su corrección (`/deshacer`, 5 min, misma tablet) — nunca se borra.
Instalable como app: `/fichar.webmanifest?t=` (uno por tablet, con su token).

**Quién está fichado (dic 2026, pedido de Uriel):** en el centro de la barra de arriba, en una sola línea, un icono y el nombre de pila de quien
está dentro (ámbar = descanso). Solo informa (`pintarDentro`); no es la lista para elegir nombre, que sigue sin existir.

**Cabe todo sin deslizar, en cualquier tablet (28 dic 2026, Uriel):** `fichar.css` («Tablets bajas») la aprieta (la hora siempre ENCIMA de Llegada y Salida, no en dos columnas) y `public/fichar-encaje.js` reduce lo que falte midiendo la pantalla. Al añadir algo al inicio,
probar bajo y ancho (1024×552) y vertical (600×962). Test `fichar-encaje`.

**Reservas en la tablet (dic 2026):** tarjetas abajo del todo. Se toca una y se marca «Ya han venido», «No han venido» o «Son otros»
(teclado). Escribe en el `estado_sala` del panel, con `reservas_sala_historial` (autor «Tablet: …»): no hay otro estado aparte.
Marcada se queda 5 min en verde o rojo (`sala_en`); sin marcar o «Falta la mesa», hasta 3 h desde su hora: pasadas, se va TODO (Uriel). Puro en `src/modules/reservas/marcar-tablet.js` y
`kiosco.js`. El botón de validar cupones ya no sale en la tablet (el código sigue).

**La reserva y su mesa de Ágora (dic 2026, pedido de Uriel):** al marcar «Ya han venido» (o «Son otros») la tablet pregunta **en qué mesa
están**: abiertas (en verde la más cercana a la hora) y ya cobradas. «Ahora no lo sé» la deja en ámbar, «Falta la mesa» (3 h como mucho); se une
también desde Reservas → Gestionar, hasta 3 días después. Se une a la **cuenta** (`GlobalId`), no al número de mesa, y una cuenta es de
una sola reserva (`reserva_cuentas`). **Se enciende solo**: si el local tiene la clave de la API de Ágora y contesta; si no, todo sigue como antes. Cada 2 min
se mira qué cuentas se han cobrado y se guarda el importe final. Con tarjeta, **30 min después del cobro** se dan puntos y visita con el mismo motor de la
caja y una sola vez (`puntos-reserva.js`); sin tarjeta, solo queda el gasto («Gasto con reserva» en la ficha: Dirección y Marketing). Cuenta partida, juntada o
devuelta = `revisar`, sin puntos. Puro en `src/modules/reservas/mesas.js`, rutas en `src/routes/reservas-mesas.js`; tests `reservas-mesas`.
Comprobado con facturas reales el 23-12-2026 (mesa, hora de cobro e importe). La hora en que se abrió la mesa es la de su primera
línea (`Lines[].CreationDate`); si faltara, se apunta cuándo apareció (`mesas_vistas`, cada 2 min los días con reservas). Las cobradas antes de 15 min de la hora de la reserva no salen; máximo 12 y «Ver más».
**Qué tomaron:** `reserva_cuentas.detalle` (producto, cantidad y céntimos, junto por producto; `platos`). Se ve en Reservas (botón «Mesa 4 · 186,90 €», solo Dirección) y en
Clientes → nombre → «Qué ha tomado» (Dirección y Marketing). Total de todas: Reservas → «Gasto»
(`renderResGasto`, solo Dirección; solo cuenta lo enlazado y cobrado, y dice cuántas reservas faltan). Si las líneas no suman la cuenta, la diferencia sale como «Descuentos y ajustes».
`GET /api/agora/mesas-campos?local=` (Dirección) lista los campos que manda Ágora, sin valores.

**Una tablet para varios locales (dic 2026):** Fichajes → Tablets → «Quién ficha aquí» (`fic_dispositivos.locales_extra`; en la
Oficina ficha también la tienda). El fichaje se guarda en el local de **la persona** (`localDelFichaje`), nunca en el de la tablet:
son empresas distintas. El PIN no se repite entre locales que comparten tablet. Puro en `src/modules/fichajes/tablet-compartida.js`.
**Quien trabaja en dos locales y cada uno le paga sus horas (29 dic 2026, Uriel):** excepción a «una ficha por persona»: UNA FICHA POR LOCAL, cada una con su PIN, contrato, cuadrante y bolsa (Marita: Can Mateu y Tribeca; Marc Saez: La Tapa Ibérica y Tribeca). No juntarlas ni apuntar un local en la tablet del otro: su PIN mandaría las horas al local que no es.
**Su PIN es el mismo en los dos** (31 dic 2026, Uriel): `users.misma_persona` une las fichas (`PUT /api/fichajes/misma-persona`, Dirección, sin pantalla) y cambiarlo en una lo cambia en la otra (`ficMismaPersona`).

**Fichar sin internet.** La tablet guarda la página (service worker), la lista del equipo y, por
persona, una **huella PBKDF2 del PIN** que crea la primera vez que esa persona ficha con internet
(nunca el PIN), con una sola sal por tablet para poder buscar quién es. Sin línea compara el PIN con las huellas, encola el fichaje sin ticket
(`pin_tablet: true`) y el servidor lo guarda como `kiosco_offline` con el motivo
`MOTIVO_PIN_TABLET`: la jornada sale en revisión (incidencia `pin_en_tablet`). La huella se tira
sola cuando cambia el PIN (`pinVer` de la lista del kiosco) o la persona deja de estar.

**Foto al fichar (dic 2026) — VIENE APAGADA, por local** (`hor_config.foto_fichaje`; Fichajes →
Tablets → «Foto al fichar», solo Dirección). Una foto al llegar y otra al salir, nunca en descansos.
En Revisión sale un **ojo**: al pasar por encima (o tocar en el móvil) se ven grandes. Solo Dirección y
RR. HH. (`VEN_FOTOS`), y queda auditado quién las mira (`ver_foto`). Va aparte del registro
(`fic_fotos`) y se borra a los 30 días sin tocar fichajes; «¡No soy yo!» la borra. **Sin cámara, sin
permiso o sin línea se ficha igual.** Nada de reconocimiento facial (sería dato biométrico). Antes de
encenderla: cartel puesto y equipo avisado. Puro en `src/modules/fichajes/fotos.js`, tablet en
`public/fichar-foto.js`. **La foto se dispara con la última cifra del PIN** (y otra vez al tocar «He
acabado»), antes de hablar con el servidor, y el «ya está» no sale hasta tenerla (máx. 4 s; sin cámara no
se espera). **«No es Ana»:** desde el ojo se marca que fichó otra persona (`fic_otra_persona`,
`src/modules/fichajes/otra-persona.js`): queda para siempre sin la foto, saca el día del lote y NO cambia
horas; recuento por año y por DÍAS en Revisión y en la ficha. Tests `tests/fichajes-fotos.test.js` y `tests/db/fichajes-fotos.test.js`.

**Música en la tablet (dic 2026):** Fichajes → Tablets → «Música» (solo Dirección). Cada tablet se conecta a SU cuenta de
Spotify (`mus_tablets`, permiso cifrado) y en el inicio salen atrás, pausa, siguiente, hasta 5 listas y un buscador que solo
enseña la lista de peticiones. La tablet no habla con Spotify: el servidor comprueba cada orden contra lo elegido. Va aparte de
fichar (`public/fichar-musica.js`): si falla, se esconde. Secrets `SPOTIFY_CLIENT_ID` y `SPOTIFY_CLIENT_SECRET`; sin ellos no se
ve nada. **El permiso caduca a los 6 meses** (lo impone Spotify): el panel avisa un mes antes. Spotify no permite el uso en
locales; Uriel lo sabe y lo ha decidido (22 dic 2026). Si el Spotify de dos iPads del mismo local está cruzado, «Intercambiar con…» cambia las conexiones sin cerrar sesión (`intercambiar`). Puro en `src/modules/musica/spotify.js`, tests `musica-*`.

**Dashboard (dic 2026): SOLO Dirección** (31 dic 2026, Uriel: «los encargados no deben ver nunca el dashboard»; tampoco contabilidad). Cada cifra sale una vez. Cuadro verde (facturado, **comparador siempre a la vista**: Uriel lo usa mucho,
por cobrar, tickets, reservas), una tarjeta por local en orden fijo, los 7 días anteriores y las 5 categorías mayores de compras.
**En el móvil el Resumen cabe en una pantalla** (390×750) y Ventas y Compras van en las pestañas de abajo: no añadir bloques ahí.
Si a un total le falta un local se dice cuál. **Mesas ocupadas (28 dic 2026):** solo cuántas hay, nunca «de 190»: Ágora cuenta todas las mesas creadas, se usen o no. «Cancelaciones superv» no es una mesa. Las abiertas desde hace más de 3 h se marcan. **Se comparan los mismos locales** en las dos fechas (`mismos-locales.js`): si un TPV no contesta
(a Tribeca y Girona les cambia la IP) sin esto no había diferencia. Recién arrancado sale primero lo guardado en la base (`rapido` en
`cache-periodo.js`) y luego lo de los TPV; el que no contesta no se vuelve a esperar en 3 min (`saltarCaidas`, solo el Dashboard).
Prueba visual: servidor falso con Playwright a 1440, 820, 390 y 360.
**La IP de los TPV (dic 2026):** Blanes y Lloret van con nombre (chickenkiller.com); el resto, con la IP escrita, y a Tribeca y Girona se la
cambia la operadora. Ágora → Salida → «Buscar la IP sola si cambia» (`agora_locales.ip_auto`, por local, apagado de casa): la tablet de fichar sale
por el mismo router, así que su IP es la del TPV. Solo se cambia si la vieja no contesta, en la nueva hay un Ágora que deja entrar y **sus ventas de
días guardados coinciden** (que no sea otro local). Puro en `src/modules/agora/ip-tablet.js`; test `tests/db/agora-ip-tablet.test.js`.
**Qué se vende (24 dic 2026):** Analítica → «Qué se vende». El panel lee cada jornada CERRADA de Ágora (`/api/export/?business-day=…&filter=Invoices`, solo lectura, con la clave del local) y guarda
unidades y euros por producto y hora (`ventas_producto`, `ventas_producto_dias`). De madrugada recupera lo atrasado de 8 en 8 días; en servicio no pregunta. Solo compara locales con los dos periodos
enteros y dice qué días faltan. Un local entra solo en cuanto su TPV contesta y tiene clave. Puro en `src/modules/agora/productos-diarios.js`, pantalla en `public/panel/analitica-productos.js`; tests `ventas-productos`.
**Clave de fidelización de Ágora (dic 2026):** una por local (`fid_integraciones`) y **no caduca**: vale hasta que Dirección la anule. La campana avisa si
la de un local ya estrenado deja de valer y si lleva 30 días sin tickets (`src/modules/fidelizacion/avisos-conexion.js`).
**Qué suena en cada local:** dentro de la tarjeta de cada local (solo Dirección, solo mira; `GET /api/dashboard/musica`,
`musInicio` en `panel/musica.js` rellena los huecos `data-dash-suena`). Con varias tablets sonando, una línea por cada una. Si el Spotify del iPad deja de informar (el segundo
no se mueve), se dice «Sonando», nunca un título viejo; se arregla cerrando y abriendo Spotify en ese iPad.

**Bolsa contra contrato, por semanas (dic 2026).** El libro diario sigue apuntando
validado − planificado; además, cada semana acabada (desde `BOLSA_SEMANAL_DESDE`, 2027-01-01)
apunta `semana` = Σ planificado validado − lo que tocaba por contrato, así que el saldo es
fichado − contrato. Cada día de ausencia aprobada descuenta una jornada media (horas ÷ días),
nunca más que la semana. Semanas con jornadas sin validar o en periodo cerrado se dejan.
Resolver saldo: **día libre** = ausencia tipo `compensacion` (el encargado propone, Dirección
aprueba; `ficSincronizarLibres` mete y deshace la salida de la bolsa), **a vacaciones** =
`fic_bolsa_vacaciones` + `rrhh_vacaciones_ajustes`, **pago** solo Dirección. Todo lo nuevo
escribe por `ficEscribirMovimientoBolsa` (la 6.ª y última puerta; hay test que las cuenta).
**Festivos (dic 2026):** en los locales no tocan nada. En la **Oficina** (`FESTIVOS_CUENTAN_EN`),
los generales (`hor_festivos` sin municipio) que caen en un día que esa persona trabaja descuentan
una jornada media de lo que toca por contrato y no gastan día de vacaciones; los locales de la
oficina todavía no (Uriel irá avisando). Test `tests/festivos-oficina.test.js`.
Pura en `src/modules/fichajes/bolsa-semanal.js`. Tiempo parcial: de momento igual que completo
(decisión de Uriel); legalmente sus horas de más son complementarias y se pagan cada mes.

**El trabajador solo ve la bolsa revisada (dic 2026).** En Mi app (`/api/mi-bolsa` y el
`saldoBolsa` de `/api/mi-registro`) solo salen los movimientos hasta el domingo que RR. HH. o
Dirección hayan marcado en Fichajes → Bolsa de horas → «Dar por revisada»
(`fic_bolsa_revision`, solo se añade, manda la última; se apunta por cada barra del centro).
Sin revisión no ve nada; si una semana no se revisa, Mi app se queda donde estaba. El libro
no cambia y el panel ve el saldo al día. El registro de jornada (entradas y salidas) **no** se
esconde: es derecho del trabajador. Puro en `src/modules/fichajes/bolsa-revisada.js`.

**Revisión tipo Skello y lo retribuido (dic 2026).** Fichajes → Revisión: por «Jornada» o por
«Empleados», una línea por persona; se toca la entrada y la salida (cuadrante o fichada) o se
escribe la hora a mano en «Retribuido». **Sin tocar nada** cuenta la entrada más tardía y la
salida más temprana entre cuadrante y reloj (llegar antes o quedarse más no suma solo):
`horasRetribuidas`/`minRetribuido` en `src/modules/fichajes/jornadas.js`. Es lo que propone la
validación de una, la del lote y la «cuenta» de la revisión; `minEfectivo` (lo fichado) sigue
siendo la desviación y no se toca. Validar otra cifra guarda como motivo lo elegido.
**Descanso pagado (convenio hostelería Cataluña, art. 28):** en jornadas de más de 5 h, los
primeros 20 min de descanso fichado cuentan como trabajados; solo se resta lo que pase de 20
(`pausaQueSeResta` → `minPausaDescontada`). `minPausa` sigue siendo el descanso real fichado.
«No vino» en la revisión valida el día a 0 con su motivo, sin abrir la ventana.
**Validar no recarga (dic 2026):** la línea pasa a «validada» en su sitio (`ficRevMarcarValidada`) con lo que confirma el
servidor; si guardó otra cifra o falla, se vuelve a pedir sin vaciar la pantalla (`ficPintarRevision({ callada: true })`).
**Tocar algo no mueve la pantalla (24 dic 2026):** la Revisión se redibuja con `ficCambiarSolo` (solo cambia lo distinto); no volver a `cont.innerHTML`.
**Selector de horas:** en «Retribuido», cada 15 min alrededor de la hora que hay, con la planificada y la fichada exactas (`ficRevMenuHoras`) y «Otra hora» para escribir.
**«Validar todas»** (`ficValidarTodas`): el día o la persona que se ve, con las horas ELEGIDAS en cada línea; antes de aceptar enseña quién y cuánto. Fuera, hasta que se elija en su
línea: quien no fichó, a quien le falta una hora (HOY también sale: entra quien ya ha acabado; el botón está siempre que quede alguien por validar) y quien se queda a más de 1 h de lo planificado (`esCorta`, que además deja de ser «correcta» para el lote del periodo).
**«+» en Retribuido:** segundo turno a mano (partido sin planificar ni fichar); suma al primero y queda en el motivo.
A medias o pisando al primero no deja validar (`ficRevSegundo`). No crea fichajes.
**«Retribuido» sale SIEMPRE (24 dic 2026):** un renglón por turno, haya o no planificado y con los fichajes que sean; con varios, cada uno se puede
dejar fuera («×» → «No cuenta»). Pura en `public/panel/fichajes-turnos.js`, que empareja igual que `emparejar` del servidor (test `fichajes-turnos`, los compara).
Columnas: Planificado (azul), Fichado (ocre), Retribuido (verde). Las fotos, solo al PULSAR el ojo. El menú lateral se pliega (`barraAlternar`, se recuerda en cada navegador). Test `tests/fichajes-validar-en-sitio.test.js`.

**Personal según ventas (28 dic 2026, trabajo 3 de la auditoría):** en el cuadrante, SOLO al pulsar «€ Facturación» (Uriel: la pantalla tiene que quedar limpia para planificar; no volver a ponerlo fijo) y para Dirección, RR. HH. y el encargado (Uriel; a él no se le enseña lo que cuesta la hora): cada día, lo que se vende y UNA respuesta, «bien» o «sobran X h» («demasiada información»: no añadir más cifras ahí). Al tocar el día, una ventana con las horas, el % y lo que haría falta. Todo sobre la venta **SIN IVA** (caja ÷ 1,10). Los días ya cerrados usan lo vendido; los demás, la mediana de 8 semanas. El coste por hora: el que ponga Dirección o, si no hay,
el de las nóminas (`costeDeNominas`: solo meses completos, los que se repiten igual, con las vacaciones dentro). Fórmulas en `public/panel/horarios-personal.js` y `src/modules/horarios/facturacion.js`.

**Horarios en el móvil: UN DÍA CADA VEZ (28 dic 2026, Uriel: «cuesta mucho de entender»):** hasta 720 px, la semana y sus siete días arriba (verde o rojo con «€ Facturación»; punto si falta gente), y debajo solo el día tocado, puesto a
puesto. «+» → la gente que puede, primero quien menos horas lleva, y un toque la pone (avisa si no descansaría 12 h o se pasa de contrato; a quien está ausente o ya trabaja a esa hora no deja); tocar un nombre: «Quitar» o «Cambiar»; lo demás, en «Más». No volver a los siete días hacia abajo ni a los botones arriba. `semanaMovil`, `diaMovil`, `pieMovil` y `elegirPersona` en `horarios-cuadrante.js`.

**Cambio de turno entre compañeros (28 dic 2026, trabajo 15) — CONSTRUIDO Y APAGADO** (Uriel: «aún es pronto»; `config.cambios_turno_activos`, se enciende con `PUT /api/horarios/cambios-turno/activo`, solo Dirección y solo
cuando él lo diga; apagado no se ve en ningún sitio). Mi app → Horario → «Cambiar»: día entero por día entero, de la misma semana y desde mañana. El compañero acepta en Inicio, el encargado aprueba en Horarios (y le
sale en la campana) y **solo entonces** se publica una versión nueva con lo planificado cambiado (`horPublicarEn`, la misma función que «Publicar»); si hay un borrador, también se cambia allí. Los avisos de descanso no lo impiden; una
ausencia, sí. A cada uno se le avisa de lo suyo, nunca de lo del otro. Lo fichado no se toca. No manda WhatsApp. Puro en `src/modules/horarios/cambio-turno.js`, rutas en `src/routes/cambios-turno.js`; test `cambio-turno`.

Otros puntos: la hora de un fichaje la pone el **servidor** (salvo los diferidos, marcados como
`kiosco_offline` con su desfase); el PDF del cuadrante se escribe a mano (base-14 + WinAnsi)
porque no se pueden añadir dependencias; y el generador (`solver.js`) **propone un borrador**,
no publica.

## Mi app (área de cada persona) y panel
**Un usuario por persona.** Todos los que trabajan, también encargados, oficina y Dirección,
tienen **Mi app** (`/trabajadores.html`, instalable con `/mi-app.webmanifest`): cinco pestañas
—Inicio, Horario, Ausencias, Horas, Yo— y solo lo suyo (`/api/mi-*`, `/api/mis-*`). Quien
además tiene rol de gestión ve «Panel» en Mi app y «Mi app» en el panel; lo que ve en el
panel depende de su rol. No crear segundas fichas para la misma persona.
**Es plantilla quien tiene rol trabajador/encargado O contrato (dic 2026).** El rol es el permiso
del panel; el contrato dice que trabaja aquí. Así Laura (marketing), Silvia (contabilidad), Nerea
(RR. HH.) o Dirección tienen UNA ficha con su permiso y además cuadrante, vacaciones y fichaje.
Filtro único `SQL_PLANTILLA = plantillaSQL()` (`src/modules/usuarios/plantilla.js`); no escribir
`rol IN ('trabajador','encargado')` a mano (test `tests/una-ficha-por-persona.test.js`).
Juntar fichas también va «al revés»: se queda la cuenta del panel (con sus fichajes, que no se
mueven) y de la otra se traen contrato, datos de alta, periodos, PIN y teléfono **solo si faltan**
(`src/modules/rrhh/fusion-relleno.js`); «Deshacer» lo devuelve todo. Si la cuenta del panel tiene
fichajes y se pide su acceso, no se borra: se **archiva apagada** (`<usuario>.antigua`, contraseña
que nadie sabe, `activo = 0`) y su usuario, contraseña y permiso pasan a la ficha viva
(`archivarYPasarAcceso`).
**Entrada propia de Mi app: `/mi/`** (no enlazada desde la web, `noindex`): lleva a
`login.html?app=mi`, que con el mismo usuario y contraseña entra SIEMPRE a Mi app, también
encargados y oficina; es la que se instala en el móvil (`start_url` del manifest). El panel
sigue en `/panel/`. Si caduca la sesión dentro de Mi app, vuelve al login de Mi app.

**Pendientes de Nerea (31 dic 2026, Uriel):** `/pendientes/` (pide usuario; Dirección y RR. HH.). UNA pregunta por pantalla sobre lo que falta: primero quién no ficha, horas de contrato y móvil;
después, nombre completo y primer día. **15 como mucho por semana** (`rrhh_pendientes_tandas`: si lo deja a medias sigue donde estaba) y al acabar un botón para 15 más; si no, el lunes. Lo contestado va a la ficha por las rutas de siempre (también la baja) y no
vuelve a salir; «No lo sé» pasa a Dirección (campana, `dudas`). Aviso por WhatsApp cada lunes a partir de las 10, solo a ella y solo si hay algo. Texto fijo de dos líneas, el de Uriel: recibe muchos mensajes, no alargarlo. **El aviso VIENE APAGADO** (`config.pendientes_rrhh_aviso`, `PUT /api/rrhh/pendientes/aviso`, Dirección). Verlo como ella: `/pendientes/?como=rrhh`.
Puro en `src/modules/rrhh/pendientes-rrhh.js`, rutas en `src/routes/pendientes-rrhh.js`; test `pendientes-rrhh`.

**Teléfonos desde WhatsApp (dic 2026):** `GET /api/rrhh/telefonos-whatsapp` (solo Dirección, **sin pantalla**: Uriel no la
quiere en el panel). Lee los miembros de los grupos de cada local y propone el número de quien no lo tiene; no guarda ni
manda nada. Los nombres viven en memoria y llegan al enlazar el QR. Puro en `src/modules/rrhh/telefonos-whatsapp.js`.

## Documentos de cada trabajador (dic 2026)
- **Documentos base** (Equipo → «Documentos base», Dirección y RR. HH.): cámaras, foto al fichar, datos personales,
  confidencialidad, normas y los que se añadan (texto o PDF). Se **reparten con un botón** a quien le falte, con su nombre
  y la empresa que le paga la nómina (si no hay, la titular del local), y se firman en Mi app: se leen seguidos en letra grande y **una sola firma** vale para todos
  (los contratos, siempre aparte). Los textos viven en
  `rrhh_doc_base` (la semilla, en `documentos-base-textos.js`); cambiar uno ya repartido es otra versión y lo firmado no se toca.
  Los textos los tiene que revisar la gestoría. Puro en `src/modules/rrhh/documentos-base*.js`.
- **Nadie ve su nómina sin visto bueno (28 dic 2026, Uriel):** en Nóminas se miran los recibos, se marcan y solo salen los marcados (`POST /reparto` sin `recibos` da 400). Lo enviado por error se **retira**: deja de verse en
  el acto y vuelve a esperar (`nominas_reparto_registro`, quién y cuándo). Lo hacen Dirección y Nerea (`permisoNominas` = `visto_bueno`: solo eso, ni costes ni bancos). No volver a un botón que las mande todas sin elegir.
- **Nóminas, de un vistazo (1 ene 2027, Uriel: «es difícil de entender desde un punto de vista humano»):** `public/panel/nominas.js`. UNA frase que dice cómo va el mes, el hilo en cinco números (HORARIO → FICHADO → NÓMINA → ENVIADA → COBRADA), «Qué hacer» (a cada uno, solo lo que puede hacer él) y los locales,
  por su nombre y no por la sociedad. Al tocar un paso o un local sale su gente: de cada PERSONA, dónde se ha parado su hilo y por qué, con UN solo motivo (`parada`). El año, plegado. No volver a una tarjeta con cinco pasos por empresa. **Sin importes de nadie**: lo ven también Nerea (sin el banco) y Silvia (sin nombres); las cuentas, en
  «Ver cuentas» (`nominasDetalle`). Lo decide el servidor: `src/modules/rrhh/nominas-cuadro.js` (pura), rutas en `src/routes/nominas-cuadro.js`. «Ha fichado y no tiene nómina» solo sale cuando ese mes han llegado las de TODAS las empresas. Antes de enviar se avisa de quien cobra muy distinto, del que empieza y del recibo en blanco. Test `nominas-cuadro`.
- **¿Se ha cobrado?** `src/modules/rrhh/nominas-cobro.js` (pura): el banco dice «NOMINA OCTUBRE KE» (catalán o castellano), «PAG NOMINAS» (remesa, sin nombres) o, en el BBVA, «Transferencia realizada». A una persona se le da por cobrada con el nombre Y el importe, o por importe exacto si hay tantos pagos como personas con él; nunca a ojo. Las remesas se
  comparan en conjunto (cuadra con menos de un 1 %: la SLU de octubre, 46.390 € de 46.297 €). Sin extracto o sin ver ni la mitad, se dice eso y no que falte el pago. Solo lee: no clasifica nada en Bancos. Test `nominas-cobro`.
- **Quien trabaja en dos locales** tiene el mismo DNI en dos fichas: cada nómina va a la ficha de la empresa que la paga (`planReparto`); antes no se le enviaba ninguna.
- **El lector de nóminas** rechaza un PDF entero si una página no se entiende, y así se perdieron las 32 de la SLU de noviembre: un permiso de nacimiento sale con el recibo EN BLANCO. Ahora eso son 0 € (`enBlanco`), los huecos del resumen se colocan por columna (si uno no encaja, no se adivina), un resumen de dos hojas se junta y Viva la Pepa, sin
  centros, también se lee. Al enseñarle algo, subir `VERSION_LECTOR`: lo no entendido se relee solo al arrancar y queda **por confirmar**, nunca dentro. «No es una nómina» aparta el PDF sin borrarlo (`apartado_en`). Muestras inventadas en `tests/fixtures/nominas`.
- **Los documentos que faltan, en el enlace de Nerea (1 ene 2027):** `/pendientes/` los pide primero, uno por pantalla, con «Subir PDF» y «Aún no lo tengo»; no cuentan en las 15. Qué se pide: `documentosPorPedir` (nóminas de cualquier mes; resumen y liquidaciones, solo del último). Los WhatsApp del día 1 y 5 son dos líneas con ese enlace, y si caen en lunes
  basta el de los lunes. Nerea puede subir (`/api/rrhh/nominas/subir`), no confirmar.
- **Nóminas a Mi app** (Nóminas → «Ver las ya enviadas» / «Mirar y enviar»): `nominas_repartidas` apunta qué recibo es de quién; el
  PDF sigue cifrado y se descifra al abrirlo. **Solo por DNI exacto y recibos aceptados**, desde 2026-01; si el DNI de la ficha
  cambia, deja de verse. En `/api/mis-documentos` llevan **id negativo**. Puro en `src/modules/rrhh/nominas-repartir.js`.

**WhatsApp restringió la cuenta el 24-12-2026** (24 h, a los 95 mensajes en menos de 6 h, con el tope en 150). A 40 al día, la de noviembre aguantó diez días. El tope es **60** (Uriel, por ver si aguanta), repartido
por el día, primero a quien ya ha hablado con nosotros. Restringida no deja dispositivos vinculados: Sara cae y el QR no se escanea hasta que acabe. Si la sesión se corta con una campaña saliendo, se para
sola y no sigue hasta que alguien pulse «Seguir enviando» (`setOnSesionCortada`, 48 h de freno). No subir el tope sin que lo diga Uriel.

**Ritmo de las campañas de WhatsApp:** 60 al día (`MAX_DIA`; `wa_max_diario` manda), de 9:00 a 22:00, espera
al azar entre mensajes según el tiempo que quede y pausa de 15-26 min cada 22-28. **Un solo turno** para todas las campañas y lo comercial de la cola (`config.wa_turno`,
`src/modules/messaging/turno-campanas.js`; `turno.js` es otra cosa, de Sara). Las altas no esperan turno. Freno: 5 fallos seguidos = 1 h; muchas bajas = hasta mañana; sale en la campana. Sin
WhatsApp se espera, no se da por fallido (si se cae mientras sale uno, no se apunta y sale luego; al apagarse, `SALIENDO_WA` termina el que esté saliendo). Tras publicar se retoma sola a los 30 min del último mensaje, con el QR escaneado. Varias versiones del texto separadas por `---` (`versiones.js`); sin pie de baja en estas campañas (decisión de Uriel), pero quien contesta BAJA se da de baja. Tests `campanas-turno`.

**Cuándo Sara calla (24 dic 2026):** `src/modules/messaging/robots.js`. No contesta a respuestas automáticas, contesta a las gracias una sola vez y se calla una hora si al otro
lado hay otro robot (avisa a Laura). Las felicitaciones se contestan sin IA. La reserva que se le cuenta es la próxima, con su día (HOY, MAÑANA…); si ya pasó, se dice. Y
`confirmaFechaPasada` para cualquier confirmación de un día pasado. Tests `sara-robots` y `sara-entrada`.

**Sara no entra en bucle (28 dic 2026):** la cita que respalda una respuesta se busca por trozos (`citaRespaldada`, `sara-revision.js`), no letra a letra: por eso repetía «¿Me concretas qué necesitas?» teniendo la
respuesta. Se pregunta una vez; si vuelve a fallar, lo mira una persona. Comprobar con preguntas reales, sin WhatsApp: `node tools/sara-probar-revision.mjs` (gasta IA). Test `sara-bucle`.

**«¿Qué tal la visita?» (28 dic 2026):** quién tiene la pregunta sin contestar se mira en la base y por TELÉFONO (`src/modules/reservas/seguimiento-respuestas.js`), nunca por jid: WhatsApp entrega con `@lid` y no
coincidía (274 preguntas, 0 respuestas). Contento → reseña; queja → disculpa, aviso a Laura y «Conversaciones»; si habla de otra cosa contesta Sara. Las antiguas se recuperan una vez al conectar WhatsApp, sin escribir a nadie. Se ve en CADA reserva (`unirVisitas`: teléfono, local y día) y, juntas, abajo en Reservas.

**Audiencias (24 dic 2026):** en el paso 1 de una campaña, «A quién» → «+ Crear audiencia nueva…» (`public/panel/campanas-audiencias.js`): nombre, local, quiénes y
cuántos son hoy. «Últimos 3 meses» se guarda como tal (`quien`) y se convierte en fechas al usarla. La confirmación de envío dice a cuántos clientes va.

**Fecha límite (24 dic 2026):** campañas → «Fecha límite» (`campanas_wa.enviar_hasta`, último día incluido, `fueraDePlazo`): pasado ese día se da por terminada y a quien falte no se le escribe.

**Campaña parada (24 dic 2026):** se puede **Editar** (texto y foto; los destinatarios quedan fijados al salir) y **Seguir enviando** a los que faltan, sin repetir a nadie.
Un lote con el texto o la foto de antes se retira solo (`loteCaducado`). Test `campanas-seguir-parada`.

**La campana (28 dic 2026, Uriel):** eran 455 avisos, uno por papel. Ahora, UNA LÍNEA POR TEMA (`public/panel/avisos.js`, `lineasAvisos`, pura): «Hoy» es lo que no puede esperar y lo único que cuenta el número rojo.
Cada uno ve lo suyo; Dirección, en «Hoy», solo lo grave (queja o cliente de más de un día, reseña mala de 3, avería de 14, WhatsApp, riesgos, preguntas de Silvia, papeles que CRECEN frente a hace dos semanas) y lo demás en «Lo lleva
tu equipo». Un aviso nuevo se añade a un tema, no como línea suelta. Clientes: fuente `clientes`, sin leer los mensajes. Tests `avisos-lineas` y `tests/db/avisos-clientes`.

**El menú de una reserva (28 dic 2026, Uriel):** `reservas.menu` (`src/modules/reservas/menus.js`: Tapeo, Compartim, Romántico y en qué locales). Sale en Reservas y en la tablet, y el grupo del local se entera (en «Nueva reserva» si nace
con él; si se apunta después, aviso aparte; nunca al cliente). Sara lo apunta cuando el cliente lo ELIGE (`registrar_reserva.menu`, `modificar_reserva.nuevo_menu`) y exige el mínimo de personas; el panel no. Sin menú, la reserva va igual. No hay
recordatorio el día antes (Uriel no lo quiere). Precios y platos, los de la carta: test `reservas-menus`.
**Ofrecerlo (28 dic 2026, texto autorizado por Uriel):** los niños cuentan como una persona más y pagan el menú entero; en el Romántico solo entra la copa de cava. Al confirmar una reserva nueva en Blanes (con la Cooperativa), Lloret o Girona, Sara añade UNA vez una idea para pensar, nunca una obligación: Tapeo y Compartim si son 4 o más, Romántico si
son 2 (`propuestaMenus`, texto fijo: no cambiarlo sin enseñárselo). **También en la confirmación de las reservas de la web y del panel** (`menusReserva`, 31 dic 2026: son casi todas y no lo llevaban). No sale si ya se habló de ellos o si la conversación pasa a una persona.
Lo que Sara contesta después: `node tools/sara-probar-menu.mjs charla` (gasta IA).

**Compras y Campañas, «De un vistazo» (1 ene 2027, Uriel):** el mismo dibujo que Nóminas (frase, hilo, qué hacer, por local; estilos en `nominas.css`). Solo leen.
- **Compras** (primera pestaña; Dirección y contabilidad): INVENTARIO → PEDIDO → ALBARÁN → FACTURA → PAGADA, por proveedor y local. Cada local tiene SU factura y cada mes la suya: la de noviembre no vale para un albarán de octubre, ni la de Girona para Blanes. Una factura falta desde el día 11 del mes siguiente, y antes de decirlo se mira si está en «Pendientes de revisión».
  Un pago «no se ve» solo si el extracto de TODAS las cuentas de esa empresa pasa de la fecha; si no, falta el extracto. Pura en `src/modules/facturas/hilo-compras.js`, ruta en `src/routes/hilo-compras.js`; test `hilo-compras`.
- **Campañas** (Dirección y Marketing): COSTE → CAMPAÑA → ALTAS → HAN VENIDO. El coste se apunta a mano (`campana_costes`; 0 si no ha costado nada). Las visitas son las de «Resultados» (`recorrido.js`), que desde hoy cuentan también las **reservas que han venido**: haber venido después no es haber venido por ella, y así se dice. Con menos de 5 personas es una prueba y no sale. `src/modules/campaigns/hilo-marketing.js`; test `hilo-marketing`.

**Web, «Nosotros»: la cuarta generación (1 ene 2027):** Lia y Rio, hijos de Nerea y Eric, con su visto bueno. El dibujo es de Lia (`public/assets/dibujo-lia.webp`): no se retoca. Son menores: solo nombre de pila, sin fotos, edad ni apellidos.

**Precios de compra (28 dic 2026, trabajo 6 de la auditoría):** Productos → «Precios» (Dirección y quien manda en Contabilidad; siempre todos los locales): quién ha subido y cuánto cuesta al mes, qué local paga más al MISMO
proveedor y dónde sale más barato. Solo líneas en las que cantidad × precio = importe; cada local contra su propio precio de antes; más de un 40 % se aparta como «puede estar mal leído»; lo que se compra al mes, por MESES ENTEROS (`alMes`: la factura mensual lleva fecha del día 30 y trae todo el mes); dos nombres distintos no se comparan hasta que alguien
dice «Sí, es lo mismo» (`compras_mismo_producto`, no une productos ni cambia gastos). «Ya lo he hablado» guarda el precio (`compras_precios_vistos`) y calla hasta que vuelva a subir. En la campana de Dirección corre desde 50 €/mes.
Puro en `src/modules/facturas/precios-compra.js`, rutas en `src/routes/precios-compra.js`; test `precios-compra`.

**Inventario: UN recuento por local, en el móvil (28 dic 2026, Uriel: «los encargados lo harán en el móvil»):** Inventarios → «Contar». La lista (~30 productos, donde se va el dinero) sale de las facturas (`proponerLista`; la prepara Dirección o
Contabilidad), cada local pone SUS sitios y su orden («Congelador 1», «Congelador 2»… `inv_sitios`; se cambian en «La lista» → «Sitios del local»), se dice una vez dónde está cada cosa (puede estar en varios: `inv_producto_sitios`, se cuenta en cada uno y se suma) y desde entonces se cuenta sitio a sitio, un producto por pantalla, en cajas y sueltas (`contar`, sacado del nombre: «C24»). Cada número se guarda en el teléfono y sube solo (sin cobertura se sigue). Al terminar: qué pedir
(una semana de compras y un cuarto más, o el tope puesto a mano), qué se ha gastado de más (había + entró − hay, contra lo comprado por euro vendido en los dos meses anteriores) y qué factura falta. **El encargado no ve euros.** El pedido lo manda la persona desde SU WhatsApp
(`wa.me`): el panel no escribe a nadie. Del 26 al día 3 vale como inventario del mes (`inv_cierres_recuento`). La factura mensual y sus albaranes: `entradas`; si no cuadran, ese producto no se compara. Lo de antes (por proveedor, historial, mes a mano) sigue en «La lista» → «Otras formas de contar».
Puro en `src/modules/inventario/recuento.js`, rutas en `src/routes/recuento.js`, pantalla en `public/panel/recuento.js`; test `recuento`.

**Facturas que entran casi todas solas (28 dic 2026, trabajo 11; Uriel: «Silvia solo repasa si es necesario») — VIENE APAGADO** (`compras_registro_trabajador.amplio`; Compras → Actividad de registro automático). `src/modules/facturas/entrada-sola.js`
arregla solo lo demostrable (CIF que no pasa el dígito de control con el nombre de la ficha, nombre corto, año bailado, base que suma las filas del IVA) y luego deciden las reglas de siempre. `motivoParaMirar` es la lista de lo que va a Silvia: proveedor
nuevo, número/importe/fecha que no se leen igual en TODAS las lecturas, posible repetida, no cuadra con albaranes, local por historial dudoso, importe raro. **«Ensayar»** pasa las reglas por lo ya confirmado por una persona y dice en qué fallaría: mirarlo antes
de encender o de tocar una regla. Tests `facturas-entrada-sola` y `tests/db/facturas-autoregistro`.

**Con qué IA se leen (1 ene 2027; Uriel pidió «una opción más económica») — VIENE APAGADO** (`config.facturas_lector`, `PUT /api/facturas/lector`, Dirección): `modelo-lector.js`. «nuevo» = dos lecturas con Haiku 5.5 (diez veces más barato y ve las fotos con el triple de detalle) y solo si no coinciden, la tercera con Sonnet 5.6. Antes de encender:
`POST /api/facturas/:id/ensayo-lector {modelo}` relee una compra ya confirmada y dice en qué falla, sin guardar la lectura. Las recepciones del 29-12 al 1-1 son buena muestra: las leyó mal el 4.5 y se cotejaron una a una con el original. Test `modelo-lector`.

**Conversaciones, rápida (28 dic 2026):** la lista leía todos los mensajes por cada chat (6-11 s, cada 5 s). Ahora `archivoCTE` lee cada tabla una vez y, con un chat, solo los suyos. No poner subconsultas por fila sobre `eventos`
ni quitar los `MATERIALIZED`. Test `conversaciones-rapidas`.

**Reservas y Comunicados (24 dic 2026, Uriel):** Reservas la gestiona también Marketing (Laura, en todos los locales; el total de «Gasto» sigue siendo de Dirección) y
Comunicados, también RR. HH. (Nerea, en los locales de su ficha).

**Quién manda en Marketing (24 dic 2026, decisión de Uriel):** `mandaEnMarketing` (`src/modules/usuarios/marketing-global.js`): Dirección y quien lleva el
marketing con TODOS los locales en su ficha (Laura). Puede todo lo de Marketing: reseñas y fichas de Google, fichas repetidas, aprobar y encolar envíos, puntos y promociones
en marcha, tarjeta, captación, píxel y Tienda. Candado: `soloMandaMarketing`; en el panel, `mandaMktFE()`. Sigue siendo de Dirección: claves de los TPV, certificados de
wallet, cuenta bancaria de la Tienda y permisos. Si se le quita un local, lo pierde. **Permisos por ficha concreta** (reseña, reserva, incidencia): mirar TODOS los locales de
la persona (`puedeAccederLocal`, `puedeResena`), nunca `localScope(req)` a secas, que da el principal.

**Quién manda en Contabilidad (dic 2026, decisión de Uriel):** `mandaEnContabilidad` (`src/modules/usuarios/contabilidad-global.js`): Dirección y Silvia
(contabilidad con TODOS los locales en su ficha). Reglas de local y de pago, aviso de precio, registro automático, albaranes históricos, cerrar y reglas
de Bancos y reabrir un mes cerrado. En el panel, `mandaContaFE()`. Si a Silvia se le quita un local de la ficha, pierde esto y Bancos entero.

## Bancos: las tres tareas de Silvia (dic 2026)
Bancos se abre en `public/panel/bancos-tareas.js`: un mes, todas las cuentas juntas, y tres montones
—confirmar (`ok`), decir qué es (`que`) y conseguir la factura (`fac`)—. El reparto es puro, en
`src/modules/bancos/tareas.js`; `GET /api/bancos/tareas`, y guardar/deshacer por lotes en
`/tareas/guardar` y `/tareas/deshacer` (llaman a las mismas funciones que el detalle; el estado previo
queda en `banco_auditoria`). La vista anterior sigue entera en «Ajustes» (`BANCO.vista='detalle'`).
- **Todo pago a proveedor lleva factura** (Uriel). Sin ella solo se cierra con motivo y a mano.
- La factura se pide **un mes después del recibo**. Los lunes a las 10:00, WhatsApp a Silvia con la
  lista (`crearRecordatorioFacturas`), solo recibos desde el 1-11-2026; los marcados «pedidos» no se repiten.
- «No lo sé» → `banco_preguntas`; a Dirección le sale como «Silvia te pregunta».
- **Dónde está cada factura** (`claseFactura`): `factura` (se pide por correo; lo único que va al WhatsApp),
  `web` (se descarga: Replit, Apple, Amazon…) y `ticket` (compras pequeñas). Las dos últimas, en «Tickets y compras por internet».
- **Recibos con abonos** (`recibo-abonos.js`): facturas que vencen el mismo día menos abonos, solo si hay UNA
  combinación exacta. Nunca es automático. Si tenemos parte, se dice cuánto falta.
- **Traspasos entre cuentas** (`entre-cuentas.js`): mismo importe y día; si un lado nombra al titular, la otra
  cuenta tiene que ser suya; si ninguno dice nada, solo sale como pista. Se clasifica con una nota de la otra cuenta.
- **Se recuerda lo contestado** (`banco_respuestas`): otro mes sale en «Confirma», nunca se guarda solo.
- **De varios locales** (`repartoManual`): importes que suman al céntimo, o los locales anotados «sin desglosar». No se inventa un reparto.
- Dos cargos calcados el mismo día avisan de posible cobro repetido.
- **Extractos** (`bancos-subir.js`): se sueltan varios a la vez y cada uno se identifica solo. El archivo solo dice qué
  días hubo movimientos: «Los he descargado con el mes entero» amplía el periodo al mes (`/confirmar` con `periodo`).
  WhatsApp a Silvia el primer día laborable del mes y, si falta algo, cuatro días después (`diasDeAviso`).

## Vales impresos (cupones anónimos)
Papeles con QR que se reparten en mano y canjea quien los traiga, sin datos. Un vale es un cupón
de `pro_qr` **sin teléfono** — el esquema ya lo tenía previsto (`idx_pro_canje_cliente` excluye
los canjes sin teléfono a propósito) y el canje en barra funciona igual, porque el candado de
concurrencia está en el UPDATE atómico de `SQL_CANJEAR`, que no mira el teléfono.

⚠️ **`usos_max = 0` significa ILIMITADO.** Un vale impreso con 0 son cien desayunos gratis con un
papel, y no da ningún error. La emisión usa `USOS_POR_VALE` (= 1) y hay test.

Panel → Promociones → **Emitir QR** → «Vales para imprimir · sin cliente»: promoción, nombre de la
tirada, cuántos (máx. 200) y caducidad → se descarga un ZIP con un **SVG por vale**, el CSV que
enlaza la imprenta y un LÉEME. **Con un solo vale baja el SVG suelto.** En «QR emitidos» hay
además «QR» y «PNG» por fila, para sacar el de cualquier cupón ya emitido.
- La **tirada** (`pro_qr.tirada`) agrupa: cuántos van, cuántos han vuelto, y anular un taco perdido.
  Su nombre no se puede repetir, para que el ZIP sea siempre lo que se imprimió.
- **El QR no baja de 3 cm** de lado: son 41 módulos, 0,67 mm cada uno. Va escrito en el LÉEME.
- Sin identidad no hay «uno por persona»: el único límite es un uso por vale, y por eso cada vale
  lleva su propio QR. Y el canje **no dice quién vino** — es el precio de ser anónimo.
Razones completas en `docs/adr/0004-vales-impresos.md`.

## Captación por campaña (anuncios de pago)
La landing **ya no tiene formulario de descuento**: el popup del 10 % y su franja se quitaron. La
captación vive en `/promo.html?c=<clave>`, a la que **solo se llega por el enlace del anuncio**
(sin enlaces internos, `noindex`, y sin una campaña viva redirige a la portada).

Invariantes, con tests que las blindan (`tests/captacion-cableado.test.js`):
- **La pantalla de gracias NO enseña el código.** Solo viaja por WhatsApp, y eso *es* la validación
  del teléfono. La respuesta devuelve un **token de seguimiento distinto del token del cupón**.
- **Un cliente, un solo código.** Si ya lo tiene se le dice «ya estás registrado» y **no sale ningún
  WhatsApp**; ni se revela ni se reenvía.
- **El envío va por cola** (`cap_cola`, worker cada 30 s): reintentos crecientes, ritmo 6-15 s, tope
  diario consultado, y **nada se borra** — lo fallido se ve en el panel y se puede reintentar.
- **El idioma lo decide el servidor**: ficha → móvil (`navigator.language`) → campaña.
- Antes de prometer nada se comprueba con `numeroTieneWhatsApp()` que ese número existe.

Las campañas se crean en **Promociones → Captación** (elige promoción, clave, plazo, tope, idioma,
textos) y sale la URL para pegar en Meta. Interruptor de pánico de la cola y píxel de Meta (apagado
por defecto, solo dirección) en esa misma pestaña. Razones completas en
`docs/adr/0003-captacion-campana-meta.md`.

⚠️ Escribimos **primero** desde el número que lleva reservas, Sara y los grupos: es el patrón que
más baneos provoca. Ritmo, tope y `wa_max_diario` no son adorno. Si escala → número aparte o API
oficial.

## Tarjeta de cliente y wallet — CONSTRUIDA Y APAGADA
⚠️ **Viene apagada y de cara al cliente NO EXISTE**: nada en la landing, y `/api/tarjeta/*` y
`/api/wallet/*` contestan 404. Decisión de negocio (sep 2026): está entera y probada, pero no se
publica todavía. El interruptor es `config.tarjeta_activa` (`'1'` = encendida), en memoria como
`TARJETA_ACTIVA`, y lo enciende **dirección** desde Promociones → Tarjeta de cliente, que es la
única pestaña que se ve mientras tanto. Candado: `tests/tarjeta-apagada.test.js`.
Con ella apagada, un carné se comporta EXACTAMENTE como antes: su enlace se queda en
`/cupon.html` y la barra lo valida igual. Encenderla es reversible y no borra nada.

La tarjeta **es** el carné de `pro_qr` (`clase = 'carnet'`), no una entidad nueva. Encendida, el
cliente se la hace él solo en `/alta.html` (o `/alta.html?l=<local>`, el QR del cartel de una mesa)
y su página `/tarjeta.html?t=<token>` es su cuenta: visitas, descuentos e historial. **No hay alta
automática ni emisión en masa**; la emisión manual de Promociones → Emitir se queda como rescate.

Cuatro cosas que no se tocan:
- **Un solo sitio compone el enlace del QR**: `urlTarjeta()` en `src/modules/wallet/wallet.js`. Lo
  usan la página, el pase de Apple y el de Google. La tablet de la barra saca el `t=` de esa URL;
  escribirla a mano en el pase da un pase que se guarda bien y que nadie puede leer en la barra.
- **Quien ya tenía tarjeta no la ve, se le manda**: `respuestaAlta()` no devuelve token si el
  teléfono ya tenía una. Es lo que impide llevarse la tarjeta de otro probando móviles ajenos.
- **Las visitas se cuentan de `pro_canjes`**, no de `pro_qr.usos` ni de `cliente_metricas`.
- **El gasto estimado no se le enseña al cliente.** Hay test.

El pase es estático a propósito (sin `webServiceURL`), así que **un pase ya guardado no se puede
revocar**: la validez se decide siempre en el servidor al escanear. Apple exige cuenta de Apple
Developer (99 €/año) y firma con el binario `openssl` (declarado en `.replit`); Google es gratis y
no necesita ninguna llamada servidor-a-servidor. Cada botón sale solo si su plataforma está
configurada, en Promociones → Tarjeta de cliente (credenciales solo para dirección).
Razones completas en `docs/adr/0002-tarjeta-de-cliente-y-wallet.md`.

Las imágenes del pase se generan **una vez** con `node tools/wallet-imagenes.mjs` (Node puro, sin
dependencias ni `sips`: decodifica y escribe el PNG con `zlib`) y se commitean en
`public/assets/wallet/`. Recorta el logotipo **a su tinta** antes de escalar: el original es un
cuadrado de 1000×1000 donde la firma ocupa el 9,5 %, y escalar el cuadrado entero la dejaba en
39×6 px, ilegible. Las seis salidas (`logo` y `icon`, ×1 ×2 ×3) van las seis dentro del pase.

⚠️ **La firma del `.pkpass` no puede usar `-noattr`.** PassKit exige el atributo autenticado
`signingTime`; sin él iOS responde *«Signature must contain a signing date»* y Safari dice «no
puede descargar este archivo». Candado: `tests/wallet-firma-signingtime.test.js`.

## Interfaz: ordenador Y móvil, siempre
Todo cambio visual se entrega funcionando en las dos, sin que haya que pedirlo: el panel se usa
dentro de los locales con el teléfono en la mano. Comprobar a **1440×800 y 390×844** antes de dar
nada por hecho (`node tools/barrido-rutas.mjs` ya barre las dos). Lo que más falla: tarjetas que
se apilan y se comen la pantalla, barras de pestañas que se parten en dos filas, y tablas anchas
cuya primera columna —pegajosa— deja el dinero fuera de la vista.

**Móvil, pantallas cortas (28 dic 2026):** `public/panel/listas-cortas.js`: hasta 760 px, Clientes, Reseñas, Informes de Analítica y Proveedores salen en filas de 20 en 20 (reseñas, 10) con «Ver más»; en el ordenador, la tabla de siempre. Solo se corta
lo que se pinta: buscador, totales y envíos cuentan todo. Unir y exportar proveedores, solo en el ordenador. Una lista larga nueva usa `lcTrozo` y `lcMas`. Test `listas-cortas`.

**Guardar no recarga la pantalla (dic 2026):** `public/panel/sin-recargar.js` (el primer script del panel) lo hace para
todas las vistas: tras un guardado, los datos se vuelven a pedir pero lo de antes se queda a la vista hasta que llega lo
nuevo, con el sitio y los desplegables como estaban; el botón pulsado queda bloqueado y una lectura que se cruza con un
guardado se repite. Las pantallas siguen con `skeleton()`/«Cargando…» como siempre; no hace falta nada en cada una.

## Deuda conocida
- ~~`hoyISO()` en UTC~~ **Arreglado.** Hay un único `hoyISO()` en `server.js` y usa
  `instanteMadrid()` (hora de Madrid). Lo que sigue en UTC —y es correcto— es la **aritmética
  sobre una fecha ya dada** (`addDiasISO`, `addDaysISO`): ahí el huso no estorba y meter hora
  local podría introducir saltos con el cambio de hora. Test: `tests/hora-de-madrid.test.js`.
- ~~Analítica e Inventarios con selector propio~~ **Arreglado**: los dos usan el de la barra (`analScope`/`invScope` → `localActualFE()`).

## Roadmap y estado
Roadmap de 8 mejoras + estado de Google Business/Reseñas: ver memoria global `project-latapeta`
(caso Google ID 1-7056000040689, pendiente de aprobación de cuota).

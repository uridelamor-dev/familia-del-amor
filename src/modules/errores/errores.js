// Errores que una persona puede entender, y un registro técnico para quien tiene que arreglarlos.
//
// ESTÁNDAR DEL PANEL (nació en Contabilidad, dic 2026; ver docs/estandares/errores.md):
//   1. Un error que se enseña dice QUÉ ha pasado, SI SE HA GUARDADO algo y QUÉ HACER.
//      Nunca «Error» a secas, nunca el texto crudo de PostgreSQL o de JavaScript.
//   2. Cada fallo inesperado lleva una REFERENCIA corta (p. ej. «E-7K2Q9»). La persona la dice
//      o la pega, y en el registro técnico está todo lo demás: ruta, usuario, código y pila.
//   3. Un manejador async que falla NUNCA tumba el servidor: se recoge y se contesta.
//   4. El detalle técnico solo lo ve Dirección (pantalla de incidencias); al resto, el mensaje.
//
// Módulo PURO salvo `registrarIncidencia`, que recibe la función de guardar.

import crypto from "node:crypto";

/** Un error pensado para enseñarse tal cual. `status` HTTP, `accion` = qué puede hacer la persona. */
export class ErrorDeUsuario extends Error {
  constructor(mensaje, { status = 400, accion = null, codigo = null } = {}) {
    super(mensaje);
    this.name = "ErrorDeUsuario";
    this.status = status;
    this.publico = true;
    this.accion = accion;
    this.codigo = codigo;
  }
}

export const referencia = () => "E-" + crypto.randomBytes(4).toString("base64url").replace(/[-_]/g, "").slice(0, 5).toUpperCase().padEnd(5, "X");

// Textos de un fallo técnico que no deben llegar nunca a la pantalla.
const TECNICO = /column|relation|syntax|violates|constraint|duplicate key|invalid input|undefined|null value|is not a function|is not defined|cannot read|unexpected token|ECONN|ETIMEDOUT|ENOTFOUND|socket|deadlock|timeout expired|\bSQL\b|\$\d/i;

/**
 * ¿Se puede enseñar el mensaje de este error a la persona?
 * Sí si se lanzó a propósito (ErrorDeUsuario, o un Error con `status` < 500 puesto por nuestro
 * código) o si es una frase escrita para personas. No si viene de PostgreSQL (lleva `code`) o
 * suena a JavaScript.
 */
export function mensajePublico(err) {
  if (!err) return null;
  const msg = String(err.message || "").trim();
  if (!msg) return null;
  if (err.publico) return msg;
  if (err.code && /^[0-9A-Z]{5}$/.test(String(err.code))) return null;   // código de PostgreSQL
  if (err.status && Number(err.status) < 500 && !TECNICO.test(msg)) return msg;
  if (TECNICO.test(msg)) return null;
  // Las frases escritas para personas en este código empiezan en mayúscula o con signo español.
  return /^[A-ZÁÉÍÓÚÑ¿¡«]/.test(msg) && msg.length <= 400 ? msg : null;
}

/** Traduce los errores de PostgreSQL más comunes a algo que se entiende. null si no es uno de ellos. */
export function traducirPostgres(err) {
  switch (err && err.code) {
    case "22P02": case "22003": case "22007": case "22008":
      return { status: 400, error: "Algún dato no tiene el formato esperado (un número, una fecha o un identificador). No se ha guardado nada.", accion: "Revisa los datos y vuelve a intentarlo." };
    case "23505":
      return { status: 409, error: "Ya existe un registro igual, así que no se ha creado otro. No se ha guardado nada.", accion: "Busca el que ya existe antes de volver a crearlo." };
    case "23503":
      return { status: 409, error: "Este registro está enlazado con otros y no se puede quitar o cambiar así. No se ha guardado nada.", accion: "Deshaz primero el enlace (por ejemplo, la conciliación) y vuelve a intentarlo." };
    case "23502": case "23514":
      return { status: 400, error: "Falta un dato obligatorio o alguno no es válido. No se ha guardado nada.", accion: "Revisa los campos y vuelve a intentarlo." };
    case "40001": case "40P01":
      return { status: 409, error: "Otra persona estaba cambiando lo mismo a la vez. No se ha guardado nada.", accion: "Recarga la pantalla y vuelve a intentarlo." };
    case "P0001": case "P3001":   // RAISE EXCEPTION de un trigger nuestro (p. ej. mes cerrado): ya es una frase
      return { status: 409, error: String(err.message || "La base de datos no permite este cambio."), accion: null };
    default: return null;
  }
}

/**
 * La respuesta JSON para un error. Siempre `{ ok:false, error, accion?, ref? }`.
 * `ref` solo en los fallos inesperados (500), que son los que hay que poder rastrear.
 */
export function respuestaDeError(err, { ref = referencia() } = {}) {
  // Errores del propio Express al leer la petición (JSON mal formado, cuerpo demasiado grande):
  // son del cliente, no fallos internos, y su texto viene en inglés.
  if (err && err.type === "entity.parse.failed")
    return { status: 400, cuerpo: { ok: false, error: "Los datos enviados no se han podido leer. No se ha guardado nada.", accion: "Recarga la pantalla y vuelve a intentarlo." } };
  if (err && err.type === "entity.too.large")
    return { status: 413, cuerpo: { ok: false, error: "Los datos enviados son demasiado grandes. No se ha guardado nada.", accion: "Envía menos cosas de una vez." } };
  const pg = traducirPostgres(err);
  if (pg) return { status: pg.status, cuerpo: { ok: false, error: pg.error, ...(pg.accion ? { accion: pg.accion } : {}), codigo: err.code } };
  const publico = mensajePublico(err);
  const status = Number(err && err.status) || (publico ? 400 : 500);
  if (publico && status < 500) {
    return { status, cuerpo: { ok: false, error: publico, ...(err.accion ? { accion: err.accion } : {}), ...(err.codigo ? { codigo: err.codigo } : {}) } };
  }
  return {
    status: status >= 500 ? status : 500, ref,
    cuerpo: {
      ok: false, ref,
      error: (publico ? publico + " " : "No se ha podido completar la operación por un fallo interno. ")
        + "Si estabas guardando algo, no se ha guardado a medias: o se hizo entero o no se hizo.",
      accion: `Vuelve a intentarlo en un momento. Si se repite, pasa a Dirección la referencia ${ref}.`,
    },
  };
}

/** Lo que se guarda en el registro técnico. Sin cuerpos de petición: pueden llevar datos personales. */
export function fichaIncidencia(err, req, ref) {
  const u = (req && req.user) || {};
  return {
    ref,
    metodo: req && req.method || null,
    ruta: String((req && (req.originalUrl || req.path)) || "").replace(/([?&](token|t|key|clave)=)[^&]+/gi, "$1***").slice(0, 300),
    usuario: u.username || null, rol: u.rol || null,
    codigo: (err && err.code) ? String(err.code).slice(0, 20) : null,
    mensaje: String((err && err.message) || err || "").slice(0, 1000),
    pila: String((err && err.stack) || "").split("\n").slice(0, 8).join("\n").slice(0, 2000),
  };
}

/**
 * Envuelve los manejadores de las rutas cuyo camino empieza por alguno de `prefijos` para que un
 * `async` que falla pase el error a `next()` en vez de dejar una promesa rechazada que tumba el
 * proceso. Se hace UNA vez, al arrancar, antes de registrar las rutas. No toca los manejadores
 * de error (4 argumentos) ni las rutas de otros prefijos.
 */
export function capturarAsync(app, prefijos = []) {
  const coincide = (ruta) => typeof ruta === "string" && prefijos.some((p) => ruta === p || ruta.startsWith(p + "/") || ruta.startsWith(p + "?"));
  const envolver = (fn) => {
    if (typeof fn !== "function" || fn.length >= 4 || fn.__capturado) return fn;
    const w = function (req, res, next) {
      try {
        const r = fn.call(this, req, res, next);
        if (r && typeof r.then === "function") r.catch((e) => (res.headersSent ? null : next(e)));
        return r;
      } catch (e) { return next(e); }
    };
    w.__capturado = true;
    Object.defineProperty(w, "length", { value: fn.length });
    return w;
  };
  for (const verbo of ["get", "post", "put", "patch", "delete"]) {
    const original = app[verbo].bind(app);
    app[verbo] = (ruta, ...manejadores) => {
      // app.get("setting") sin manejadores es leer la configuración de Express: no se toca.
      if (!manejadores.length || !coincide(ruta)) return original(ruta, ...manejadores);
      return original(ruta, ...manejadores.map((m) => Array.isArray(m) ? m.map(envolver) : envolver(m)));
    };
  }
  return app;
}

/** Manejador de errores para los prefijos dados. Registra la incidencia y contesta con el estándar. */
export function manejadorErrores({ prefijos = [], registrar = null, log = console.error } = {}) {
  return function (err, req, res, next) {
    const ruta = String((req && (req.originalUrl || req.path)) || "");
    if (!prefijos.some((p) => ruta === p || ruta.startsWith(p + "/") || ruta.startsWith(p + "?"))) return next(err);
    if (res.headersSent) return next(err);
    const { status, cuerpo, ref } = respuestaDeError(err);
    if (ref) {
      const ficha = fichaIncidencia(err, req, ref);
      log(`[incidencia ${ref}] ${ficha.metodo} ${ficha.ruta} · ${ficha.rol || "-"} · ${ficha.codigo || ""} ${ficha.mensaje}`);
      if (registrar) Promise.resolve().then(() => registrar(ficha)).catch(() => {});
    }
    res.status(status).json(cuerpo);
  };
}

/** Para los `catch` que ya existen: contestar con el estándar sin rehacer el manejador. */
export function responderError(req, res, err, { registrar = null, log = console.error, status = null } = {}) {
  if (res.headersSent) return;
  const e = status && err && !err.status ? Object.assign(err, { status }) : err;
  const r = respuestaDeError(e);
  if (r.ref) {
    const ficha = fichaIncidencia(err, req, r.ref);
    log(`[incidencia ${r.ref}] ${ficha.metodo} ${ficha.ruta} · ${ficha.rol || "-"} · ${ficha.codigo || ""} ${ficha.mensaje}`);
    if (registrar) Promise.resolve().then(() => registrar(ficha)).catch(() => {});
  }
  res.status(r.status).json(r.cuerpo);
}

export const INCIDENCIAS_SCHEMA = `
CREATE TABLE IF NOT EXISTS incidencias_tecnicas (
  id BIGSERIAL PRIMARY KEY,
  ref TEXT NOT NULL,
  metodo TEXT, ruta TEXT, usuario TEXT, rol TEXT, codigo TEXT,
  mensaje TEXT, pila TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS incidencias_tecnicas_ref ON incidencias_tecnicas(ref);
CREATE INDEX IF NOT EXISTS incidencias_tecnicas_creado ON incidencias_tecnicas(creado_en DESC);`;

/**
 * Para los `catch` de rutas que ya existían y contestaban `e.message`: si el mensaje está escrito
 * para personas (ver `mensajePublico`) y no es un 5xx, lo contesta con su estado (o `status`); si
 * no, lo pasa a `next` para que el manejador estándar lo traduzca o le ponga referencia E-XXXXX.
 */
export function responderOSeguir(e, res, next, status = 400) {
  const m = mensajePublico(e);
  const st = Number(e?.status) || status;
  if (m && st < 500 && !(e?.code && /^[0-9A-Z]{5}$/.test(String(e.code)))) {
    return res.status(st).json({ ok: false, error: m, ...(e.accion ? { accion: e.accion } : {}) });
  }
  return next(e);
}

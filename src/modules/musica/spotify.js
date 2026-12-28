// Música en la tablet de fichar: manda órdenes al Spotify del local (dic 2026).
//
//  · Va POR TABLETA: cada una, con su cuenta de Spotify. Sin conectar, no se ve nada.
//  · La tablet nunca habla con Spotify ni ve sus claves: pide aquí, y solo se le deja poner las
//    listas y las canciones que Dirección ha elegido. No hay buscador libre.
//  · Todo esto va APARTE de fichar: si Spotify falla, el recuadro se esconde y se ficha igual.
//  · El permiso de Spotify caduca a los 6 meses de darlo: el panel avisa y se vuelve a conectar.
import crypto from "crypto";

export const DOMINIO_SPOTIFY = "spotify-v1";
export const PERMISOS = "user-read-playback-state user-modify-playback-state playlist-read-private playlist-read-collaborative";
export const MAX_LISTAS = 5;
export const DIAS_PERMISO = 180;
const API = "https://api.spotify.com/v1";
const CUENTAS = "https://accounts.spotify.com";
const ESPERA_MS = 7000;
const CLAVADO_MS = 20000;
const CACHE_ESTADO_MS = 3000, CACHE_CANCIONES_MS = 5 * 60000;
const RE_ID = /^[A-Za-z0-9]{10,40}$/;
const RE_CANCION = /^spotify:track:[A-Za-z0-9]{10,40}$/;

export async function ensureSchemaMusica(x) {
  await x.run(`CREATE TABLE IF NOT EXISTS mus_tablets (
    dispositivo_id INTEGER PRIMARY KEY,
    refresh_enc TEXT,
    cuenta_id TEXT,
    cuenta_nombre TEXT,
    listas JSONB NOT NULL DEFAULT '[]'::jsonb,
    peticiones_id TEXT,
    aparato TEXT,
    conectado_ms BIGINT,
    conectado_por TEXT
  )`);
}

/** Lo que se dice en pantalla. Nunca lleva datos de Spotify ni de la cuenta. */
export class ErrorMusica extends Error {
  constructor(mensaje, { http = 502, codigo = "spotify" } = {}) { super(mensaje); this.http = http; this.codigo = codigo; }
}

/** Las listas de los botones, limpias: máximo cinco, con nombre corto y una lista de verdad. */
export function listasValidas(crudas) {
  return (Array.isArray(crudas) ? crudas : [])
    .map((l) => ({ nombre: String(l?.nombre || "").trim().slice(0, 16), id: String(l?.id || "") }))
    .filter((l) => l.nombre && RE_ID.test(l.id))
    .slice(0, MAX_LISTAS);
}

/** En qué aparato mandar. `poner` = empezar algo nuevo: ahí manda el elegido en el panel. */
export function elegirAparato(aparatos, preferido, { poner = false } = {}) {
  const libres = (aparatos || []).filter((a) => a?.id && !a.is_restricted);
  const elegido = preferido ? libres.find((a) => a.name === preferido) : null;
  const activo = libres.find((a) => a.is_active);
  if (poner && elegido) return elegido;
  return activo || elegido || (libres.length === 1 ? libres[0] : null);
}

export function diasDePermiso(conectadoMs, ahora) {
  return Math.ceil((Number(conectadoMs) + DIAS_PERMISO * 86400000 - ahora) / 86400000);
}

export function crearMusica({ dbGet, dbAll, dbRun, auditar, cifrar, descifrar, puedeCifrar, claves,
  pedir = fetch, ahora = Date.now, dormir = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const accesos = new Map();      // tablet → { token, hasta }
  const renovando = new Map();    // tablet → promesa (una sola renovación a la vez)
  const estados = new Map();      // tablet → { ms, valor }
  const canciones = new Map();    // tablet → { ms, lista }
  const enCola = new Map();       // tablet → canciones pedidas «después de esta» que aún no han sonado
  const frenos = new Map();       // tablet → hasta cuándo no molestar a Spotify (429)
  const huellas = new Map();      // tablet → { huella, ms }: canción y segundo que dice Spotify, y desde cuándo
  const ordenes = new Map();      // tablet → { sonando, contexto, ms }: lo último que se le ha mandado
  const permisos = new Map();     // state → { id, redirect, autor, hasta }

  const configurado = () => { const c = claves(); return !!(c.id && c.secreto); };
  const fila = (id) => dbGet(`SELECT * FROM mus_tablets WHERE dispositivo_id = ?`, [id]);
  const olvidarMemoria = (id) => { for (const m of [accesos, estados, canciones, enCola, frenos, huellas, ordenes]) m.delete(id); };

  async function llamar(url, opciones) {
    try { return await pedir(url, { ...opciones, signal: AbortSignal.timeout(ESPERA_MS) }); }
    catch { throw new ErrorMusica("Spotify no responde. Prueba en un momento."); }
  }
  async function pedirToken(datos) {
    const c = claves();
    const r = await llamar(CUENTAS + "/api/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: "Basic " + Buffer.from(`${c.id}:${c.secreto}`).toString("base64") },
      body: new URLSearchParams(datos).toString(),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      if (j.error === "invalid_grant") throw new ErrorMusica("Hay que volver a conectar Spotify desde el panel.", { http: 409, codigo: "caducado" });
      throw new ErrorMusica("Spotify no ha aceptado la conexión.");
    }
    return j;
  }

  async function renovar(id) {
    const f = await fila(id);
    const refresh = f?.refresh_enc ? descifrar(f.refresh_enc) : null;
    if (!refresh) throw new ErrorMusica("Spotify no está conectado.", { http: 409, codigo: "sin_conectar" });
    let j;
    try { j = await pedirToken({ grant_type: "refresh_token", refresh_token: refresh }); }
    catch (e) {
      // Caducado o quitado desde Spotify: se tira solo ESA llave (si mientras tanto se ha
      // vuelto a conectar, la nueva no se toca) y se guardan las listas elegidas.
      if (e.codigo === "caducado") await dbRun(`UPDATE mus_tablets SET refresh_enc = NULL WHERE dispositivo_id = ? AND refresh_enc = ?`, [id, f.refresh_enc]);
      throw e;
    }
    if (j.refresh_token && j.refresh_token !== refresh && puedeCifrar())
      await dbRun(`UPDATE mus_tablets SET refresh_enc = ? WHERE dispositivo_id = ? AND refresh_enc = ?`, [cifrar(j.refresh_token), id, f.refresh_enc]);
    accesos.set(id, { token: j.access_token, hasta: ahora() + (Number(j.expires_in) || 3600) * 1000 - 60000 });
    return j.access_token;
  }
  async function acceso(id) {
    const a = accesos.get(id);
    if (a && a.hasta > ahora()) return a.token;
    if (!renovando.has(id)) renovando.set(id, renovar(id).finally(() => renovando.delete(id)));
    return renovando.get(id);
  }

  async function api(id, metodo, ruta, cuerpo) {
    if ((frenos.get(id) || 0) > ahora()) throw new ErrorMusica("Spotify pide ir más despacio. Espera un poco.", { http: 429, codigo: "freno" });
    for (let intento = 0; ; intento++) {
      const token = await acceso(id);
      const r = await llamar(API + ruta, {
        method: metodo,
        headers: { Authorization: "Bearer " + token, ...(cuerpo ? { "Content-Type": "application/json" } : {}) },
        ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
      });
      if (r.status === 401 && intento === 0) { accesos.delete(id); continue; }
      if (r.status === 429) {
        const seg = Math.min(Math.max(Number(r.headers.get("retry-after")) || 30, 5), 86400);
        frenos.set(id, ahora() + seg * 1000);
        throw new ErrorMusica("Spotify pide ir más despacio. Espera un poco.", { http: 429, codigo: "freno" });
      }
      if (r.status === 404 && ruta.startsWith("/me/player")) throw new ErrorMusica("Spotify está cerrado. Ábrelo en el aparato de la música.", { http: 409, codigo: "sin_aparato" });
      if (r.status === 403) throw new ErrorMusica("Spotify no deja hacer eso ahora mismo.", { http: 409, codigo: "no_deja" });
      if (!r.ok) throw new ErrorMusica("Spotify no responde. Prueba en un momento.");
      if (r.status === 204 || metodo !== "GET") return null;
      return r.json().catch(() => null);
    }
  }
  async function paginas(id, ruta, max) {
    const todo = [];
    for (let desde = 0; desde < max; desde += 50) {
      const j = await api(id, "GET", `${ruta}?limit=50&offset=${desde}`);
      todo.push(...(j?.items || []));
      if (!j?.next) break;
    }
    return todo;
  }

  /**
   * Qué suena. A veces el Spotify del iPad deja de informar y `/me/player` se queda clavado en una
   * canción vieja mientras suena otra (Blanes, 22 dic 2026: hora y media en «A tientas»; la cola,
   * igual de clavada). Se nota en que el segundo por el que va no se mueve aunque diga que suena.
   * Entonces no se da el título: mejor «sin datos» que un nombre equivocado. Se arregla cerrando y
   * abriendo Spotify en el iPad.
   */
  async function mirar(id) {
    const j = await api(id, "GET", "/me/player");
    const t = j?.item;
    const resta = t ? Math.max(0, (Number(t.duration_ms) || 0) - (Number(j.progress_ms) || 0)) : 0;
    const huella = j?.is_playing && t?.uri ? `${t.uri}|${j.progress_ms}` : null;
    const antes = huellas.get(id);
    const h = huella && antes?.huella === huella ? antes : { huella, ms: ahora() };
    huellas.set(id, h);
    const o = ordenes.get(id);
    // Quieto más de lo que le quedaba a la canción, o quieto pese a haberle mandado algo.
    const quieto = ahora() - h.ms;
    const clavado = !!huella && (quieto > resta + CLAVADO_MS || (o?.ms > h.ms && ahora() - o.ms > CLAVADO_MS));
    if (clavado && !h.avisado) { h.avisado = true; console.log(`[musica] tablet ${id}: Spotify no informa de lo que suena`); }
    const mandado = clavado && o?.ms > h.ms ? o : null;   // si el estado es viejo, manda lo que se le pidió
    const pendientes = enCola.get(id);
    if (!clavado && t?.uri && pendientes?.includes(t.uri)) enCola.set(id, pendientes.filter((u) => u !== t.uri));
    return {
      sonando: mandado?.sonando ?? !!j?.is_playing,
      sinDatos: clavado,
      uri: t?.uri || null,
      titulo: clavado ? null : t?.name || null,
      artista: clavado ? null : (t?.artists || []).map((x) => x.name).join(", ") || null,
      restaMs: t && !clavado ? resta : null,
      contexto: clavado ? mandado?.contexto || null : j?.context?.uri || null,
    };
  }

  async function peticiones(f) {
    if (!f.peticiones_id) return [];
    const c = canciones.get(f.dispositivo_id);
    if (c && c.ms > ahora() - CACHE_CANCIONES_MS) return c.lista;
    const filas = await paginas(f.dispositivo_id, `/playlists/${f.peticiones_id}/items`, 200);
    const vistas = new Set();
    const lista = filas.map((x) => x?.item || x?.track)
      .filter((t) => t && RE_CANCION.test(t.uri || "") && !vistas.has(t.uri) && vistas.add(t.uri))
      .map((t) => ({ uri: t.uri, titulo: t.name, artista: (t.artists || []).map((a) => a.name).join(", ") }));
    canciones.set(f.dispositivo_id, { ms: ahora(), lista });
    return lista;
  }

  async function aparato(f, opciones) {
    const j = await api(f.dispositivo_id, "GET", "/me/player/devices");
    const a = elegirAparato(j?.devices, f.aparato, opciones);
    if (!a) throw new ErrorMusica("Spotify está cerrado. Ábrelo en el aparato de la música.", { http: 409, codigo: "sin_aparato" });
    return a;
  }
  const conectada = async (id) => { const f = configurado() ? await fila(id) : null; return f?.refresh_enc ? f : null; };

  /** «Poner ya»: a la cola y saltar hasta ella, para que después siga la lista que sonaba.
   *  Si había peticiones esperando delante, se saltan y se vuelven a poner detrás. */
  async function ponerYa(f, uri) {
    const id = f.dispositivo_id;
    const a = await aparato(f, { poner: true });
    const q = `device_id=${encodeURIComponent(a.id)}`;
    const antes = await mirar(id);
    if (!antes.uri || !a.is_active) return api(id, "PUT", `/me/player/play?${q}`, { uris: [uri] });
    const esperando = [...(enCola.get(id) || [])];
    await api(id, "POST", `/me/player/queue?uri=${encodeURIComponent(uri)}&${q}`);
    const saltadas = [];
    for (let i = 0; i <= esperando.length; i++) {
      await api(id, "POST", `/me/player/next?${q}`);
      if (!esperando.length) break;
      await dormir(700);
      const e = await mirar(id);
      if (e.uri === uri || !esperando.includes(e.uri)) break;
      saltadas.push(e.uri);
    }
    for (const u of saltadas) await api(id, "POST", `/me/player/queue?uri=${encodeURIComponent(u)}&${q}`);
    enCola.set(id, [...(enCola.get(id) || []).filter((u) => !saltadas.includes(u)), ...saltadas]);
    if (!antes.sonando) await api(id, "PUT", `/me/player/play?${q}`).catch(() => {});
  }

  return {
    configurado,

    /** Lo que pinta la tablet. Sin conectar, `{ conectada: false }` y no se ve nada. */
    async estado(id, { cacheMs = CACHE_ESTADO_MS } = {}) {
      const f = await conectada(id);
      if (!f) return { conectada: false };
      const listas = f.listas || [];
      let e = estados.get(id);
      if (!e || e.ms < ahora() - cacheMs) {
        try { e = { ms: ahora(), valor: await mirar(id) }; estados.set(id, e); }
        catch (err) {
          if (err.codigo === "caducado" || err.codigo === "sin_conectar") return { conectada: false };
          if (err.codigo !== "freno" || !e) throw err;
        }
      }
      const v = e.valor;
      const suena = listas.findIndex((l) => v.contexto === `spotify:playlist:${l.id}`);
      return {
        conectada: true, sonando: v.sonando, sinDatos: v.sinDatos, titulo: v.titulo, artista: v.artista, restaMs: v.restaMs,
        listas: listas.map((l, i) => ({ n: i, nombre: l.nombre, suena: i === suena })),
        peticiones: !!f.peticiones_id,
      };
    },

    /** El inicio del panel: qué suena en cada tablet de esos locales. Solo mira, no manda nada.
     *  Aprovecha lo que la tablet acaba de preguntar, para no gastar peticiones de Spotify. */
    async resumen(locales) {
      if (!configurado() || !locales?.length) return [];
      const filas = await dbAll(`SELECT d.id, d.local, d.nombre, m.refresh_enc IS NOT NULL AS viva FROM mus_tablets m
        JOIN fic_dispositivos d ON d.id = m.dispositivo_id
        WHERE d.revocado_en IS NULL AND d.local IN (${locales.map(() => "?").join(",")}) ORDER BY d.local, d.nombre, d.id`, locales);
      return Promise.all(filas.map(async (f) => {
        const base = { id: f.id, local: f.local, tablet: f.nombre };
        if (!f.viva) return { ...base, estado: "caducada" };
        try {
          const e = await this.estado(f.id, { cacheMs: 14000 });
          if (!e.conectada) return { ...base, estado: "caducada" };
          return { ...base, estado: e.sinDatos ? (e.sonando ? "sin_datos" : "pausa") : !e.titulo ? "nada" : e.sonando ? "sonando" : "pausa",
            titulo: e.titulo, artista: e.artista, lista: e.listas.find((l) => l.suena)?.nombre || null };
        } catch (err) {
          if (!err.http) console.error("[musica] resumen:", err.message);
          return { ...base, estado: "sin_respuesta" };
        }
      }));
    },

    async canciones(id) {
      const f = await conectada(id);
      return f ? peticiones(f) : [];
    },

    /** Una orden de la tablet. Lista y canción se comprueban aquí contra lo elegido en el panel. */
    async orden(id, { orden, lista, cancion } = {}) {
      const f = await conectada(id);
      if (!f) throw new ErrorMusica("Spotify no está conectado.", { http: 409, codigo: "sin_conectar" });
      if (orden === "lista") {
        const l = Number.isInteger(lista) ? (f.listas || [])[lista] : null;
        if (!l) throw new ErrorMusica("Esa lista no está en esta tablet.", { http: 400, codigo: "no_permitida" });
        const a = await aparato(f, { poner: true });
        await api(id, "PUT", `/me/player/play?device_id=${encodeURIComponent(a.id)}`, { context_uri: `spotify:playlist:${l.id}` });
      } else if (orden === "ya" || orden === "despues") {
        if (!(await peticiones(f)).some((c) => c.uri === cancion)) throw new ErrorMusica("Esa canción no está en vuestras peticiones.", { http: 400, codigo: "no_permitida" });
        if (orden === "ya") await ponerYa(f, cancion);
        else {
          const a = await aparato(f);
          await api(id, "POST", `/me/player/queue?uri=${encodeURIComponent(cancion)}&device_id=${encodeURIComponent(a.id)}`);
          enCola.set(id, [...(enCola.get(id) || []), cancion].slice(-20));
        }
      } else if (["pausa", "seguir", "siguiente", "atras"].includes(orden)) {
        const a = await aparato(f);
        const [metodo, ruta] = { pausa: ["PUT", "pause"], seguir: ["PUT", "play"], siguiente: ["POST", "next"], atras: ["POST", "previous"] }[orden];
        await api(id, metodo, `/me/player/${ruta}?device_id=${encodeURIComponent(a.id)}`);
      } else throw new ErrorMusica("Orden desconocida.", { http: 400, codigo: "no_permitida" });
      const o = ordenes.get(id) || {};
      ordenes.set(id, {
        ms: ahora(),
        sonando: orden === "despues" ? o.sonando : orden !== "pausa",
        contexto: orden === "lista" ? `spotify:playlist:${f.listas[lista].id}` : o.contexto,
      });
      estados.delete(id);
    },

    // ── Panel (solo Dirección) ───────────────────────────────────────────────
    empezar(id, { redirect, autor }) {
      for (const [k, p] of permisos) if (p.hasta < ahora()) permisos.delete(k);
      const state = crypto.randomBytes(24).toString("hex");
      permisos.set(state, { id, redirect, autor, hasta: ahora() + 10 * 60000 });
      const u = new URL(CUENTAS + "/authorize");
      // show_dialog: que se vea CON QUÉ cuenta se conecta; en ese ordenador suele estar abierta la personal.
      for (const [k, v] of Object.entries({ client_id: claves().id, response_type: "code", redirect_uri: redirect, scope: PERMISOS, state, show_dialog: "true" })) u.searchParams.set(k, v);
      return u.toString();
    },
    async terminar({ state, code }) {
      const p = permisos.get(String(state || ""));
      permisos.delete(String(state || ""));
      if (!p || p.hasta < ahora()) throw new ErrorMusica("El permiso ha caducado. Vuelve a pulsar «Conectar Spotify».", { http: 400, codigo: "state" });
      const j = await pedirToken({ grant_type: "authorization_code", code: String(code || ""), redirect_uri: p.redirect });
      if (!j.refresh_token) throw new ErrorMusica("Spotify no ha dado permiso duradero. Prueba otra vez.");
      const r = await llamar(API + "/me", { headers: { Authorization: "Bearer " + j.access_token } });
      if (r.status === 403) throw new ErrorMusica("Esa cuenta no está permitida. Añádela en User Management, en la web de desarrolladores de Spotify.", { http: 403, codigo: "no_permitida" });
      const yo = r.ok ? await r.json().catch(() => null) : null;
      if (!yo?.id) throw new ErrorMusica("No se ha podido leer la cuenta de Spotify. Prueba otra vez.");
      const antes = await fila(p.id);
      // Otra cuenta: sus listas no son las de antes, así que se empieza de cero.
      const otra = antes?.cuenta_id && antes.cuenta_id !== yo.id;
      await dbRun(`INSERT INTO mus_tablets (dispositivo_id, refresh_enc, cuenta_id, cuenta_nombre, conectado_ms, conectado_por) VALUES (?,?,?,?,?,?)
        ON CONFLICT (dispositivo_id) DO UPDATE SET refresh_enc = excluded.refresh_enc, cuenta_id = excluded.cuenta_id, cuenta_nombre = excluded.cuenta_nombre,
          conectado_ms = excluded.conectado_ms, conectado_por = excluded.conectado_por`,
        [p.id, cifrar(j.refresh_token), yo.id, String(yo.display_name || yo.id).slice(0, 80), ahora(), p.autor]);
      if (otra) await dbRun(`UPDATE mus_tablets SET listas = '[]'::jsonb, peticiones_id = NULL, aparato = NULL WHERE dispositivo_id = ?`, [p.id]);
      olvidarMemoria(p.id);
      await auditar("dispositivo", p.id, "musica_conectar", p.autor, {});
      return p.id;
    },
    async ajustes(id) {
      const f = await fila(id);
      const base = { configurado: configurado(), puedeGuardar: puedeCifrar(), conectada: !!f?.refresh_enc, cuenta: f?.cuenta_nombre || null,
        listas: f?.listas || [], peticiones: f?.peticiones_id || "", aparato: f?.aparato || "" };
      if (!base.conectada || !base.configurado) return base;
      base.dias = diasDePermiso(f.conectado_ms, ahora());
      try {
        const pl = await paginas(id, "/me/playlists", 200);
        const ap = await api(id, "GET", "/me/player/devices");
        base.disponibles = pl.filter((p) => p?.id).map((p) => ({ id: p.id, nombre: p.name, propia: p.owner?.id === f.cuenta_id }));
        base.aparatos = [...new Set((ap?.devices || []).filter((d) => !d.is_restricted).map((d) => d.name))];
      } catch (e) {
        if (e.codigo === "caducado") return { ...base, conectada: false };
        base.aviso = e instanceof ErrorMusica ? e.message : "No se han podido leer las listas.";
      }
      return base;
    },
    async guardar(id, { listas, peticiones: pet, aparato: ap } = {}, autor) {
      const f = await fila(id);
      if (!f?.refresh_enc) throw new ErrorMusica("Primero conecta Spotify.", { http: 409, codigo: "sin_conectar" });
      const l = listasValidas(listas);
      await dbRun(`UPDATE mus_tablets SET listas = ?::jsonb, peticiones_id = ?, aparato = ? WHERE dispositivo_id = ?`,
        [JSON.stringify(l), RE_ID.test(String(pet || "")) ? String(pet) : null, String(ap || "").slice(0, 120) || null, id]);
      canciones.delete(id); estados.delete(id);
      await auditar("dispositivo", id, "musica_listas", autor, { detalle: { listas: l.map((x) => x.nombre) } });
    },
    /** Las otras tablets del mismo local que tienen su Spotify conectado. */
    async vecinas(id) {
      return dbAll(`SELECT d.id, d.nombre, m.cuenta_nombre AS cuenta FROM fic_dispositivos d JOIN mus_tablets m ON m.dispositivo_id = d.id
        WHERE d.id <> ? AND d.revocado_en IS NULL AND m.refresh_enc IS NOT NULL AND d.local = (SELECT local FROM fic_dispositivos WHERE id = ?) ORDER BY d.id`, [id, id]);
    },
    /** Dos tablets del mismo local se cambian la conexión entera (cuenta, permiso y listas): cuando el Spotify de cada
     *  iPad es el del otro (Lloret, 28 dic 2026). En una sola orden: nunca queda una sin conexión. */
    async intercambiar(id, otra, autor) {
      const b = Number(otra) || 0;
      if (!(await fila(id))?.refresh_enc || !(await this.vecinas(id)).some((v) => Number(v.id) === b)) throw new ErrorMusica("Las dos tablets tienen que ser del mismo local y tener Spotify conectado.", { http: 409, codigo: "no_se_puede" });
      const campos = ["refresh_enc", "cuenta_id", "cuenta_nombre", "listas", "peticiones_id", "aparato", "conectado_ms", "conectado_por"];
      await Promise.allSettled([renovando.get(id), renovando.get(b)]);   // una renovación a medias guardaría el permiso en la tablet que ya no es
      await dbRun(`UPDATE mus_tablets a SET ${campos.map((c) => `${c} = o.${c}`).join(", ")} FROM mus_tablets o
        WHERE (a.dispositivo_id = ? AND o.dispositivo_id = ?) OR (a.dispositivo_id = ? AND o.dispositivo_id = ?)`, [id, b, b, id]);
      for (const x of [id, b]) { olvidarMemoria(x); await auditar("dispositivo", x, "musica_intercambiar", autor, { detalle: { con: x === id ? b : id } }); }
    },
    async desconectar(id, autor) {
      await dbRun(`DELETE FROM mus_tablets WHERE dispositivo_id = ?`, [id]);
      olvidarMemoria(id);
      await auditar("dispositivo", id, "musica_desconectar", autor, {});
    },
  };
}

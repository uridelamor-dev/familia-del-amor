// LA IP DEL TPV, ENCONTRADA CON LA TABLET DE FICHAR (dic 2026).
//
// Tribeca y Girona tienen IP dinámica: la operadora la cambia y el panel se queda llamando a la
// vieja hasta que alguien la busca a mano. La tablet de fichar sale a internet por el mismo router
// que el TPV, así que la IP desde la que nos llama es la del local.
//
// La tablet solo da una PISTA. Antes de cambiar nada:
//   1. la IP guardada tiene que haber dejado de contestar;
//   2. en la nueva tiene que haber un Ágora, y no puede ser la de otro local;
//   3. tiene que entrar con las credenciales de ESTE local;
//   4. y sus ventas de días ya guardados tienen que coincidir (importe y tickets). Sin esto, una
//      tablet que se lleva a otro bar metería las ventas de un local en otro.
// Si falla cualquiera, no se toca nada. Por local (`agora_locales.ip_auto`), apagado de casa.
// A los locales con nombre (chickenkiller.com) no se les toca el host: el nombre ya sigue a la IP.

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
export const CADA_MS = 5 * 60 * 1000;

function partes(ip) {
  const m = IPV4.exec(String(ip || "").trim());
  if (!m) return null;
  const p = m.slice(1).map(Number);
  return p.every((n) => n <= 255) ? p : null;
}
export function esIpPublica(ip) {
  const p = partes(ip);
  if (!p) return false;
  const [a, b] = p;
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0))
    || (a === 198 && (b === 18 || b === 19)));
}
// Los balanceadores de Google que hay delante de Replit se apuntan a la derecha del todo.
const esDeGoogle = ([a, b]) => a === 34 || a === 35 || (a === 130 && b === 211);

/** La IP real de quien llama. De derecha a izquierda: lo de la izquierda lo puede escribir cualquiera. */
export function ipDeTablet(xff) {
  const v = String(xff || "").split(",").map((x) => x.trim().replace(/^::ffff:/i, "")).filter(Boolean);
  for (let i = v.length - 1; i >= 0; i--) {
    const p = partes(v[i]);
    if (!p) return null;                         // IPv6 o basura: no sirve para llamar al TPV
    if (!esIpPublica(v[i]) || esDeGoogle(p)) continue;
    return v[i];
  }
  return null;
}

/** La IP de un host guardado, o null si es un nombre. */
export function ipDeHost(host) {
  try { const h = new URL(/^https?:\/\//i.test(host) ? host : "http://" + host).hostname; return partes(h) ? h : null; }
  catch { return null; }
}
export function hostConIp(host, ip) {
  const u = new URL(/^https?:\/\//i.test(host) ? host : "http://" + host);
  u.hostname = ip;
  return u.toString().replace(/\/+$/, "");
}

/** ¿Es el mismo TPV? Algún día con ventas igual al céntimo y con los mismos tickets. */
export function mismasVentas(guardadas, leidas) {
  const por = new Map((leidas || []).map((v) => [String(v.dia), v]));
  return (guardadas || []).some((g) => {
    const v = por.get(String(g.dia));
    return !!v && Number(g.ventas) > 0 && Number(g.tickets) > 0
      && Math.abs(Number(g.ventas) - Number(v.ventas)) < 0.011 && Number(g.tickets) === Number(v.tickets);
  });
}

export const TEXTO_RESULTADO = {
  cambiada: "IP nueva encontrada y guardada",
  no_contesta: "El TPV no contesta en la IP de la tablet",
  no_entra: "En la IP de la tablet hay un Ágora, pero no deja entrar",
  otro_local: "La tablet está conectada en otro local",
  sin_ventas: "No hay ventas guardadas para comprobar que es el mismo TPV",
  no_coincide: "En la IP de la tablet hay otro TPV: sus ventas no coinciden",
};

export async function ensureSchemaIpTablet(x) {
  await x.run(`ALTER TABLE agora_locales ADD COLUMN IF NOT EXISTS ip_auto BOOLEAN NOT NULL DEFAULT FALSE`);
  await x.run(`ALTER TABLE fic_dispositivos ADD COLUMN IF NOT EXISTS ip_vista TEXT`);
  await x.run(`ALTER TABLE fic_dispositivos ADD COLUMN IF NOT EXISTS ip_vista_en TEXT`);
  await x.run(`CREATE TABLE IF NOT EXISTS agora_ip_busquedas (
    id SERIAL PRIMARY KEY,
    local TEXT NOT NULL,
    antes TEXT NOT NULL,
    ip TEXT NOT NULL,
    resultado TEXT NOT NULL,
    en TEXT NOT NULL
  )`);
}

export function crearIpTablet({ get, all, run, configs, crearCliente, resolver, hoy, alCambiar = () => {}, ahora = Date.now }) {
  const vistas = new Map(), probadas = new Map(), enCurso = new Set();
  const limite = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout")), ms); })]).finally(() => clearTimeout(t)); };
  const iso = () => new Date(ahora()).toISOString();

  async function comprobar(cfg, ip, todas) {
    for (const o of todas) {
      if (o.local === cfg.local) continue;
      const suya = ipDeHost(o.host) || await limite(resolver(new URL(o.host).hostname), 5000).catch(() => null);
      if (suya === ip) return { resultado: "otro_local" };
    }
    // Antes de mandar ninguna contraseña a una dirección nueva, que conteste un Ágora.
    const host = hostConIp(cfg.host, ip), cliente = crearCliente({ ...cfg, host });
    if (!(await cliente.pingInfo()).alive) return { resultado: "no_contesta" };
    const guardadas = await all(
      `SELECT dia, ventas::float AS ventas, tickets::int AS tickets FROM ventas_diarias
       WHERE local = ? AND dia < ? AND ventas > 0 AND tickets > 0 ORDER BY dia DESC LIMIT 5`, [cfg.local, hoy()]);
    if (!guardadas.length) return { resultado: "sin_ventas" };
    const d = new Date(guardadas[0].dia + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1);
    let leidas;
    try { leidas = await limite(cliente.getVentasRango(guardadas.at(-1).dia, d.toISOString().slice(0, 10)), 30000); }
    catch { return { resultado: "no_entra" }; }
    return mismasVentas(guardadas, leidas) ? { resultado: "cambiada", host } : { resultado: "no_coincide" };
  }

  async function revisar(local, ip) {
    if (enCurso.has(local) || ahora() - (probadas.get(local) || 0) < CADA_MS) return null;
    enCurso.add(local);
    try {
      const fila = await get(`SELECT host, ip_auto FROM agora_locales WHERE local = ?`, [local]);
      if (!fila?.ip_auto) return null;
      const vieja = ipDeHost(fila.host);
      if (!vieja || vieja === ip) return null;
      probadas.set(local, ahora());
      const todas = await configs(), cfg = todas.find((c) => c.local === local);
      if (!cfg || !cfg.usuario || !cfg.password) return null;
      if ((await crearCliente(cfg).pingInfo()).alive) return null;   // la de siempre va bien
      let r = await comprobar(cfg, ip, todas);
      if (r.resultado === "cambiada") {
        // Solo si nadie la ha cambiado a mano mientras tanto.
        const hecho = await get(`UPDATE agora_locales SET host = ?, updated_at = ? WHERE local = ? AND host = ? AND ip_auto RETURNING local`,
          [r.host, iso(), local, fila.host]);
        if (!hecho) return null;
        await alCambiar(local);
      }
      // Lo mismo una y otra vez no se vuelve a apuntar.
      const ult = await get(`SELECT antes, ip, resultado FROM agora_ip_busquedas WHERE local = ? ORDER BY id DESC LIMIT 1`, [local]);
      if (!ult || ult.antes !== fila.host || ult.ip !== ip || ult.resultado !== r.resultado) {
        await run(`INSERT INTO agora_ip_busquedas (local, antes, ip, resultado, en) VALUES (?,?,?,?,?)`, [local, fila.host, ip, r.resultado, iso()]);
      }
      return r.resultado;
    } finally { enCurso.delete(local); }
  }

  /** La tablet ha llamado. Nunca lanza ni hace esperar: fichar va primero. */
  async function visto(disp, xff) {
    try {
      const ip = ipDeTablet(xff);
      if (!ip) return null;
      const v = vistas.get(disp.id);
      if (!v || v.ip !== ip || ahora() - v.en > CADA_MS) {
        vistas.set(disp.id, { ip, en: ahora() });
        await run(`UPDATE fic_dispositivos SET ip_vista = ?, ip_vista_en = ? WHERE id = ?`, [ip, iso(), disp.id]);
      }
      return await revisar(disp.local, ip);
    } catch (e) { console.error("[agora-ip]", e.message); return null; }
  }

  async function activar(local, si) {
    probadas.delete(local);
    return get(`UPDATE agora_locales SET ip_auto = ? WHERE local = ? RETURNING local, ip_auto`, [si === true, local]);
  }
  /** Para el panel: qué local lo tiene, desde dónde llama su tablet y qué pasó la última vez. */
  async function estado() {
    const loc = await all(`SELECT local, host, ip_auto FROM agora_locales`);
    const tab = await all(`SELECT local, ip_vista, ip_vista_en FROM fic_dispositivos WHERE revocado_en IS NULL AND ip_vista IS NOT NULL ORDER BY ip_vista_en`);
    const bus = await all(`SELECT DISTINCT ON (local) local, ip, resultado, en FROM agora_ip_busquedas ORDER BY local, id DESC`);
    return Object.fromEntries(loc.map((l) => {
      const t = tab.filter((x) => x.local === l.local).at(-1), b = bus.find((x) => x.local === l.local);
      return [l.local, { activa: !!l.ip_auto, conNombre: !ipDeHost(l.host), tablet: t ? { ip: t.ip_vista, en: t.ip_vista_en } : null,
        ultima: b ? { ip: b.ip, en: b.en, resultado: b.resultado, texto: TEXTO_RESULTADO[b.resultado] || b.resultado } : null }];
    }));
  }
  return { visto, activar, estado };
}

// Teléfonos del equipo a partir de los grupos de WhatsApp de cada local (dic 2026).
//
// PROPONE, no guarda: al teléfono de la ficha se le mandan el usuario, la contraseña y el enlace
// a las nóminas, así que un número equivocado enseñaría lo de una persona a otra. Siempre lo
// confirma alguien, de uno en uno. No se escribe a nadie y no se guarda la lista de miembros:
// en los grupos también hay gente que no es del equipo.

const palabras = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z]+/).filter((p) => p.length > 2);
export const nueve = (t) => String(t || "").replace(/\D/g, "").slice(-9);

/** 34600112233 → «600 112 233»; los de fuera, con su prefijo. */
export function telefonoLegible(t) {
  const d = String(t || "").replace(/\D/g, "").replace(/^00/, "");
  const n = /^34[6789]\d{8}$/.test(d) ? d.slice(2) : d;
  return /^[6789]\d{8}$/.test(n) ? n.replace(/(\d{3})(\d{3})(\d{3})/, "$1 $2 $3") : "+" + d;
}

/**
 * Cuánto se parecen: 2 = nombre y algún apellido; 1 = solo el nombre; 0 = nada.
 * El nombre tiene que ser el PRIMERO de la ficha: «Garcia» a secas no dice quién es.
 */
export function parecido(nombre, enWhatsapp) {
  const a = palabras(nombre), b = palabras(enWhatsapp);
  if (!a.length || !b.includes(a[0])) return 0;
  return a.slice(1).some((p) => b.includes(p)) ? 2 : 1;
}

/**
 * personas: [{id,nombre,local,telefono}] · grupos: [{nombre, locales:[…], miembros:[{telefono,nombre}]}]
 * Devuelve, por cada persona sin teléfono, la propuesta (o null) y los números posibles de su grupo.
 */
export function proponerTelefonos(personas = [], grupos = [], excluidos = []) {
  const usados = new Set([...personas.map((p) => nueve(p.telefono)), ...excluidos.map(nueve)].filter((n) => n.length === 9));
  const sin = personas.filter((p) => !nueve(p.telefono));
  const delLocal = new Map();
  for (const g of grupos) for (const l of g.locales || []) {
    const m = delLocal.get(l) || delLocal.set(l, new Map()).get(l);
    for (const x of g.miembros || []) {
      const k = nueve(x.telefono);
      if (k.length !== 9 || usados.has(k)) continue;
      if (!m.has(k) || (!m.get(k).nombre && x.nombre)) m.set(k, { telefono: String(x.telefono).replace(/\D/g, ""), nombre: x.nombre || "" });
    }
  }
  return sin.map((p) => {
    const lista = [...(delLocal.get(p.local)?.values() || [])];
    const puntos = lista.map((m) => ({ m, n: parecido(p.nombre, m.nombre) }));
    const mejor = Math.max(0, ...puntos.map((x) => x.n));
    const cand = mejor ? puntos.filter((x) => x.n === mejor) : [];
    // Dos números para una persona, o dos personas del local para un número: no se adivina.
    const unico = cand.length === 1 && !sin.some((q) => q.id !== p.id && q.local === p.local && parecido(q.nombre, cand[0].m.nombre) >= mejor);
    return { id: p.id, nombre: p.nombre, local: p.local, propuesta: unico ? cand[0].m.telefono : null, segura: unico && mejor === 2,
      opciones: puntos.sort((a, b) => b.n - a.n || (b.m.nombre ? 1 : 0) - (a.m.nombre ? 1 : 0) || a.m.nombre.localeCompare(b.m.nombre, "es"))
        .map(({ m }) => ({ telefono: m.telefono, legible: telefonoLegible(m.telefono), nombre: m.nombre })) };
  });
}

export function registrarTelefonosWhatsapp(app, { auth, personas, vinculos, grupos, nombres, listo }) {
  app.get("/api/rrhh/telefonos-whatsapp", auth, async (req, res) => {
    try {
      if (!listo()) return res.status(503).json({ ok: false, error: "WhatsApp está desconectado. Escanea el QR en Sistema → WhatsApp y vuelve a probar." });
      const [gente, enlaces] = await Promise.all([personas(req), vinculos()]);
      const { grupos: leidos, propio } = await grupos([...new Set(enlaces.map((e) => e.group_jid))]);
      const faltan = [...new Set(leidos.flatMap((g) => g.miembros.filter((m) => !m.nombre).map((m) => nueve(m.telefono))))];
      const sabidos = faltan.length ? await nombres(faltan) : new Map();
      const conLocales = leidos.map((g) => ({ ...g, locales: enlaces.filter((e) => e.group_jid === g.id).map((e) => e.local),
        miembros: g.miembros.map((m) => ({ ...m, nombre: m.nombre || sabidos.get(nueve(m.telefono)) || "" })) }));
      const data = proponerTelefonos(gente, conLocales, [propio]);
      res.json({ ok: true, data, conTelefono: gente.length - data.length,
        grupos: conLocales.map((g) => ({ nombre: g.nombre, locales: g.locales, miembros: g.miembros.length, ocultos: g.ocultos })) });
    } catch (e) {
      console.error("[rrhh] teléfonos de WhatsApp:", e.message);
      res.status(500).json({ ok: false, error: "No se han podido leer los grupos de WhatsApp. Vuelve a intentarlo en un minuto." });
    }
  });
}

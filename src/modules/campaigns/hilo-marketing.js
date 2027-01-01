// El hilo de Marketing (1 ene 2027, Uriel): COSTE → CAMPAÑA → ALTAS → VIENEN. Las personas y sus visitas salen del mismo cálculo que
// «Resultados» (recorrido.js), para que una campaña no diga una cosa aquí y otra allí. Haber venido después no es haber venido por ella.
import { analizarRecorrido, cargarActividad, cargarFuente, resolverIdentidades, dia } from "./recorrido.js";
import { enviosDisponibles, puedePromos } from "./promocion-resultados.js";

export const HILO_MARKETING_SCHEMA = `CREATE TABLE IF NOT EXISTS campana_costes (
 origen TEXT NOT NULL, ref TEXT NOT NULL, centimos INTEGER NOT NULL CHECK (centimos >= 0), nota TEXT, autor TEXT,
 actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (origen, ref))`;
const MINIMO = 5, TOPE = 40;   // por debajo de 5 personas son pruebas; y se miran las 40 más recientes
const TIPO = { campana: "Mensaje a clientes", correo: "Correo", permiso: "Mensaje a inscritos", captacion: "Captación" };

/** Una campaña, puesta en el hilo. `r` es el resumen del recorrido; en captación, las personas son las propias altas. */
export function enHilo({ origen, ref, nombre, fecha, estado = null }, r, coste) {
  const capta = origen === "captacion", centimos = coste ? Number(coste.centimos) : null, vienen = r.visitantes;
  return { origen, ref, nombre, fecha, estado, tipo: TIPO[origen], coste: centimos, nota: coste?.nota || "", enviadas: capta ? null : r.enviados, altas: capta ? r.enviados : r.altas, vienen, vuelven: r.repetidores,
    porCliente: centimos != null && vienen ? Math.round(centimos / vienen) : null };
}

/** Lo de todas juntas, contando a cada persona una sola vez. El coste por cliente, solo si se sabe lo que han costado todas. */
export function totales(lista, filas) {
  const unicas = (f) => new Set(filas.filter(f).map((p) => p.id)).size, sinCoste = lista.filter((c) => c.coste == null).length, coste = lista.reduce((s, c) => s + (c.coste || 0), 0), vienen = unicas((p) => p.visitas > 0);
  return { coste: sinCoste === lista.length ? null : coste, sinCoste, personas: unicas(() => true), altas: unicas((p) => p.capta || p.alta_periodo), vienen, porCliente: lista.length && !sinCoste && vienen ? Math.round(coste / vienen) : null };
}

export async function cargarHiloMarketing(db, usuario) {
  const fuentes = [];
  for (const e of await enviosDisponibles(db, usuario)) {
    const f = await cargarFuente(db, e.origen, e.id, usuario); if (!f) continue;
    fuentes.push({ origen: e.origen, ref: String(e.id), nombre: e.nombre, fecha: dia(e.creado_en), envios: f.envios });
  }
  if (puedePromos(usuario)) {
    // La captación de siempre y los formularios: a los dos se apunta la gente sola, con la misma clave en `leads`.
    const [caps, forms, leads] = await Promise.all([db.all("SELECT clave,nombre,creado_en FROM cap_campanas"),
      db.all("SELECT DISTINCT ON (clave) clave,titulo AS nombre,creado_en FROM fid_formularios WHERE estado<>'borrador' ORDER BY clave,version DESC"),
      db.all("SELECT COALESCE(NULLIF(campana,''),substr(fuente,6)) AS clave,nombre,telefono,correo,creado_en FROM leads WHERE NULLIF(campana,'') IS NOT NULL OR fuente LIKE 'form:%'")]);
    const claves = new Map([...forms, ...caps].map((c) => [c.clave, c])), por = new Map();
    for (const l of leads) if (claves.has(l.clave)) por.set(l.clave, [...(por.get(l.clave) || []), { ...l, estado: "enviado", enviado_en: l.creado_en }]);
    for (const [clave, envios] of por) fuentes.push({ origen: "captacion", ref: clave, nombre: claves.get(clave).nombre, fecha: envios.map((e) => dia(e.creado_en)).filter(Boolean).sort()[0] || dia(claves.get(clave).creado_en), envios });
  }
  const mails = [...new Set(fuentes.flatMap((f) => f.envios.map((e) => String(e.correo || "").trim().toLowerCase())).filter(Boolean))];
  const conMail = mails.length ? await db.all("SELECT correo,telefono FROM leads WHERE lower(trim(correo))=ANY(?)", [mails]) : [];
  const vistas = fuentes.map((f) => ({ ...f, personas: resolverIdentidades(f.envios, conMail).filter((p) => p.enviado) })).filter((f) => f.personas.length >= MINIMO)
    .sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, TOPE);
  const [{ tarjetas, eventos }, costes] = await Promise.all([cargarActividad(db, [...new Set(vistas.flatMap((f) => f.personas.map((p) => p.telefono)).filter(Boolean))]), db.all("SELECT origen,ref,centimos,nota FROM campana_costes")]);
  const coste = new Map(costes.map((c) => [`${c.origen}|${c.ref}`, c])), filas = [];
  const campanas = vistas.map((f) => {
    const a = analizarRecorrido(f.personas, tarjetas, eventos, {}); filas.push(...a.filas.map((p) => ({ id: p.id, visitas: p.visitas, alta_periodo: p.alta_periodo, capta: f.origen === "captacion" })));
    return enHilo(f, a.resumen, coste.get(`${f.origen}|${f.ref}`));
  });
  return { campanas, total: totales(campanas, filas) };
}

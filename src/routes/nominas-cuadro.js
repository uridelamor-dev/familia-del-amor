// Rutas del cuadro de Nóminas (reglas en src/modules/rrhh/nominas-cuadro.js) y de subir documentos. Sin importes: las usan
// Dirección, Silvia y Nerea. Confirmar el mes y apartar un PDF siguen siendo de Dirección.
import { cuadroNominas, DESDE } from "../modules/rrhh/nominas-cuadro.js";
import { empresasNominas } from "../modules/rrhh/nominas-lectura.js";

/** Lo que dicen el cuadrante publicado y el reloj de cada persona, mes y empresa (la del local donde trabajó). */
export function crearJornadasNominas({ dbAll }) {
  return async (hoy) => {
    const [plan, reloj, locales] = await Promise.all([
      dbAll(`SELECT a.worker_id,a.local,substr(a.dia,1,7) AS periodo,count(DISTINCT a.dia)::int AS planificados FROM hor_asignaciones a JOIN hor_semanas s ON s.id=a.semana_id
        WHERE s.estado IN ('publicado','cerrado') AND a.tipo IN ('turno','formacion') AND a.dia>=? AND a.dia<? GROUP BY 1,2,3`, [DESDE + "-01", hoy]),
      dbAll(`SELECT worker_id,local,substr(dia_negocio,1,7) AS periodo,count(*) FILTER (WHERE min_fichado>0)::int AS fichados,
        count(*) FILTER (WHERE min_validado IS NULL AND min_fichado>0)::int AS por_validar FROM fic_jornadas WHERE dia_negocio>=? AND dia_negocio<? GROUP BY 1,2,3`, [DESDE + "-01", hoy]),
      dbAll("SELECT local,empresa FROM facturas_locales WHERE NULLIF(empresa,'') IS NOT NULL")]);
    const empresa = new Map(locales.map((l) => [l.local, l.empresa])), m = new Map();
    for (const r of [...plan, ...reloj]) {
      const e = empresa.get(r.local); if (!e) continue;
      const k = `${r.worker_id}|${e}|${r.periodo}`, x = m.get(k) || { worker_id: r.worker_id, empresa: e, periodo: r.periodo, planificados: 0, fichados: 0, porValidar: 0 };
      x.planificados += r.planificados || 0; x.fichados += r.fichados || 0; x.porValidar += r.por_validar || 0; m.set(k, x);
    }
    if (!m.size) return [];
    const gente = new Map((await dbAll("SELECT id,nombre,dni FROM users WHERE id = ANY(?::int[])", [[...new Set([...m.values()].map((x) => x.worker_id))]])).map((u) => [u.id, u]));
    return [...m.values()].map((x) => ({ ...x, nombre: gente.get(x.worker_id)?.nombre || "Ficha borrada", dni: gente.get(x.worker_id)?.dni || null }));
  };
}

export function crearCuadroNominas({ archivo, reparto, fichas, jornadas, hoy }) {
  return async ({ req = null, bancos = false } = {}) => {
    const r = await archivo.listar(null), lista = await fichas(req);
    const [plan, enviadas, j] = await Promise.all([reparto.plan(lista), reparto.enviadas(), jornadas(hoy()).catch((e) => { console.error("[nominas] horario y fichajes:", e.message); return []; })]);
    return { ...cuadroNominas({ hoy: hoy(), empresas: empresasNominas, resultados: r.resultados, pendientes: r.pendientes, reparto: { nuevos: plan.nuevos, enviadas }, jornadas: j, bancos }),
      pendientes: r.pendientes.map((p) => ({ id: String(p.id), tipo: p.tipo, confirmar: p.admitePeriodo, partes: p.partes, detalle: p.detalle, creadoEn: p.creadoEn, canal: p.canal })), sinFicha: plan.sinFicha };
  };
}

export function registrarCuadroNominas(app, { protegido, subida, cuadro, archivo, avisar }) {
  app.get("/api/rrhh/nominas/cuadro", ...protegido(false, async (req, res) => {
    const nombres = req.permisoNominas !== "administracion", d = await cuadro({ req, bancos: req.permisoNominas !== "visto_bueno" });
    // Silvia ve cómo va cada empresa, no quién: los nombres son cosa de Dirección y RR. HH.
    if (!nombres) { d.sinFicha = d.sinFicha.map((x) => ({ motivo: x.motivo })); for (const m of d.meses) for (const c of m.empresas) if (c.hilo) for (const k of ["sinNomina", "sinDni", "sinFichar"]) if (c.hilo[k]) c.hilo[k] = c.hilo[k].map(() => null); }
    res.json({ ok: true, data: { ...d, nombres, apartados: req.permisoNominas === "direccion" ? await archivo.apartados() : [] } });
  }, true));
  app.post("/api/rrhh/nominas/subir", ...subida, ...protegido(false, async (req, res) => {
    const ficheros = req.files || [];
    if (!ficheros.length) return res.status(400).json({ ok: false, error: "Elige al menos un PDF." });
    const r = await archivo.agregar(ficheros.map((f) => ({ nombre: f.originalname, pdf: f.buffer })), { actor: req.actorNominas, canal: "manual" });
    if (r.nuevos.length) avisar(req.actorNominas);
    res.json({ ok: true, archivos: r.porArchivo.map((x, i) => ({ nombre: Buffer.from(ficheros[i].originalname, "latin1").toString("utf8"), ...x })) });
  }, true));
  const accion = (ruta, hacer) => app.post(ruta, ...protegido(true, async (req, res) => { res.json({ ok: true, ...(await hacer(req)) }); }));
  accion("/api/rrhh/nominas/apartar", async (req) => { await archivo.apartar(req.body?.id, req.actorNominas, req.body?.devolver !== true); });
  accion("/api/rrhh/nominas/releer", (req) => archivo.releer(req.actorNominas, { todos: true }));
}

// Contabilidad → Productos → «Precios». Las cuentas, en src/modules/facturas/precios-compra.js.
import { mirarPrecios } from "../modules/facturas/precios-compra.js";
import { PRECIO_NETO_SQL, IMPORTE_NETO_SQL, ES_MERCANCIA_SQL } from "../modules/facturas/catalogo-precios.js";

export const PRECIOS_COMPRA_SCHEMA = `
CREATE TABLE IF NOT EXISTS compras_precios_vistos (clave TEXT PRIMARY KEY, proveedor TEXT NOT NULL, precio NUMERIC, autor TEXT, en TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS compras_mismo_producto (a TEXT NOT NULL, b TEXT NOT NULL, igual BOOLEAN, autor TEXT, en TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (a, b));`;

const MESES = 210; // días hacia atrás que se leen: tres meses de ahora y otros tres o cuatro de «antes»
export async function cargarPrecios(all, { hoy, cuenta = "true" }) {
  const desde = new Date(Date.parse(hoy + "T12:00:00Z") - MESES * 86400000).toISOString().slice(0, 10);
  const [lineas, umbrales, vistos, parejas] = [
    await all(`SELECT l.id AS linea_id,f.id AS factura_id,f.fecha,f.proveedor,f.local,l.unidad,COALESCE(l.dudosa,false) AS dudosa,l.cantidad::float AS cantidad,l.importe::float AS importe,
      l.precio_unitario::float AS precio_leido,(${PRECIO_NETO_SQL})::float AS precio,COALESCE('p:'||a.producto_id::text,l.clave) AS clave,COALESCE(p.nombre,l.descripcion) AS nombre
      FROM factura_lineas l JOIN facturas f ON f.id=l.factura_id LEFT JOIN producto_alias a ON a.clave=l.clave LEFT JOIN productos_canonicos p ON p.id=a.producto_id
      WHERE f.fecha>=$1 AND f.fecha<=$2 AND COALESCE(l.clave,'')<>'' AND ${ES_MERCANCIA_SQL} AND NOT COALESCE(a.descartado,false) AND ${cuenta}`, [desde, hoy]),
    await all("SELECT clave,margen::float AS margen FROM facturas_umbral_producto"),
    await all("SELECT clave,precio::float AS precio FROM compras_precios_vistos WHERE precio IS NOT NULL"),
    await all("SELECT a,b,igual FROM compras_mismo_producto"),
  ];
  return mirarPrecios(lineas, { hoy, parejas, umbrales: new Map(umbrales.map((u) => [u.clave, u.margen])), vistos: new Map(vistos.map((v) => [v.clave, v.precio])) });
}

/** La campana pregunta cada minuto y por persona; los precios cambian cuando entra una factura. Con media hora basta. */
export function crearPreciosCompra({ dbAll, hoy, cuenta }) {
  const all = (s, p = []) => dbAll(s, p);
  let guardado = null;
  return {
    ver: () => cargarPrecios(all, { hoy: hoy(), cuenta }),
    olvidar: () => { guardado = null; },
    async avisos() {
      const dia = hoy();
      if (!guardado || guardado.dia !== dia || Date.now() - guardado.ts > 30 * 60000) {
        const p = cargarPrecios(all, { hoy: dia, cuenta }); guardado = { dia, ts: Date.now(), p }; p.catch(() => { guardado = null; });
      }
      return (await guardado.p).subidas.map((s) => ({ id: `precios:${s.proveedor}`, extra: s.alMes, sev: s.alMes >= 50 ? "imp" : "info",
        titulo: `${s.proveedor}: ${s.productos.length === 1 ? "ha subido un producto" : `ha subido ${s.productos.length} productos`}`, detalle: s.alMes >= 1 ? `Unos ${Math.round(s.alMes)} € más al mes` : "", desde: s.desde }));
    },
  };
}

export function registrarPreciosCompra(app, { auth, precios, dbRun, dbAll }) {
  const ruta = (hacer) => async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { const r = await hacer(req); if (r?.error) return res.status(400).json({ ok: false, error: r.error }); res.json({ ok: true, ...r }); }
    catch (e) { console.error("[precios-compra]", e.message); res.status(500).json({ ok: false, error: "No se han podido mirar los precios. Prueba otra vez." }); }
  };
  const quien = (req) => req.user?.username || null;
  app.get("/api/facturas/precios", auth, ruta(async () => {
    const r = await precios.ver();
    const hablados = await dbAll("SELECT proveedor,count(*)::int AS n FROM compras_precios_vistos WHERE precio IS NOT NULL AND en>now()-interval '90 days' GROUP BY proveedor ORDER BY max(en) DESC");
    return { ...r, dudas: r.dudas.slice(0, 6), quedan: r.dudas.length, hablados };
  }));
  // «Ya lo he visto»: se guarda el precio que se ha dado por bueno. Si vuelve a subir, vuelve a salir. Los precios los pone el servidor.
  app.post("/api/facturas/precios/visto", auth, ruta(async (req) => {
    const proveedor = String(req.body?.proveedor || "").slice(0, 200);
    if (!proveedor) return { error: "Falta el proveedor." };
    if (req.body?.deshacer) await dbRun("UPDATE compras_precios_vistos SET precio=NULL,autor=?,en=now() WHERE proveedor=?", [quien(req), proveedor]);
    else for (const p of (await precios.ver()).subidas.find((s) => s.proveedor === proveedor)?.productos || [])
      await dbRun(`INSERT INTO compras_precios_vistos(clave,proveedor,precio,autor) VALUES(?,?,?,?)
        ON CONFLICT(clave) DO UPDATE SET precio=excluded.precio,autor=excluded.autor,en=now()`, [p.id, proveedor, p.ahora, quien(req)]);
    precios.olvidar();
  }));
  // «¿Es lo mismo?» Solo sirve para comparar precios: no une productos ni cambia ningún gasto. igual = null deshace la respuesta.
  app.post("/api/facturas/precios/igual", auth, ruta(async (req) => {
    const { a, b, igual } = req.body || {};
    if (![a, b].every((x) => typeof x === "string" && x && x.length <= 300) || a === b || ![true, false, null].includes(igual)) return { error: "Falta decir si es lo mismo." };
    const [x, y] = [a, b].sort();
    await dbRun(`INSERT INTO compras_mismo_producto(a,b,igual,autor) VALUES(?,?,?,?) ON CONFLICT(a,b) DO UPDATE SET igual=excluded.igual,autor=excluded.autor,en=now()`, [x, y, igual, quien(req)]);
    precios.olvidar();
  }));
}

// Compras → «De un vistazo». Solo lee. Las reglas, en src/modules/facturas/hilo-compras.js.
import { hiloCompras, DESDE } from "../modules/facturas/hilo-compras.js";
import { pedidoPrueba } from "../modules/inventario/pedido-operativa.js";
import { ALBARAN_VINCULADO_SQL } from "../modules/facturas/fecha-listado.js";

/** `cuenta`: la condición de siempre (sin dudas ni repetidos). Viva la Pepa va aparte, como en el resto de Compras. Se lee desde un mes antes para saber quién entrega con albarán. */
export async function cargarHiloCompras(all, { hoy, locales = [], cuenta = "true", enRevision = "false" }) {
  const [documentos, duenos, pedidos, recuentos, bancos, recepciones] = await Promise.all([
    all(`SELECT id,local,empresa,COALESCE(tipo,'factura') AS tipo,fecha,proveedor,nif,total::float AS total,pagado,vencimiento,conciliado_con,sin_albaran_por,factura_mensual_id,
      (tipo='albaran' AND ${ALBARAN_VINCULADO_SQL}) AS vinculado FROM facturas
      WHERE fecha>=? AND COALESCE(tipo,'factura') IN ('factura','ticket','albaran') AND (tipo='albaran' OR (factura_mensual_id IS NULL AND NOT COALESCE(ticket_mensual_pendiente,FALSE))) AND local<>'empresa:viva-la-pepa' AND ${cuenta}`, ["2026-09-01"]),
    all("SELECT local,empresa FROM facturas_locales WHERE NULLIF(empresa,'') IS NOT NULL ORDER BY local"),
    all("SELECT p.id,p.local,p.estado,p.observaciones,p.creado_en,p.entrega_deseada,v.nombre AS proveedor FROM inv_pedidos p JOIN inv_proveedores v ON v.id=p.proveedor_id WHERE p.creado_en>=?", [DESDE + "-01"]),
    all("SELECT local,to_char(cerrado_en AT TIME ZONE 'Europe/Madrid','YYYY-MM-DD') AS dia FROM inv_recuentos WHERE estado='cerrado' AND cerrado_en IS NOT NULL"),
    // Hasta qué día sabemos lo que ha pasado en el banco: el último día de la cuenta que va más atrasada.
    all("SELECT empresa,min(hasta)::text AS hasta FROM (SELECT c.empresa,c.id,max(m.fecha) AS hasta FROM banco_cuentas c JOIN banco_movimientos m ON m.cuenta_id=c.id AND NOT m.anulado GROUP BY 1,2) x GROUP BY 1"),
    all(`SELECT local,resultado->'datos'->>'tipo' AS tipo,resultado->'datos'->>'proveedor' AS proveedor,resultado->'datos'->>'nif_proveedor' AS nif,resultado->'datos'->>'fecha' AS fecha FROM facturas_recepciones WHERE ${enRevision}`)]);
  const extractos = Object.fromEntries(bancos.map((b) => [b.empresa, b.hasta]));
  return hiloCompras({ hoy, documentos, locales: duenos, ver: locales, pedidos: pedidos.map((p) => ({ ...p, prueba: pedidoPrueba(p) })), recuentos, extractos, recepciones });
}

export function registrarHiloCompras(app, { auth, dbAll, hoy, ambito, cuenta, enRevision }) {
  app.get("/api/facturas/hilo", auth, async (req, res) => {
    res.set("Cache-Control", "no-store");
    try { res.json({ ok: true, data: await cargarHiloCompras(dbAll, { hoy: hoy(), locales: ambito(req), cuenta, enRevision }) }); }
    catch (e) { console.error("[hilo-compras]", e.message); res.status(500).json({ ok: false, error: "No se ha podido mirar cómo van las compras. Prueba otra vez." }); }
  });
}

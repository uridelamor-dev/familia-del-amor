// Recibos que cobran varias facturas y descuentan abonos (Transgourmet lo hace casi cada semana).
// PURO. Solo se propone si hay UNA combinación exacta al céntimo; lo demás se cuenta, no se adivina.
import { diasHabilesEntre, pagoSinJustificar, proveedorEnConcepto } from "./importacion.js";

const cent = (f) => Math.round(Number(f.total) * 100);
const sirve = (m, f) => f.empresa === m.empresa && f.tipo === "factura" && cent(f) && !f.reservada
  && !["duda", "duplicado"].includes(f.dup_estado) && !(f.dup_de && !["distinta", "informativa"].includes(f.dup_estado))
  && f.pago_origen !== "banco" && f.pago_medio !== "efectivo" && !Number(f.pagado) && pagoSinJustificar(f)
  && f.fecha <= m.fecha && proveedorEnConcepto(m, f);

/** Vencen el mismo día (el hábil del cargo o hasta tres antes); los abonos, entre ese día y el cargo. */
function dias(m, facturas) {
  const suyas = facturas.filter((f) => sirve(m, f) && /^\d{4}-\d{2}-\d{2}$/.test(f.vencimiento || ""));
  const cercanos = [...new Set(suyas.filter((f) => cent(f) > 0 && diasHabilesEntre(f.vencimiento, m.fecha) <= 3).map((f) => f.vencimiento))].sort().reverse();
  return cercanos.map((dia) => ({ dia, cargos: suyas.filter((f) => cent(f) > 0 && f.vencimiento === dia),
    abonos: suyas.filter((f) => cent(f) < 0 && f.vencimiento >= dia && f.vencimiento <= m.fecha) }));
}

/** La única combinación de facturas y abonos que da el importe exacto, o null. */
export function reciboConAbonos(m, facturas) {
  const objetivo = -Number(m.importe), halladas = new Map();
  if (!(objetivo > 0)) return null;
  for (const { cargos, abonos } of dias(m, facturas)) {
    const fs = [...cargos, ...abonos];
    if (!abonos.length || fs.length > 14) continue;
    for (let bits = 1; bits < 1 << fs.length; bits++) {
      const g = fs.filter((_, i) => bits >> i & 1);
      if (g.length > 1 && g.some((f) => cent(f) < 0) && g.reduce((s, f) => s + cent(f), 0) === objetivo)
        halladas.set(g.map((f) => Number(f.id)).sort((a, b) => a - b).join(","), g);
      if (halladas.size > 1) return null;
    }
  }
  if (halladas.size !== 1) return null;
  const [[k, g]] = [...halladas];
  if (m.gruposDescartados?.has(k)) return null;
  return { ids: k.split(",").map(Number), proveedor: g[0].proveedor, importe: objetivo / 100, diferencia: 0, rango: 4,
    conAbonos: true, motivo: "Facturas menos abonos" };
}

/** Lo que tenemos de ese recibo y lo que faltaría para llegar al importe. null si no hay base para decirlo. */
export function faltaEnRecibo(m, facturas) {
  const [ultimo] = dias(m, facturas);
  if (!ultimo || diasHabilesEntre(ultimo.dia, m.fecha) > 1 || ultimo.abonos.length) return null;
  const tenemos = ultimo.cargos.reduce((s, f) => s + cent(f), 0), falta = -Number(m.importe) - tenemos;
  return falta > 0 ? { facturas: ultimo.cargos.length, tenemos, falta } : null;
}

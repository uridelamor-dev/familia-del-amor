// LOS PUNTOS DE UNA RESERVA UNIDA A SU MESA. No es otro programa: se construye la misma factura que
// habría mandado la caja —con el carné del cliente puesto— y pasa por el mismo motor, así que valen
// las mismas reglas, los mismos interruptores y el mismo candado contra repetidos.
//
// Nunca descuentos ni premios: esos los aplica Ágora en caja, y aquí la cuenta ya está cobrada.
import { extraerFactura, procesarFactura, estadoIntegracion, carnetUtilizable, FacturaRechazada, MiembroDesconocido } from "./agora.js";
import { horaAgora } from "../reservas/mesas.js";

export function crearPuntosReserva({ dbGet, dbAll, dbRun, transaccion, hash, normalizar, idemV, interruptores, promociones, regla, matchTel, cifrar, ahoraIso, alAcabar = () => {} }) {
  /** → 'dados' · 'en_caja' · 'sin_tarjeta' · 'sin_fidelizacion' · 'revisar'. Un fallo técnico LANZA: se reintenta. */
  return async function darPuntos({ local, telefono, factura, cobrada }) {
    const ahora = ahoraIso();
    if (String(telefono || "").replace(/\D/g, "").length < 9) return "sin_tarjeta";
    const carnes = (await dbAll(`SELECT * FROM pro_qr WHERE clase = 'carnet' AND anulado_en IS NULL AND ${matchTel("telefono")}`, [telefono]))
      .filter((q) => carnetUtilizable(q, { ahora }).ok);
    if (!carnes.length) return "sin_tarjeta";
    if (carnes.length > 1) return "revisar";
    // La tarjeta suma desde el día en que se la hace: nada de puntos hacia atrás.
    if (cobrada && horaAgora(carnes[0].creado_en) > cobrada) return "sin_tarjeta";

    const integracion = await dbGet(`SELECT * FROM fid_integraciones WHERE local = ? AND revocado_en IS NULL`, [local]);
    if (!estadoIntegracion(integracion, { ahora }).ok || !integracion.workplace_confirmado_en) return "sin_fidelizacion";
    const items = factura?.InvoiceItems;
    if (!Array.isArray(items) || items.length !== 1) return "revisar";
    const ya = await dbGet(`SELECT id FROM fid_facturas WHERE local = ? AND serie = ? AND numero = ? LIMIT 1`, [local, String(factura.Serie ?? ""), String(factura.Number ?? "")]);
    if (ya) return "en_caja";

    const json = { ...factura, InvoiceItems: [{ ...items[0], LoyaltyProgram: { MemberId: carnes[0].token } }] };
    const extracto = extraerFactura(json, hash, { local });
    if (extracto.claveDebil || extracto.devolucion || extracto.miembros.length !== 1) return "revisar";
    const programa = { regla: await regla(local, ahora), interruptores: await interruptores(), promociones: await promociones(), hash, json, idemV };
    const cuerpo = JSON.stringify(json);
    let r;
    try {
      r = await transaccion((x) => procesarFactura(x, { programa, extracto, integracion, ahora, cuerpoBytes: Buffer.byteLength(cuerpo),
        cuerpoEnc: cifrar(cuerpo), version: "reserva", hashMember: (t) => hash(t).slice(0, 16), normalizar }));
    } catch (e) {
      if (e instanceof FacturaRechazada || e instanceof MiembroDesconocido) return "revisar";
      throw e;
    }
    if (r.repetida) return "en_caja";
    if (r.puntos?.accion === "revisar") await dbRun(`INSERT INTO fid_revisiones (factura_id, local, motivo, detalle, creado_en) VALUES (?,?,?,?,?) ON CONFLICT (factura_id, motivo) DO NOTHING`,
      [r.facturaId, local, r.puntos.motivo, null, ahora]).catch(() => {});
    alAcabar(carnes[0].id, r.facturaId, local);
    return "dados";
  };
}

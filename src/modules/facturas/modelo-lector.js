// Con qué IA se leen los papeles de Compras (1 ene 2027, Uriel: «¿no hay una opción más económica?»).
// «nuevo»: las dos lecturas normales con Haiku 5.5 (diez veces más barato que el 4.5 y ve las fotos con el triple de detalle) y,
// solo si no coinciden, la tercera con Sonnet 5.6. VIENE APAGADO: se enciende después de mirar el ensayo (src/routes/ensayo-lector.js).
export const CLAVE_LECTOR = "facturas_lector";
const CLASICO = "claude-haiku-4-5-20251001";
export const LECTORES = {
  clasico: { normal: CLASICO, dificil: CLASICO },
  nuevo: { normal: "claude-haiku-5-5", dificil: "claude-sonnet-5-6" },
};
// Euros no: dólares por millón de piezas de texto (entrada, salida). Solo para decir en el ensayo cuánto ha costado.
const PRECIOS = { [CLASICO]: [1, 5], "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5-6": [2, 10] };

export const modeloPermitido = (m) => Object.hasOwn(PRECIOS, String(m || "")) ? m : null;
export const costeLectura = (modelo, uso) => {
  const p = PRECIOS[modelo];
  return p && uso ? (Number(uso.input_tokens || 0) * p[0] + Number(uso.output_tokens || 0) * p[1]) / 1e6 : null;
};
/** Los modelos nuevos piensan antes de contestar y eso gasta del mismo cupo: se les deja más sitio para no cortar una factura larga. */
export const cupoRespuesta = (modelo) => modelo === CLASICO ? 16000 : 32000;

/** Si la base no contesta, se lee como siempre: nunca se deja de leer un papel por esto. */
export async function lectorActivo(all) {
  try {
    const [f] = await all("SELECT value FROM config WHERE key=?", [CLAVE_LECTOR]);
    return f?.value === "nuevo" ? "nuevo" : "clasico";
  } catch { return "clasico"; }
}

const limpio = (v) => String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^ES(?=[A-Z]?\d{7,8}[A-Z0-9]$)/, "");
const cents = (v) => v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100);
/** En qué se equivoca una lectura frente a la compra que ya confirmó una persona. */
export function fallosLectura(leido, bueno) {
  const x = [];
  if (limpio(leido.tipo) !== limpio(bueno.tipo)) x.push("tipo");
  if (limpio(bueno.nif) && limpio(leido.nif_proveedor) !== limpio(bueno.nif)) x.push("proveedor");
  if (limpio(leido.numero_factura) !== limpio(bueno.numero_factura)) x.push("numero");
  if (String(leido.fecha || "").slice(0, 10) !== String(bueno.fecha || "").slice(0, 10)) x.push("fecha");
  for (const [k, campo] of [["base", "base_imponible"], ["iva", "cuota_iva"], ["total", "total"]])
    if (Math.abs((cents(leido[campo]) ?? 0) - (cents(bueno[campo]) ?? 0)) > (k === "total" ? 0 : 2)) x.push(k);
  return x;
}

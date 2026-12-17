// Recordatorio mensual a Nerea (RR. HH.) de los documentos de nóminas que faltan.
// El día 1 a las 10:00 mira el mes anterior y, si falta algo, se lo dice por WhatsApp; el día 5
// vuelve a mirar y solo escribe si sigue faltando. Si no falta nada, no se manda nada.
// Módulo puro: recibe lo que hay en el archivo de nóminas y devuelve qué falta y el texto.

export const CORREO_FACTURAS = "facturas@la-tapeta.com";
export const HORA_RECORDATORIO = "10:00";
export const ENVIOS = { "01": "dia1", "05": "dia5" };

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const nombreMes = (p) => MESES[Number(String(p).slice(5, 7)) - 1] + " de " + String(p).slice(0, 4);

export function mesAnterior(periodoOFecha, n = 1) {
  let [y, m] = String(periodoOFecha).slice(0, 7).split("-").map(Number);
  m -= n;
  while (m < 1) { m += 12; y--; }
  return `${y}-${String(m).padStart(2, "0")}`;
}

// Qué envío toca a esta hora de Madrid: null, "dia1" o "dia5".
export function envioQueToca({ fecha, hora }) {
  const e = ENVIOS[String(fecha).slice(8, 10)];
  return e && String(hora).slice(0, 5) >= HORA_RECORDATORIO ? e : null;
}

/**
 * @param resultados  los grupos empresa/mes del archivo ({empresa, periodo, recibos[], resumen, avisos[]})
 * @param periodo     el mes que se quiere cerrar (AAAA-MM)
 * @returns Array<{empresa, falta: string[]}>
 * Se esperan las empresas que tuvieron nóminas en alguno de los dos meses anteriores.
 */
export function documentosQueFaltan(resultados = [], periodo) {
  const antes = new Set([mesAnterior(periodo, 1), mesAnterior(periodo, 2)]);
  const esperadas = [...new Set(resultados.filter((g) => antes.has(g.periodo) && (g.recibos?.length || g.trabajadores)).map((g) => g.empresa))];
  const out = [];
  for (const empresa of esperadas.sort((a, b) => a.localeCompare(b, "es"))) {
    const g = resultados.find((x) => x.empresa === empresa && x.periodo === periodo);
    const falta = [];
    if (!g || !(g.recibos?.length)) falta.push(`las nóminas (recibos) de ${nombreMes(periodo)}`);
    else {
      // En el archivo `resumen` es la lista de páginas de resumen; en el panel, un sí/no.
      if (!(Array.isArray(g.resumen) ? g.resumen.length : g.resumen)) falta.push("el resumen de costes por centro de trabajo");
      for (const a of g.avisos || []) {
        const m = String(a).match(/^Falta recibo de liquidación de vacaciones · (.+)$/);
        if (m) falta.push(`el recibo de la liquidación de vacaciones (${m[1]})`);
      }
    }
    if (falta.length) out.push({ empresa, falta });
  }
  return out;
}

export function textoRecordatorio(faltas, periodo, { segundo = false } = {}) {
  const lineas = [
    segundo ? `Hola Nerea 👋 Recordatorio: para cerrar las nóminas de ${nombreMes(periodo)} todavía faltan estos documentos:`
            : `Hola Nerea 👋 Para cerrar las nóminas de ${nombreMes(periodo)} faltan estos documentos:`,
    "",
    ...faltas.flatMap((f) => f.falta.map((x) => `• ${f.empresa}: ${x}.`)),
    "",
    `Puedes subirlos al panel (RR. HH. → Nóminas → Subir documentos) o reenviarlos a ${CORREO_FACTURAS}.`,
    "",
    `💡 Si en tu correo creas un filtro que reenvíe automáticamente a ${CORREO_FACTURAS} todo lo que te mande la gestoría, ya no tendrás que hacerlo a mano. Al crearlo, Gmail manda un código de confirmación a ${CORREO_FACTURAS}: pídeselo a Uriel y te lo pasa.`,
  ];
  return lineas.join("\n");
}

// Lo que se le manda a Uriel a la vez: que ya se ha avisado a Nerea y, entre paréntesis, lo que
// falta, en dos líneas como mucho.
const CORTO = [[/^las nóminas \(recibos\).*/, "nóminas"], [/^el resumen de costes.*/, "resumen por centro"], [/^el recibo de la liquidación de vacaciones \((.+)\)$/, "liquidación de vacaciones $1"]];
export function textoConfirmacion(faltas, periodo, { segundo = false } = {}) {
  const partes = faltas.map((f) => `${f.empresa}: ${f.falta.map((x) => CORTO.reduce((t, [re, r]) => t.replace(re, r), x)).join(", ")}`);
  let detalle = partes.join("; ");
  if (detalle.length > 170) detalle = detalle.slice(0, 167).replace(/[;,]?\s*\S*$/, "") + "…";
  return `✅ ${segundo ? "Segundo aviso" : "Aviso"} de nóminas de ${nombreMes(periodo)} enviado a Nerea (falta ${detalle}).`;
}

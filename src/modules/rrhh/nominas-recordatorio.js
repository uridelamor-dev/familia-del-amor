// Recordatorio mensual a Nerea (RR. HH.) de los documentos de nóminas que faltan.
// El día 1 a las 10:00 mira qué falta y se lo dice por WhatsApp; el día 5 vuelve a mirar y solo escribe si sigue faltando.
// Si no falta nada, no se manda nada. Si cae en lunes, basta con el de los lunes: lleva al mismo enlace.
// Módulo puro. Qué falta lo dice `documentosPorPedir` (nominas-cuadro.js).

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

// Lo que recibe Nerea (1 ene 2027, Uriel): corto y con el MISMO enlace de los lunes; allí lo sube. No alargarlo.
export function textoDocumentos(nombre, n, { segundo = false, base = "https://familiadelamor.org" } = {}) {
  return `${nombre}, ${n === 1 ? `${segundo ? "todavía falta" : "falta"} 1 documento` : `${segundo ? "todavía faltan" : "faltan"} ${n} documentos`} de las nóminas:\n${base}/pendientes/`;
}

// Lo que se le manda a Uriel a la vez: que ya se ha avisado a Nerea y, entre paréntesis, lo que falta, en dos líneas como mucho.
const CORTO = { nominas: "nóminas", resumen: "resumen por centro", vacaciones: "liquidación de vacaciones" };
export function textoConfirmacion(docs, { segundo = false } = {}) {
  let detalle = docs.map((d) => `${d.empresa}: ${CORTO[d.tipo]} de ${nombreMes(d.periodo).split(" ")[0]}`).join("; ");
  if (detalle.length > 170) detalle = detalle.slice(0, 167).replace(/[;,]?\s*\S*$/, "") + "…";
  return `✅ ${segundo ? "Segundo aviso" : "Aviso"} de nóminas enviado a Nerea (falta ${detalle}).`;
}

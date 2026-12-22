// Festivos en Horarios. PURO.
//
// Decisión de Uriel (dic 2026): en los LOCALES los festivos NO tocan la bolsa de horas. Solo se
// ENSEÑAN en el cuadrante, en rojo, para que quien hace los horarios prevea si habrá más o menos
// faena. En la OFICINA, los generales son descanso pagado: rebajan lo que toca por contrato y no
// gastan vacaciones (ver bolsa-semanal.js y vacaciones.js). Los locales de la oficina, más adelante.
//
// Un festivo es general (municipio '' = toda Cataluña) o local de un municipio. El municipio de
// un local es lo que va detrás del guion: «La Tapeta - Lloret» → «Lloret».

// Calendario oficial de Cataluña 2027: Ordre EMT/52/2026, de 25 de març (DOGC 1/4/2026).
// Los locales de cada municipio los publica la Generalitat aparte; a 20/12/2026 solo estaban
// los de Girona. El resto se añaden desde Horarios → Ajustes cuando salgan.
export const FESTIVOS_BASE = [
  // Lo que quedaba de 2026 al estrenarlo: Ordre EMT/66/2025, de 30 d'abril.
  ["2026-12-25", "Navidad", ""],
  ["2026-12-26", "Sant Esteve", ""],
  ["2027-01-01", "Año Nuevo", ""],
  ["2027-01-06", "Reyes", ""],
  ["2027-03-26", "Viernes Santo", ""],
  ["2027-03-29", "Lunes de Pascua", ""],
  ["2027-05-01", "Fiesta del Trabajo", ""],
  ["2027-06-24", "Sant Joan", ""],
  ["2027-09-11", "Diada", ""],
  ["2027-10-12", "Fiesta Nacional", ""],
  ["2027-11-01", "Todos los Santos", ""],
  ["2027-12-06", "Constitución", ""],
  ["2027-12-08", "Inmaculada", ""],
  ["2027-12-25", "Navidad", ""],
  ["2027-07-26", "Fiesta local", "Girona"],
  ["2027-10-29", "Sant Narcís", "Girona"],
];

export const municipioDeLocal = (local) => {
  const partes = String(local || "").split(" - ");
  return partes.length > 1 ? partes[partes.length - 1].trim() : "";
};

/** Los festivos de estos días para este municipio: los generales y los suyos. */
export function festivosEnDias(filas, municipio, dias) {
  const enDias = new Set(dias || []);
  return (filas || [])
    .filter((f) => enDias.has(f.dia) && (!f.municipio || f.municipio === municipio))
    .map((f) => ({ dia: f.dia, nombre: f.nombre, local: !!f.municipio }));
}

/** Validación al añadir uno. Devuelve el mensaje de error o null. */
export function motivoNoFestivo({ dia, nombre }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dia || "")) || Number.isNaN(Date.parse(dia + "T12:00:00Z"))) return "Elige la fecha del festivo.";
  if (!String(nombre || "").trim()) return "Pon el nombre del festivo (por ejemplo, Festa Major).";
  if (String(nombre).length > 60) return "El nombre es demasiado largo.";
  return null;
}

// Quién es plantilla (dic 2026).
//
// Antes, «es plantilla» se decidía solo por el rol: trabajador o encargado. Pero el rol también
// es el permiso del panel, y la gente de oficina (marketing, contabilidad, RR. HH., Dirección)
// trabaja con contrato, vacaciones y fichaje igual que la de sala. Para que tuvieran las dos
// cosas se les hacían DOS fichas: una con el permiso y otra de trabajadora. Uriel quiere una
// sola ficha por persona.
//
// La regla: es plantilla quien tiene rol de trabajador o encargado, O quien tiene contrato.
// El contrato es lo que dice que alguien trabaja aquí; el rol solo dice qué ve en el panel.
// Las cuentas genéricas de gestión (sin contrato) siguen fuera, como antes.

export const ROLES_PLANTILLA = ["trabajador", "encargado"];

/**
 * El filtro en SQL. `tabla` es como se llama a `users` en la consulta: "users" si va sin alias,
 * o el alias ("u"). Hay que cualificar el id: dentro del EXISTS un `id` suelto sería el del
 * contrato, no el de la persona.
 */
export function plantillaSQL(tabla = "users") {
  if (!/^[a-z_][a-z0-9_]*$/i.test(tabla)) throw new Error("tabla no válida");
  return `(${tabla}.rol IN ('trabajador','encargado') OR EXISTS (SELECT 1 FROM hor_contratos pc WHERE pc.worker_id = ${tabla}.id))`;
}

/** Lo mismo en JS, para una ficha ya leída. */
export function esPlantilla(rol, tieneContrato) {
  return ROLES_PLANTILLA.includes(rol) || !!tieneContrato;
}

// Enlace entre la ficha de Equipo (users.dni) y las nóminas (el NIF que trae cada recibo).
//
// La llave es el DNI y nada más: dos personas pueden llamarse igual, y el DNI de la ficha es el
// mismo que la gestoría pone en el recibo. El nombre solo sirve para PROPONER el enlace cuando a la
// ficha le falta el DNI; el enlace no existe hasta que alguien confirma y se guarda el DNI en la
// ficha. Nunca se enlaza solo por el nombre.
//
// Módulo puro: recibe las fichas y las personas de las nóminas y devuelve el emparejamiento.

const PARTICULAS = new Set(["de", "del", "la", "las", "los", "y", "i", "da", "dos", "van", "von"]);

export function normalizarDni(valor) {
  return String(valor ?? "").toUpperCase().replace(/[\s.\-_/]/g, "");
}

export function dniValido(valor) {
  return /^[0-9XYZ]\d{7}[A-Z]$/.test(normalizarDni(valor));
}

export function tokensNombre(nombre) {
  return String(nombre ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-zñç]+/g, " ")
    .split(" ").filter((t) => t.length > 1 && !PARTICULAS.has(t));
}

// Dos nombres son «la misma persona» para PROPONER el enlace si comparten al menos dos palabras y
// todas las palabras del más corto están en el más largo. Así «Ana García» propone a «GARCIA LOPEZ,
// ANA», pero «Ana» sola no propone a nadie (hay demasiadas Anas) y «Ana Pérez» no casa con
// «Ana García».
export function mismoNombre(a, b) {
  const ta = new Set(tokensNombre(a)), tb = new Set(tokensNombre(b));
  const [corto, largo] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  if (corto.size < 2) return false;
  for (const t of corto) if (!largo.has(t)) return false;
  return true;
}

/**
 * @param {Array<{id, nombre, dni}>} trabajadores  fichas de Equipo
 * @param {Array<{nif, nombre, ...}>} personas      una por NIF, sacadas de los recibos
 * @returns {{ trabajadores: Array, sinFicha: Array }}
 *   estado de cada ficha:
 *   - enlazada:    su DNI aparece en las nóminas.
 *   - sugerencia:  sin DNI (o con uno que no sale en nóminas) y un único recibo con su nombre.
 *   - dudosa:      varios recibos podrían ser suyos; hay que elegir.
 *   - sin_nomina:  no hay ningún recibo que se le parezca.
 *   `dniDistinto` marca la sugerencia cuando la ficha YA tiene un DNI y el del recibo es otro:
 *   uno de los dos está mal y no se arregla solo.
 */
export function emparejarNominas(trabajadores = [], personas = []) {
  const porNif = new Map();
  for (const p of personas) {
    const nif = normalizarDni(p.nif);
    if (nif && !porNif.has(nif)) porNif.set(nif, { ...p, nif });
  }
  const enlazados = new Set();
  const salida = trabajadores.map((w) => {
    const dni = normalizarDni(w.dni);
    if (dni && porNif.has(dni)) { enlazados.add(dni); return { id: w.id, estado: "enlazada", nif: dni }; }
    return { id: w.id, dni: dni || null, pendiente: true };
  });
  // Las sugerencias solo miran recibos que no estén ya enlazados por DNI con otra ficha.
  const libres = [...porNif.values()].filter((p) => !enlazados.has(p.nif));
  const propuestas = new Map();   // nif -> ids de fichas que lo proponen
  for (const s of salida.filter((s) => s.pendiente)) {
    const w = trabajadores.find((x) => x.id === s.id);
    s.candidatos = libres.filter((p) => mismoNombre(w.nombre, p.nombre));
    for (const c of s.candidatos) propuestas.set(c.nif, [...(propuestas.get(c.nif) || []), s.id]);
  }
  for (const s of salida.filter((s) => s.pendiente)) {
    delete s.pendiente;
    const cand = s.candidatos; delete s.candidatos;
    // Un recibo que encaja con dos fichas no se le propone a ninguna como seguro.
    const unico = cand.length === 1 && propuestas.get(cand[0].nif).length === 1;
    if (unico) { s.estado = "sugerencia"; s.candidato = cand[0]; if (s.dni) s.dniDistinto = true; }
    else if (cand.length) { s.estado = "dudosa"; s.candidatos = cand; if (s.dni) s.dniDistinto = true; }
    else s.estado = "sin_nomina";
    if (!s.dni) delete s.dni;
  }
  const sinFicha = libres.filter((p) => !propuestas.has(p.nif));
  return { trabajadores: salida, sinFicha };
}

// Una fila por NIF a partir de los recibos de todos los meses: el último recibo manda el nombre.
export function personasDeRecibos(recibos = []) {
  const m = new Map();
  for (const r of recibos) {
    const nif = normalizarDni(r.nif);
    if (!nif) continue;
    const prev = m.get(nif);
    if (!prev || String(r.periodo) > String(prev.ultimo)) {
      m.set(nif, { nif, nombre: r.nombre || prev?.nombre || "", ultimo: r.periodo, empresa: r.empresa, local: r.local || null,
        meses: (prev?.meses || 0) + 1 });
    } else prev.meses++;
  }
  return [...m.values()];
}

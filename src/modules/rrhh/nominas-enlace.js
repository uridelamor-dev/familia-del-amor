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

// Una fila por NIF a partir de los recibos de todos los meses: el último recibo manda el nombre
// y el local; se guarda también el primer mes y cuántos meses ha cobrado.
export function personasDeRecibos(recibos = []) {
  const m = new Map();
  for (const r of recibos) {
    const nif = normalizarDni(r.nif);
    if (!nif) continue;
    const p = m.get(nif) || { nif, nombre: "", ultimo: "", primero: r.periodo, empresa: r.empresa, local: null, meses: 0, _vistos: new Set() };
    if (!p._vistos.has(r.periodo)) { p._vistos.add(r.periodo); p.meses++; }
    if (String(r.periodo) < String(p.primero)) p.primero = r.periodo;
    if (String(r.periodo) >= String(p.ultimo)) {
      p.ultimo = r.periodo; p.empresa = r.empresa || p.empresa;
      if (r.nombre) p.nombre = r.nombre;
      if (r.local) p.local = r.local;
    }
    m.set(nif, p);
  }
  return [...m.values()].map(({ _vistos, ...p }) => p);
}

const MINUS = new Set(["de", "del", "la", "las", "los", "y", "i", "d'"]);
// «GARCIA LOPEZ, ANA» → «Ana Garcia Lopez». Sin coma se deja en el orden que venga.
export function nombrePanelDeNomina(nombre) {
  let n = String(nombre || "").replace(/\s+/g, " ").trim();
  const coma = n.indexOf(",");
  if (coma > 0) n = (n.slice(coma + 1) + " " + n.slice(0, coma)).trim();
  return n.toLowerCase().split(" ").map((w, i) => (i > 0 && MINUS.has(w)) ? w
    : w.replace(/(^|[-'’])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())).join(" ");
}

const normLocal = (s) => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, "'");
// El local que pone la nómina («Lloret», «Can Mateu») es el nombre corto del del panel
// («La Tapeta - Lloret», «Can Mateu - Tordera»). Solo vale si casa con UNO.
export function localPanelDeNomina(local, locales = []) {
  const n = normLocal(local);
  if (!n) return null;
  const exacto = locales.filter((l) => normLocal(l) === n);
  if (exacto.length === 1) return exacto[0];
  const parte = locales.filter((l) => normLocal(l).split(" - ").some((t) => t.trim() === n));
  return parte.length === 1 ? parte[0] : null;
}

const ultimoDia = (periodo) => { const [y, m] = String(periodo).split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

/**
 * Qué fichas hay que crear a partir de las nóminas. Solo para quien NO tiene ficha: ni por DNI ni
 * por un nombre que se le parezca (eso es una propuesta de enlace, no una persona nueva).
 * Quien ya no cobra en el último mes que hay de su empresa se crea archivado, con la baja el último
 * día de su último mes.
 * @returns {{ crear: Array<{nif,nombre,local,fecha_alta,fecha_baja}>, omitidas: Array<{nif,nombre,motivo}> }}
 */
export function planAltasDesdeNominas({ fichas = [], personas = [], locales = [] }) {
  const { sinFicha } = emparejarNominas(fichas, personas);
  const ultimoEmpresa = new Map();
  for (const p of personas) if (String(p.ultimo) > String(ultimoEmpresa.get(p.empresa) || "")) ultimoEmpresa.set(p.empresa, p.ultimo);
  const crear = [], omitidas = [];
  for (const p of sinFicha) {
    const nombre = nombrePanelDeNomina(p.nombre);
    const local = localPanelDeNomina(p.local, locales);
    if (!dniValido(p.nif)) { omitidas.push({ nif: p.nif, nombre: p.nombre, motivo: "DNI no válido en la nómina" }); continue; }
    if (tokensNombre(nombre).length < 2) { omitidas.push({ nif: p.nif, nombre: p.nombre, motivo: "La nómina no trae nombre y apellido" }); continue; }
    if (!local) { omitidas.push({ nif: p.nif, nombre: p.nombre, motivo: p.local ? `No sé a qué local del panel corresponde «${p.local}»` : "La nómina no dice de qué local es" }); continue; }
    const sigue = String(p.ultimo) >= String(ultimoEmpresa.get(p.empresa) || "");
    crear.push({ nif: normalizarDni(p.nif), nombre, local, fecha_alta: String(p.primero) + "-01",
      fecha_baja: sigue ? null : ultimoDia(p.ultimo), empresa: p.empresa, ultimo: p.ultimo });
  }
  return { crear, omitidas };
}

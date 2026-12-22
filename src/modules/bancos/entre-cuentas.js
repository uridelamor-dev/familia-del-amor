// Traspasos entre las cuentas de la familia: el mismo importe sale de una y entra en otra el mismo
// día. PURO. Si un lado dice el nombre del titular, la otra cuenta tiene que ser suya; si ninguno
// de los dos dice nada, no se empareja: solo se enseña como pista.
const normal = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const nombres = [
  ["slu", /\bDEL AMOR URIEL\b/], ["uriel", /\bURIEL DEL AMOR\b|\bA URIEL\b/],
  ["mateu", /\bMATE[OU] DEL AMOR\b/], ["pilar", /\bPILAR AYLLON\b/],
];
export const titularNombrado = (concepto) => nombres.find(([, re]) => re.test(normal(concepto)))?.[0] || null;
export function titularCuenta(empresa) {
  const e = normal(empresa);
  return /^DEL AMOR URIEL\b/.test(e) ? "slu" : /^URIEL\b/.test(e) ? "uriel" : /^MATE[OU]\b/.test(e) ? "mateu" : /^PILAR\b/.test(e) ? "pilar" : null;
}
/** El banco no dice a quién va ni de quién viene. */
export const sinNombre = (concepto) => /^(?:TRANSFERENCIA (?:REALIZADA|RECIBIDA)$|TRANSFER INMEDIATA|TRANSF A SU FAVOR|PAGO TRANSFERENCIAS?$|A COMPTE|A CTA|U\d+ URIEL$)/.test(normal(concepto));
const traspaso = (m) => /\bTRASPAS[A-Z]*\b/.test(normal(m.concepto)) || !!titularNombrado(m.concepto);

function compatibles(sale, entra) {
  if (String(sale.cuenta_id) === String(entra.cuenta_id) || sale.fecha !== entra.fecha || Number(sale.importe) !== -Number(entra.importe)) return false;
  if (!traspaso(sale) && !traspaso(entra)) return false;
  const a = titularNombrado(sale.concepto), de = titularNombrado(entra.concepto);
  return (!a || a === titularCuenta(entra.empresa)) && (!de || de === titularCuenta(sale.empresa));
}

/** Map id → movimiento de la otra cuenta. Con dos posibles no se elige, salvo que todos queden dentro. */
export function emparejarCuentas(movimientos) {
  const libres = movimientos.filter((m) => traspaso(m) || sinNombre(m.concepto));
  const salen = libres.filter((m) => Number(m.importe) < 0), entran = libres.filter((m) => Number(m.importe) > 0), par = new Map();
  const de = (m, lista, f) => lista.filter((o) => !par.has(String(o.id)) && f(m, o));
  const unir = (s, e) => { par.set(String(s.id), e); par.set(String(e.id), s); };
  for (let otra = true; otra;) {
    otra = false;
    for (const e of entran) {
      if (par.has(String(e.id))) continue;
      const c = de(e, salen, (x, o) => compatibles(o, x));
      if (c.length === 1 && de(c[0], entran, compatibles).length === 1) { unir(c[0], e); otra = true; }
    }
  }
  // Dos de 500 € el mismo día, que salen y entran en cuentas nuestras: da igual cuál es cuál.
  const grupos = new Map();
  for (const m of [...salen, ...entran]) if (!par.has(String(m.id))) {
    const k = m.fecha + "|" + Math.abs(Number(m.importe));
    grupos.set(k, [...(grupos.get(k) || []), m]);
  }
  for (const g of grupos.values()) {
    const s = g.filter((m) => Number(m.importe) < 0), e = g.filter((m) => Number(m.importe) > 0);
    if (s.length < 2 || s.length !== e.length || !s.every((x) => e.every((y) => compatibles(x, y)))) continue;
    s.forEach((x, i) => unir(x, e[i]));
  }
  return par;
}

/** Algo del mismo importe y día, de signo contrario: una pista para quien contesta, no una respuesta. */
export const mismoDia = (m, movimientos) => movimientos.filter((o) => o.fecha === m.fecha && Number(o.importe) === -Number(m.importe)).slice(0, 2);

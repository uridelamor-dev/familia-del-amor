// EL ÚLTIMO PASO DEL HILO: ¿SE HA COBRADO? (1 ene 2027). Puro. Importes en céntimos.
// El banco lo cuenta de tres maneras: «NOMINA OCTUBRE KE» (mes y principio del nombre), «PAG NOMINAS» (una remesa: un solo cargo para
// muchos, sin nombres) y, en el BBVA, «Transferencia realizada» a secas. Nunca se adivina de quién es un pago: a una persona solo se le
// da por cobrada si el importe es EXACTO y no cabe duda de quién es. Lo de las remesas se compara en conjunto: lo que salió contra lo que tocaba.
const MES = { ENERO: 1, GENER: 1, FEBRERO: 2, FEBRER: 2, MARZO: 3, MARC: 3, ABRIL: 4, MAYO: 5, MAIG: 5, JUNIO: 6, JUNY: 6, JULIO: 7, JULIOL: 7, AGOSTO: 8, AGOST: 8,
  SEPTIEMBRE: 9, SETEMBRE: 9, SETIEMBRE: 9, SEP: 9, SEPT: 9, SET: 9, OCTUBRE: 10, OCT: 10, NOVIEMBRE: 11, NOVEMBRE: 11, NOV: 11, DICIEMBRE: 12, DESEMBRE: 12, DIC: 12, DES: 12 };
const plano = (t) => String(t ?? "").normalize("NFD").replace(/\p{M}/gu, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
const ordenado = (t) => plano(t).split(" ").sort().join(" ");
const mas = (p, n) => { const d = new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const finDe = (p) => new Date(Date.UTC(Number(p.slice(0, 4)), Number(p.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** De qué mes es un pago de nóminas. null: no dice que lo sea. */
export function leerPago(m) {
  const c = plano(m.concepto), f = String(m.fecha), mes = f.slice(0, 7), dia = Number(f.slice(8, 10)), deFecha = dia <= 15 ? mas(mes, -1) : mes;
  if (Number(m.importe) >= 0 || m.anulado) return null;
  if (/^PAGO? NOMINAS?\b/.test(c)) return { tipo: "remesa", periodo: deFecha };
  if (/\bNOMINA\b/.test(c)) {
    const t = c.replace(/^(A COMPTE|A CUENTA|A C)\b/, "").split(" ").filter((x) => x && x !== "NOMINA" && x !== "DE"), mp = Number(f.slice(5, 7));
    // «MARC» puede ser marzo o Marc: solo vale un mes que esté cerca de la fecha del pago.
    const i = t.findIndex((x) => MES[x] && ((mp - MES[x] + 13) % 12) <= 4);
    let periodo = deFecha;
    // «NOMINA AGOST» en septiembre es la de agosto; «NOMINA DICIEMBRE» en enero, la del año pasado.
    if (i >= 0) { const n = MES[t[i]], a = Number(f.slice(0, 4)) - (n > mp + 1 ? 1 : 0) + (mp === 12 && n === 1 ? 1 : 0); periodo = `${a}-${String(n).padStart(2, "0")}`; t.splice(i, 1); }
    return { tipo: "persona", periodo, nombre: t.join(" "), aCuenta: /^(A COMPTE|A CUENTA|A C)\b/.test(c) };
  }
  const a = c.match(/^(?:TRANSFERENCIA|TRANSF) A (?:FAVOR DE )?(.+)$/); if (a) return { tipo: "transferencia", periodo: deFecha, nombre: a[1] };
  return /^(TRANSFERENCIA REALIZADA|TRANSFERENCIAS?)$/.test(c) ? { tipo: "muda", periodo: dia > 20 ? mes : dia <= 15 ? mas(mes, -1) : null } : null;
}

/**
 * @param g      grupo empresa/mes, con sus recibos { nif, nombre, liquido }
 * @param movs   movimientos de las cuentas de esa empresa { id, cuenta, fecha, concepto, importe (céntimos), anulado }
 * @returns { estado, personas: Map(nif → "nombre"|"importe"), debido, pagado, remesas, hasta }
 *   estado: "cobrada" (todos, uno a uno) · "cuadra" (en conjunto, con menos de un 1 % de diferencia) · "falta" · "sin_extracto" (el banco no llega
 *   a esa fecha) · "no_se_ve" (se ve menos de la mitad: se pagará por otra cuenta o sin decir de quién es; no se dice que falte)
 */
export function cobroDelMes(g, movs) {
  const debe = new Map(); let sabido = true;
  for (const r of g.recibos) { if (!r.nif || !Number.isSafeInteger(r.liquido)) { sabido = false; continue; } const x = debe.get(r.nif) || { nif: r.nif, nombre: r.nombre, total: 0 }; x.total += r.liquido; debe.set(r.nif, x); }
  const pagos = movs.map((m) => ({ ...m, valor: -Number(m.importe), ...(leerPago(m) || {}) })).filter((m) => m.tipo && m.periodo === g.periodo);
  const personas = new Map(), usados = new Set(), libres = () => [...debe.values()].filter((x) => x.total > 0 && !personas.has(x.nif));
  // 0 €: no hay nada que cobrar.
  for (const x of debe.values()) if (x.total === 0) personas.set(x.nif, "cero");
  // 1. Con nombre: los pagos del mismo nombre se suman (hay quien cobra en tres veces).
  const por = new Map(); for (const p of pagos) if (["persona", "transferencia"].includes(p.tipo) && p.nombre) por.set(p.nombre, [...(por.get(p.nombre) || []), p]);
  for (const [nombre, l] of por) {
    const total = l.reduce((n, p) => n + p.valor, 0);
    const t = nombre.split(" "), c = libres().filter((x) => {
      const w = plano(x.nombre).split(" ");
      // «LAURA GALINDO» es GALINDO MARTÍNEZ, LAURA. El nombre y el importe a la vez; se admite menos de 1 € de redondeo (1.340 por 1.340,84).
      return Math.abs(x.total - total) < 100 && (l[0].tipo === "persona" ? t.every((a) => w.some((b) => b.startsWith(a))) : ordenado(x.nombre) === ordenado(nombre) || (t.length > 1 && t.every((a) => w.includes(a))));
    });
    if (c.length === 1) { personas.set(c[0].nif, "nombre"); l.forEach((p) => usados.add(p.id)); }
  }
  // 2. Sin nombre que valga: solo por importe exacto, y solo si hay tantos pagos iguales como personas con ese importe.
  const resto = pagos.filter((p) => !usados.has(p.id) && p.tipo !== "remesa" && !p.aCuenta && p.tipo !== "transferencia"), iguales = new Map();
  for (const x of libres()) iguales.set(x.total, [...(iguales.get(x.total) || []), x]);
  for (const [total, gente] of iguales) { const l = resto.filter((p) => p.valor === total); if (l.length === gente.length && total >= 10000) { gente.forEach((x) => personas.set(x.nif, "importe")); l.forEach((p) => usados.add(p.id)); } }
  // En conjunto: lo que dice ser nómina y lo que ha casado. Una transferencia muda que no casa no cuenta.
  const debido = [...debe.values()].reduce((n, x) => n + x.total, 0), pagado = pagos.filter((p) => usados.has(p.id) || ["remesa", "persona"].includes(p.tipo)).reduce((n, p) => n + p.valor, 0);
  const cuentas = new Map(); for (const m of movs) if (String(m.fecha) >= g.periodo + "-01" && (!cuentas.has(m.cuenta) || m.fecha > cuentas.get(m.cuenta))) cuentas.set(m.cuenta, String(m.fecha));
  // ¿Llega el extracto hasta los primeros días del mes siguiente? Manda la cuenta que se queda más atrás de las que pagan nóminas.
  const pagan = new Set(pagos.filter((p) => p.tipo !== "transferencia" || usados.has(p.id)).map((p) => p.cuenta)), mirar = [...cuentas].filter(([c]) => !pagan.size || pagan.has(c)).map(([, f]) => f).sort();
  const hasta = mirar[0] || null, completo = !!hasta && hasta >= `${mas(g.periodo, 1)}-05`;
  const todas = debe.size > 0 && [...debe.keys()].every((n) => personas.has(n));
  const estado = sabido && todas ? "cobrada" : sabido && debido > 0 && Math.abs(pagado - debido) <= debido * 0.01 ? "cuadra" : !completo ? "sin_extracto" : sabido && pagado >= debido / 2 ? "falta" : "no_se_ve";
  return { estado, personas, debido: sabido ? debido : null, pagado, remesas: pagos.filter((p) => p.tipo === "remesa").length, hasta, fin: finDe(g.periodo) };
}

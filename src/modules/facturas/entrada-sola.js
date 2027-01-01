// Que las facturas entren casi todas solas (28 dic 2026, trabajo 11 de la auditoría; Uriel: «Silvia solo repasa si es necesario»). PURO.
//
// De 142 documentos parados ese día, la mayoría no tenía nada mal: una cifra del CIF mal leída, un año bailado (2020 por 2026), el
// nombre corto del proveedor («LINDAMER») o una base que no sumaba las dos filas del IVA. Aquí se arregla SOLO lo que se puede demostrar
// con el propio papel y con el maestro, y después deciden las mismas reglas de siempre (`decidirAutoRegistro`).
// Regla de oro: ante dos lecturas que se contradicen en número o importe, no se elige: lo mira una persona.
import { nifValido, normNif } from "./emisor.js";
import { nombreFiscalAuto, nifTitularAuto } from "./autoregistro-identidad.js";
import { tipoPorTitulo } from "./tipo-documento.js";

const cents = (v) => (v == null || String(v).trim() === "" ? NaN : Math.round(Number(v) * 100));
const compacto = (v) => String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const DIA = 86400000, ISO = /^\d{4}-\d{2}-\d{2}$/;

// Palabras que llevan muchos proveedores: por ellas no se reconoce a nadie.
const COMUNES = new Set(("distribucio distribucion distribuciones distribuidora logistica serveis servicios solucions soluciones integrales integrals comercial comercio industrias industria industrial "
  + "grupo grup hermanos germans hijos food foods service services alimentacio alimentacion alimentaria carns carnes carnica carnico embotits embutidos jamon jamones fruites frutas verdures verduras peix pescados "
  + "mariscos congelats congelados begudes bebidas vins vinos licors licores forn pastisseria panaderia papeles cartonajes sistemas gestio gestion assessoria asesoria consulting international iberica iberia espana "
  + "espanya catalunya barcelona girona blanes lloret tordera palafolls maresme costa brava sant santa jordi josep jose maria antonio joan juan santiago garcia martinez lopez fernandez perez hosteleria restauracion "
  + "restaurant cafes cafe europa europe group partners factura albaran cliente casa central avicola agraria corporacio corporacion ferreteria seleccio seleccion caixes ampolles").split(" "));
export const palabrasPropias = (nombre) => [...new Set(nombreFiscalAuto(nombre).split(" ").filter((t) => t.length >= 5 && /^[a-z]+$/.test(t) && !COMUNES.has(t)))];

/** palabra propia → el único NIF del maestro que la lleva. Si la llevan dos, no vale para nadie. */
export function marcasDelMaestro(maestro) {
  const m = new Map();
  for (const [nombre, nifs] of maestro) for (const t of palabrasPropias(nombre)) { if (!m.has(t)) m.set(t, new Set()); for (const n of nifs) m.get(t).add(n); }
  return new Map([...m].filter(([, s]) => s.size === 1).map(([t, s]) => [t, [...s][0]]));
}
const nombreDe = (d) => d?.evidencia_emisor?.nombre_literal || d?.proveedor || "";
const nifDe = (d) => normNif(d?.evidencia_emisor?.nif_literal || d?.nif_proveedor);
function fichaPorNombre(nombre, contexto, marcas) {
  const exacta = contexto.maestro.get(nombreFiscalAuto(nombre));
  if (exacta) return exacta.size === 1 ? { nif: [...exacta][0], exacta: true } : null;
  if (contexto.propios.has(nombreFiscalAuto(nombre))) return null;
  const nifs = new Set(palabrasPropias(nombre).map((t) => marcas.get(t)).filter(Boolean));
  return nifs.size === 1 ? { nif: [...nifs][0], exacta: false } : null;
}

/** La base y la cuota salen de las filas del IVA cuando las filas cuadran una a una y juntas dan el total impreso. */
export function repararIva(d) {
  const filas = (d?.iva_desglose || []).filter((f) => cents(f.base) || cents(f.cuota));
  if (!filas.length || !Number.isFinite(cents(d.total))) return d;
  if (!filas.every((f) => [0, 2, 4, 5, 7.5, 10, 21].includes(Number(f.tipo)) && Math.abs(Math.round(Number(f.base) * Number(f.tipo)) - cents(f.cuota)) <= 2)) return d;
  const base = filas.reduce((s, f) => s + cents(f.base), 0), cuota = filas.reduce((s, f) => s + cents(f.cuota), 0);
  const recargo = filas.some((f) => f.recargo != null) ? filas.reduce((s, f) => s + (cents(f.recargo) || 0), 0) : cents(d.recargo_equivalencia) || 0;
  if (Math.abs(base + cuota + recargo - (cents(d.retencion) || 0) + (cents(d.otros_cargos) || 0) - cents(d.total)) > 2) return d;
  if (cents(d.base_imponible) === base && cents(d.cuota_iva) === cuota) return d;
  return { ...d, base_imponible: base / 100, cuota_iva: cuota / 100, porcentaje_iva: filas.length === 1 ? Number(filas[0].tipo) : null, iva_desglose: filas };
}

/** El año mal leído: mismo día y mes, y el único año que cae cerca de cuando llegó. Un papel de hace justo un año no se toca. */
export function repararAnio(fecha, recibida) {
  if (!ISO.test(fecha || "") || !ISO.test(recibida || "")) return fecha;
  const dist = (f) => (Date.parse(f) - Date.parse(recibida)) / DIA, cerca = (f) => dist(f) >= -60 && dist(f) <= 3;
  if (cerca(fecha)) return fecha;
  const anio = Number(recibida.slice(0, 4)), leido = Number(fecha.slice(0, 4));
  if (leido === anio - 1) return fecha;
  const c = [anio, anio - 1].filter((a) => a !== leido).map((a) => a + fecha.slice(4)).filter(cerca);
  return c.length === 1 ? c[0] : fecha;
}

/**
 * Deja las lecturas listas para decidir. Devuelve copias y el maestro ampliado con los nombres cortos reconocidos.
 * `notas` cuenta qué se ha arreglado: queda en el motivo del registro.
 */
export function prepararLecturas({ primera, segunda, tercera, contexto, recibida }) {
  const notas = new Set(), marcas = contexto.marcas || marcasDelMaestro(contexto.maestro), maestro = new Map(contexto.maestro);
  const todas = [primera, segunda, tercera].filter(Boolean);
  const conocido = new Set([...contexto.maestro.values()].flatMap((s) => [...s]));
  const arreglar = (d) => {
    if (!d) return d;
    let r = repararIva(d); if (r !== d) notas.add("base sumada de las filas del IVA");
    const f = repararAnio(r.fecha, recibida); if (f !== r.fecha) { r = { ...r, fecha: f }; notas.add("año de la fecha corregido"); }
    const ficha = fichaPorNombre(nombreDe(r), contexto, marcas), leido = nifDe(r);
    if (!ficha) return r;
    if (!ficha.exacta) { maestro.set(nombreFiscalAuto(nombreDe(r)), new Set([ficha.nif])); notas.add("proveedor reconocido por su nombre corto"); }
    if (!leido || leido === ficha.nif || nifTitularAuto(leido, contexto.nifEventos)) return r;
    // Un NIF que no pasa el dígito de control no es de nadie: es una cifra mal leída. Uno válido solo se descarta si es de OTRO
    // proveedor nuestro y ha salido en una única lectura; si es válido y no lo conocemos, puede que el proveedor haya cambiado de empresa.
    const veces = todas.filter((x) => nifDe(x) === leido).length;
    if (nifValido(leido) && !(conocido.has(leido) && veces === 1)) return r;
    notas.add("CIF mal leído, puesto el de la ficha");
    return { ...r, nif_proveedor: ficha.nif, evidencia_emisor: r.evidencia_emisor ? { ...r.evidencia_emisor, nif_literal: ficha.nif } : r.evidencia_emisor };
  };
  return { primera: arreglar(primera), segunda: arreglar(segunda), tercera: arreglar(tercera), contexto: { ...contexto, maestro }, notas: [...notas] };
}

const FUERTES = /nombre del local impreso|código de cliente|dirección confirmada|local recordado|local fijo|único local|canal de WhatsApp|proveedor |Pedido por|NIF /i;
/** El local, ¿sale de una regla y no de «casi siempre»? El historial solo vale si es siempre el mismo y ya van cinco. */
export function localSeguro(regla = "") {
  const h = /historial .*\((\d+) de (\d+)\)/.exec(regla);
  return h ? h[1] === h[2] && Number(h[2]) >= 5 : FUERTES.test(regla);
}
/** Por qué un documento que las reglas darían por bueno tiene que mirarlo una persona. null = entra solo. */
export function motivoParaMirar(plan, { primera, segunda, tercera, maestro, posibleDuplicado, historial = [], cuadra }) {
  const d = plan.datos;
  if (plan.eventos) return "Es de Viva la Pepa";
  if (plan.altaProveedor || !maestro) return "Proveedor nuevo: confírmalo una vez y los siguientes entran solos";
  if (plan.sinNif) return "El proveedor no tiene NIF en su ficha";
  if (plan.albaranes?.referenciaConDiferencia) return "La factura no cuadra con sus albaranes";
  if (posibleDuplicado) return "Puede estar repetida";
  if (!primera || !segunda) return "Falta contrastar la lectura";
  const lecturas = [primera, segunda, tercera].filter(Boolean), sinValorar = d.tipo === "albaran" && lecturas.every((x) => x.total == null || x.total === "");
  if (tipoPorTitulo(primera) !== tipoPorTitulo(segunda)) return "No está claro si es factura o albarán";
  if (lecturas.some((x) => x.numero_factura && compacto(x.numero_factura) !== compacto(d.numero_factura))) return "El número no se lee igual cada vez";
  if (!sinValorar && lecturas.some((x) => cents(x.total) !== cents(d.total))) return "El importe no se lee igual cada vez";
  if (!cuadra(d) || !cuadra({ ...segunda, tipo: d.tipo })) return "Base, IVA y total no cuadran";
  if ([primera, segunda].some((x) => x.fecha !== d.fecha)) return "La fecha no se lee igual cada vez";
  if (!localSeguro(plan.reglaLocal)) return "Confirma el local";
  // El mismo importe, el mismo día y el mismo proveedor con otro número: casi siempre es el mismo papel leído dos veces.
  const mismo = historial.filter((h) => h.tipo === d.tipo && String(h.fecha || "").slice(0, 10) === d.fecha && cents(h.total) === cents(d.total) && cents(d.total));
  if (mismo.length) return "Hay otra del mismo día y del mismo importe";
  const previos = historial.filter((h) => h.tipo === d.tipo && cents(h.total) > 0).map((h) => cents(h.total));
  if (cents(d.total) > 50000 && previos.length >= 3 && cents(d.total) > 2 * Math.max(...previos)) return "Importe mucho mayor de lo normal en este proveedor";
  return null;
}

/** El ensayo: lo que habría hecho solo contra lo que confirmó una persona. */
export function compararConConfirmada(plan, final) {
  const d = plan.datos, x = [];
  if (final.nif && normNif(final.nif) !== normNif(d.nif_proveedor)) x.push("proveedor");
  if (compacto(final.numero_factura) !== compacto(d.numero_factura)) x.push("numero");
  if ((cents(final.total) || 0) !== (cents(d.total) || 0)) x.push("total");
  if (cents(final.base_imponible) && Math.abs(cents(final.base_imponible) - cents(d.base_imponible)) > 2) x.push("base");
  if (String(final.fecha || "").slice(0, 10) !== d.fecha) x.push("fecha");
  if (final.tipo !== d.tipo) x.push("tipo");
  if (final.local !== plan.local) x.push("local");
  return x;
}

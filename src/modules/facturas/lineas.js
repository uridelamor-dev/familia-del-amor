import {sumaCargosBase, leerCargosBase} from './cargos-base.js';
import { unidadComparable } from "./precio-referencia.js";
import { cantidadesDeCompra } from "./cantidades-compra.js";
// Facturas — las líneas del detalle. PURO.
//
// Fase A de docs/lineas-de-factura.md: leer y guardar las líneas, sin enlazarlas todavía
// con inventario ni con Ágora. Con eso solo ya se contesta «cuántas Coca-Colas hemos
// comprado desde marzo» y, sobre todo, «a cómo nos las están cobrando y cómo ha cambiado».
//
// ┌──────────────────────────────────────────────────────────────────────────────┐
// │  LA SUMA DE LAS LÍNEAS TIENE QUE CUADRAR CON LA BASE IMPONIBLE.              │
// │                                                                              │
// │  Un total se verifica solo: base + IVA = total. Una cantidad de línea no se  │
// │  verifica contra nada, así que si se lee «12» donde ponía «1,2» no lo        │
// │  detecta nadie y ese error se arrastra a todo lo que venga detrás. Con la    │
// │  suma cuadrando, casi cualquier error de lectura descuadra el total y salta. │
// │                                                                              │
// │  Y si una línea no se lee bien, SE DICE. Una factura con 18 de 20 líneas y   │
// │  2 marcadas es útil. Una con 20 de las que 2 son inventadas es peor que no   │
// │  tener nada, porque no se sabe cuáles.                                       │
// └──────────────────────────────────────────────────────────────────────────────┘

// Tolerancia al cuadrar. Los redondeos por línea son reales: un céntimo por línea en una
// factura de 30 líneas son 30 céntimos, y eso no es un error de lectura.
export const TOLERANCIA_ABS = 0.02;      // por línea
export const TOLERANCIA_MIN = 0.05;      // suelo, para facturas de pocas líneas
export const TOLERANCIA_PCT = 0.01;      // 1 % de la base, para las grandes

// Número o null. El `null` importa: si esto devolviera 0 para lo que no se lee, una
// cantidad ilegible se convertiría en «compramos 0», que es una mentira que además cuadra.
const red = (x) => Math.round(x * 100) / 100;
const n = (v) => {
  if (v == null) return null;
  const s = String(v).trim().replace(/\s/g, "").replace(",", ".");
  if (s === "") return null;
  const x = Number(s);
  return Number.isFinite(x) ? x : null;
};

// Normaliza una línea tal y como la devuelve el modelo. Nunca inventa: lo que no venga
// queda en null y se marca.
/**
 * Una línea, con el DESCUENTO aplicado.
 *
 * EL FALLO QUE ARREGLA: las facturas de Tupinamba traen «P.UNIDAD 0,52 · IMPORTE 234,00 ·
 * DTO 48,08 % · TOTAL 121,49». Guardando el precio de tarifa y el importe bruto, «Qué
 * compramos» decía que esas cápsulas costaban 0,52 € y que se habían gastado 1.716 €, cuando
 * en realidad son 0,27 € y la mitad de dinero. Y lo peor: el seguimiento de subidas de precio
 * —que es para lo que sirve esa pantalla— compara precios que nadie paga.
 *
 * Aquí manda SIEMPRE lo que se paga de verdad. El bruto y el descuento se guardan aparte,
 * porque saber que te hacen un 48 % también vale (si un mes deja de aplicarse, se ve).
 */
export function normalizarLinea(cruda = {}, orden = 0, tipo = "factura") {
  const descripcion = String(cruda.descripcion ?? "").trim().slice(0, 300);
  const lecturaDudosa = cruda.lectura_dudosa === true;
  const cantidad = n(cruda.cantidad);
  const precioBruto = n(cruda.precio_unitario);
  const dto = n(cruda.descuento_pct);
  const dtoEuros = n(cruda.descuento_euros);
  let bruto = n(cruda.importe);
  let neto = n(cruda.importe_neto);

  // Algunas lecturas ponen el total ya descontado en importe y dejan importe_neto
  // vacío. Reconocerlo solo si cantidad × tarifa × descuento lo demuestra; nunca
  // aplicar dos veces el descuento ni corregir una diferencia inexplicada.
  if (neto == null && bruto != null && cantidad != null && precioBruto != null
    && dto != null && dto > 0 && dto <= 100) {
    const calculado = red(cantidad * precioBruto);
    if (Math.abs(calculado - bruto) > 0.02
      && Math.abs(red(calculado * (1 - dto / 100)) - bruto) <= 0.01) {
      neto = bruto;
      bruto = calculado;
    }
  }

  // Si falta el importe pero están cantidad y precio, se deriva: es aritmética, no adivinar.
  if (bruto == null && cantidad != null && precioBruto != null) bruto = red(cantidad * precioBruto);

  // En un abono el descuento reduce la magnitud del bruto, igual que en una compra.
  const netoDescuento = bruto != null && dtoEuros != null
    ? red(bruto - Math.sign(bruto) * Math.abs(dtoEuros)) : null;
  if (neto == null && netoDescuento != null) neto = netoDescuento;
  // El neto: el que venga en la factura manda; si no, se calcula del descuento.
  if (neto == null && bruto != null && dto != null && dto > 0 && dto <= 100) neto = red(bruto * (1 - dto / 100));
  if (neto == null) neto = bruto;

  // Un cociente entero NO demuestra un envase. Solo se convierte si la descripción
  // indica explícitamente su contenido y la unidad facturada es un envase.
  let cantidadFinal = cantidad;
  let factor = null;
  if (cantidad && precioBruto && bruto != null && Math.abs(cantidad * precioBruto - bruto) > 0.02) {
    const f = bruto / precioBruto / cantidad;
    const contenido = /\b(\d+)\s*(?:uds?\.?|unidades|units)\b/i.exec(`${descripcion} ${String(cruda.formato_literal||'')}`);
    const envase = /^(?:packs?|cajas?|bultos?|paquetes?)$/i.test(String(cruda.unidad || "").trim());
    if (envase && contenido && Number(contenido[1]) === Math.round(f) && f >= 2 && Math.abs(f - Math.round(f)) < 0.01) {
      factor = Math.round(f);
      cantidadFinal = red(cantidad * factor);
    }
  }

  // Y el precio que se guarda es el que se paga: el neto entre las unidades. Si no hay
  // cantidad no se puede repartir: no se presenta el de tarifa como si fuera neto.
  const precioNeto = (neto != null && cantidadFinal) ? Math.round(neto / cantidadFinal * 1e6) / 1e6 : null;

  // Un descuento deducido de dos números que no cuadran es sospechoso: se marca para que la
  // línea salga como dudosa en vez de dar por bueno un precio que nadie ha comprobado.
  const descuadreCantidad = cantidadFinal != null && precioBruto != null && bruto != null
    && Math.abs(cantidadFinal * precioBruto - bruto) > 0.02;
  const descuadreDescuento = dto != null && bruto != null && neto != null
    && Math.abs(red(bruto * (1 - dto / 100)) - neto) > 0.02;
  const incoherente = (bruto != null && neto != null && Math.abs(neto) > Math.abs(bruto) + 0.01)
    || (bruto != null && neto != null && bruto * neto < 0)
    || (netoDescuento != null && Math.abs(netoDescuento - neto) > 0.02)
    || (bruto != null && dtoEuros != null && Math.abs(dtoEuros) > Math.abs(bruto))
    || descuadreCantidad || descuadreDescuento || (dto != null && (dto < 0 || dto > 100));

  // Cero no equivale a ilegible cuando el propio detalle identifica una entrega
  // no servida y ambos importes originales son explícitamente cero.
  const noServida = cantidadFinal === 0 && n(cruda.importe) === 0 && neto === 0
    && /\b(?:no\s+servid[oa]s?|sin\s+servir|no\s+entregad[oa]s?)\b/i.test(descripcion);

  return {
    orden,
    descripcion,
    cantidad: cantidadFinal,
    bultos: n(cruda.bultos),
    descuento_euros: dtoEuros,
    // Al deshacer el paquete, la unidad de la factura («PACK») deja de valer: eran 3 packs,
    // ahora son 450 unidades. Decir «450 PACK» sería peor que no decir nada.
    unidad: factor ? "ud" : (String(cruda.unidad ?? "").trim().slice(0, 20) || null),
    // Cuántas unidades traía cada paquete. Se guarda para poder explicar de dónde sale la
    // cantidad —«3 PACK × 150»— y para que se vea que aquí ha pasado algo.
    factor_unidad: factor,
    // Sin descuento ni conversión de envase, conserva el precio impreso cuando
    // explica el importe al redondear a céntimos. Dividir el importe redondeado
    // por kg inventaba decimales (438,88 / 7,580 → 57,899736 en vez de 57,90).
    precio_unitario: descuadreCantidad || lecturaDudosa ? null
      : precioBruto != null && cantidadFinal != null && !factor && (dto == null || dto === 0)
        && neto != null && Math.abs(red(cantidadFinal * precioBruto) - neto) < 0.000001
        ? precioBruto : precioNeto,
    importe: neto,
    // Lo de tarifa, para poder ver el descuento y notar si un mes deja de aplicarse.
    precio_bruto: precioBruto,
    importe_bruto: bruto != null && neto != null && Math.abs(bruto - neto) > 0.01 ? bruto : null,
    descuento_pct: dto != null && dto > 0 && dto <= 100 ? dto : null,
    // Una línea es dudosa si le falta lo mínimo para servir de algo.
    dudosa: lecturaDudosa || !descripcion || (neto == null && tipo !== "albaran") || cantidadFinal == null || (cantidadFinal === 0 && !noServida) || incoherente,
  };
}

export function normalizarLineas(crudas, tipo = "factura") {
  if (!Array.isArray(crudas)) return [];
  return crudas.map((l, i) => normalizarLinea(l, i, tipo)).filter((l) => l.descripcion || l.importe != null || l.dudosa && l.cantidad != null);
}

// Cuando un ticket antiguo no conserva el indicador, solo se reconoce el IVA
// incluido si todos los importes cuadran con el total fiscal y no con la base.
export function referenciaTicketConIva(tipo, documento, suma, todasValoradas) {
  if (tipo !== 'ticket' || !todasValoradas) return null;
  const base=n(documento.base_imponible), iva=n(documento.cuota_iva), total=n(documento.total);
  if (base == null || iva == null || total == null || Math.abs(total - base) < 0.03) return null;
  if (Math.abs(red(base + iva) - total) > 0.01 || Math.abs(red(suma) - total) > 0.01) return null;
  return total;
}

export function validarSuma(lineas = [], baseImponible, tipo = "factura", documento = {}) {
  const neta = n(baseImponible), cuota = n(documento.cuota_iva);
  const conImporte = lineas.filter((l) => l.importe != null);
  const sumaLineas = conImporte.reduce((s, l) => s + Number(l.importe), 0);
  const ivaExplicito = documento.lineas_iva_incluido === true;
  const suma = red(sumaLineas + sumaCargosBase(documento.cargos_base,ivaExplicito));
  const brutoTicket = ivaExplicito ? null : referenciaTicketConIva(tipo,{...documento,base_imponible:neta},suma,
    lineas.length > 0 && conImporte.length === lineas.length && !leerCargosBase(documento.cargos_base).length);
  const ivaIncluido = ivaExplicito || brutoTicket != null;
  // Los recargos y las retenciones no forman parte del precio de cada producto.
  const base = brutoTicket ?? (ivaExplicito ? (neta != null && cuota != null ? red(neta + cuota) : null) : neta);
  const referencia = brutoTicket != null ? "total con IVA" : ivaIncluido ? "base más IVA" : "base imponible";

  if (!lineas.length && !leerCargosBase(documento.cargos_base).length) return { referencia, iva_incluido: ivaIncluido, cuadra: false, motivo: "sin_lineas", suma: 0, base, diferencia: null };
  if (base == null && tipo === "albaran" && !ivaIncluido) return { referencia, iva_incluido: ivaIncluido,cuadra:true,motivo:"sin_valorar",suma:conImporte.length?suma:null,base:null,diferencia:null,dudosas:lineas.filter(l=>l.dudosa).length};
  if (base == null) return { referencia, iva_incluido: ivaIncluido, cuadra: false, motivo: "sin_base", suma, base: null, diferencia: null };

  const tolerancia = Math.max(TOLERANCIA_MIN, lineas.length * TOLERANCIA_ABS, Math.abs(base) * TOLERANCIA_PCT);
  const diferencia = Math.round((suma - base) * 100) / 100;
  const dudosas = lineas.filter((l) => l.dudosa).length;

  if (Math.abs(diferencia) > tolerancia) {
    return { referencia, iva_incluido: ivaIncluido, cuadra: false, motivo: "descuadre", suma, base, diferencia, tolerancia: Math.round(tolerancia * 100) / 100, dudosas };
  }
  // Aunque cuadre, si hay líneas que no se leyeron se dice: el número global puede estar
  // bien y aun así faltar el detalle de dos productos.
  return { referencia, iva_incluido: ivaIncluido, cuadra: true, motivo: dudosas ? "cuadra_con_dudosas" : "ok", suma, base, diferencia, dudosas };
}

export function mensajeValidacion(v) {
  if (!v) return null;
  if (v.motivo === "sin_lineas") return "No se pudo leer el detalle de esta factura.";
  if (v.motivo === "sin_base") return "El detalle se leyó, pero la factura no trae base imponible con la que contrastarlo.";
  if (v.motivo === "descuadre") {
    return `El detalle suma ${v.suma} € y la ${v.referencia || "base imponible"} es ${v.base} € (${v.diferencia > 0 ? "+" : ""}${v.diferencia} €). Revísalo antes de fiarte de las cantidades.`;
  }
  if (v.motivo === "cuadra_con_dudosas") return `Cuadra con la ${v.referencia || "base imponible"}, pero ${v.dudosas} ${v.dudosas === 1 ? "línea" : "líneas"} no se leyeron del todo.`;
  return null;
}

// ── Agrupar para responder «cuántas Coca-Colas» ──────────────────────────────
// Sin diccionario de productos todavía: se agrupa por la descripción tal cual la escribe
// el proveedor, normalizando solo lo que es ruido evidente (mayúsculas, acentos, espacios
// dobles). Dos proveedores que llamen distinto al mismo producto seguirán saliendo
// separados, y eso es correcto en esta fase: es mejor dos filas honestas que una fusión
// inventada.
export function claveProducto(descripcion) {
  return String(descripcion || "")
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Las últimas compras, de la más reciente a la más antigua, y como mucho `tope`. */
export function recortarPrecios(precios = [], tope = 40) {
  return [...precios].sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, tope);
}

/**
 * La mediana de las últimas compras. Mediana y no media: una oferta puntual —o una línea mal
 * leída— desplaza la media, y entonces un precio normal parece una subida. Con menos de tres
 * compras no se afirma nada: con dos precios no hay «normal» que valga.
 */
export function medianaPrecios(precios = [], { minimo = 3, ventana = 12 } = {}) {
  const v = precios.slice(0, ventana).map((x) => Number(x.precio)).filter((x) => Number.isFinite(x) && x > 0);
  if (v.length < minimo) return null;
  v.sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : Math.round(((v[m - 1] + v[m]) / 2) * 100) / 100;
}

/**
 * Una fila YA AGRUPADA por la base de datos, hablada en el idioma del panel.
 *
 * POR QUÉ AGRUPA LA BASE Y NO AQUÍ: si un producto se ha comprado quinientas veces, la
 * pantalla enseña UN producto, no quinientas líneas. Traerse las quinientas para juntarlas
 * después obliga a poner un tope —y con tope, el total deja de ser el total sin que se note—.
 * Agrupando en la consulta salen tantas filas como productos hay, que es lo que se mira; el
 * detalle de las quinientas compras se pide aparte, al pulsar el producto.
 *
 * La base devuelve los precios y sus fechas en dos listas paralelas (es lo que sabe hacer);
 * aquí se casan, porque juntas son lo que permite calcular la mediana y fusionar locales.
 */
export function grupoDeSQL(fila = {}) {
  const unidades = (fila.unidades || []).map(unidadComparable);
  const comparable = !fila.iva_incluido && unidades.length > 0 && unidades.every(u => u && u === unidades[0]) && !Number(fila.dudosas);
  const precios = (comparable ? fila.precios || [] : []).map((precio, i) => ({
    precio: Number(precio),
    fecha: String((fila.precios_fechas || [])[i] || "").slice(0, 10),
  })).filter((x) => Number.isFinite(x.precio));

  const conCantidad = Number(fila.concantidad ?? fila.conCantidad) || 0;
  const conImporte = Number(fila.conimporte ?? fila.conImporte) || 0;
  const precioMin = comparable ? fila.preciomin ?? fila.precioMin ?? null : null;
  const precioMax = comparable ? fila.preciomax ?? fila.precioMax ?? null : null;
  const proveedores = (fila.proveedores || []).filter(Boolean);

  return {
    // Dato individual: se puede mostrar aunque no sea comparable con otras compras.
    // Nunca se usa para sumar cantidades ni para alertas de evolución.
    ultimaLectura: fila.ultima_lectura || null,
    clave: fila.clave,
    descripcion: fila.descripcion,
    unificado: !!fila.unificado,
    // La unidad solo si es UNA. Con dos («kg» en unas facturas y «ud» en otras) la suma de
    // cantidades no significa nada y decir cualquiera de las dos sería inventarse el dato.
    unidad: comparable ? unidades[0] : null,
    proveedores,
    veces: Number(fila.veces) || 0,
    dudosas: Number(fila.dudosas) || 0,
    conCantidad, conImporte,
    // null significa «no se pudo leer», no «cero». Si ninguna línea traía la cantidad, la
    // cantidad sigue sin existir en vez de convertirse en un 0 que se lee como «no compramos».
    cantidad: comparable && conCantidad ? Number(fila.cantidad) : null,
    // Y cada medida por su lado, para que «24 cajas» no se quede sin decir.
    cantidades: cantidadesDeCompra(fila.medidas || []),
    // De ese importe, lo que está en albaranes que aún no tienen factura.
    importeAlbaranes: fila.iva_incluido ? 0 : Number(fila.importealbaranes) || 0,
    ivaIncluido: !!fila.iva_incluido,
    importe: conImporte && !fila.iva_incluido ? Number(fila.importe) : null,
    precioMin: precioMin == null ? null : Number(precioMin),
    precioMax: precioMax == null ? null : Number(precioMax),
    primera: fila.primera || null,
    ultima: fila.ultima || null,
    ultimoPrecio: precios.length ? precios[0].precio : null,
    precios: recortarPrecios(precios),
    precioNormal: proveedores.length === 1 ? medianaPrecios(recortarPrecios(precios)) : null,
    variacionPct: precioMin != null && precioMax != null && Number(precioMin) > 0
      ? Math.round(((Number(precioMax) - Number(precioMin)) / Number(precioMin)) * 1000) / 10
      : null,
  };
}

// NOTA: aquí vivía `agruparPorProducto`, que juntaba las líneas en el servidor. Ya no existe:
// la pantalla de Productos agrupa en la CONSULTA (ver `comprasDeLocal` en server.js), porque
// traerse una fila por compra para juntarlas después obligaba a un tope — y con tope el total
// dejaba de ser el total sin que se notara: llegó a enseñar una cuarta parte del gasto.
//
// Lo que devuelve la consulta se traduce con `grupoDeSQL`, más arriba. Y para poder seguir
// probando con líneas de verdad las reglas que no se pueden perder —un null no es un cero, la
// fusión entre locales es exacta—, los tests tienen su propia versión del agrupado en
// `tests/helpers/agrupa-como-la-base.js`, que es donde debe estar: en producción esto lo hace
// PostgreSQL, y mandar dos implementaciones de lo mismo era el problema que se quitó.

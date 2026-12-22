import { MISMO_PROVEEDOR } from './duplicados.js';
import { esNifPropio, normNif } from './emisor.js';
import { claveReferenciaAlbaran, referenciasParaCotejo } from './referencias-albaran.js';
import { buscarCombinacion } from './conciliacion.js';

const base = f => f.base_imponible == null || String(f.base_imponible).trim() === ''
  ? null : Math.round(Number(f.base_imponible) * 100);
const devuelve = f => Number(f.total ?? f.base_imponible) < 0;
// «informativa» no es una sospecha: son dos documentos comprobados y distintos, y los dos cuentan.
const valido = f => f && !f.reservada && !['duda', 'duplicado', 'duplicada'].includes(f.dup_estado);
const iso = /^\d{4}-\d{2}-\d{2}$/;

export const facturaVinculable = f => valido(f) && (f.tipo || 'factura') === 'factura' && !f.sin_albaran_por;

export function albaranParaFactura(f, a, { permitirSinNif = false } = {}) {
  if (!facturaVinculable(f) || !valido(a) || a.tipo !== 'albaran') return false;
  if (!f.local || f.local !== a.local || !f.empresa || f.empresa !== a.empresa) return false;
  // La factura del mes descuenta dentro sus devoluciones: ese albarán es suyo si ella lo cita.
  if (devuelve(f) !== devuelve(a) && !(devuelve(a) && referenciasParaCotejo(f).includes(claveReferenciaAlbaran(a.numero_factura)))) return false;
  const nif = normNif(f.nif), nifAlbaran = normNif(a.nif);
  if (esNifPropio(nif) || esNifPropio(nifAlbaran)) return false;
  return nif && nifAlbaran ? nif === nifAlbaran : permitirSinNif && MISMO_PROVEEDOR(f, a);
}

export function cotejarNumeros(f, albaranes, descartados = new Set()) {
  const referencias = referenciasParaCotejo(f);
  const coincidencias = [], faltantes = [], ambiguas = [], noDisponibles = [];
  for (const ref of referencias) {
    const filas = albaranes.filter(a => albaranParaFactura(f, a) && claveReferenciaAlbaran(a.numero_factura) === ref);
    if (!filas.length) faltantes.push(ref);
    else if (filas.length > 1) ambiguas.push(ref);
    else {
      const [a] = filas;
      if ((a.conciliado_con && String(a.conciliado_con) !== String(f.id)) || descartados.has(String(a.id))) noDisponibles.push(ref);
      else coincidencias.push(a);
    }
  }
  return { referencias, coincidencias, faltantes, ambiguas, noDisponibles };
}

// Una referencia citada por dos facturas sigue pendiente de revisión.
export function planificarReferenciasHistoricas(facturas, albaranes, descartes) {
  const porLocal = new Map(), reclamados = new Map();
  for (const a of albaranes) {
    if (!porLocal.has(a.local)) porLocal.set(a.local, []);
    porLocal.get(a.local).push(a);
  }
  for (const f of facturas.filter(facturaVinculable)) {
    const { coincidencias } = cotejarNumeros(f, porLocal.get(f.local) || [], descartes.get(f.id));
    for (const a of coincidencias.filter(a=>!a.conciliado_con)) {
      if (!reclamados.has(a.id)) reclamados.set(a.id, []);
      reclamados.get(a.id).push({factura:f, albaran:a});
    }
  }
  const plan = new Map();
  let disputados = 0;
  for (const opciones of reclamados.values()) {
    if (opciones.length !== 1) { disputados++; continue; }
    const [{factura,albaran}] = opciones;
    if (!plan.has(factura.id)) plan.set(factura.id, []);
    plan.get(factura.id).push(albaran);
  }
  return {plan, disputados};
}

export function compararBases(f, albaranes) {
  const objetivo = base(f), importes = albaranes.map(base);
  if (!Number.isFinite(objetivo) || !importes.length || !importes.every(Number.isFinite)) {
    return { estado: 'conciliada-parcial', ligado: null, falta: null };
  }
  const suma = importes.reduce((s, c) => s + c, 0), diferencia = objetivo - suma;
  return { estado: Math.abs(diferencia) <= 5 * importes.length ? 'conciliada' : 'conciliada-parcial',
    ligado: suma / 100, falta: diferencia / 100 };
}

export function diferenciaAlbaranesRelevante(baseFactura, diferencia){
  if(baseFactura==null||baseFactura===''||diferencia==null||diferencia==='')return false;
  const base=Math.abs(Math.round(Number(baseFactura)*100));
  const centimos=Math.abs(Math.round(Number(diferencia)*100));
  return Number.isFinite(base)&&Number.isFinite(centimos)&&(centimos>200||centimos*100>base);
}

function entregasAvicola(f,albaranes,descartados) {
  // Caso abierto comunicado por Contabilidad. El importe y las fechas acotan la búsqueda.
  if(normNif(f.nif)!=='A17101882'||String(f.numero_factura||'').trim()!=='10464667')return [];
  return albaranes.filter(a=>albaranParaFactura(f,a)&&!a.conciliado_con&&!descartados.has(String(a.id))&&
    a.fecha>='2026-11-26'&&a.fecha<='2026-12-10'&&Math.round(Number(a.total)*100)===3900);
}

export function proponerAlbaranes(f, albaranes, descartados = new Set()) {
  const { coincidencias, ...refs } = cotejarNumeros(f, albaranes, descartados);
  if (coincidencias.length || refs.ambiguas.length || refs.noDisponibles.length) {
    const { estado, falta } = compararBases(f, coincidencias);
    return { ...refs, albaranes: coincidencias, diferencia: falta,
      estado: coincidencias.length === refs.referencias.length && estado === 'conciliada' ? 'cuadra' : 'parcial',
      preseleccion: coincidencias.map(a => a.id), motivos: ['Referencia impresa · mismo NIF, titular y local'] };
  }
  const entregas=refs.referencias.length?[]:entregasAvicola(f,albaranes,descartados);
  if(entregas.length)return {...refs,estado:'parcial',albaranes:entregas,preseleccion:[],
    diferencia:compararBases(f,entregas).falta,motivos:['Compara los originales de las entregas de 39 € del 26/11 al 10/12. Marca las que aparecen en la factura.']};
  const mes = f.periodo_facturado || String(f.fecha || '').slice(0, 7);
  const elegibles = albaranes.filter(a => albaranParaFactura(f, a) && !a.conciliado_con &&
    !descartados.has(String(a.id)) && iso.test(a.fecha || '') && a.fecha.startsWith(mes + '-') &&
    (f.periodo_facturado || a.fecha <= f.fecha) && Number.isFinite(base(a)) && Math.abs(base(a)) > 0);
  const repetidos = new Map();
  for (const a of elegibles) {
    const numero = claveReferenciaAlbaran(a.numero_factura);
    if (numero) repetidos.set(numero, (repetidos.get(numero) || 0) + 1);
  }
  const candidatos = elegibles.filter(a => (repetidos.get(claveReferenciaAlbaran(a.numero_factura)) || 0) < 2);
  const objetivo = Math.abs(base(f));
  if (!objetivo || !candidatos.length) return { ...refs, estado: refs.referencias.length ? 'parcial' : 'sin-albaranes', albaranes: [], diferencia: null, motivos: ['Sin bases verificables en el periodo facturado'] };
  // Primero se prueba el periodo entero, incluso si hay decenas de entregas.
  const todos = compararBases(f, candidatos);
  const maxCombinacion = Math.min(20, candidatos.length);
  const r = todos.estado === 'conciliada' ? null : buscarCombinacion(
    candidatos.map(a => ({ total: Math.abs(base(a)) / 100 })), objetivo,
    { tolerancia: n => n * 5, maxCombinacion });
  const albaranesPropuestos = r ? r.indices.map(i => candidatos[i]) : candidatos;
  return { ...refs, porBases: Boolean(albaranesPropuestos.length), estado: albaranesPropuestos.length ? 'cuadra' : refs.referencias.length ? 'parcial' : 'sin-albaranes', albaranes: albaranesPropuestos,
    diferencia: compararBases(f, albaranesPropuestos).falta, preseleccion: albaranesPropuestos.map(a => a.id),
    motivos: [albaranesPropuestos.length ? 'Suma de bases dentro de 0,05 € por albarán · mismo NIF, titular, local y periodo'
      : r?.acotado || candidatos.length > maxCombinacion ? 'Búsqueda acotada · revisa los albaranes en la ficha'
      : 'Las bases disponibles del periodo no cuadran con la factura'] };
}

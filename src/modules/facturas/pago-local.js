import {claveProveedor} from './categorias.js';
import {reglaPagoDireccion} from './pago-direccion.js';
import {calcularVencimiento} from './vencimiento.js';
import {canonizarLocal} from './local-canonico.js';

export const PAGO_LOCAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS facturas_pago_local (
 proveedor TEXT NOT NULL, empresa TEXT NOT NULL, local TEXT NOT NULL,
 datos JSONB NOT NULL, version INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (proveedor,empresa,local)
);
CREATE TABLE IF NOT EXISTS facturas_pago_local_historial (
 id BIGSERIAL PRIMARY KEY, proveedor TEXT NOT NULL, empresa TEXT NOT NULL, local TEXT NOT NULL,
 autor TEXT NOT NULL, anterior JSONB, nuevo JSONB NOT NULL, fecha TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO facturas_pago_local(proveedor,empresa,local,datos)
SELECT 'distribuciones del jamon cerezo',empresa,local,jsonb_build_object(
 'forma','banco','plazo',plazo,'origen',origen)
FROM (VALUES
 ('Del Amor Uriel SLU','La Tapeta - Blanes','fin_mes_siguiente','Decisión de dirección'),
 ('Del Amor Uriel SLU','La Tapeta - Lloret','fin_mes_siguiente','Decisión de dirección'),
 ('Del Amor Uriel SLU','La Tapeta - Girona','fin_mes_siguiente','Decisión de dirección'),
 ('Pilar Ayllón Torres','Can Mateu - Tordera','impreso','Fecha impresa en la factura'),
 ('Pilar Ayllón Torres','Botiga d''en Mateu - Tordera','impreso','Fecha impresa en la factura')
) AS r(empresa,local,plazo,origen)
ON CONFLICT DO NOTHING;`;

const formas = ['sin_determinar','banco','efectivo','recibo','transferencia','tarjeta'];
const plazos = ['impreso','recepcion','mensual','dias','fin_mes_siguiente'];
export const clavePagoLocal = f => /^B60599461$/i.test(f.nif||'')
  ? 'distribuciones del jamon cerezo' : claveProveedor(f.proveedor);
const localPago = local => canonizarLocal(local) || local;
export const claveAmbitoPago = (clave,empresa,local) => JSON.stringify([clave,empresa,localPago(local)]);

const establecimientosDireccion = [
  ['Del Amor Uriel SLU','La Tapeta - Blanes'],['Del Amor Uriel SLU','La Tapeta - Lloret'],['Del Amor Uriel SLU','La Tapeta - Girona'],
  ['Pilar Ayllón Torres','Can Mateu - Tordera'],['Pilar Ayllón Torres',"Botiga d'en Mateu - Tordera"],
  ['Mateu Del Amor Salinas','Tribeca - Palafolls'],['Mateu Del Amor Salinas','La Tapa Ibérica - Tordera'],
  ['Uriel Del Amor Ayllón','Oficina'],
].map(([empresa,local])=>({empresa,local}));

export function ambitosPagoLocal(configurados, guardados) {
  const ambitos = new Map();
  for (const fila of [...establecimientosDireccion,...configurados,...guardados]) {
    const local = localPago(fila.local_contable || fila.local);
    ambitos.set(claveAmbitoPago('',fila.empresa,local),{empresa:fila.empresa,local});
  }
  const filas=[...ambitos.values()];
  for(const empresa of new Set(filas.map(f=>f.empresa))){
    const clave=claveAmbitoPago('',empresa,'*');
    if(!ambitos.has(clave))filas.push({empresa,local:'*'});
  }
  return filas.sort((a,b)=>a.empresa.localeCompare(b.empresa)||Number(a.local==='*')-Number(b.local==='*'));
}

export function validarPagoLocal({forma,plazo,numero}) {
  if(!formas.includes(forma)||!plazos.includes(plazo))throw Error('Selecciona una forma y un plazo de pago.');
  const datos={forma,plazo,origen:'Decisión de dirección'};
  if(plazo==='mensual'||plazo==='dias'){
    const n=Number(numero);
    if(numero==null||numero===''||!Number.isInteger(n)||
      (plazo==='mensual' ? n<1||n>31 : n<0||n>365))throw Error('Indica un día válido para el plazo.');
    datos.numero=n;
  }
  return datos;
}

export function condicionesPagoLocal(datos) {
  if(!datos)return null;
  const domiciliado=datos.forma==='recibo';
  if(datos.plazo==='fin_mes_siguiente'||datos.plazo==='mensual')
    return {modo:'mensual',dia_pago:datos.plazo==='fin_mes_siguiente'?31:datos.numero,meses_despues:1,domiciliado};
  if(datos.plazo==='dias'||datos.plazo==='recepcion')return {modo:'dias',dias:datos.plazo==='recepcion'?0:datos.numero,domiciliado};
  return {modo:'impreso',domiciliado};
}

export function pagoLocalPredeterminado(f,c) {
  const d=reglaPagoDireccion(f);
  if(d)return {forma:d.medio,plazo:d.medio==='efectivo'?'recepcion':d.mensual?'mensual':'impreso',
    ...(d.mensual?{numero:15}:{}),origen:'Decisión de dirección 01/12/2026'};
  if(c)return {forma:Number(c.domiciliado)?'recibo':'sin_determinar',plazo:c.modo==='mensual'?'mensual':Number(c.dias)===0?'recepcion':'dias',
    numero:c.modo==='mensual'?c.dia_pago:c.dias,origen:c.actualizado_por?'Regla guardada del proveedor':'Por defecto'};
  return {forma:'sin_determinar',plazo:'impreso',origen:'Leído de la factura'};
}

export async function leerPagoLocal(dbGet,f) {
  const k=clavePagoLocal(f);
  if(!k||!f.empresa||!f.local)return null;
  const local = localPago(f.local);
  const resto=reglaPagoDireccion(f)?local:'*';
  const fila=await dbGet(`SELECT datos FROM facturas_pago_local WHERE proveedor=? AND empresa=? AND local IN (?,?,?)
    AND (datos->>'desde' IS NULL OR datos->>'desde'<=?)
    ORDER BY (local=?) DESC,(local='*') ASC LIMIT 1`,[k,f.empresa,local,f.local,resto,f.fecha||'',local]);
  return fila?.datos||null;
}
export function reglaPagoLocalVigente(datos,f) {
  return datos && (!datos.desde || String(f.fecha||'')>=datos.desde) ? datos : null;
}
export function fechaPrevistaPorRegla(f,datos) {
  if(!datos||!f.fecha||datos.plazo==='impreso')return null;
  const fecha=datos.plazo==='mensual'&&f.periodo?.mes?f.periodo.mes+'-15':f.fecha;
  return calcularVencimiento({fecha,condiciones:condicionesPagoLocal(datos)}).vencimiento;
}

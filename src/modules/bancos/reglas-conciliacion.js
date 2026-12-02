import {categoriasMovimiento, criterioRegla, proveedorFijo, referenciaTpv, traspaso} from './clasificacion.js';
import {nifValido, esNifPropio} from '../facturas/emisor.js';
import {diasHabilesEntre, proveedorEnConcepto} from './importacion.js';

export const REGLAS_CONCILIACION_SCHEMA = `
CREATE TABLE IF NOT EXISTS banco_reglas_conciliacion (
 clave TEXT PRIMARY KEY, nombre TEXT NOT NULL, solo_propuesta BOOLEAN NOT NULL DEFAULT false,
 estado TEXT NOT NULL DEFAULT 'sombra' CHECK(estado IN ('sombra','automatica')),
 racha INTEGER NOT NULL DEFAULT 0, aciertos INTEGER NOT NULL DEFAULT 0,
 correcciones INTEGER NOT NULL DEFAULT 0, descartes INTEGER NOT NULL DEFAULT 0,
 activada_en TIMESTAMPTZ, aviso TEXT
);
ALTER TABLE banco_reglas_conciliacion ADD COLUMN IF NOT EXISTS pausada BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE banco_reglas_conciliacion ADD COLUMN IF NOT EXISTS archivada_en TIMESTAMPTZ;
ALTER TABLE banco_reglas_conciliacion ADD COLUMN IF NOT EXISTS criterio JSONB;
CREATE TABLE IF NOT EXISTS banco_reglas_conciliacion_eventos (
 id BIGSERIAL PRIMARY KEY, regla TEXT NOT NULL REFERENCES banco_reglas_conciliacion(clave),
 movimiento BIGINT NOT NULL REFERENCES banco_movimientos(id), resultado TEXT NOT NULL,
 autor TEXT NOT NULL, detalle JSONB NOT NULL, creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(regla,movimiento,resultado)
);
CREATE TABLE IF NOT EXISTS banco_automaticos (
 id BIGSERIAL PRIMARY KEY, movimiento BIGINT NOT NULL REFERENCES banco_movimientos(id),
 opuesto BIGINT REFERENCES banco_movimientos(id), cuenta_id INTEGER NOT NULL REFERENCES banco_cuentas(id),
 regla TEXT NOT NULL REFERENCES banco_reglas_conciliacion(clave), importe BIGINT NOT NULL,
 motivo TEXT NOT NULL, detalle JSONB NOT NULL, anterior JSONB NOT NULL,
 creado_en TIMESTAMPTZ NOT NULL DEFAULT now(), deshecho_en TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS banco_automaticos_activos ON banco_automaticos(movimiento) WHERE deshecho_en IS NULL;
CREATE INDEX IF NOT EXISTS banco_automaticos_cuenta ON banco_automaticos(cuenta_id,creado_en);
ALTER TABLE banco_cuentas ADD COLUMN IF NOT EXISTS maximo_automatico BIGINT NOT NULL DEFAULT 1000000 CHECK(maximo_automatico>0);
ALTER TABLE banco_cuentas ADD COLUMN IF NOT EXISTS automatizacion_pausada TEXT;
CREATE TABLE IF NOT EXISTS banco_cierres_conciliacion (
 cuenta_id INT REFERENCES banco_cuentas(id), mes TEXT, autor TEXT NOT NULL,
 cerrado_en TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY(cuenta_id,mes)
);
INSERT INTO banco_reglas_conciliacion(clave,nombre,solo_propuesta) VALUES
 ('traspaso','Traspaso interno con pareja única',false),
 ('transgourmet','Transgourmet · un día hábil tras vencer',false),
 ('referencias','Números de factura en el concepto',true),
 ('fijo:grenke','Grenke · factura del mes',false),
 ('fijo:securitas-direct','Securitas Direct · factura del mes',false),
 ('fijo:yoigo','Yoigo · factura del mes',false)
ON CONFLICT DO NOTHING;
INSERT INTO banco_reglas_conciliacion(clave,nombre,solo_propuesta,criterio) VALUES
 ('sombra:fruites','Fruites i Verdures · comprobar factura resumen',true,'{"patron":"FRUITES I VERDURE","destino":"Factura de proveedor"}'::jsonb),
 ('sombra:fruites-abreviado','Fruites i Verdures · abreviatura del extracto',true,'{"patron":"FRUITES VERDURES","destino":"Factura de proveedor"}'::jsonb),
 ('sombra:replit','Replit · software recurrente, buscar factura del mes',true,'{"patron":"REPLIT","destino":"Factura de proveedor"}'::jsonb),
 ('sombra:condis','Condis Express · cotejar ticket del mismo día',true,'{"patron":"CONDIS EXPRESS","destino":"Factura de proveedor"}'::jsonb),
 ('sombra:transgourmet','Transgourmet Iber · cotejar recibos o facturas',true,'{"patron":"TRANSGOURMET IBER","destino":"Factura de proveedor"}'::jsonb),
 ('sombra:grau','Vins i Licors Grau · abreviatura del extracto',true,'{"patron":"VINS I LICORS GR","destino":"Factura de proveedor"}'::jsonb)
ON CONFLICT DO NOTHING;
INSERT INTO banco_reglas_conciliacion(clave,nombre)
 SELECT tipo||':'||comercio,etiqueta||' ('||local||')'
 FROM banco_comercios_tpv CROSS JOIN (VALUES('cobros-tpv','Abono TPV'),('comisiones-tpv','Comisión TPV')) AS tipos(tipo,etiqueta)
ON CONFLICT DO NOTHING;
`;

export function validarCriterioConciliacion(entrada) {
 const patron=criterioRegla(entrada?.patron);
 const destino=String(entrada?.destino||'');
 const destinos=new Set(['Factura de proveedor',...categoriasMovimiento(-1),...categoriasMovimiento(1)]);
 if(patron.length<3||!destinos.has(destino)||['Por revisar','Pago a proveedor','Otros'].includes(destino))return null;
 return {patron,destino};
}

export function sugerenciaReglaEditada(m, reglas) {
 const concepto=criterioRegla(m.concepto);
 return reglas.find(r=>{
  const {patron,destino}=r.criterio;
  return concepto.includes(patron)&&(destino===traspaso||
   (destino==='Factura de proveedor'?Number(m.importe)<0:categoriasMovimiento(m.importe).includes(destino)));
 })||null;
}

const claveProveedor = s => String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const referencia = /\b(?:FRA\.?|FRAS\.?|FACTURAS?)\s+\d/i;

export function reglaTpv(m, local) {
 const t=referenciaTpv(m);
 if(!t?.fecha||!local)return null;
 return {clave:t.tipo+':'+t.comercio,nombre:(t.tipo==='cobros-tpv'?'Abono TPV':'Comisión TPV')+' ('+local+')'};
}

export function reglaFactura(m, facturas, propuesta) {
 if(referencia.test(m.concepto)||propuesta?.motivo==='Números de factura indicados en el cargo')
  return {clave:'referencias',nombre:'Números de factura en el concepto',soloPropuesta:true,
   acierto:propuesta?.motivo==='Números de factura indicados en el cargo'||(facturas.length===1&&String(m.concepto).includes(facturas[0].numero_factura))};
 if(/\bTRANSGOURMET\b/i.test(m.concepto)){
  return {clave:'transgourmet',nombre:'Transgourmet · un día hábil tras vencer',
   acierto:!!facturas.length&&facturas.every(f=>proveedorEnConcepto(m,f)&&diasHabilesEntre(f.vencimiento,m.fecha)===1)};
 }
 const fijo=proveedorFijo(m);
 if(!fijo)return null;
 return {clave:'fijo:'+claveProveedor(fijo),nombre:fijo+' · factura del mes',
  acierto:facturas.length===1&&proveedorEnConcepto(m,facturas[0])&&facturas[0].fecha?.slice(0,7)===m.fecha.slice(0,7)};
}

export async function registrarResultadoRegla(c, regla, movimiento, resultado, autor, detalle={}) {
 if(!regla)return;
 await c.query(`INSERT INTO banco_reglas_conciliacion(clave,nombre,solo_propuesta) VALUES($1,$2,$3)
  ON CONFLICT(clave) DO NOTHING`,[regla.clave,regla.nombre,regla.soloPropuesta===true]);
 await c.query('SELECT clave FROM banco_reglas_conciliacion WHERE clave=$1 FOR UPDATE',[regla.clave]);
 const comprobado=await c.query(`INSERT INTO banco_reglas_conciliacion_eventos(regla,movimiento,resultado,autor,detalle)
  VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING id`,[regla.clave,movimiento,resultado,autor,JSON.stringify(detalle)]);
 if(!comprobado.rows.length)return;
 await c.query(`UPDATE banco_reglas_conciliacion SET
  aciertos=aciertos+CASE WHEN $2='acierto' THEN 1 ELSE 0 END,
  racha=CASE WHEN $2='acierto' THEN racha+1 ELSE 0 END,
  correcciones=correcciones+CASE WHEN $2='correccion' THEN 1 ELSE 0 END,
  descartes=descartes+CASE WHEN $2='descarte' THEN 1 ELSE 0 END,
  estado=CASE WHEN $2<>'acierto' THEN 'sombra' ELSE estado END,
  aviso=CASE WHEN $2<>'acierto' AND estado='automatica' THEN 'Devuelta a sombra tras una corrección o descarte.' ELSE aviso END
  WHERE clave=$1`,[regla.clave,resultado]);
}

export async function corregirReglaDeMovimiento(c, id, autor) {
 const rs=await c.query(`SELECT DISTINCT r.clave,r.nombre FROM banco_reglas_conciliacion_eventos e
  JOIN banco_reglas_conciliacion r ON r.clave=e.regla WHERE e.movimiento=$1 AND e.resultado='acierto'
  ORDER BY r.clave`,[id]);
 for(const r of rs.rows)await registrarResultadoRegla(c,r,id,'correccion',autor);
}

export function combinacionExactaUnica(total, importes) {
 if(!Number.isSafeInteger(total)||total<=0||importes.length>60)return false;
 const sumas=new Map([[0,1]]);
 for(const importe of importes){
  if(!Number.isSafeInteger(importe)||importe<=0)return false;
  for(const [s,n] of [...sumas]){
   if(s+importe>total)continue;
   sumas.set(s+importe,Math.min(2,(sumas.get(s+importe)||0)+n));
  }
  if(sumas.size>30000||sumas.get(total)>1)return false;
 }
 return sumas.get(total)===1;
}

export function sinAvisosParaAutomatico(f) {
 const nif=String(f.nif||'').trim().toUpperCase().replace(/^ES(?=[A-Z0-9]{9}$)/,'');
 return f.tipo==='factura'&&!Number(f.pagado)&&!f.empresa_original&&/^https:\/\//.test(f.drive_url||'')&&
  nifValido(nif)&&!esNifPropio(nif)&&!f.revisar&&!f.pago_revision&&!f.iva_aviso&&!f.lineas_aviso&&
  !['duda','duplicado'].includes(f.dup_estado)&&(!f.dup_de||f.dup_estado==='distinta')&&
  !['descuadre','dudas'].includes(f.lineas_estado);
}

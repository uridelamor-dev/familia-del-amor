export const gastos = [
 'Comisiones y gastos bancarios','Intereses y cuotas de préstamos o leasing','Sueldos y nóminas',
 'Seguridad Social','Cuotas de autónomos','Impuestos y tributos AEAT','Tributos locales',
 'Alquileres sin factura','Seguros','Suministros sin factura','Embargos y multas',
 'Retirada de efectivo','Gasto personal o no deducible',
];
export const ingresos = [
 'Cobros de ventas por TPV o datáfono','Plataformas','Ingreso de efectivo',
 'Devoluciones de proveedores','Subvenciones','Préstamo recibido','Aportación de socio o titular',
];
export const traspaso = 'Traspaso interno';
export const MODELO_PENDIENTE = 'Pendiente';
export const REPARTIR_NOMINAS = 'repartir-nominas';
export const modelos = ['303','111','115','130','200','Otros',MODELO_PENDIENTE];
export const conLocal = new Set([gastos[2],gastos[3],gastos[7],gastos[9],gastos[11],ingresos[0],ingresos[1],ingresos[2]]);
export const conPeriodo = new Set([gastos[2],gastos[3],gastos[4],gastos[5],gastos[6],gastos[7],gastos[8],gastos[9],ingresos[0],ingresos[1]]);
const normalizar = s => String(s||'').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().replace(/[^A-Z0-9]+/g,' ').trim();
const reglasCargo = [
 [gastos[0],/\b(COMISION[A-Z]*|MANTENIMIENTO|CUSTODIA|SERV\s*APERT[A-Z]*|DESCUB[A-Z]*|LIQUIDACION CTA CTO)\b/],
 [gastos[4],/\b(CUOTA[A-Z]* (?:DE )?AUTONOMO[A-Z]*|R ?E AUTONOMOS|RETA)\b/],
 [gastos[3],/\b(TGSS|SEG\s*SOCIAL|SEGURIDAD SOCIAL)\b/],
 [gastos[5],/\b(AEAT|AGENCIA TRIBUTARIA|MODELO\s+(?:303|111|115|130|200)|TRIBUTOS)\b/],
 [gastos[2],/\bNOMINA[A-Z]*\b/],
 [gastos[1],/\b(AMORTIZACION PRESTAMO|CUOTA (?:DE )?PRESTAMO|INTERESES PRESTAMO|CUOTA LEASING)\b/],
 [gastos[6],/\b(IBI|TASA MUNICIPAL|TASA BASURAS|PLUSVALIA MUNICIPAL)\b/],
 [gastos[11],/\b(RETIRADA (?:DE )?EFECTIVO|REINTEGRO CAJERO)\b/],
];
const reglasIngreso = [
 [ingresos[0],/\b(LIQ(?:UIDACION)? TPV|ABONO TPV)\b/],
 [ingresos[1],/\b(GLOVO|UBER EATS|JUST EAT)\b/],
 [ingresos[2],/\b(?:INGRESO (?:DE )?|IMPOSICION |IMP )EFECTIVO\b/],
];

export function categoriasMovimiento(importe) {
 return Number(importe)<0 ? [...gastos,'Pago a proveedor',traspaso,'Otros','Por revisar']
  : [...ingresos,traspaso,'Otros','Por revisar'];
}

export function referenciaTpv(m) {
 const match=/^\s*(ON|C\.)\s+(\d{5,15})\s+(\d{2})(\d{2})(?:\s|$)/i.exec(String(m.concepto||''));
 if(!match){
  const sabadell=/^\s*(ABONO TPV|COMISIONES)\s+(\d{10})\s+\d{2}\s+.+\s+\d{8,}\s*$/i.exec(String(m.concepto||''));
  if(!sabadell)return null;
  const cobro=sabadell[1].toUpperCase()==='ABONO TPV';
  if((Number(m.importe)>0)!==cobro)return null;
  return {tipo:cobro?'cobros-tpv':'comisiones-tpv',comercio:sabadell[2],fecha:m.fecha||null,
   fechaVenta:false,categoria:cobro?ingresos[0]:gastos[0]};
 }
 const [,tipo,comercio,dia,mes]=match;
 const cobro=tipo.toUpperCase()==='ON';
 if((Number(m.importe)>0)!==cobro)return null;
 const operacion=Date.parse(m.fecha),ano=Number(String(m.fecha).slice(0,4)),fechaBase='-'+mes+'-'+dia;
 const fechas=[ano-1,ano,ano+1].map(a=>a+fechaBase).filter(f=>{
  const parsed=Date.parse(f);
  return Number.isFinite(parsed)&&new Date(parsed).toISOString().slice(0,10)===f&&Math.abs(parsed-operacion)<=10*86400000;
 });
 return {tipo:cobro?'cobros-tpv':'comisiones-tpv',comercio,fecha:fechas[0]||null,fechaVenta:true,categoria:cobro?ingresos[0]:gastos[0]};
}

const palabrasTraspaso=/\b(?:TRASPAS[A-Z]*|PRESTAMO DEL AMOR|TRANSFER(?:ENCIA)? INMEDIATA|TRANSF(?:ERENCIA)? A SU FAVOR)\b/;
export function buscarOpuestoPorConcepto(m) {
 return palabrasTraspaso.test(normalizar(m.concepto));
}
const fijos=[
 ['Factor Energía','FACTOR ENERGIA'],['Josefina Ordis','JOSEFINA ORDIS'],['Securitas Direct','SECURITAS DIRECT'],
 ['Yoigo','YOIGO'],['A. Adrià Gas','ADRIA GAS'],['Grenke','GRENKE'],['CaixaBank Equipamiento','CAIXABANK EQUIPAMIENTO'],
 ['TPV Solutions','TPV SOLUTIONS'],['Aubrass','AUBRASS'],['Replit','REPLIT'],
];
export function proveedorFijo(m){
 const texto=normalizar(m.concepto);
 return Number(m.importe)<0?fijos.find(([,patron])=>texto.includes(patron))?.[0]||null:null;
}
const importeFijo=new Set(['Grenke','Securitas Direct','Yoigo','Josefina Ordis']);
export const tipoFijo = proveedor => importeFijo.has(proveedor) ? 'fijo' :
 ['Factor Energía','A. Adrià Gas','Aubrass'].includes(proveedor) ? 'variable' : 'por comprobar';
const mesesNomina=['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
export function datosNomina(m){
 const texto=normalizar(m.concepto);
 const partes=/^NOMINA (?:DE )?([A-Z]+) (.+)$/.exec(texto);
 if(!partes)return null;
 const mes=mesesNomina.indexOf(partes[1])+1;
 const anoExplicito=partes[2].match(/\b20\d{2}\b/)?.[0];
 const [anoBanco,mesBanco]=String(m.fecha||'').split('-').map(Number);
 if(!mes||!anoBanco||!mesBanco)return null;
 const ano=anoExplicito||String(mes<=mesBanco+1?anoBanco:anoBanco-1);
 const nombre=partes[2].replace(/\b20\d{2}\b/g,'').trim();
 return nombre?{nombre,periodo:ano+'-'+String(mes).padStart(2,'0')}:null;
}

export function periodoRemesaSalarial(m){
 const fecha=String(m.fecha||'');
 return Number(m.importe)<0&&/^PAG(?:O)? NOMINAS$/.test(normalizar(m.concepto))
  && /^20\d{2}-\d{2}-(?:2[5-9]|3[01])$/.test(fecha)?fecha.slice(0,7):null;
}

export function periodoClasificacion(categoria, fecha) {
 const [ano,mes,dia]=String(fecha||'').split('-').map(Number);
 if(!ano||!mes||!dia)return null;
 if(categoria===gastos[3])return new Date(Date.UTC(ano,mes-2,1)).toISOString().slice(0,7);
 if(categoria===gastos[5]&&dia===20&&[1,4,7,10].includes(mes))
  return mes===1 ? (ano-1)+'-T4' : ano+'-T'+((mes-1)/3);
 return null;
}
/**
 * Un movimiento de varios locales, dicho por una persona. PURO.
 * Con importes: tienen que sumar el movimiento al céntimo. Sin importes: se anotan los locales y
 * NO se inventa un reparto. Devuelve {reparto, nota} o {error}.
 */
export function repartoManual(importe, partes, canonizar = (l) => l) {
 if(!Array.isArray(partes)||partes.length<2||partes.length>12)return {error:'Elige al menos dos locales.'};
 const filas=partes.map(p=>({local:canonizar(p?.local)||null,importe:p?.importe??null}));
 if(filas.some(f=>!f.local)||new Set(filas.map(f=>f.local)).size!==filas.length)return {error:'Revisa los locales elegidos.'};
 if(filas.every(f=>f.importe===null))
  return {reparto:null,nota:'Varios locales, sin desglosar: '+filas.map(f=>f.local).join(', ')};
 if(filas.some(f=>!Number.isSafeInteger(f.importe)||f.importe<=0))return {error:'Escribe cuánto es de cada local.'};
 if(filas.reduce((s,f)=>s+f.importe,0)!==Math.abs(Number(importe)))return {error:'Los importes de los locales no suman el total.'};
 return {reparto:filas.map(f=>({local:f.local,importe:f.importe*Math.sign(Number(importe))})),nota:null};
}
export function repartirPorCoste(importe, costes) {
 const total = costes.reduce((suma,x)=>suma+x.coste,0);
 if(!total || !Number.isSafeInteger(importe))return [];
 const objetivo=Math.abs(importe);
 const filas=costes.map(({local,coste})=>{
  const cuota=BigInt(objetivo)*BigInt(coste);
  return {local,importe:Number(cuota/BigInt(total)),resto:cuota%BigInt(total)};
 }).sort((a,b)=>a.resto===b.resto?a.local.localeCompare(b.local):a.resto>b.resto?-1:1);
 const faltan=objetivo-filas.reduce((s,x)=>s+x.importe,0);
 return filas.map(({local,importe:parte},i)=>({local,importe:(parte+Number(i<faltan))*Math.sign(importe)}));
}

export function sugerenciaMovimiento(m, reglas=[]) {
 const tpv=referenciaTpv(m);
 if(tpv)return tpv;
 const texto=normalizar(m.concepto), signo=Number(m.importe)<0?-1:1;
 const regla=reglas.find(r=>(r.signo===signo||r.signo===0)&&r.patron&&texto.includes(r.patron));
 const categoria=regla?.categoria || (/\bTRASPAS[A-Z]*\b/.test(texto) ? traspaso
  : (signo<0?reglasCargo:reglasIngreso).find(([,re])=>re.test(texto))?.[0]);
 return categoria?{categoria,modelo:categoria===gastos[5]?texto.match(/\b(303|111|115|130|200)\b/)?.[1]||null:null,
  ...(periodoClasificacion(categoria,m.fecha)?{periodo:periodoClasificacion(categoria,m.fecha)}:{})}:null;
}
export function criterioRegla(texto) {
 return normalizar(texto).slice(0,120);
}
export function planClasificacionConocida(m,{comercios,nominas,reglas=[]}) {
 if(m.revisado||m.traspaso_con||m.sin_factura||m.clasificacion_nota?.trim())return null;
 const tpv=referenciaTpv(m);
 const localTpv=tpv&&comercios.get(tpv.comercio);
 if(tpv?.fecha&&localTpv)return {clave:tpv.tipo+':'+tpv.comercio,categoria:tpv.categoria,
  local:localTpv,periodo:tpv.fecha.slice(0,7),fecha:tpv.fecha,comercio:tpv.comercio};
 if(tpv)return null;
 const texto=normalizar(m.concepto),signo=Math.sign(Number(m.importe));
 const coincidencias=reglas.filter(r=>r.signo===signo && r.automatico &&
  (texto===r.patron||texto.startsWith(r.patron+' ')));
 const regla=coincidencias[0];
 if(coincidencias.some(r=>r.categoria!==regla.categoria||r.local!==regla.local||r.modelo!==regla.modelo))return null;
 const nomina=signo<0?datosNomina(m):null;
 if(nomina){
  const local=nominas.get(JSON.stringify([m.empresa,nomina.nombre]));
  if(local&&(!regla||regla.categoria===gastos[2]))return {clave:'clasificacion:nomina',categoria:gastos[2],local,periodo:nomina.periodo};
 }
 const aeat=signo<0&&/^(?:AEAT|AGENCIA TRIBUTARIA|MODELO)\b/.test(texto)&&sugerenciaMovimiento(m);
 const fiscal=aeat?.categoria===gastos[5]&&aeat.modelo&&aeat.periodo?aeat:null;
 const categoria=regla?.categoria||fiscal?.categoria;
 if(!categoria||!categoriasMovimiento(m.importe).includes(categoria)||
  ['Pago a proveedor','Por revisar','Por clasificar','Otros',traspaso].includes(categoria))return null;
 const local=regla?.local||null;
 const periodo=(categoria===gastos[5]?fiscal?.periodo:periodoClasificacion(categoria,m.fecha)||m.fecha.slice(0,7))||null;
 const modelo=regla?.modelo||fiscal?.modelo||null;
 if(conLocal.has(categoria)&&!local||conPeriodo.has(categoria)&&!periodo||
  categoria===gastos[5]&&(!modelos.includes(modelo)||modelo===MODELO_PENDIENTE))return null;
 return {clave:regla?'clasificacion:concepto:'+regla.id:'clasificacion:aeat',categoria,local,periodo,modelo};
}
export function sePuedeBuscarFactura(m, reglas=[]) {
 if(Number(m.importe)>=0 || m.sin_factura || m.traspaso_con) return false;
 if(m.revisado && !['Pago a proveedor','Por revisar'].includes(m.categoria))return false;
 const sugerencia=sugerenciaMovimiento(m,reglas);
 return !sugerencia || ['Pago a proveedor','Por revisar'].includes(sugerencia.categoria);
}
export function fechaCercaDelCargo(m, f) {
 const cargo=Date.parse(m.fecha), factura=Date.parse(f.fecha), vence=Date.parse(f.vencimiento);
 if(!Number.isFinite(cargo)||!Number.isFinite(factura))return false;
 const dia=86400000, inicio=cargo-90*dia, fin=cargo+30*dia;
 return factura<=cargo && (factura>=inicio || vence>=inicio&&vence<=fin);
}
export const CLASIFICACION_SCHEMA = `
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS sin_factura BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS clasificacion_local TEXT;
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS clasificacion_reparto JSONB;
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS clasificacion_periodo TEXT;
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS clasificacion_modelo TEXT;
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS clasificacion_nota TEXT;
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS clasificacion_fecha DATE;
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS clasificacion_comercio TEXT;
CREATE TABLE IF NOT EXISTS banco_comercios_tpv (
 comercio TEXT PRIMARY KEY,local TEXT NOT NULL,autor TEXT NOT NULL,actualizado TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO banco_comercios_tpv(comercio,local,autor) VALUES
 ('0354726853','La Tapeta - Blanes','Dirección · 01/12/2026'),
 ('367473113','La Tapeta - Lloret','Dirección · 01/12/2026'),
 ('367798139','La Tapeta - Girona','Dirección · 01/12/2026')
 ON CONFLICT(comercio) DO NOTHING;
CREATE TABLE IF NOT EXISTS banco_nominas_local (
 empresa TEXT NOT NULL,nombre TEXT NOT NULL,local TEXT NOT NULL,autor TEXT NOT NULL,
 actualizado TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY(empresa,nombre)
);
ALTER TABLE banco_movimientos ADD COLUMN IF NOT EXISTS traspaso_con BIGINT REFERENCES banco_movimientos(id);
CREATE TABLE IF NOT EXISTS banco_propuestas_descartadas (
 movimiento_id BIGINT NOT NULL REFERENCES banco_movimientos(id),factura_id INTEGER NOT NULL,
 autor TEXT NOT NULL,creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY (movimiento_id,factura_id)
);
CREATE TABLE IF NOT EXISTS banco_grupos_descartados (
 movimiento_id BIGINT NOT NULL REFERENCES banco_movimientos(id),facturas TEXT NOT NULL,
 autor TEXT NOT NULL,creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),PRIMARY KEY (movimiento_id,facturas)
);
ALTER TABLE banco_propuestas_descartadas ADD COLUMN IF NOT EXISTS motivo TEXT;
ALTER TABLE banco_propuestas_descartadas ADD COLUMN IF NOT EXISTS token_deshacer UUID;
ALTER TABLE banco_grupos_descartados ADD COLUMN IF NOT EXISTS motivo TEXT;
ALTER TABLE banco_grupos_descartados ADD COLUMN IF NOT EXISTS token_deshacer UUID;
CREATE TABLE IF NOT EXISTS banco_reglas_concepto (
 id SERIAL PRIMARY KEY,patron TEXT NOT NULL,signo INTEGER NOT NULL DEFAULT 0,categoria TEXT NOT NULL,
 autor TEXT NOT NULL,actualizado TIMESTAMPTZ NOT NULL DEFAULT now(),UNIQUE(patron,signo)
);
`;

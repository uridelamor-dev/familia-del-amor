import {AMBITO_EVENTOS, nombreParaCompras} from './imputacion-compras.js';
import {createHash} from 'node:crypto';
import {normNif, nifValido} from './emisor.js';
import {proponerLocalCompra, TITULARES_LOCALES} from './reglas-local-compra.js';
import {canonizarLocal} from './local-canonico.js';
import {tipoPorTitulo, esDocumentoPrevioFactura, tituloFacturaCombinado} from './tipo-documento.js';
import {fechaValida} from './calidad.js';
import {referenciasAlbaranValidas} from './referencias-albaran.js';
import {albaranParaFactura, cotejarNumeros, diferenciaAlbaranesRelevante} from './albaranes-vinculos.js';
import {contextoIdentidadAuto,identificarAuto,inferirTitularSinNif} from './autoregistro-identidad.js';

export const AUTOREGISTRO_SCHEMA = `
CREATE TABLE IF NOT EXISTS compras_reglas_aprendidas (
 id bigserial PRIMARY KEY, nif text NOT NULL, datos jsonb NOT NULL,
 autor text NOT NULL, creado timestamptz NOT NULL DEFAULT now(),
 retirado timestamptz
);
CREATE INDEX IF NOT EXISTS compras_reglas_aprendidas_nif ON compras_reglas_aprendidas(nif) WHERE retirado IS NULL;
`;

export const protegida = id => ['3147','3025'].includes(String(id));
const valor = v => v == null || String(v).trim()==='' ? NaN : Number(v);
const cents = v => Math.round(valor(v)*100);
const numero = v => String(v??'').trim().normalize('NFKC').toUpperCase();
export const patronNumero = v => numero(v).replace(/\d/g,'#');
const normal = v => String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const motivos = {
 protegido:['original','Documento reservado'],
 sin_original:['original','Falta el documento original'],
 fecha:['fecha','Confirma la fecha de emisión impresa'],
 fiscal:['total','Comprueba bases, IVA, recargos y retenciones frente al total impreso'],
 emisor:['nif_proveedor','Confirma el NIF y el nombre impresos del proveedor en el maestro'],
 receptor:['nif_receptor','Identifica el NIF impreso del titular receptor'],
 local:['local','¿Qué local?'],
 reparto:['local','Faltan ventas de algún local para calcular el reparto del mes'],
 numero:['numero_factura','Confirma el número completo y el formato impreso'],
 tipo:['tipo','Confirma el tipo impreso del documento'],
 foto:['imagen','Pedir foto nueva'],
 paginas:['imagen','Identifica qué páginas faltan o pertenecen a la misma factura'],
 duplicado:['numero_factura','Hay una compra con el mismo número. Comprueba el titular, el local y el importe.'],
 lectura:['original','Falta una lectura comprobable del original'],
 albaranes:['total','Comprueba los albaranes citados y su diferencia con la factura']
};
export function pendiente(codigo,texto){
 const [campo,defecto]=motivos[codigo];
 return {accion:'revisar',codigo,campo,motivo:texto||defecto};
}
const proveedoresLocal = new Map([
 ['agraria','La Tapa Ibérica - Tordera'],['tornamorell','La Tapa Ibérica - Tordera'],
 ['papeles salvi',"Botiga d’en Mateu - Tordera"],['allianz','Tribeca - Palafolls']
]);

export function fechaParaAutoRegistro(raw,recepcion,hoy,corroborada){
 const parse=v=>{
   if(fechaValida(v) && String(v).length===10)return v;
   const m=String(v??'').trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
   const iso=m&&[m[3],m[2].padStart(2,'0'),m[1].padStart(2,'0')].join('-');
   return fechaValida(iso)?iso:null;
 };
 const iso=parse(raw), recibida=parse(recepcion);
 if(!iso||!recibida||!fechaValida(hoy))return null;
 const distancia=v=>(Date.parse(v)-Date.parse(recibida))/86400000;
 const plausible=v=>fechaValida(v)&&distancia(v)>=-90&&distancia(v)<=3;
 if(plausible(iso))return {fecha:iso,regla:'fecha de emisión'};
 const [a,m,d]=iso.split('-'), anio=recibida.slice(0,4);
 const candidatos=[
  {fecha:[a,d,m].join('-'),regla:'día y mes intercambiados'},
  {fecha:[anio,m,d].join('-'),regla:'año ajustado al de recepción'},
  {fecha:[anio,d,m].join('-'),regla:'día y mes intercambiados y año de recepción'},
 ].filter(c=>plausible(c.fecha));
 const otra=parse(corroborada);
 return candidatos.find(c=>c.fecha===otra)||candidatos[0]||null;
}
// «LA TAPETA GIRONA», «TRIBECA (MATEO DEL AMOR)»: el papel nombra el local en el bloque del cliente. Solo si lleva el nombre de la casa:
// «Girona» suelto puede ser la provincia. Si nombra dos, o uno de otro titular, no se elige.
const NOMBRE_CASA=/\b(?:tapeta|cooperativa|tapa iberica|tribeca|can mateu|botiga d en mateu)\b/;
export function localPorNombre(d,permitidos){
 const nombrados=new Set([d.nombre_receptor,d.local_receptor,d.pedido_por,d.direccion_entrega].filter(v=>NOMBRE_CASA.test(normal(v))).map(v=>canonizarLocal(v)).filter(Boolean));
 return nombrados.size===1&&permitidos.includes([...nombrados][0])?[...nombrados][0]:null;
}
export function localParaAutoRegistro(d,{reglasEntrega,reglas=[],historial=[],canalLocal,imputacion}={}){
 const titular=normNif(d.nif_receptor), permitidos=TITULARES_LOCALES[titular]||[];
 const entrega=proponerLocalCompra(d,reglasEntrega);
 if(entrega?.conflicto)return pendiente('local',entrega.motivo);
 if((d.direccion_entrega||d.pedido_por)&&entrega?.local&&entrega.motivo!=='Este titular solo tiene un local.')
  return {local:entrega.local,regla:entrega.motivo};
 const nombrado=localPorNombre(d,permitidos);
 if(nombrado)return {local:nombrado,regla:'nombre del local impreso'};
 const codigo=numero(d.codigo_cliente);
 if(codigo){
  const candidatos=new Set([...reglas.filter(r=>r.receptor===titular&&numero(r.codigo)===codigo),
   ...historial.filter(r=>normNif(r.receptor)===titular&&numero(r.codigo)===codigo)].map(r=>r.local).filter(l=>permitidos.includes(l)));
  if(candidatos.size>1)return pendiente('local','El mismo código de cliente aparece en varios locales');
  if(candidatos.size===1)return {local:[...candidatos][0],regla:'código de cliente '+codigo};
  if(titular==='B70799135'&&codigo==='1011721'&&/\bcoca cola\b/.test(normal(d.proveedor)))
   return {local:'La Tapeta - Blanes',regla:'Coca-Cola · código de cliente 1011721'};
 }
 const direccion=normal(d.direccion_entrega), exactas=new Set(reglas
  .filter(r=>r.receptor===titular&&r.direccion&&normal(r.direccion)===direccion&&permitidos.includes(r.local)).map(r=>r.local));
 if(exactas.size>1)return pendiente('local','La dirección tiene dos reglas aprendidas incompatibles');
 if(exactas.size===1)return {local:[...exactas][0],regla:'dirección confirmada'};
 const recordados=new Set(reglas.filter(r=>r.receptor===titular&&r.recordarTitular&&permitidos.includes(r.local)).map(r=>r.local));
 if(recordados.size>1)return pendiente('local','Hay dos locales guardados para el mismo proveedor y titular');
 if(recordados.size===1)return {local:[...recordados][0],regla:'local recordado para el proveedor y el titular'};
 if(imputacion?.modo==='fijo'&&permitidos.includes(imputacion.local))
  return {local:imputacion.local,regla:'local fijo de la ficha del proveedor'};
 const nombre=normal(d.proveedor);
 const regla=[...proveedoresLocal].find(([alias])=>(' '+nombre+' ').includes(' '+alias+' '));
 if(regla){
  const local=canonizarLocal(regla[1]);
  if(permitidos.includes(local))return {local,regla:'proveedor '+regla[0]};
 }
 const asignado=canonizarLocal(canalLocal);
 if(permitidos.includes(asignado))return {local:asignado,regla:'canal de WhatsApp'};
 if(permitidos.length===1)return {local:permitidos[0],regla:'único local del titular'};
 if(imputacion?.modo==='comun'&&permitidos.length>1)
  return {local:permitidos[0],regla:imputacion.origen,comun:true};
 const cuentas=new Map();
 for(const h of historial)if(normNif(h.receptor)===titular && permitidos.includes(h.local)){
  if(!cuentas.has(h.local))cuentas.set(h.local,0);
  cuentas.set(h.local,cuentas.get(h.local)+1);
 }
 const registrados=[...cuentas.values()].reduce((s,n)=>s+n,0);
 const frecuente=[...cuentas].find(([,n])=>n*5>=registrados*4);
 if(registrados>=3 && frecuente)return {local:frecuente[0],regla:'historial del proveedor con el titular ('+frecuente[1]+' de '+registrados+')'};
 return {...pendiente('local'),locales:permitidos};
}

export function cuadraFiscalAutomatico(d){
 const filas=d.iva_desglose?.length?d.iva_desglose:
  [{base:d.base_imponible,tipo:d.porcentaje_iva,cuota:d.cuota_iva}];
 if(d.tipo==='albaran' && [d.total,d.base_imponible,d.cuota_iva].every(v=>v==null||v===''))return true;
 if(!Array.isArray(filas)||!filas.length)return false;
 const base=filas.reduce((n,f)=>n+cents(f.base),0), iva=filas.reduce((n,f)=>n+cents(f.cuota),0);
 if(!filas.every(f=>Number.isFinite(valor(f.tipo))&&valor(f.tipo)>=0&&valor(f.tipo)<=100&&
    Math.abs(cents(valor(f.base)*valor(f.tipo)/100)-cents(f.cuota))<=2))return false;
 const recargos=filas.some(f=>f.recargo!=null)?filas.reduce((n,f)=>n+cents(f.recargo??0),0):cents(d.recargo_equivalencia??0);
 return Math.abs(base-cents(d.base_imponible))<=2&&Math.abs(iva-cents(d.cuota_iva))<=2&&
  Math.abs(recargos-cents(d.recargo_equivalencia??0))<=2&&
  Math.abs(base+iva+recargos-cents(d.retencion??0)+cents(d.otros_cargos??0)-cents(d.total))<=2;
}
export const admiteTitularPorEntrega = tipo => ['albaran','ticket','otro'].includes(tipo);

export function decidirAutoRegistro({id,datos,segunda,avisos=[],original=true,canal,local,creado,error}, contexto){
 if(protegida(id))return pendiente('protegido');
 if(!original)return pendiente('sin_original');
 if(!datos)return error ? {accion:'reintentar',codigo:'lectura',motivo:'Reintentar la lectura del original'}:pendiente('lectura');
 const identidad=contexto.identidad||identificarAuto(datos,segunda,contextoIdentidadAuto());
 const d={...datos,proveedor:identidad.proveedor||datos.proveedor,nif_proveedor:identidad.nif||null,
  nif_receptor:identidad.receptor||null};
 const nif=normNif(d.nif_proveedor);
 const eventos=contexto.eventos||identidad.eventos;
 if(avisos.some(a=>['varias_facturas','paginas_ausentes'].includes(a.codigo)))return pendiente('paginas');
 if(['ilegible','recortada'].includes(d.calidad_imagen))return pendiente('foto');
 if(identidad.grupo)return {accion:'descartar',codigo:'venta_propia',motivo:'El nombre impreso del emisor pertenece al grupo',datos:d};
 if(identidad.conflicto)return pendiente('emisor','El NIF impreso del emisor no coincide con la ficha. Comprueba el original.');
 const proforma=esDocumentoPrevioFactura(d), combinado=tituloFacturaCombinado(d.titulo_documento);
 if(!proforma&&!combinado)d.tipo=tipoPorTitulo(d);
 if(identidad.receptorConflictivo)return pendiente('receptor','Las lecturas indican titulares distintos. Comprueba el receptor impreso.');
 if(!d.nif_receptor&&admiteTitularPorEntrega(d.tipo))
  d.nif_receptor=inferirTitularSinNif(d,canal,local,contexto.reglasEntrega)||null;
 const receptor=normNif(d.nif_receptor);
 const titular=eventos?{local:AMBITO_EVENTOS,regla:'Titular de eventos (Viva la Pepa)'}:
  localParaAutoRegistro(d,{...contexto,canalLocal:canal==='WhatsApp'?local:null});
 const consistente=!segunda||(numero(d.numero_factura)===numero(segunda.numero_factura)
  &&(cents(d.total)||0)===(cents(segunda.total)||0));
 const coincidencias=!proforma&&!combinado&&nif&&d.numero_factura?(contexto.duplicados||[]).filter(f=>
  !f.reservada&&numero(f.numero_factura)===numero(d.numero_factura)):[];
 if(coincidencias.length){
  const seguros=coincidencias.filter(f=>f.local===titular.local&&normNif(f.receptor)===receptor&&f.tipo===d.tipo
   &&Number.isFinite(cents(d.total))&&cents(f.total)===cents(d.total));
  if(!consistente||seguros.length!==1||coincidencias.length!==1)return pendiente('duplicado');
  return {accion:'duplicado',codigo:'nif_numero_total',motivo:'Mismo NIF, número e importe',compraId:seguros[0].id,local:titular.local,datos:d};
 }
 const localDuplicado=titular.local||canonizarLocal(local);
 const identidadLote=consistente&&!proforma&&!combinado&&nif&&receptor&&localDuplicado&&d.numero_factura&&(Number.isFinite(cents(d.total))||d.tipo==='albaran')
  ?JSON.stringify([nif,receptor,localDuplicado,numero(d.numero_factura),cents(d.total),d.tipo]):null;
 const revisar=(codigo,motivo)=>({...pendiente(codigo,motivo),identidadLote,
  ...(titular.local?{local:titular.local,motivoLocal:titular.regla}:{})});
 const emision=fechaValida(d.fecha)?Date.parse(d.fecha):NaN;
 const recibida=fechaValida(creado)?Date.parse(creado):NaN;
 if(Number.isFinite(emision)&&Number.isFinite(recibida)){
  const limite=new Date(recibida);
  limite.setUTCMonth(limite.getUTCMonth()-6);
  const corregida=fechaParaAutoRegistro(d.fecha,creado,contexto.hoy,segunda?.fecha);
  if(emision<limite.getTime()&&(!segunda?.fecha||segunda.fecha===d.fecha||corregida?.fecha!==segunda.fecha))
   return revisar('fecha','Documento antiguo · comprueba la fecha impresa');
 }
 if(!d.proveedor||nif&&!nifValido(nif)||nif&&!contexto.maestro&&!identidad.maestro&&!contexto.altaProveedor)return revisar('emisor');
 if(!TITULARES_LOCALES[receptor]&&!eventos)return revisar('receptor');
 if(!consistente)
  return revisar('lectura','Las lecturas discrepan en número o importe');
 if(!nif&&(!contexto.sinNifAcreditado||nombreParaCompras(d.proveedor)!==nombreParaCompras(segunda?.proveedor)))
  return revisar('emisor','Confirma si el original incluye un NIF de emisor');
 if(!titular.local)return {...titular,identidadLote};
 const fecha=fechaParaAutoRegistro(d.fecha,creado,contexto.hoy,segunda?.fecha);
 if(!fecha)return revisar('fecha');
 if(proforma){
  if(!esDocumentoPrevioFactura(segunda)||!d.numero_factura||!nif)return revisar('tipo','Confirma el número y emisor de la proforma');
  return {accion:'provisional',codigo:'proforma',motivo:'Provisional, a la espera de factura definitiva',local:titular.local,datos:d};
 }
 if(combinado||!['factura','ticket','albaran','abono','otro'].includes(d.tipo))return revisar('tipo');
 d.fecha=fecha.fecha;
 if(!cuadraFiscalAutomatico(d)||segunda&&!cuadraFiscalAutomatico({...segunda,tipo:d.tipo}))
  return revisar('fiscal');
 const patron=patronNumero(d.numero_factura);
 const ticketGuissona=nif==='A25445131'&&d.tipo==='ticket'&&/^2627-[A-Z0-9]+-\d+$/i.test(numero(d.numero_factura));
 if(!patron.includes('#')||!ticketGuissona&&!(contexto.patrones||[]).includes(patron)&&
   !(contexto.altaProveedor&&contexto.patrones?.length===0&&segunda&&numero(d.numero_factura)===numero(segunda.numero_factura)))
  return revisar('numero');
 const tiposIva=(d.iva_desglose||[]).map(r=>Number(r.tipo));
 const reglasFormato=(contexto.reglas||[]).filter(r=>r.tipo===d.tipo&&r.patron===patron&&r.ivas?.length);
 const mismosIvas=contexto.amplio&&segunda&&JSON.stringify(tiposIva)===JSON.stringify((segunda.iva_desglose||[]).map(r=>Number(r.tipo)))&&tiposIva.every(t=>[0,2,4,5,7.5,10,21].includes(t));
 if(!mismosIvas&&tiposIva.length&&reglasFormato.length&&!reglasFormato.some(r=>tiposIva.every(t=>r.ivas.includes(t))))
  return revisar('fiscal','Los tipos de IVA impresos difieren del formato confirmado de este proveedor');
 const pruebas=[titular.regla,fecha.regla,nif?(contexto.altaProveedor?'alta con NIF impreso y validado':'NIF del maestro'):'Emisor sin NIF impreso','cuadro fiscal y formato de número'];
 if(referenciasAlbaranValidas(d.referencias_albaranes).length)pruebas.push('referencias de albarán impresas');
 return {accion:'registrar',codigo:'confianza',motivo:pruebas.join(' · '),local:titular.local,datos:d,comun:titular.comun,reglaLocal:titular.regla,eventos,identidadLote,altaProveedor:contexto.altaProveedor,sinNif:!nif};
}

export const firmaPrevista = filas => createHash('sha256').update(JSON.stringify(filas.map(f=>[f.id,f.version,f.accion,f.motivo,f.local,f.compraId,f.recepcionOriginal,f.albaranes,f.imputacion,f.eventos,f.datos]))).digest('hex');

export function fechasAlbaranesImpresas(d){
 return Array.isArray(d?.fechas_albaranes)?[...new Set(d.fechas_albaranes.filter(v=>typeof v==='string'&&v.length===10&&fechaValida(v)))].slice(0,200):[];
}
export function planAlbaranesAuto(f,filas,descartes=new Set(),{admitirFaltantes=false}={}){
 filas=filas.filter(a=>!protegida(a.id));
 const {referencias,coincidencias,faltantes,ambiguas,noDisponibles}=cotejarNumeros(f,filas,descartes);
 const seleccion=[...coincidencias];
 const fechas=referencias.length?[]:fechasAlbaranesImpresas(f);
 if(!referencias.length&&!fechas.length)return null;
 if((faltantes.length&&!admitirFaltantes)||ambiguas.length||noDisponibles.length)
  return pendiente('albaranes','Albaranes sin coincidencia única: '+[...faltantes,...ambiguas,...noDisponibles].join(', '));
 for(const fecha of fechas){
  const candidatos=filas.filter(a=>a.fecha===fecha&&albaranParaFactura(f,a)&&
    (!a.conciliado_con||String(a.conciliado_con)===String(f.id))&&!descartes.has(String(a.id)));
  if(!candidatos.length&&admitirFaltantes){faltantes.push(fecha);continue;}
  if(candidatos.length!==1||!candidatos[0].numero_factura)
   return pendiente('albaranes','El albarán citado del '+fecha+' no tiene coincidencia única');
  seleccion.push(candidatos[0]);
 }
 if(faltantes.length&&admitirFaltantes)return {
  ids:referencias.length?seleccion.map(a=>a.id):[],faltantes,fechas,
  ...(referencias.length?{referencias:seleccion.map(a=>a.numero_factura)}:{})
 };
 if(referencias.length && seleccion.length && seleccion.every(a=>[a.total,a.base_imponible,a.cuota_iva].every(v=>v==null||v==='')))
  return {ids:seleccion.map(a=>a.id),diferencia:null};
 const base=cents(f.base_imponible), importes=seleccion.map(a=>cents(a.base_imponible));
 if(referencias.length && seleccion.some(a=>[a.total,a.base_imponible,a.cuota_iva].every(v=>v==null||v===''))){
  const sinValorar=seleccion.filter(a=>[a.total,a.base_imponible,a.cuota_iva].every(v=>v==null||v===''));
  return {ids:sinValorar.map(a=>a.id),diferencia:null,referencias:sinValorar.map(a=>a.numero_factura)};
 }
 if(!Number.isFinite(base)||!importes.every(Number.isFinite))return pendiente('albaranes','Falta la base de algún albarán citado');
 const diferencia=base-importes.reduce((n,v)=>n+v,0);
 if(diferenciaAlbaranesRelevante(base/100,diferencia/100))
  return pendiente('albaranes','Diferencia entre bases: '+(diferencia/100).toFixed(2)+' €');
 return {ids:seleccion.map(a=>a.id),diferencia:diferencia/100,...(fechas.length?{fechas,referencias:seleccion.map(a=>a.numero_factura)}:{})};
}

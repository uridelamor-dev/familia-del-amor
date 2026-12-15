import {nifValido,normNif} from './emisor.js';
import {tipoPorTitulo} from './tipo-documento.js';
import {fechasDelTexto} from './fecha-documento.js';
const limpio=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const noEmision=/congel|caduc|consum.*prefer|fabric|lote|trazab|pedido|vencim|pago|impres|recepcion/;
const texto=v=>typeof v==='string'&&v.trim().length>0;
// Solo lee un importe literal; no obtiene el total a partir de productos ni impuestos.
function importeLiteral(value) {
 if(!texto(value))return null;
 let s=value.trim().replace(/(?:EUR|€)/gi,'').replace(/\s/g,'');
 if(/^\(.*\)$/.test(s))s='-'+s.slice(1,-1);
 if(!/^[+-]?\d+(?:[.,]\d+)*$/.test(s))return null;
 if(s.includes(',')&&s.includes('.')) {
  const decimal=s.lastIndexOf(',')>s.lastIndexOf('.')?',':'.';
  s=s.replace(decimal===','?/\./g:/,/g,'').replace(',','.');
 } else if(/^[+-]?\d{1,3}(?:[.,]\d{3})+$/.test(s))s=s.replace(/[.,]/g,'');
 else s=s.replace(',','.');
 return Number.isFinite(Number(s))?Number(s):null;
}
export function avisosEvidenciaCabecera(d={}) {
 // Las lecturas antiguas no tenían estos campos. La entrada nueva los exige;
 // una corrección humana validada deja de depender de la evidencia OCR anterior.
 if(d._exigirEvidenciaCabecera!==true)return [];
 const avisos=[],add=(campo,texto)=>avisos.push({campo,texto});
 const f=d.evidencia_fecha;
 if(!f||!texto(f.etiqueta)||!texto(f.texto)||!texto(f.ubicacion))add('fecha','Falta identificar la etiqueta y ubicación de la fecha de emisión en el original.');
 else if(noEmision.test(limpio(f.etiqueta)) || /producto|lote|trazab/.test(limpio(f.ubicacion)))add('fecha','La fecha elegida procede de un pedido, lote, producto u otra fecha auxiliar; comprueba la fecha de emisión de la cabecera.');
 else {
  const fechas=fechasDelTexto(f.texto);
  if(!/fecha|data|date|emision|expedicion/.test(limpio(f.etiqueta)) || fechas.length!==1 || fechas[0].iso!==d.fecha)add('fecha','La evidencia de la fecha no coincide con la emisión leída. Comprueba la cabecera del documento.');
 }
 // Un albarán realmente sin valorar no necesita inventar un total ni evidencia monetaria.
 if(d.total==null||d.total==='')return avisos;
 const t=d.evidencia_total, literal=importeLiteral(t?.importe_texto);
 const ubicacion=limpio(t?.ubicacion);
 // Una fila del cuadro fiscal no es una línea de producto. Se exige contexto
 // explícito del resumen; la palabra «línea» aislada sigue siendo insuficiente.
 const cuadroFiscal=/(?:cuadro|recuadro|resumen)/.test(ubicacion) && /(?:totales|impuestos|fiscal|total factura|total documento)/.test(ubicacion);
 const lineaProducto=/producto|articulo/.test(ubicacion) || (/linea/.test(ubicacion) && !cuadroFiscal);
 const abonoExplicito=/^(abono|nota de credito|credit note)$/.test(limpio(d.titulo_documento).trim()) || d._evidenciaAbono?.abono===true;
 const importeContrastado=literal>0 && Number(d.total)<0 && abonoExplicito ? -literal : literal;
 if(!t||!texto(t.etiqueta)||!texto(t.ubicacion)||literal==null)add('total','Falta el importe literal y la ubicación del total del documento; no sirve el neto de una línea.');
 else if(/subtotal|base|neto/.test(limpio(t.etiqueta)) || !/total|a pagar|a cobrar|importe final|liquido/.test(limpio(t.etiqueta)) || lineaProducto)add('total','El importe procede de una base, subtotal o línea; comprueba el cuadro de totales del documento.');
 else if(!Number.isFinite(Number(d.total)) || Math.abs(importeContrastado-Number(d.total))>0.000001)add('total','El total leído no coincide con el importe literal del cuadro de totales.');
 return avisos;
}

export function esAvisoFactura(original,datos={}) {
 const t=limpio(original);
 return Boolean(t && datos.total==null && datos.base_imponible==null && datos.cuota_iva==null
  && !datos.numero_factura && !datos.lineas?.some(l=>l.importe!=null || l.importe_neto!=null)
  && /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|es|cat)\b)/.test(t)
  && /(?:revis[ea]n?|consult[ea]n?|descarg[au][a-z]*|acced[ea][a-z]*|disponible)[^\n]{0,100}\b(?:documento|factura|enlace|doc)\b/.test(t)
  && !/(?:\btotal\b|\biva\b)\s*[:=]?\s*(?:eur\s*|€\s*)?[-+]?\d|\d+[.,]\d{2}\s*(?:€|eur\b)|(?:factura|albaran)\s+n[ºoú]/.test(t));
}

export function aplicarEvidenciaCompra(lectura,original='') {
 const d={...lectura};
 d.tipo=tipoPorTitulo(d);
 const normal=v=>String(v||'').trim().toUpperCase();
 const cabecera=limpio(original).split(/\r?\n/).slice(0,55).join('\n');
 const etiqueta=d.tipo==='albaran'
  ? /(?:\balbaran?\b|\bnota (?:de entrega|entrega|entr\.?))/
  : /\bfactura\b/;
 const impresas=cabecera.split('\n').flatMap(linea=>{
  const titulo=linea.trim().match(/^(?:(?:n(?:um(?:ero)?)?\.?|n[º°])\s*(?:de|d['’])?\s*)?(albaran?|factura|nota (?:de entrega|entrega|entr\.?))(?:\s*(?:n(?:um(?:ero)?)?\.?|n[º°]))?\s*[:#]?\s+([a-z0-9][a-z0-9/-]*)(?=\s|$)/i);
  return titulo && etiqueta.test(titulo[1]) && /\d/.test(titulo[2]) ? [titulo[2].toUpperCase()] : [];
 });
 const auxiliares=[d.codigo_cliente,d.numero_pedido,
  /cliente|pedido|producto|lote|trazab/.test(limpio(d.evidencia_numero?.etiqueta))?d.evidencia_numero?.texto:null];
 const numero=normal(d.numero_factura);
 const compacto=numero.replace(/[\s.:-]/g,'');
 const esIban=valor=>{
  const iban=valor.replace(/\s+/g,'');
  if(!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban))return false;
  if(iban.startsWith('ES'))return /^ES\d{22}$/.test(iban);
  const girado=iban.slice(4)+iban.slice(0,4);
  return [...girado].reduce((r,c)=>/\d/.test(c)?(10*r+Number(c))%97:(100*r+c.charCodeAt(0)-55)%97,0)===1;
 };
 const auxiliar=valor=>nifValido(valor) || [d.nif_proveedor,d.nif_receptor].some(n=>n&&normNif(n)===normNif(valor))
   || /^(?:COPIA|DUPLICADO)$|^\d{1,2}[./-]\d{1,2}[./-](?:\d{2}|\d{4})$|^\d{4}[./-]\d{2}[./-]\d{2}$/.test(valor)
   || esIban(valor) || /^\d{4}[A-Z]{3}$|^[A-Z]{1,2}\d{4}[A-Z]{1,2}$/.test(valor.replace(/\s+/g,''))
   || /^(?:RIP|IBAN)[A-Z0-9]+$|^4300{2,}\d*$/.test(valor.replace(/[\s.:-]/g,''))
   || /iban|matricula|nif|cif|tax id|r\.?i\.?p\.?|vencimiento/.test(limpio(d.evidencia_numero?.etiqueta));
 const coca=(/coca[\s-]*cola/i.test(d.proveedor||'')||/^nota (?:de entrega|entrega|entr\.?)/.test(limpio(d.titulo_documento)))
  && d.tipo==='albaran';
 const numerosCoca=coca ? [...cabecera.matchAll(/\bn(?:um(?:ero)?\.?|[º°o])\s*(?:de\s+)?doc(?:umento)?\.?\s*[:#]?\s*((?:44|45)\d{8})\b/g)].map(m=>m[1]) : [];
 const referencias=[...new Set((numerosCoca.length?numerosCoca:impresas).filter(n=>!auxiliar(n) || numerosCoca.includes(n)))];
 const dudas=new Set(Array.isArray(d.campos_dudosos)?d.campos_dudosos:[]);
 if(referencias.length===1 && ['albaran','factura'].includes(d.tipo)){
  d.numero_factura=referencias[0];
  dudas.delete('numero_factura');
 }else if(numero && (auxiliar(numero)||auxiliar(compacto)||auxiliares.some(v=>v!=null&&normal(v)===numero)
   || (numero.length>=4 && [d.proveedor,d.titulo_documento].some(v=>normal(v).split(/\W+/).includes(numero))))){
  d.numero_factura=null;
  dudas.add('numero_factura');
 }
 if(d.fecha && noEmision.test(limpio(d.evidencia_fecha?.etiqueta))){
  const emisiones=cabecera.split('\n').filter(l=>/^\s*(?:fecha\s+(?:de\s+)?(?:emision|factura|expedicion)|data\s+d['’]emissio)\b/.test(l))
   .flatMap(l=>fechasDelTexto(l).map(f=>({iso:f.iso,linea:l})));
  const emision=new Set(emisiones.map(f=>f.iso));
  d.fecha=emision.size===1?emisiones[0].iso:null;
  if(d.fecha){
   d.fecha_texto=d.fecha.split('-').reverse().join('/');
   d.evidencia_fecha={etiqueta:'Fecha de emisión',texto:emisiones[0].linea,ubicacion:'Cabecera'};
   dudas.delete('fecha');
  } else dudas.add('fecha');
 }
 // Solo se reemplaza una cifra por un total expresamente rotulado, único en el original.
 const totales=[...new Set(limpio(original).split('\n').flatMap(l=>{
  const m=l.trim().match(/^(?:total (?:factura|documento|a pagar)|importe total|total a cobrar)\s*[:=]?\s*([-+]?\d[\d., ]*(?:eur|€)?)\s*$/);
  const cifra=importeLiteral(m?.[1]);
  return cifra==null?[]:[cifra];
 }))];
 if(totales.length===1 && d.tipo!=='abono'){
  d.total=totales[0];
  d.evidencia_total={etiqueta:'Total del documento',importe_texto:String(totales[0]),ubicacion:'Cuadro de totales'};
  dudas.delete('total');
 }
 if(d.tipo==='ticket' && Array.isArray(d.iva_desglose) && d.iva_desglose.length===1){
  const [iva]=d.iva_desglose;
  const {base,tipo,cuota}=iva;
  if([base,tipo,cuota,d.total].every(v=>typeof v==='number'&&Number.isFinite(v))
    && Math.abs(Math.round(base*tipo)-Math.round(cuota*100))<=2
    && Math.abs(Math.round((base+cuota+(d.otros_cargos||0)+(d.recargo_equivalencia||0)-(d.retencion||0)-d.total)*100))<=2){
   Object.assign(d,{base_imponible:base,cuota_iva:cuota,porcentaje_iva:tipo});
   for(const campo of ['base_imponible','cuota_iva','porcentaje_iva'])dudas.delete(campo);
  }
 }
 if(dudas.size || Array.isArray(d.campos_dudosos))d.campos_dudosos=[...dudas];
 return d;
}

export function claseNoCompra(d={},original='') {
 if(esAvisoFactura(original||d.texto_aviso,d))return 'Aviso de factura';
 const titulo=limpio(d.titulo_documento).trim();
 const legible=d.calidad_imagen!=='recortada'&&d.calidad_imagen!=='ilegible'&&d.cobertura?.documento_completo!==false;
 if(!legible||d.cobertura?.detalle==='incompleto'||d.numeros_facturas_independientes?.length)return null;
 if(/^(?:open items|reclamacion (?:de )?(?:facturas|vencimientos)|relacion de facturas vencidas|aviso de impago)\b/.test(titulo))
  return 'Reclamación de facturas vencidas';
 if(d.total!=null||d.base_imponible!=null||d.cuota_iva!=null||d.lineas?.some(l=>l.importe!=null))return null;
 if(/^(?:etiqueta de (?:transporte|envio)|shipping label)\b/.test(titulo))return 'Etiqueta de transporte';
 if(/^(?:nota de pedido|pedido de compra|orden de compra)\b/.test(titulo))return 'Pedido sin importes';
 return null;
}

export function comprobarNombresLineas(lineas,original=''){
 if(!Array.isArray(lineas))return [];
 const palabras=v=>limpio(v).replace(/[^a-z0-9]+/g,' ').trim();
 const documento=' '+palabras(original)+' ';
 const tieneTexto=Boolean(documento.trim());
 return lineas.map(l=>{
  if(!l||l.clase_linea==='cargo')return l;
  const nombre=palabras(l.descripcion), literal=palabras(l.descripcion_literal);
  const impreso=tieneTexto?nombre&&documento.includes(' '+nombre+' '):literal&&literal===nombre;
  if(!l.lectura_dudosa&&impreso)return l;
  return {...l,descripcion:null,codigo_proveedor:null,descripcion_literal:null,lectura_dudosa:true};
 });
}

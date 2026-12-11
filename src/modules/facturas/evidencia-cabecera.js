import {tipoPorTitulo} from './tipo-documento.js';
import {fechasDelTexto} from './fecha-documento.js';
const limpio=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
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
 const noEmision=/congel|caduc|consum.*prefer|fabric|lote|trazab|pedido|vencim|pago|impres|recepcion/;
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
  ? /(?:\balbaran?\b|\bnota (?:de entrega|entr\.?))/
  : /\bfactura\b/;
 const impresas=cabecera.split('\n').flatMap(linea=>{
  const titulo=linea.trim().match(/^(?:(?:n(?:um(?:ero)?)?\.?|n[º°])\s*(?:de|d['’])?\s*)?(albaran?|factura|nota (?:de entrega|entr\.?))(?:\s*(?:n(?:um(?:ero)?)?\.?|n[º°]))?\s*[:#]?\s+([a-z0-9][a-z0-9/-]*)(?=\s|$)/i);
  return titulo && etiqueta.test(titulo[1]) && /\d/.test(titulo[2]) ? [titulo[2].toUpperCase()] : [];
 });
 const auxiliares=[d.codigo_cliente,d.numero_pedido,
  /cliente|pedido|producto|lote|trazab/.test(limpio(d.evidencia_numero?.etiqueta))?d.evidencia_numero?.texto:null];
 const numero=normal(d.numero_factura);
 const referencias=[...new Set(impresas)];
 const dudas=new Set(Array.isArray(d.campos_dudosos)?d.campos_dudosos:[]);
 if(referencias.length===1 && ['albaran','factura'].includes(d.tipo)){
  d.numero_factura=referencias[0];
 }else if(numero && (auxiliares.some(v=>v!=null&&normal(v)===numero)
   || (numero.length>=4 && [d.proveedor,d.titulo_documento].some(v=>normal(v).split(/\W+/).includes(numero))))){
  d.numero_factura=null;
  dudas.add('numero_factura');
 }
 if(d.fecha && /vencim|pago/.test(limpio(d.evidencia_fecha?.etiqueta))){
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
 if(dudas.size || Array.isArray(d.campos_dudosos))d.campos_dudosos=[...dudas];
 return d;
}

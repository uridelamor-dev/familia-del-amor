// Sólo el título principal copiado literalmente: nunca palabras en referencias o conceptos.
const normal = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
export const esDocumentoPrevioFactura = d => ['factura proforma','proforma','presupuesto'].includes(normal(d?.titulo_documento));
export const tituloFacturaCombinado = valor => {
 const titulo = normal(valor);
 return /\bfactura\b/.test(titulo) && /\balbaran?\b/.test(titulo)
  && !/\b(?:proforma|presupuesto)\b/.test(titulo);
};
const ABONO = /^(?:abono|abonament|nota de credito|nota d['’]abonament|credit note)(?![a-z])/;
const RECTIFICATIVA = /^factura rectificativa(?![a-z])/;
export const tituloAbono = valor => ABONO.test(normal(valor));
export const tituloRectificativa = valor => RECTIFICATIVA.test(normal(valor));
export function tipoPorTitulo(d) {
 const titulo = normal(d.titulo_documento);
 if (tituloFacturaCombinado(titulo)) return d.tipo;
 if (tituloAbono(titulo)) return 'abono';
 if (tituloRectificativa(titulo)) return Number(d.total) < 0 ? 'abono' : 'factura';
 if (/^(?:factura simplificada|tiquet|ticket)(?![a-z])/.test(titulo)) return 'ticket';
 if (/^albaran?(?![a-z])/.test(titulo)) return 'albaran';
 if (/^recibo(?![a-z])/.test(titulo)) return 'otro';
 return d.tipo;
}

export function importesAbono(d) {
 const negativo=v=>typeof v==='number' ? (v===0?0:-Math.abs(v)) : v;
 const campos=['base_imponible','cuota_iva','retencion','recargo_equivalencia','otros_cargos','total'];
 const partes=d.iva_desglose?.map(p=>({...p,base:negativo(p.base),cuota:negativo(p.cuota),recargo:negativo(p.recargo)}));
 const lineas=d.lineas?.map(l=>({...l,cantidad:negativo(l.cantidad),importe:negativo(l.importe),importe_neto:negativo(l.importe_neto)}));
 return {...d,tipo:'factura',...Object.fromEntries(campos.map(k=>[k,negativo(d[k])])),iva_desglose:partes,lineas};
}

export const tipoConReglaProveedor = (tipo, regla) =>
 tipo==='ticket' && regla?.factura_tickets_mensual==='si' ? 'albaran' : tipo;
export function avisosTipoDocumento(d = {}) {
 const titulo=normal(d.titulo_documento);
 // 'otro' también entra en totales actuales: no basta con reclasificar documentos previos a la factura.
 if(esDocumentoPrevioFactura(d))
  return [{campo:'tipo',texto:'El original es una proforma o presupuesto, no una factura definitiva. Se conserva para revisión sin registrar automáticamente sus importes; comprueba si existe la factura correspondiente.'}];
 if(tituloFacturaCombinado(titulo))
  return [{campo:'tipo',codigo:'titulo_combinado',texto:'El título combina albarán y factura. Se registrará como factura tras comprobar el original y aceptar la excepción.'}];
 const tipo = tipoPorTitulo({...d, tipo: null});
 const esperados = tipo === 'ticket' ? ['factura','ticket']
  : tipo === 'abono' ? ['factura','abono']
  : tipo ? [tipo] : titulo === 'factura' ? ['factura'] : null;
 if(esperados && !esperados.includes(d.tipo)) return [{campo:'tipo',texto:`El título del original es «${d.titulo_documento}», pero el tipo leído no coincide. Comprueba el título principal; un campo de referencia «Albarán» dentro de una factura no cambia su tipo.`}];
 return [];
}

import {redondearImporte} from './redondeo.js';
// Importes del original integrados en la base fiscal, separados del catálogo.
export function validarCargosBase(valor) {
 if(!Array.isArray(valor)||valor.length>30)throw new Error('Revisa los cargos del original (máximo 30).');
 return valor.map(c=>{
  const descripcion=typeof c?.descripcion==='string'?c.descripcion.trim():'';
  const numero=v=>typeof v==='number'||typeof v==='string'&&v.trim()!==''?Number(String(v).replace(',','.')):NaN;
  const importe=numero(c?.importe), porcentaje_iva=numero(c?.porcentaje_iva);
  if(!descripcion||descripcion.length>200||!Number.isFinite(importe)||importe===0||Math.abs(importe)>1e9||Math.abs(importe*100-Math.round(importe*100))>0.00001||!Number.isFinite(porcentaje_iva)||porcentaje_iva<0||porcentaje_iva>100)
   throw new Error('Indica descripción, importe neto con dos decimales e IVA explícito del cargo.');
  return {descripcion,importe,porcentaje_iva};
 });
}
export function leerCargosBase(valor) {
 if(valor==null)return [];
 return validarCargosBase(typeof valor==='string'?JSON.parse(valor):valor);
}
export function sumaCargosBase(valor,conIva=false) {
 return leerCargosBase(valor).reduce((s,c)=>s+Math.round(c.importe*100)+(conIva?Math.round(redondearImporte(c.importe*c.porcentaje_iva/100)*100):0),0)/100;
}

// Solo etiquetas de cargo, no artículos cuyos nombres contienen esas palabras.
const etiquetaCargo = texto => /^(?:envases?(?: retornables?)?|embalajes?|portes?|gastos de (?:envio|transporte)|transporte|canon(?: ambiental| de envases?)?|punto verde|s\.?\s*l\.?)$/i
 .test(String(texto||'').normalize('NFD').replace(/\p{M}/gu,'').trim());
export function separarCargosLeidos(datos) {
 const cargos=[];
 const filas=[];
 const ivaUnico=datos.porcentaje_iva!=null && (!datos.iva_desglose || datos.iva_desglose.length<=1)
  ? Number(datos.porcentaje_iva) : null;
 const candidatos=Array.isArray(datos.cargos_impresos)?datos.cargos_impresos.slice(0,30):[];
 const sumar=c=>{
  if(!etiquetaCargo(c?.descripcion) || c?.porcentaje_iva==null)return false;
  try {
   const [cargo]=validarCargosBase([c]);
   cargos.push(cargo);
   return true;
  }catch{return false;}
 };
 for(const c of candidatos)sumar(c);
 for(const l of datos.lineas||[]){
  const tipo=l?.porcentaje_iva ?? ivaUnico;
  const importe=datos.lineas_iva_incluido===true ? l?.importe_neto : (l?.importe_neto ?? l?.importe);
  const impreso=cargos.some(c=>etiquetaCargo(l?.descripcion) && l.descripcion.trim().toLowerCase()===c.descripcion.toLowerCase()
   && Number(importe)===c.importe && tipo===c.porcentaje_iva);
  if(!impreso&&!sumar({descripcion:l?.descripcion,importe,porcentaje_iva:tipo}))filas.push(l);
 }
 return cargos.length ? {...datos,cargos_base:cargos,lineas:filas} : datos;
}

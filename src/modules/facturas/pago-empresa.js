import {calcularVencimiento,vencimientoFijado} from './vencimiento.js';
import {claveProveedor} from './categorias.js';

const normalizar = valor => String(valor||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export function pagoPorEmpresa(empresa) {
 const n=normalizar(empresa);
 if(['del amor uriel slu','del amor uriel sl','del amor uriel s l u','del amor uriel s l','del amor uriel'].includes(n)) return {modo:'mensual',dia_pago:15,meses_despues:1,dias:null,domiciliado:false,automatico:false,porDefecto:true,empresa};
 if(['mateu del amor salinas','mateo del amor salinas','mateu del amor','mateo del amor','pilar ayllon torres','pilar ayllon'].includes(n)) return {modo:'dias',dias:0,dia_pago:null,automatico:false,porDefecto:true,empresa};
 return null;
}
export function periodoPago(f) {
 const explicito=String(f.periodo_facturado||'');
 if(/^\d{4}-(0[1-9]|1[0-2])$/.test(explicito)) return {mes:explicito,origen:f.periodo_origen==='manual'?'manual':'documento'};
 const fecha=String(f.fecha||'').slice(0,10);
 if(!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(fecha)) return {mes:null,origen:null};
 const llegada=String(f.creado_en||'').slice(0,10);
 if(pagoPorEmpresa(f.empresa)?.modo==='mensual' && /^\d{4}-\d{2}-0[1-5]$/.test(llegada) && fecha.slice(0,7)===llegada.slice(0,7) && Number(fecha.slice(8))<=5) {
  const d=new Date(fecha+'T12:00:00Z');d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-1);
  return {mes:d.toISOString().slice(0,7),origen:'estimado'};
 }
 return {mes:fecha.slice(0,7),origen:'fecha_factura'};
}
export function condicionPagoProveedor(proveedor, empresa) {
 const titular=pagoPorEmpresa(empresa);
 if(titular?.modo !== 'mensual') return titular;
 const clave=claveProveedor(proveedor);
 if(/transgourmet|gros *mercat/.test(clave)) return {...titular,modo:'dias',dias:7,dia_pago:null};
 if(/virutas? branco|eurocompte/.test(clave)) return {...titular,dia_pago:20};
 if(/\bcerezo\b/.test(clave)) return {...titular,dia_pago:30};
 return titular;
}

export function reglaPagoEnLista(reglas, proveedor, empresa) {
 const clave=claveProveedor(proveedor);
 const coincidencias=reglas.filter(r=>r.prov_clave===clave);
 return coincidencias.find(r=>r.empresa&&normalizar(r.empresa)===normalizar(empresa))
   || coincidencias.find(r=>!r.empresa) || condicionPagoProveedor(proveedor,empresa);
}

export function planPagoEmpresa(f, reglas) {
 if(f.pago_revision || f.pago_origen==='manual' || Number(f.pagado) ||
    String(f.tipo||'factura').toLowerCase()!=='factura' || f.dup_estado==='duda') return null;
 const c=reglaPagoEnLista(reglas,f.proveedor,f.empresa);
 if(!c) return null;
 const fecha=String(f.fecha||'').slice(0,10);
 const instante=new Date(fecha+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !Number.isFinite(instante.getTime()) || instante.toISOString().slice(0,10)!==fecha) return null;
 const periodo=periodoPago(f);
 const base=c.modo==='mensual' && periodo.mes ? periodo.mes+'-15':fecha;
 const v=vencimientoFijado(f)
  ? f.vencimiento : calcularVencimiento({fecha:base,condiciones:c}).vencimiento;
 return {vencimiento:v,automatico:Number(Boolean(Number(c.domiciliado)))};
}

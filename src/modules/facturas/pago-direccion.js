import { claveProveedor } from './categorias.js';
import { nifValido, normNif, esNifPropio } from './emisor.js';
import { calcularVencimiento, vencimientoManualValido } from './vencimiento.js';

const desde = '2026-11-01';
const pilar = 'pilar ayllon torres';
const mateu = 'mateu del amor salinas';
const canMateu = 'can mateu tordera';
const botiga = 'botiga d en mateu tordera';
const locales = new Map([
 [pilar,new Set([canMateu,botiga])],
 [mateu,new Set(['tribeca palafolls','la tapa iberica tordera'])],
]);
const bancoComun = new Set([
 'tupinamba','bodegas sanz','sanz calvo','bodegas sanz calvo','vins i licors grau',
 'tartessos','barial 2000','comercial amat','el percebeiro','mariscos gilmar','juan jose ledesma',
 'pernau barcons','distribuciones del jamon cerezo','tornamorell','tpv solutions',
]);
const bancoLocal = new Map([
 [canMateu,new Set(['kiku','carns vila'])],
 [botiga,new Set(['joric seleccio'])],
]);
const sanz = new Set(['bodegas sanz','sanz calvo','bodegas sanz calvo']);
const conocidosPorNif = new Map([
 ['B26545764','sanz calvo'],['B17111386','kiku'],['B17391384','carns vila'],
 ['B55291504','joric seleccio'],['B60599461','distribuciones del jamon cerezo'],['B55089411','tpv solutions'],
]);

export function reglaPagoDireccion(f,{resto=false}={}) {
 const titular = claveProveedor(f.empresa), local = claveProveedor(f.local);
 const localesDelTitular=locales.get(titular);
 if (!localesDelTitular || (!(resto&&f.local==='*')&&!localesDelTitular.has(local)) || String(f.fecha||'') < desde) return null;
 const nif = normNif(f.nif), nombre = claveProveedor(f.proveedor);
 if (!nombre || !nifValido(nif) || esNifPropio(nif)) return null;
 const clave = conocidosPorNif.get(nif) || nombre;
 if ((sanz.has(clave) && nif!=='B26545764') ||
     (['kiku','carns vila','joric seleccio','distribuciones del jamon cerezo','tpv solutions','tpv solutions corp'].includes(clave) &&
      !conocidosPorNif.has(nif))) return null;
 const banco = bancoComun.has(clave) || bancoLocal.get(local)?.has(clave);
 return { medio:banco?'banco':'efectivo', mensual:clave==='tpv solutions' };
}

export function condicionesPagoDireccion(regla) {
 if (!regla) return null;
 return regla.mensual
   ? {modo:'mensual',dia_pago:15,meses_despues:1,domiciliado:false}
   : {modo:regla.medio,domiciliado:false};
}

export function pagoDireccionAlta(f, regla, { impreso, vencimiento } = {}) {
 if (!regla || f.tipo!=='factura' || !(Number(f.total)>0) || ['duda','duplicado'].includes(f.dup_estado) ||
     !f.fecha || !vencimientoManualValido(f.fecha)) return null;
 const forma = String(impreso||'').trim().replace(/\s+/g,' ').slice(0,160);
 const texto = claveProveedor(forma);
 const medioImpreso = /\b(efectivo|contado|comptat|metalic[oa]|metalic|cash)\b/.test(texto) ? 'efectivo'
   : /\b(banco|bancari[oa]|transferencia|domiciliacion|domiciliat|recibo|rebut|gir|giro|sepa)\b/.test(texto) ? 'banco'
   : /\b(tarjeta|targeta)\b/.test(texto) ? 'tarjeta' : null;
 const nota = medioImpreso && medioImpreso!==regla.medio
   ? 'Forma de pago impresa: '+forma+' · aplicada: '+regla.medio+' por decisión de dirección 01/12/2026' : null;
 if (regla.medio==='efectivo') return {pagado:1,fecha_pago:f.fecha,vencimiento:null,origen:null,nota};
 const fechaImpresa = vencimiento && vencimientoManualValido(vencimiento) ? vencimiento : null;
 return {pagado:0,fecha_pago:null,nota,...calcularVencimiento({
   fecha:f.fecha,vencimientoLeido:fechaImpresa,condiciones:regla.mensual?condicionesPagoDireccion(regla):null,
 })};
}

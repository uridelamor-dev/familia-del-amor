import {normNif} from './emisor.js';
import {canonizarLocal} from './local-canonico.js';

export const TITULARES_LOCALES = {
 B70799135: ['La Tapeta - Blanes','La Tapeta - Lloret','La Tapeta - Girona'],
 '46533801V': ['Can Mateu - Tordera',"Botiga d'en Mateu - Tordera"],
 '46535781L': ['La Tapa Ibérica - Tordera','Tribeca - Palafolls'],
 '77620565G': ['Oficina'],
};
export const REGLAS_LOCAL_BASE = [
 ['B70799135','Muralla 21','La Tapeta - Blanes'],
 ['B70799135','Muralla 28','La Tapeta - Blanes'],
 ['B70799135','Sant Pere 84','La Tapeta - Lloret'],
 ['B70799135','Sant Francesc 7','La Tapeta - Girona'],
 ['46533801V','Concordia 5','Can Mateu - Tordera'],
 ['46533801V','Concordia 7','Can Mateu - Tordera'],
 ['46533801V','Camí Ral 8',"Botiga d'en Mateu - Tordera"],
 ['46535781L','Camí Ral 6','La Tapa Ibérica - Tordera'],
 ['46535781L','Valls d’Ax 3','Tribeca - Palafolls'],
];
const normal = v => String(v ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
export const claveReglasLocal = 'compras_direcciones_entrega';
export async function leerReglasLocal(dbGet) {
 const valor = await dbGet('SELECT value FROM config WHERE key=?',[claveReglasLocal]);
 if(!valor)return REGLAS_LOCAL_BASE;
 const guardadas=validarReglasLocal(JSON.parse(valor.value));
 const claves=new Set(guardadas.map(([nif,calle])=>nif+'|'+normal(calle)));
 return [...guardadas,...REGLAS_LOCAL_BASE.filter(([nif,calle])=>!claves.has(nif+'|'+normal(calle)))];
}
export function validarReglasLocal(reglas) {
 if(!Array.isArray(reglas)||reglas.length>100)throw Error('Revisa la lista de direcciones.');
 const vistas = new Set();
 return reglas.map(fila=>{
  if(!Array.isArray(fila)||fila.length!==3||!fila.every(v=>typeof v==='string'))throw Error('Revisa cada titular, dirección y local.');
  const [nif,direccion,local]=fila.map(v=>v.trim());
  const clave=nif+'|'+normal(direccion);
  if(!TITULARES_LOCALES[nif]?.includes(local)||!/[a-z].*\d/i.test(normal(direccion))||direccion.length>150||vistas.has(clave))
   throw Error('Cada dirección debe tener calle y número, y un local de ese titular. Evita repetirla.');
  vistas.add(clave);
  return [nif,direccion,local];
 });
}
export function entregaDeLecturas(...lecturas) {
 const direcciones=lecturas.map(d=>d?.direccion_entrega?.trim?.()).filter(Boolean);
 return [...new Set(direcciones)].join(' / ');
}
export function proponerLocalCompra(datos, reglas = REGLAS_LOCAL_BASE) {
 const nif = normNif(datos?.nif_receptor);
 const locales = TITULARES_LOCALES[nif];
 if(!locales)return null;
 const entrega=datos.direccion_entrega;
 const pedido=canonizarLocal(datos.pedido_por);
 const texto=' '+normal(entrega)+' ';
 const coincide=reglas.filter(([titular,calle,local])=>titular===nif&&locales.includes(local)&&texto.includes(' '+normal(calle)+' '));
 const candidatos=[...new Set([...coincide.map(r=>r[2]),...(pedido?[pedido]:[])])];
 if(candidatos.length>1 || candidatos[0]&&!locales.includes(candidatos[0]))return {local:null,locales,conflicto:true,motivo:'La dirección y el local indicado necesitan una comprobación.'};
 if(candidatos.length)return {local:candidatos[0],locales,motivo:pedido?'Pedido por: '+datos.pedido_por:'Dirección de entrega: '+entrega};
 return {local:locales.length===1?locales[0]:null,locales,motivo:locales.length===1?'Este titular solo tiene un local.':null};
}

import {extraerTextoPdf} from './pdf-texto.js';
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
 ['46535781L','Plaça de les Valls 3, local 2','Tribeca - Palafolls'],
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
export function entregaEnTexto(texto,nif,reglas=REGLAS_LOCAL_BASE) {
 const entregas=[];
 const delTitular=reglas.filter(([titular])=>titular===nif);
 const lineas=String(texto||'').split(/\r?\n/);
 for(const [i,linea] of lineas.entries()){
  if(!/\b(?:direcci[oó]n de entrega|adre[cç]a de lliurament|lugar de entrega|entregar a|lliurar a|domicilio de entrega|adre[cç]a d['’]entrega|ship to)\b/i.test(linea))continue;
  const bloque=[linea];
  for(const siguiente of lineas.slice(i+1,i+5)){
   if(/\[P[aá]gina|facturar a|facturaci[oó]n|adre[cç]a fiscal|domicilio fiscal|proveedor|emisor/i.test(siguiente))break;
   bloque.push(siguiente);
  }
  const literal=bloque.map(x=>x.trim()).filter(Boolean).join(' · ');
  const contenido=' '+normal(literal)+' ';
  if(delTitular.some(([,calle])=>contenido.includes(' '+normal(calle)+' '))||
    /\b(?:calle|carrer|cam[ií]|pla[cç]a|plaza|avenida|avinguda|passeig|paseo|carretera)\b[^·]{1,60}\d/i.test(literal))entregas.push(literal);
 }
 if(entregas.length)return [...new Set(entregas)].join(' / ');
 // Algunos proveedores imprimen la dirección en el bloque del cliente, sin rotularla
 // como entrega. Se exige el NIF del receptor en ese bloque y se excluye el fiscal.
 const cabecera=lineas.slice(0,32);
 const cercaDelNif=cabecera.findIndex(l=>(' '+normal(l)+' ').includes(' '+normal(nif)+' '));
 if(cercaDelNif<0)return '';
 const bloque=cabecera.slice(Math.max(0,cercaDelNif-8),cercaDelNif+7);
 if(cabecera.slice(Math.max(0,cercaDelNif-13),cercaDelNif+7).some(l=>/direcci[oó]n fiscal|domicilio fiscal|adre[cç]a fiscal|direcci[oó]n de facturaci[oó]n/i.test(l)))return '';
 const direcciones=bloque.flatMap(l=>l.trim().split(/\s{4,}/)).filter(l=>{
  const literal=' '+normal(l)+' ';
  return delTitular.some(([,calle])=>literal.includes(' '+normal(calle)+' '));
 });
 return [...new Set(direcciones)].join(' / ');
}
export async function recuperarEntregaPdf(db,f,nif,reglas){
 if(f.mime!=='application/pdf'||!TITULARES_LOCALES[nif]||['3147','3025'].includes(String(f.id)))return null;
 const fila=f.original?f:await db.get(`SELECT original FROM facturas_recepciones r WHERE id=? AND id NOT IN(3147,3025)
  AND octet_length(original)<=5000000 AND NOT EXISTS(SELECT 1 FROM facturas_recepciones p WHERE p.id IN(3147,3025) AND p.hash=r.hash)`,[f.id]);
 if(!fila?.original||fila.original.length>5000000)return null;
 const pdf=extraerTextoPdf(fila.original,{maxPaginas:6,maxChars:30000});
 const cabecera=normal(pdf.texto.split('\n').slice(0,32).join(' '));
 const comprobarHinojosa=String(f.id)==='5190'&&cabecera.includes('concordia 5')&&cabecera.includes('46533801v');
 return {entrega:entregaEnTexto(pdf.texto,nif,reglas),legible:pdf.hayTexto,
  avisoTitular:comprobarHinojosa?'El original indica el NIF de Pilar y la dirección fiscal de Concòrdia 5 (Can Mateu). Comprueba a quién va la factura.':null};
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
 if(candidatos.length)return {local:candidatos[0],locales,motivo:coincide.length?'NIF '+nif+' · '+coincide.map(r=>r[1]).join(' / ')+' → '+candidatos[0]:'Pedido por: '+datos.pedido_por};
 return {local:locales.length===1?locales[0]:null,locales,motivo:locales.length===1?'Este titular solo tiene un local.':null};
}

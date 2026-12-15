import {nifValido,normNif} from './emisor.js';
import {EMPRESA_EVENTOS, NIF_EVENTOS_CONTRASTE, nombreParaCompras} from './imputacion-compras.js';
import {REGLAS_LOCAL_BASE,TITULARES_LOCALES} from './reglas-local-compra.js';
import {canonizarLocal} from './local-canonico.js';

export function nombreFiscalAuto(nombre) {
 return nombreParaCompras(nombre).replace(/\s+(?:s\s*l\s*u|s\s*l|s\s*a\s*u|s\s*a|slu|sl|sau|sa)$/,'');
}

function candidatosTitular(valor,nifEventos){
 const nif=normNif(valor);
 const titulares=[...Object.keys(TITULARES_LOCALES),normNif(nifEventos)].filter(Boolean);
 if(titulares.includes(nif))return [nif];
 // Variante OCR ya observada de la SLU. No ampliar para el resto el límite de dos caracteres.
 if(['B70379915','B07989135','B7079913S','B70190135'].includes(nif))return ['B70799135'];
 if(!/^[A-Z0-9]{7,11}$/.test(nif))return [];
 return titulares.filter(t=>{
  let previa=Array.from({length:t.length+1},(_,i)=>i);
  for(const [i,c] of [...nif].entries()){
   const fila=[i+1];
   for(const [j,d] of [...t].entries())fila.push(Math.min(fila[j]+1,previa[j+1]+1,previa[j]+Number(c!==d)));
   previa=fila;
  }
  return previa[t.length]<=2;
 });
}

export function nifTitularAuto(valor,nifEventos=NIF_EVENTOS_CONTRASTE){
 const posibles=candidatosTitular(valor,nifEventos);
 return posibles.length===1 ? posibles[0] : '';
}

const nombres=[EMPRESA_EVENTOS,'Del Amor Uriel SLU','Uriel del Amor Ayllón','Mateu Del Amor Salinas',
 'Del Amor Salinas Mateo','Pilar Ayllón Torres',...Object.values(TITULARES_LOCALES).flat().map(x=>x.split(' - ')[0])];
export function contextoIdentidadAuto(fichas=[],nuestras=[],eventos,alias=[]){
 const nifEventos=eventos?.nif || NIF_EVENTOS_CONTRASTE;
 const propios=new Set([...nombres,...nuestras.map(t=>t.empresa)].map(nombreFiscalAuto).filter(Boolean));
 const maestro=new Map(), canonicos=new Map();
 for(const a of alias) {
  const clave=nombreFiscalAuto(a.alias);
  if(!clave||!nifValido(a.nif))continue;
  if(!maestro.has(clave))maestro.set(clave,new Set());
  maestro.get(clave).add(normNif(a.nif));
  canonicos.set(clave,a.proveedor);
 }
 for(const ficha of fichas){
  const nombre=nombreFiscalAuto(ficha.proveedor),nif=normNif(ficha.nif);
  if(!nombre||!nifValido(nif)||candidatosTitular(nif,nifEventos).length)continue;
  if(!maestro.has(nombre))maestro.set(nombre,new Set());
  maestro.get(nombre).add(nif);
 }
 return {propios,maestro,nifEventos,canonicos};
}

export function inferirTitularSinNif(datos,canal,local,reglas=REGLAS_LOCAL_BASE){
 const palabras=' '+nombreParaCompras(datos.direccion_entrega)+' ';
 const pedido=canonizarLocal(datos.pedido_por);
 const porEntrega=new Set(reglas.filter(([,direccion,l])=>palabras.includes(' '+nombreParaCompras(direccion)+' ')
  || pedido===l).map(([nif])=>nif));
 const deCanal=canal==='WhatsApp'?canonizarLocal(local):null;
 if(porEntrega.size===1)return [...porEntrega][0];
 if(porEntrega.size>1)return '';
 return Object.entries(TITULARES_LOCALES).find(([,locales])=>locales.includes(deCanal))?.[0] || '';
}

export function emisorEurocompteVerificado(id, lecturas) {
 const recepcion=String(id);
 if(!['4795','5163'].includes(recepcion))return null;
 const numero=valor=>String(valor??'').trim();
 if(!lecturas.some(d=>numero(d?.numero_factura)==='2603459'))return null;
 if(lecturas.some(d=>d?.numero_factura && numero(d.numero_factura)!=='2603459'))return null;
 return {proveedor:'ASSESSORIA EUROCOMPTE',nif_proveedor:'B17972860',nif_receptor:'B70799135'};
}

export function emisorEurocompteEventos(id,lecturas) {
 if(!['4796','4971'].includes(String(id)))return null;
 const acreditado=lecturas.some(d=>[d?.nif_receptor,d?.nif_proveedor,d?.evidencia_emisor?.nif_literal]
  .some(n=>nifTitularAuto(n)===NIF_EVENTOS_CONTRASTE));
 if(!acreditado)return null;
 const nombres=lecturas.flatMap(d=>[d?.evidencia_emisor?.nombre_literal,d?.proveedor,d?.nombre_receptor,d?.evidencia_receptor?.nombre_literal]);
 const proveedor=nombres.find(n=>/\beurocompte\b/.test(nombreFiscalAuto(n)));
 if(!proveedor)return null;
 return {proveedor,nif_proveedor:'B17972860',nif_receptor:NIF_EVENTOS_CONTRASTE};
}

export function identificarAuto(primera,segunda,contexto=contextoIdentidadAuto(),contrastados=null){
 const propio=n=>contexto.propios.has(nombreFiscalAuto(n))||nombreFiscalAuto(n)==='viva la pepa';
 const nombreEventos=nombreFiscalAuto(EMPRESA_EVENTOS);
 const esNombreEventos=n=>[nombreEventos,'viva la pepa'].includes(nombreFiscalAuto(n));
 const nombresPar=[primera,segunda].map(d=>d?.evidencia_emisor?.nombre_literal || d?.proveedor || '');
 const titulares=new Set();
 const candidatos=[];
 let corrupcionEmisor=false, titularAmbiguo=false;
 for(const [i,d] of [primera,segunda].entries()){
  if(!d)continue;
  const nombre=nombresPar[i];
  const nifOriginal=normNif(d.evidencia_emisor?.nif_literal || d.nif_proveedor);
  const admitida=contexto.maestro.get(nombreFiscalAuto(nombre));
  const nif=admitida?.size===1 && ((nifOriginal==='ESB6059461'&&admitida.has('B60599461')) ||
   (nifOriginal==='B70190944'&&admitida.has('B17070327'))) ? [...admitida][0] : nifOriginal;
  const emisores=candidatosTitular(nif,contexto.nifEventos);
  const receptores=candidatosTitular(d.nif_receptor,contexto.nifEventos);
  if(emisores.length===1)titulares.add(emisores[0]);
  if(receptores.length===1)titulares.add(receptores[0]);
  titularAmbiguo ||= emisores.length>1 || receptores.length>1;
  corrupcionEmisor ||= emisores.length>0;
  if(nombre&&!propio(nombre))candidatos.push({nombre,nif:emisores.length?'':nif,
   literal:!!d.evidencia_emisor?.nif_literal,ubicacion:d.evidencia_emisor?.ubicacion_nif});
  if(esNombreEventos(nombre) && (emisores.includes(normNif(contexto.nifEventos))||titulares.has(normNif(contexto.nifEventos))) && d.nombre_receptor
    && (contexto.maestro.get(nombreFiscalAuto(d.nombre_receptor))?.has(normNif(d.nif_receptor))
      || (normNif(d.nif_receptor)==='B17972860'&&/\beurocompte\b/.test(nombreFiscalAuto(d.nombre_receptor))))) {
   candidatos.push({nombre:d.nombre_receptor,nif:normNif(d.nif_receptor),literal:false});
  }
 }
 const nombreContrastado=contrastados?.evidencia_emisor?.nombre_literal || contrastados?.proveedor;
 const nifContrastado=normNif(contrastados?.evidencia_emisor?.nif_literal || contrastados?.nif_proveedor);
 if(!candidatos.length && titulares.has(normNif(contexto.nifEventos)) && nombresPar.some(esNombreEventos)
   && !propio(nombreContrastado) && (contexto.maestro.get(nombreFiscalAuto(nombreContrastado))?.has(nifContrastado)
     || nifContrastado==='B17972860'&&/\beurocompte\b/.test(nombreFiscalAuto(nombreContrastado)))){
  candidatos.push({nombre:nombreContrastado,nif:nifContrastado,literal:false});
 }
 const grupo=nombresPar[0]&&nombresPar[1]&&nombresPar.every(propio)
  && nombreFiscalAuto(nombresPar[0])===nombreFiscalAuto(nombresPar[1]) && !candidatos.length
  && ![primera,segunda].some(d=>nombreFiscalAuto(d?.nombre_receptor)===nombreFiscalAuto(nombresPar[0])
    || (nifTitularAuto(d?.nif_receptor,contexto.nifEventos) && nifTitularAuto(d?.nif_receptor,contexto.nifEventos)===nifTitularAuto(d?.nif_proveedor,contexto.nifEventos)))
  && !(esNombreEventos(nombresPar[0]) && titulares.has(normNif(contexto.nifEventos)));
 const receptor=titulares.size===1?[...titulares][0]:'';
 const eventos=receptor===normNif(contexto.nifEventos)?{nif:receptor,nombre:EMPRESA_EVENTOS}:null;
 const ids=new Set();
 for(const c of candidatos)for(const nif of contexto.maestro.get(nombreFiscalAuto(c.nombre))||[])ids.add(nif);
 const ficha=ids.size===1?[...ids][0]:'';
 const ambasNombranFicha=Boolean(ficha&&nombresPar.every(n=>contexto.maestro.get(nombreFiscalAuto(n))?.has(ficha)));
 const impresos=new Set(candidatos.filter(c=>c.nif&&(!ambasNombranFicha||c.nif===ficha||
   nifValido(c.nif)||c.literal&&c.ubicacion&&!/cliente|receptor|destinatario|facturar a/i.test(c.ubicacion))).map(c=>c.nif));
 const conflicto=ids.size>1 || impresos.size>1 || Boolean(ficha && [...impresos].some(nif=>nif!==ficha));
 const proveedor=candidatos.find(c=>contexto.maestro.get(nombreFiscalAuto(c.nombre))?.has(ficha))?.nombre || candidatos[0]?.nombre || '';
 return {grupo:Boolean(grupo),receptor,eventos,proveedor,nif:ficha||(impresos.size===1?[...impresos][0]:''),
  maestro:!!ficha,conflicto,corrupcionEmisor,receptorConflictivo:titulares.size>1||titularAmbiguo,
  alta:candidatos.length===2&&!!candidatos[0].nif&&candidatos.every(c=>c.literal&&c.nif===candidatos[0].nif
     &&nombreFiscalAuto(c.nombre)===nombreFiscalAuto(candidatos[0].nombre)),
 };
}

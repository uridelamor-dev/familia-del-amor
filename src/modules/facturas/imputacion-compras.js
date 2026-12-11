import {normNif,nifValido} from './emisor.js';
import {TITULARES_LOCALES} from './reglas-local-compra.js';

export const EMPRESA_EVENTOS='Viva la Pepa Costa Brava, S.L.';
// Segundo contraste con el NIF del pie fiscal existente. El alta toma el dato del original.
export const NIF_EVENTOS_CONTRASTE='B13834312';
// Identificador interno de ámbito para la columna local (NOT NULL). No se da de alta como local.
export const AMBITO_EVENTOS='empresa:viva-la-pepa';
export const IMPUTACION_COMPRAS_SCHEMA=`
ALTER TABLE facturas ADD COLUMN IF NOT EXISTS imputacion_aplicada JSONB;
CREATE TABLE IF NOT EXISTS compras_otras_empresas (
  clave TEXT PRIMARY KEY, nombre TEXT NOT NULL, nif TEXT NOT NULL UNIQUE,
  recepcion_origen BIGINT NOT NULL, creado TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS compras_provisional ON facturas_recepciones ((resultado->'autoRegistro'->>'accion'))
 WHERE estado='provisional';
`;

export function nombreParaCompras(v){
 return String(v??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
}

export function reconocerEmpresaEventos(d,segunda,conocido){
 const impreso=normNif(d?.nif_receptor), contraste=normNif(segunda?.nif_receptor);
 if(!nifValido(impreso)||impreso!==contraste||TITULARES_LOCALES[impreso])return null;
 const nombreValido=valor=>/^viva la pepa costa brava(?: s ?l)?$/.test(nombreParaCompras(valor));
 if(conocido)return impreso===conocido.nif?{nif:impreso,nombre:EMPRESA_EVENTOS}:null;
 if(impreso!==NIF_EVENTOS_CONTRASTE||!nombreValido(d.nombre_receptor)||!nombreValido(segunda.nombre_receptor))return null;
 return {nif:impreso,nombre:EMPRESA_EVENTOS};
}

export const eurocompteSLU = (nif,titular) => normNif(nif)==='B17972860'&&normNif(titular)==='B70799135';

export function reglaImputacion({ficha,nif,titular}){
 if(ficha?.imputacion_modo && (!ficha.imputacion_titular || ficha.imputacion_titular===titular))
  return {modo:ficha.imputacion_modo,criterio:ficha.imputacion_criterio,local:ficha.imputacion_local,origen:'Ficha de proveedor'};
 if(eurocompteSLU(nif,titular))return {modo:'comun',criterio:'ventas',origen:'Decisión de Dirección · Eurocompte SLU'};
 return null;
}

export function calcularRepartoCompra({total,locales,ventas,criterio,mes,origen}){
 if(total==null||String(total).trim()===''||!Number.isFinite(Number(total))||!locales.length)return null;
 const centimos=Math.round(Math.abs(Number(total))*100), signo=Math.sign(Number(total));
 const registro=new Map((ventas||[]).map(v=>[v.local,Number(v.ventas)]));
 let pesos=locales.map(local=>criterio==='iguales'?1:registro.get(local));
 if(pesos.some(n=>!Number.isFinite(n)||n<0)||!pesos.some(n=>n>0))return null;
 const suma=pesos.reduce((a,b)=>a+b,0);
 const partes=locales.map((local,i)=>{
  const exacto=centimos*pesos[i]/suma, importe=Math.floor(exacto);
  return {local,importe,resto:exacto-importe,...(criterio==='ventas'?{ventas:pesos[i]}:{})};
 });
 let restante=centimos-partes.reduce((n,p)=>n+p.importe,0);
 for(const p of [...partes].sort((a,b)=>b.resto-a.resto||a.local.localeCompare(b.local))){
  if(restante<=0)break;
  p.importe++;restante--;
 }
 return {criterio,mes,origen,partes:partes.map(({resto,importe,...p})=>({...p,centimos:signo*importe}))};
}

export async function planRepartoCompra(db,{d,regla}){
 const locales=TITULARES_LOCALES[normNif(d.nif_receptor)]||[];
 const mes=/^\d{4}-(0[1-9]|1[0-2])$/.test(d.periodo_facturado||'')?d.periodo_facturado:d.fecha?.slice(0,7);
 if(!mes||!locales.length||!['ventas','iguales'].includes(regla.criterio))return null;
 const ventas=regla.criterio==='ventas'?await db.all(`SELECT local,SUM(ventas)::float AS ventas FROM ventas_diarias
   WHERE local=ANY(?::text[]) AND dia>=? AND dia<((?::date+INTERVAL '1 month')::date)::text GROUP BY local`,[locales,mes+'-01',mes+'-01']):[];
 return calcularRepartoCompra({total:d.total,locales,ventas,criterio:regla.criterio,mes,origen:regla.origen});
}

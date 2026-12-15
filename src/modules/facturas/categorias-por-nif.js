import {createHash,randomUUID} from 'node:crypto';
import {categoriasHeredadas,claveProveedor,indiceCategorias,normalizarPar} from './categorias.js';
import {esNifPropio,nifValido,normNif} from './emisor.js';

export const BLOQUEO_HERENCIA_CATEGORIAS='herencia-categorias-por-nif';
const prefijo='compras_categorias_por_nif:';
export const firmaHerencia=filas=>createHash('sha256').update(JSON.stringify(filas)).digest('hex');

export async function planCategoriasPorNif(db,{clave}={}){
 const titulares=await db.all('SELECT cif FROM facturas_locales WHERE cif IS NOT NULL');
 const fichas=await db.all(`SELECT clave,COALESCE(NULLIF(datos->>'razon_social',''),clave) AS proveedor,
    datos->>'nif' AS nif FROM facturas_proveedor_fichas WHERE NULLIF(datos->>'nif','') IS NOT NULL ORDER BY clave`);
 const historico=(await db.get("SELECT to_regclass('facturas') AS tabla"))?.tabla?await db.all(`SELECT proveedor,nif,COUNT(*)::int AS veces FROM facturas
   WHERE id NOT IN(3147,3025) AND COALESCE(dup_estado,'') NOT IN ('duplicada','duplicado','duda','informativa')
   AND NULLIF(proveedor,'') IS NOT NULL AND NULLIF(nif,'') IS NOT NULL
   GROUP BY proveedor,nif ORDER BY veces DESC,proveedor,nif`):[];
 const porClave=new Map(fichas.map(f=>[f.clave,f]));
 const historicos=new Map();
 for(const fila of historico){
  const k=claveProveedor(fila.proveedor),nif=normNif(fila.nif);
  if(!k||porClave.has(k)||!nifValido(nif)||esNifPropio(nif,titulares))continue;
  if(!historicos.has(k))historicos.set(k,{proveedor:fila.proveedor,nifs:new Set()});
  historicos.get(k).nifs.add(nif);
 }
 for(const [k,h] of historicos)if(h.nifs.size===1)porClave.set(k,{clave:k,proveedor:h.proveedor,nif:[...h.nifs][0]});
 const etiquetas=await db.all(`SELECT prov_clave,categoria,subcategoria,herencia_nif
   FROM facturas_proveedor_cats ORDER BY prov_clave,categoria,subcategoria`);
 const explicitas=indiceCategorias(etiquetas.filter(c=>!c.herencia_nif).map(c=>({...c,proveedor:c.prov_clave})));
 const ocupadas=new Set(etiquetas.map(c=>c.prov_clave));
 const excluidas=new Set((await db.all('SELECT key FROM config WHERE key LIKE ?', [prefijo+'excluir:%']))
  .map(r=>r.key.slice((prefijo+'excluir:').length)));
 const elegibles=[...porClave.values()].sort((a,b)=>a.clave.localeCompare(b.clave)).map(f=>({...f,nif:normNif(f.nif),categorias:explicitas.get(f.clave)||[]}))
  .filter(f=>nifValido(f.nif)&&!esNifPropio(f.nif,titulares));
 const nifBuscado=clave?elegibles.find(f=>f.clave===clave)?.nif:null;
 if(clave&&!nifBuscado)return [];
 const heredadas=categoriasHeredadas(elegibles);
 return elegibles.flatMap(f=>{
  const origen=heredadas.get(f.nif);
  if(!origen||ocupadas.has(f.clave)||excluidas.has(f.clave)||nifBuscado&&f.nif!==nifBuscado)return [];
  const categorias=origen.categorias.map(c=>normalizarPar(c.categoria,c.subcategoria));
  if(categorias.some(c=>!c))return [];
  return [{clave:f.clave,proveedor:f.proveedor,nif:f.nif,origen:origen.proveedor,categorias}];
 });
}

export async function aplicarCategoriasPorNif(db,filas,autor){
 if(!filas.length)return {total:0};
 const id=randomUUID(),fecha=new Date().toISOString();
 for(const f of filas){
  for(const c of f.categorias)await db.run(`INSERT INTO facturas_proveedor_cats
    (prov_clave,proveedor,categoria,subcategoria,creado_en,herencia_nif) VALUES (?,?,?,?,?,?)`,
   [f.clave,f.proveedor,c.categoria,c.subcategoria,fecha,id]);
 }
 await db.run('INSERT INTO config(key,value) VALUES (?,?)',[prefijo+id,JSON.stringify({fecha,autor,filas})]);
 await pedirActualizarCategorias(db);
 return {total:filas.length,id};
}

export async function deshacerCategoriasPorNif(db,id,autor){
 const clave=prefijo+id;
 const log=await db.get('SELECT value FROM config WHERE key=? FOR UPDATE',[clave]);
 const auditoria=log&&JSON.parse(log.value);
 if(!auditoria||auditoria.deshacido)return false;
 const retiradas=await db.all('DELETE FROM facturas_proveedor_cats WHERE herencia_nif=? RETURNING prov_clave',[id]);
 for(const ficha of new Set(retiradas.map(r=>r.prov_clave)))await excluirCategoriaHeredada(db,ficha,autor);
 await db.run('UPDATE config SET value=? WHERE key=?',[JSON.stringify({...auditoria,deshacido:{autor,fecha:new Date().toISOString()}}),clave]);
 if(retiradas.length)await pedirActualizarCategorias(db);
 return true;
}

export async function excluirCategoriaHeredada(db,clave,autor){
 await db.run('INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  [prefijo+'excluir:'+clave,JSON.stringify({autor,fecha:new Date().toISOString()})]);
}

export async function pedirActualizarCategorias(db){
 await db.run('INSERT INTO config(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ['facturas_anuales_reintentar',randomUUID()]);
}

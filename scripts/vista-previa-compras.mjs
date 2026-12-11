import pg from 'pg';
import {planPendientesAuto} from '../src/modules/facturas/autoregistro-rutas.js';

export async function vistaPreviaCompras(client) {
 await client.query('BEGIN READ ONLY');
 try {
  await client.query("SET LOCAL statement_timeout = '15s'");
  await client.query("SET LOCAL idle_in_transaction_session_timeout = '30s'");
  const sql=(texto,params=[])=>{let i=0;return client.query(texto.replace(/\?/g,()=>`$${++i}`),params);};
  const db={get:async(...a)=>(await sql(...a)).rows[0],all:async(...a)=>(await sql(...a)).rows};
  const reservadaFactura=`EXISTS(SELECT 1 FROM facturas_recepciones p WHERE p.id IN(3147,3025)
    AND (p.resultado->>'facturaId'=f.id::text OR (NULLIF(p.hash,'') IS NOT NULL AND p.hash=f.file_hash)))`;
  const filas=await planPendientesAuto(db,{reservadaFactura});
  const detalles=filas.map(({id,nombre,accion,codigo,motivo,albaranes,imputacion,eventos})=>({id,nombre,accion,codigo,motivo,enlaces:albaranes?.ids.length||0,repartir:!!imputacion,eventos:!!eventos}));
  return {total:detalles.length,acciones:Object.fromEntries(['registrar','duplicado','descartar','reintentar','provisional','revisar']
   .map(accion=>[accion,detalles.filter(d=>d.accion===accion).length])),
   enlaces:detalles.reduce((n,d)=>n+d.enlaces,0),repartir:detalles.filter(d=>d.repartir).length,eventos:detalles.filter(d=>d.eventos).length,detalles};
 }finally{await client.query('ROLLBACK');}
}

if(process.env.COMPRAS_VISTA_PREVIA_DATABASE_URL){
 const client=new pg.Client({connectionString:process.env.COMPRAS_VISTA_PREVIA_DATABASE_URL});
 try {
  await client.connect();
  console.log(JSON.stringify(await vistaPreviaCompras(client),null,2));
 }catch(e){
  console.error('Vista previa no disponible. Código:',e.code||e.name);
  process.exitCode=1;
 }finally{await client.end();}
} else if(process.argv[1]?.endsWith('/vista-previa-compras.mjs')){
 console.error('Hace falta COMPRAS_VISTA_PREVIA_DATABASE_URL para consultar la base con acceso de solo lectura.');
 process.exitCode=1;
}

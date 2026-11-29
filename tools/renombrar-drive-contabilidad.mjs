// Por defecto solo consulta. Se ejecuta por separado del servidor y de sus tareas programadas.
import {randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import pg from 'pg';
import {aplicarRenombradoDrive,prepararRenombradoDrive} from '../src/modules/facturas/renombrado-drive.js';

const [modo,ruta,huella]=process.argv.slice(2);
if(!['planificar','aplicar'].includes(modo)||!ruta){
 throw new Error('Uso: node tools/renombrar-drive-contabilidad.mjs planificar RUTA | aplicar RUTA SHA256');
}
const aplicar=modo==='aplicar';
const sha256=contenido=>createHash('sha256').update(contenido).digest('hex');
const bruto=aplicar?readFileSync(ruta,'utf8'):null;
if(aplicar&&huella!==sha256(bruto))throw new Error('La huella del inventario aprobado no coincide');
const plan=bruto?JSON.parse(bruto):null;
if(aplicar&&(!plan?.lote||plan.cuenta!=='facturas@la-tapeta.com'||!Array.isArray(plan.listos)))throw new Error('Inventario no válido');
const {DATABASE_URL,GOOGLE_DRIVE_CLIENT_ID,GOOGLE_DRIVE_CLIENT_SECRET}=process.env;
if(!DATABASE_URL||!GOOGLE_DRIVE_CLIENT_ID||!GOOGLE_DRIVE_CLIENT_SECRET) throw new Error('Falta la conexión a Compras o la autorización de Drive');
const pool=new pg.Pool({connectionString:DATABASE_URL,max:aplicar?2:6,
 ...(aplicar?{}:{options:'-c default_transaction_read_only=on'})});
const q=async(sql,args=[])=>{let i=0;return (await pool.query(sql.replace(/\?/g,()=>'$'+(++i)),args)).rows;};
const dbAll=q;
const dbGet=async(sql,args)=>(await q(sql,args))[0];
const bloquear=async(id,ejecutar)=>{
 const sesion=await pool.connect();
 try {
  const r=await sesion.query('SELECT pg_try_advisory_lock(70799136,$1::int) AS ok',[id]);
  if(!r.rows[0].ok)throw new Error('El archivo está en sincronización');
  try{return await ejecutar();}finally{await sesion.query('SELECT pg_advisory_unlock(70799136,$1::int)',[id]);}
 }finally{sesion.release();}
};
let acceso;
let caduca;
const getToken=async()=>{
 if(acceso&&Date.now()<caduca)return acceso;
 const refresh=(await dbGet("SELECT value FROM config WHERE key = 'google_drive_refresh_token'"))?.value;
 if(!refresh)throw new Error('Drive no está conectado');
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(15000),
  body:new URLSearchParams({client_id:GOOGLE_DRIVE_CLIENT_ID,client_secret:GOOGLE_DRIVE_CLIENT_SECRET,
   refresh_token:refresh,grant_type:'refresh_token'})});
 if(!r.ok)throw new Error('Google rechazó la conexión de Drive');
 const datos=await r.json();
 acceso=datos.access_token;
 if(!acceso)throw new Error('Google no devolvió un token de Drive');
 caduca=Date.now()+Math.max(0,datos.expires_in-60)*1000;
 return acceso;
};
try {
 const token=await getToken();
 const about=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',{
  headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)});
 const cuenta=(await about.json()).user?.emailAddress;
 if(cuenta!=='facturas@la-tapeta.com')throw new Error('La cuenta de Drive conectada no es facturas@la-tapeta.com');
 if(!aplicar){
  const resultado={lote:randomUUID(),cuenta,generado:new Date().toISOString(),...await prepararRenombradoDrive({dbGet,dbAll,getToken})};
  const json=JSON.stringify(resultado,null,2)+'\n';
  writeFileSync(ruta,json,{flag:'wx',mode:0o600});
  console.log(JSON.stringify({listos:resultado.listos.length,iguales:resultado.iguales.length,
   excluidos:resultado.excluidos.length,errores:resultado.errores.length,huella:sha256(json)}));
 }else{
  const rutaResultado=ruta+'.resultado.json';
  const resultado=await aplicarRenombradoDrive({dbGet,dbAll,dbRun:dbGet,getToken,bloquear},plan);
  writeFileSync(rutaResultado,JSON.stringify(resultado,null,2)+'\n',{mode:0o600});
  console.log(JSON.stringify({lote:resultado.lote,aplicados:resultado.aplicados.length,errores:resultado.errores.length}));
 }
}finally{await pool.end();}

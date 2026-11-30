import {
 ALIAS_NOMBRE_DRIVE, empresaDrive, extensionArchivoDrive, facturaDriveReservada,
 idArchivoDrive, leerPadreDrive, metadatosArchivoDrive, nombreArchivo, renombrarArchivoDrive,
} from './archivo-drive.js';

const CAMPOS = `SELECT f.id, f.empresa, f.local, f.fecha, f.tipo, f.numero_factura, f.proveedor,
 f.nif, f.drive_url, f.file_hash, l.local_contable FROM facturas f
 LEFT JOIN facturas_locales l ON l.local = f.local`;

export async function prepararRenombradoDrive(deps) {
 const filas=await deps.dbAll(CAMPOS+' ORDER BY f.id');
 const alias=await deps.dbAll(ALIAS_NOMBRE_DRIVE);
 const registrosPorArchivo=new Map();
 for(const f of filas) {
  const driveId=idArchivoDrive(f.drive_url);
  if(driveId)registrosPorArchivo.set(driveId,(registrosPorArchivo.get(driveId)||0)+1);
 }
 const raiz=(await deps.dbGet("SELECT value FROM config WHERE key = 'drive_facturas_root_id'"))?.value;
 if(!raiz)throw new Error('Falta la carpeta raíz de Contabilidad');
 const carpetas=new Map();
 async function rutaContabilidad(padres) {
  if(padres.length!==1)throw new Error('El archivo no tiene un único padre verificable');
  const vistos=new Set();
  const ruta=[];
  let padre=padres[0];
  while(padre!==raiz) {
   if(!padre||vistos.has(padre))throw new Error('El archivo está fuera de la carpeta Contabilidad');
   vistos.add(padre);
   const id=padre;
   if(!carpetas.has(id))carpetas.set(id,deps.getToken().then(token=>leerPadreDrive(token,id)));
   const carpeta=await carpetas.get(padre);
   ruta.unshift(carpeta.name);
   padre=carpeta.parents.length===1?carpeta.parents[0]:null;
  }
  return ruta;
 }
 const plan={raiz,listos:[],iguales:[],excluidos:[],errores:[],fechasParaRevisar:[]};
 async function inventariar(f) {
  const driveId=idArchivoDrive(f.drive_url);
  const referencia={id:f.id,driveId};
  if(empresaDrive(f.empresa)==='Del Amor Uriel SLU' && /^(2020|2028)-/.test(f.fecha||'')){
   plan.fechasParaRevisar.push({...referencia,fecha:f.fecha,local:f.local,proveedor:f.proveedor});
  }
  try {
   const reservada=await facturaDriveReservada(deps.dbGet,f);
   if(reservada) {
    plan.excluidos.push({...referencia,motivo:`Recepción reservada #${reservada.id}`});
    return;
   }
   if(!driveId)throw new Error('No hay un ID de Drive válido en la ficha');
   if(registrosPorArchivo.get(driveId)!==1)throw new Error('Varias compras apuntan al mismo archivo de Drive');
   const meta=await metadatosArchivoDrive(await deps.getToken(),driveId);
   const ruta=await rutaContabilidad(meta.parents);
   if(empresaDrive(ruta[0])==='Del Amor Uriel SLU' && ['2020','2028'].includes(ruta[1]) &&
      !plan.fechasParaRevisar.some(r=>r.id===f.id)) {
    plan.fechasParaRevisar.push({...referencia,fecha:f.fecha,local:f.local,proveedor:f.proveedor,ruta});
   }
   if(meta.capabilities?.canRename!==true)throw new Error('Drive no confirma permiso para renombrar');
   const nuevo=nombreArchivo({...f,local:f.local_contable||f.local},extensionArchivoDrive(meta.name,''),alias);
   const entrada={...referencia,anterior:meta.name,nuevo,padres:meta.parents,md5:meta.md5Checksum,size:meta.size};
   (meta.name===nuevo?plan.iguales:plan.listos).push(entrada);
  }catch(error){plan.errores.push({...referencia,motivo:error.message});}
 }
 for(let i=0;i<filas.length;i+=6)await Promise.all(filas.slice(i,i+6).map(inventariar));
 for(const grupo of [plan.listos,plan.iguales,plan.excluidos,plan.errores,plan.fechasParaRevisar])grupo.sort((a,b)=>a.id-b.id);
 return plan;
}

export async function aplicarRenombradoDrive(deps,plan) {
 const raiz=(await deps.dbGet("SELECT value FROM config WHERE key = 'drive_facturas_root_id'"))?.value;
 if(!raiz||plan.raiz!==raiz)throw new Error('La carpeta raíz no coincide con la verificación previa');
 const aplicados=[],errores=[];
 for(const entrada of plan.listos) {
  const {id,driveId,anterior,nuevo}=entrada;
  try {
   await deps.bloquear(id,async()=>{
    const f=await deps.dbGet(CAMPOS+' WHERE f.id = ?',[id]);
    if(!f||await facturaDriveReservada(deps.dbGet,f)||idArchivoDrive(f.drive_url)!==driveId) {
     throw new Error('La ficha o la exclusión cambió desde la verificación previa');
    }
    const total=await deps.dbAll('SELECT id, drive_url FROM facturas WHERE drive_url LIKE ?',['%'+driveId+'%']);
    if(total.filter(r=>idArchivoDrive(r.drive_url)===driveId).length!==1)throw new Error('El archivo está vinculado a varias compras');
    const alias=await deps.dbAll(ALIAS_NOMBRE_DRIVE);
    if(nombreArchivo({...f,local:f.local_contable||f.local},extensionArchivoDrive(anterior,''),alias)!==nuevo) {
     throw new Error('El nombre de proveedor o los datos de la ficha cambiaron desde la verificación previa');
    }
    const cambiado=await renombrarArchivoDrive(await deps.getToken(),deps,{...entrada,lote:plan.lote,esperado:entrada});
    aplicados.push({id,driveId,anterior,nuevo,estado:cambiado?'renombrado':'ya aplicado'});
   });
  }catch(error){errores.push({id,driveId,motivo:error.message});}
 }
 return {lote:plan.lote,aplicados,errores};
}
